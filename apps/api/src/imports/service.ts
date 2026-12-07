import type { Import, ImportFailure } from '@gameplan/contracts';
import { checkOp } from '@gameplan/sync-server';
import { OP_SCHEMA_VERSION, entryId, importChange, importOpId } from '@gameplan/sync';
import type { Op, OwnedGame } from '@gameplan/sync';
import type { CatalogService } from '../catalog/service';
import type { Logger } from '../logger';
import { SteamError } from '../steam/client';
import type { OwnedGames, OwnedSteamGame, SteamClient } from '../steam/client';
import type { BatchWrite, ImportRepository, ImportRow } from './repository';

const BATCH = 100;
const LOST_QUEUED_MS = 10 * 60 * 1000;
const STUCK_RUNNING_MS = 6 * 60 * 60 * 1000;

export type ImportService = ReturnType<typeof createImportService>;

const toImport = (row: ImportRow): Import => ({
  id: row.id,
  state: row.state,
  reason: row.reason,
  total: row.total,
  done: row.done,
  matched: row.matched,
  unmatched: row.unmatched,
  startedAt: row.started_at?.toISOString() ?? null,
  finishedAt: row.finished_at?.toISOString() ?? null,
});

const chunks = <T>(items: readonly T[], size: number): T[][] =>
  Array.from({ length: Math.ceil(items.length / size) }, (_, i) =>
    items.slice(i * size, (i + 1) * size),
  );

const byGame = (
  owned: readonly OwnedSteamGame[],
  gameOf: (appId: number) => number | undefined,
): { games: Map<number, OwnedGame>; unmatched: OwnedSteamGame[] } => {
  const games = new Map<number, OwnedGame>();
  const unmatched: OwnedSteamGame[] = [];
  for (const game of owned) {
    const gameId = gameOf(game.appId);
    if (gameId === undefined) {
      unmatched.push(game);
      continue;
    }
    const held = games.get(gameId);
    games.set(gameId, {
      gameId,
      playtimeMinutes: (held?.playtimeMinutes ?? 0) + game.playtimeMinutes,
      playedRecently: (held?.playedRecently ?? false) || game.playedRecently,
    });
  }
  return { games, unmatched };
};

export const createImportService = ({
  repository,
  steam,
  catalog,
  enqueue,
  logger,
  now,
  privateRetryMs = 5_000,
}: {
  repository: ImportRepository;
  steam: SteamClient;
  catalog: Pick<CatalogService, 'resolveSteamApps' | 'getGames'>;
  enqueue: (importId: string) => Promise<void>;
  logger: Logger;
  now: () => number;
  privateRetryMs?: number;
}) => {
  const ownedGames = async (steamId: string): Promise<OwnedGames> => {
    const first = await steam.getOwnedGames(steamId);
    if (first.kind === 'ok') return first;
    await new Promise((resolve) => setTimeout(resolve, privateRetryMs));
    return steam.getOwnedGames(steamId);
  };

  const fail = async (row: ImportRow, reason: ImportFailure): Promise<void> => {
    await repository.finish(row.id, 'failed', reason, new Date(now()));
    logger.warn(`steam import failed: ${reason}`);
  };

  const writeGames = async (
    {
      userId,
      importId,
      opKey,
      addToHeld = false,
      alongside,
    }: {
      userId: string;
      importId: string | null;
      opKey: string;
      addToHeld?: boolean;
      alongside?: Parameters<ImportRepository['writeBatch']>[4];
    },
    games: Map<number, OwnedGame>,
    startClock: string | null,
  ): Promise<void> => {
    let lastClock = startClock ?? (await repository.lastClock(userId));
    for (const gameIds of chunks(
      [...games.keys()].sort((a, b) => a - b),
      BATCH,
    )) {
      await repository.writeBatch(
        importId,
        userId,
        gameIds,
        (rows, figures): BatchWrite => {
          const ops: Op[] = [];
          const written = new Map<number, number>();
          const nowMs = now();
          for (const gameId of gameIds) {
            const given = games.get(gameId);
            if (given === undefined) continue;
            const held = figures.get(gameId) ?? null;
            const owned = addToHeld
              ? { ...given, playtimeMinutes: (held ?? 0) + given.playtimeMinutes }
              : given;
            const change = importChange(
              owned,
              rows.get(gameId) ?? { fields: {}, clocks: {} },
              figures.get(gameId) ?? null,
              { nowMs, lastClock },
            );
            written.set(gameId, change.steamMinutes);
            change.writes.forEach((write, index) => {
              const checked = checkOp(
                {
                  id: importOpId(opKey, gameId, index),
                  entity: 'library_entry',
                  entityId: entryId(gameId),
                  type: 'set',
                  fields: write.fields,
                  hlc: write.hlc,
                  schemaVersion: OP_SCHEMA_VERSION,
                },
                nowMs,
                'import',
              );
              if (!checked.ok) throw new Error(`An import op was refused: ${checked.reason}.`);
              ops.push(checked.op);
              if (write.hlc > (lastClock ?? '')) lastClock = write.hlc;
            });
          }
          return { ops, figures: written, lastClock };
        },
        alongside,
      );
    }
  };

  const run = async (row: ImportRow): Promise<void> => {
    await repository.start(row.id, new Date(now()));
    const steamId = await repository.steamIdOf(row.user_id);
    if (steamId === null) return fail(row, 'not_linked');

    let owned: OwnedGames;
    try {
      owned = await ownedGames(steamId);
    } catch (error) {
      if (error instanceof SteamError && error.failure === 'invalid-steam-id') {
        return fail(row, 'invalid_steam_id');
      }
      throw error;
    }
    if (owned.kind === 'private_profile') return fail(row, 'private_profile');
    if (owned.unreadable > 0) {
      logger.warn(`steam import left out ${owned.unreadable} unreadable Steam records`);
    }

    const resolved = await catalog.resolveSteamApps(owned.games.map((game) => game.appId));
    const chosen = new Map(
      (await repository.userMatches(row.user_id)).map((match) => [match.appId, match]),
    );
    const wanted = owned.games.filter((game) => chosen.get(game.appId)?.state !== 'ignored');
    const { games, unmatched } = byGame(
      wanted,
      (appId) => chosen.get(appId)?.gameId ?? resolved.get(appId),
    );
    await repository.clearMatched(row.user_id, [...resolved.keys()]);
    await repository.saveUnmatched(row.user_id, unmatched);
    await repository.counts(row.id, {
      total: games.size,
      matched: wanted.length - unmatched.length,
      unmatched: unmatched.length,
    });

    await writeGames(
      { userId: row.user_id, importId: row.id, opKey: row.id },
      games,
      row.last_clock,
    );
    await repository.finish(row.id, 'done', null, new Date(now()));
  };

  const start = async (userId: string): Promise<Import | null> => {
    if ((await repository.steamIdOf(userId)) === null) return null;
    let { row, created } = await repository.open(userId);
    const age = (since: Date | null) => now() - (since ?? row.created_at).getTime();
    if (!created && row.state === 'running' && age(row.started_at) > STUCK_RUNNING_MS) {
      await fail(row, 'unavailable');
      ({ row, created } = await repository.open(userId));
    }
    const lost = !created && row.state === 'queued' && age(row.created_at) > LOST_QUEUED_MS;
    if (created || lost) await enqueue(row.id);
    return toImport(row);
  };

  return {
    start,

    run: async (importId: string, { finalAttempt }: { finalAttempt: boolean }): Promise<void> => {
      const row = await repository.byId(importId);
      if (row === null || row.state === 'done' || row.state === 'failed') return;
      try {
        await run(row);
      } catch (error) {
        if (!finalAttempt) throw error;
        await fail(row, 'unavailable');
      }
    },

    startAll: async (): Promise<void> => {
      let failed = 0;
      for (const userId of await repository.linkedUsers()) {
        try {
          const latest = await repository.latest(userId);
          if (latest?.state === 'failed' && latest.reason === 'invalid_steam_id') continue;
          await start(userId);
        } catch {
          failed += 1;
        }
      }
      if (failed > 0) logger.warn(`daily steam import could not start ${failed} imports`);
    },

    unmatched: (userId: string) => repository.openUnmatched(userId),

    match: async (
      userId: string,
      appId: number,
      gameId: number,
    ): Promise<'matched' | 'not_found' | 'unknown_game' | 'unavailable'> => {
      const game = await repository.unmatchedOf(userId, appId);
      if (game?.state === 'matched' && game.gameId === gameId) return 'matched';
      if (game === null || game.state !== 'open') return 'not_found';
      const { games, stale } = await catalog.getGames([gameId]);
      if (games.length === 0) return stale ? 'unavailable' : 'unknown_game';
      await writeGames(
        {
          userId,
          importId: null,
          opKey: `match:${String(appId)}:${String(gameId)}`,
          addToHeld: true,
          alongside: (tx) => repository.choose(userId, appId, { state: 'matched', gameId }, tx),
        },
        new Map([
          [
            gameId,
            { gameId, playtimeMinutes: game.playtimeMinutes, playedRecently: game.playedRecently },
          ],
        ]),
        null,
      );
      return 'matched';
    },

    ignore: async (userId: string, appId: number): Promise<boolean> => {
      if ((await repository.unmatchedOf(userId, appId))?.state !== 'open') return false;
      await repository.choose(userId, appId, { state: 'ignored' });
      return true;
    },

    latest: async (userId: string): Promise<Import | null> => {
      const row = await repository.latest(userId);
      return row === null ? null : toImport(row);
    },

    byId: async (userId: string, importId: string): Promise<Import | null> => {
      const row = await repository.byId(importId);
      return row === null || row.user_id !== userId ? null : toImport(row);
    },
  };
};

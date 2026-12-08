import { entryId } from '@gameplan/sync';
import type { Op, RowState } from '@gameplan/sync';
import type { Kysely, Selectable, Transaction } from 'kysely';
import type { ImportFailure } from '@gameplan/contracts';
import type { Database, ImportState, ImportsTable, UnmatchedState } from '../db/schema';
import type { OwnedSteamGame } from '../steam/client';
import { lockUserLog, pushWithin, readRowStates } from '../sync/repository';

const UNIQUE_VIOLATION = '23505';

export type ImportRow = Selectable<ImportsTable>;

export type BatchWrite = { ops: Op[]; figures: Map<number, number>; lastClock: string | null };

export type Alongside = (tx: Transaction<Database>) => Promise<void>;

export type Batch = {
  importId: string | null;
  userId: string;
  gameIds: readonly number[];
  compute: (rows: Map<number, RowState>, figures: Map<number, number>) => BatchWrite;
  alongside?: Alongside;
};

export type UnmatchedRow = OwnedSteamGame & { state: UnmatchedState; gameId: number | null };

export type UserMatch = {
  appId: number;
  state: Exclude<UnmatchedState, 'open'>;
  gameId: number | null;
};

export type ImportRepository = ReturnType<typeof createImportRepository>;

export const createImportRepository = (db: Kysely<Database>) => {
  const byId = async (id: string): Promise<ImportRow | null> =>
    (await db.selectFrom('imports').selectAll().where('id', '=', id).executeTakeFirst()) ?? null;

  const openOf = async (userId: string): Promise<ImportRow | null> =>
    (await db
      .selectFrom('imports')
      .selectAll()
      .where('user_id', '=', userId)
      .where('state', 'in', ['queued', 'running'])
      .executeTakeFirst()) ?? null;

  return {
    byId,

    open: async (userId: string): Promise<{ row: ImportRow; created: boolean }> => {
      const existing = await openOf(userId);
      if (existing !== null) return { row: existing, created: false };
      try {
        const row = await db
          .insertInto('imports')
          .values({ user_id: userId, state: 'queued' })
          .returningAll()
          .executeTakeFirstOrThrow();
        return { row, created: true };
      } catch (error) {
        if ((error as { code?: unknown }).code !== UNIQUE_VIOLATION) throw error;
        const raced = await openOf(userId);
        if (raced === null) throw error;
        return { row: raced, created: false };
      }
    },

    latest: async (userId: string): Promise<ImportRow | null> =>
      (await db
        .selectFrom('imports')
        .selectAll()
        .where('user_id', '=', userId)
        .orderBy('created_at', 'desc')
        .limit(1)
        .executeTakeFirst()) ?? null,

    lastClock: async (userId: string): Promise<string | null> =>
      (
        await db
          .selectFrom('imports')
          .select((eb) => eb.fn.max('last_clock').as('clock'))
          .where('user_id', '=', userId)
          .executeTakeFirst()
      )?.clock ?? null,

    start: async (id: string, startedAt: Date): Promise<void> => {
      await db
        .updateTable('imports')
        .set({ state: 'running', started_at: startedAt, done: 0 })
        .where('id', '=', id)
        .execute();
    },

    counts: async (
      id: string,
      counts: { total: number; matched: number; unmatched: number },
    ): Promise<void> => {
      await db.updateTable('imports').set(counts).where('id', '=', id).execute();
    },

    finish: async (
      id: string,
      state: Extract<ImportState, 'done' | 'failed'>,
      reason: ImportFailure | null,
      finishedAt: Date,
    ): Promise<void> => {
      await db
        .updateTable('imports')
        .set({ state, reason, finished_at: finishedAt })
        .where('id', '=', id)
        .execute();
    },

    steamIdOf: async (userId: string): Promise<string | null> =>
      (
        await db
          .selectFrom('steam_links')
          .select('steam_id')
          .where('user_id', '=', userId)
          .executeTakeFirst()
      )?.steam_id ?? null,

    linkedUsers: async (): Promise<string[]> =>
      (await db.selectFrom('steam_links').select('user_id').execute()).map((row) => row.user_id),

    userMatches: async (userId: string): Promise<UserMatch[]> =>
      (
        await db
          .selectFrom('import_unmatched')
          .select(['app_id', 'state', 'game_id'])
          .where('user_id', '=', userId)
          .where('state', 'in', ['matched', 'ignored'])
          .execute()
      ).map((row) => ({
        appId: row.app_id,
        state: row.state === 'matched' ? 'matched' : 'ignored',
        gameId: row.game_id,
      })),

    clearMatched: async (userId: string, appIds: readonly number[]): Promise<void> => {
      if (appIds.length === 0) return;
      await db
        .deleteFrom('import_unmatched')
        .where('user_id', '=', userId)
        .where('state', '=', 'open')
        .where('app_id', 'in', [...appIds])
        .execute();
    },

    saveUnmatched: async (userId: string, games: readonly OwnedSteamGame[]): Promise<void> => {
      if (games.length === 0) return;
      await db
        .insertInto('import_unmatched')
        .values(
          games.map((game) => ({
            user_id: userId,
            app_id: game.appId,
            name: game.name,
            playtime_minutes: game.playtimeMinutes,
            played_recently: game.playedRecently,
          })),
        )
        .onConflict((conflict) =>
          conflict.columns(['user_id', 'app_id']).doUpdateSet((eb) => ({
            name: eb.ref('excluded.name'),
            playtime_minutes: eb.ref('excluded.playtime_minutes'),
            played_recently: eb.ref('excluded.played_recently'),
          })),
        )
        .execute();
    },

    openUnmatched: async (userId: string): Promise<{ appId: number; name: string }[]> =>
      (
        await db
          .selectFrom('import_unmatched')
          .select(['app_id', 'name'])
          .where('user_id', '=', userId)
          .where('state', '=', 'open')
          .orderBy('name')
          .orderBy('app_id')
          .execute()
      ).map((row) => ({ appId: row.app_id, name: row.name })),

    unmatchedOf: async (userId: string, appId: number): Promise<UnmatchedRow | null> => {
      const row = await db
        .selectFrom('import_unmatched')
        .select(['app_id', 'name', 'playtime_minutes', 'played_recently', 'state', 'game_id'])
        .where('user_id', '=', userId)
        .where('app_id', '=', appId)
        .executeTakeFirst();
      return row === undefined
        ? null
        : {
            appId: row.app_id,
            name: row.name,
            playtimeMinutes: row.playtime_minutes,
            playedRecently: row.played_recently,
            state: row.state,
            gameId: row.game_id,
          };
    },

    choose: async (
      userId: string,
      appId: number,
      choice: { state: 'matched'; gameId: number } | { state: 'ignored' },
      within: Kysely<Database> | Transaction<Database> = db,
    ): Promise<void> => {
      await within
        .updateTable('import_unmatched')
        .set({ state: choice.state, game_id: choice.state === 'matched' ? choice.gameId : null })
        .where('user_id', '=', userId)
        .where('app_id', '=', appId)
        .execute();
    },

    writeBatch: async ({ importId, userId, gameIds, compute, alongside }: Batch): Promise<void> => {
      await db.transaction().execute(async (tx) => {
        await lockUserLog(tx, userId);
        const states = await readRowStates(tx, userId, 'library_entry', gameIds.map(entryId));
        const rows = new Map(
          gameIds.flatMap((gameId) => {
            const state = states.get(entryId(gameId));
            return state === undefined ? [] : [[gameId, state] as const];
          }),
        );
        const held = await tx
          .selectFrom('import_games')
          .select(['game_id', 'steam_minutes'])
          .where('user_id', '=', userId)
          .where('game_id', 'in', [...gameIds])
          .execute();
        const write = compute(rows, new Map(held.map((row) => [row.game_id, row.steam_minutes])));

        await pushWithin(tx, userId, write.ops);
        if (write.figures.size > 0) {
          await tx
            .insertInto('import_games')
            .values(
              [...write.figures].map(([gameId, minutes]) => ({
                user_id: userId,
                game_id: gameId,
                steam_minutes: minutes,
              })),
            )
            .onConflict((conflict) =>
              conflict.columns(['user_id', 'game_id']).doUpdateSet((eb) => ({
                steam_minutes: eb.ref('excluded.steam_minutes'),
              })),
            )
            .execute();
        }
        await alongside?.(tx);
        if (importId === null) return;
        await tx
          .updateTable('imports')
          .set((eb) => ({
            done: eb('done', '+', gameIds.length),
            ...(write.lastClock !== null && { last_clock: write.lastClock }),
          }))
          .where('id', '=', importId)
          .execute();
      });
    },
  };
};

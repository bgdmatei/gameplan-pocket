import { importResponseSchema } from '@gameplan/contracts';
import { createEntry } from '@gameplan/domain';
import type { Game } from '@gameplan/domain';
import { entryId } from '@gameplan/sync';
import type { Hono } from 'hono';
import { sql } from 'kysely';
import { beforeAll, describe, expect, it } from 'vitest';
import { createFakeIgdb } from '../catalog/igdb/fake';
import { createCatalogRepository } from '../catalog/repository';
import { createCatalogService } from '../catalog/service';
import type { OwnedSteamGame } from '../steam/client';
import { createTestApp } from '../testing/auth';
import type { TestAuth, TestSteam } from '../testing/auth';
import { createSyncTestKit } from '../testing/sync';
import type { SyncTestKit } from '../testing/sync';
import { createImportRepository } from './repository';
import type { ImportRepository } from './repository';
import { createImportService } from './service';
import type { ImportService } from './service';

const MATCHED = 1_000;
const UNMATCHED = 50;
const gameIdOf = (i: number) => 10_000 + i;
const appIdOf = (i: number) => 500_000 + i;

const games: Game[] = Array.from({ length: MATCHED }, (_, i) => ({
  id: gameIdOf(i),
  name: `Game ${i}`,
  slug: `game-${i}`,
  summary: null,
  firstReleaseDate: null,
  coverImageId: null,
  genreIds: [],
  platformIds: [],
  developer: null,
}));

const library = (extraMinutes: (i: number) => number = () => 0): OwnedSteamGame[] =>
  Array.from({ length: MATCHED + UNMATCHED }, (_, i) => ({
    appId: appIdOf(i),
    name: `Steam ${i}`,
    playtimeMinutes: 60 + extraMinutes(i),
    playedRecently: i % 10 === 0,
  }));

let steamIds = 0;

describe('Steam import', () => {
  let t: TestAuth & { app: Hono; steam: TestSteam; imports: ImportService };
  let kit: SyncTestKit;

  beforeAll(async () => {
    t = await createTestApp({
      catalogGames: games,
      steamMatches: games.map((game, i) => ({ appId: appIdOf(i), gameId: game.id })),
    });
    kit = createSyncTestKit(t);
  });

  const linked = async (owned: readonly OwnedSteamGame[] | 'private') => {
    const { token, userId } = await kit.account();
    steamIds += 1;
    const steamId = `7656119800${String(steamIds).padStart(7, '0')}`;
    await t.db.insertInto('steam_links').values({ user_id: userId, steam_id: steamId }).execute();
    t.steam.libraries[steamId] = owned;
    return { token, userId, steamId };
  };

  const runQueued = async (imports: ImportService = t.imports) => {
    for (let id = t.steam.enqueued.shift(); id !== undefined; id = t.steam.enqueued.shift()) {
      await imports.run(id, { finalAttempt: false });
    }
  };

  const importNow = async (userId: string) => {
    const started = await t.imports.start(userId);
    await runQueued();
    return started === null ? null : t.imports.byId(userId, started.id);
  };

  const entries = (userId: string) =>
    t.db
      .selectFrom('library_entries')
      .select(['id', 'game_id', 'status', 'playtime_minutes', 'owned_on_steam'])
      .where('user_id', '=', userId)
      .execute();

  const opCount = async (userId: string) =>
    Number(
      (
        await sql<{ n: string }>`SELECT count(*) AS n FROM ops WHERE user_id = ${userId}`.execute(
          t.db,
        )
      ).rows[0]?.n,
    );

  it('imports 1,000 games once each, and a second import writes only playtime increases', async () => {
    const { userId, steamId } = await linked(library());

    const first = await importNow(userId);
    expect(first).toMatchObject({
      state: 'done',
      total: MATCHED,
      done: MATCHED,
      matched: MATCHED,
      unmatched: UNMATCHED,
    });
    const imported = await entries(userId);
    expect(imported).toHaveLength(MATCHED);
    expect(imported.every((row) => row.owned_on_steam && row.playtime_minutes === 60)).toBe(true);
    expect(imported.filter((row) => row.status === 'playing')).toHaveLength(MATCHED / 10);
    const unmatched = await t.db
      .selectFrom('import_unmatched')
      .select('app_id')
      .where('user_id', '=', userId)
      .execute();
    expect(unmatched).toHaveLength(UNMATCHED);

    const before = await opCount(userId);
    t.steam.libraries[steamId] = library((i) => (i < 10 ? 30 : 0));
    await importNow(userId);

    expect((await opCount(userId)) - before).toBe(10);
    const after = await entries(userId);
    expect(after).toHaveLength(MATCHED);
    expect(after.filter((row) => row.playtime_minutes === 90)).toHaveLength(10);
  });

  it('meets a game the phone already added on one row, keeping the phone’s fields', async () => {
    const { token, userId } = await linked(library().slice(0, 1));
    const entry = createEntry(
      {
        id: entryId(gameIdOf(0)),
        gameId: gameIdOf(0),
        status: 'completed',
        playtimeMinutes: 30,
        createdAt: '2026-12-01T10:00:00.000Z',
      },
      { today: '2026-12-01' },
    );
    const { id, ...fields } = entry;
    await kit.push(token, [kit.setOp('library_entry', id, fields)]);

    await importNow(userId);

    expect(await entries(userId)).toEqual([
      {
        id: entryId(gameIdOf(0)),
        game_id: gameIdOf(0),
        status: 'completed',
        playtime_minutes: 90,
        owned_on_steam: true,
      },
    ]);
  });

  it('finishes an import stopped half way, without a duplicate op or a minute twice', async () => {
    const { userId } = await linked(library());
    const repository = createImportRepository(t.db);
    let batches = 0;
    const crashing: ImportRepository = {
      ...repository,
      writeBatch: async (...args) => {
        batches += 1;
        if (batches === 4) throw new Error('process stopped');
        return repository.writeBatch(...args);
      },
    };
    const crashed = createImportService({
      repository: crashing,
      steam: { getOwnedGames: async () => ({ kind: 'ok', games: library(), unreadable: 0 }) },
      catalog: createCatalogService({
        repository: createCatalogRepository(t.db),
        igdb: createFakeIgdb(games, {
          steam: games.map((game, i) => ({ appId: appIdOf(i), gameId: game.id })),
        }).client,
        logger: { warn: () => undefined },
      }),
      enqueue: async () => undefined,
      logger: { warn: () => undefined },
      now: t.clock.now,
    });
    const started = await t.imports.start(userId);
    t.steam.enqueued.length = 0;
    if (started === null) throw new Error('Not started.');

    await expect(crashed.run(started.id, { finalAttempt: false })).rejects.toThrow(/stopped/);
    expect(await t.imports.byId(userId, started.id)).toMatchObject({ state: 'running' });
    await t.imports.run(started.id, { finalAttempt: false });

    expect(await t.imports.byId(userId, started.id)).toMatchObject({ state: 'done' });
    const imported = await entries(userId);
    expect(imported).toHaveLength(MATCHED);
    expect(imported.every((row) => row.playtime_minutes === 60)).toBe(true);
    expect(await opCount(userId)).toBe(MATCHED);
  });

  it('writes nothing for a private profile, after asking twice', async () => {
    const { userId } = await linked('private');
    const calls = t.steam.steamCalls();

    expect(await importNow(userId)).toMatchObject({ state: 'failed', reason: 'private_profile' });
    expect(t.steam.steamCalls() - calls).toBe(2);
    expect(await entries(userId)).toEqual([]);
  });

  it('runs one import at a time, and shows a user only their own', async () => {
    const owner = await linked(library().slice(0, 3));
    const other = await linked(library().slice(0, 3));
    const call = (token: string, path: string, method = 'GET') =>
      t.app.request(path, { method, headers: { Authorization: `Bearer ${token}` } });

    const first = importResponseSchema.parse(
      await (await call(owner.token, '/imports/steam', 'POST')).json(),
    );
    const again = importResponseSchema.parse(
      await (await call(owner.token, '/imports/steam', 'POST')).json(),
    );
    expect(again.import?.id).toBe(first.import?.id);
    expect(t.steam.enqueued).toEqual([first.import?.id]);
    await runQueued();

    const id = first.import?.id ?? '';
    expect((await call(owner.token, `/imports/${id}`)).status).toBe(200);
    expect((await call(other.token, `/imports/${id}`)).status).toBe(404);
    expect((await call(other.token, '/imports/not-a-uuid')).status).toBe(404);
    const latest = importResponseSchema.parse(
      await (await call(owner.token, '/imports/latest')).json(),
    );
    expect(latest.import).toMatchObject({ id, state: 'done' });

    const { token } = await kit.account();
    expect((await call(token, '/imports/steam', 'POST')).status).toBe(409);
  });

  it('queues again an import whose job was lost, and replaces one stuck running', async () => {
    const { userId } = await linked(library().slice(0, 1));
    t.steam.enqueued.length = 0;
    const first = await t.imports.start(userId);
    await t.imports.start(userId);
    expect(t.steam.enqueued).toEqual([first?.id]);

    t.clock.advance(11 * 60 * 1000);
    await t.imports.start(userId);
    expect(t.steam.enqueued).toEqual([first?.id, first?.id]);

    await t.db
      .updateTable('imports')
      .set({ state: 'running', started_at: new Date(t.clock.now() - 7 * 60 * 60 * 1000) })
      .where('id', '=', first?.id ?? '')
      .execute();
    const replaced = await t.imports.start(userId);
    expect(replaced?.id).not.toBe(first?.id);
    expect(await t.imports.byId(userId, first?.id ?? '')).toMatchObject({
      state: 'failed',
      reason: 'unavailable',
    });
    t.steam.enqueued.length = 0;
  });

  it('counts what the user ignored as neither matched nor unmatched, and clears what IGDB now knows', async () => {
    const { userId } = await linked([
      ...library().slice(0, 3),
      ...library().slice(MATCHED, MATCHED + 2),
    ]);
    await t.db
      .insertInto('import_unmatched')
      .values([
        { user_id: userId, app_id: appIdOf(0), name: 'Ignored', state: 'ignored' },
        { user_id: userId, app_id: appIdOf(1), name: 'Matched since', state: 'open' },
      ])
      .execute();

    expect(await importNow(userId)).toMatchObject({ total: 2, matched: 2, unmatched: 2 });
    const left = await t.db
      .selectFrom('import_unmatched')
      .select(['app_id', 'state'])
      .where('user_id', '=', userId)
      .orderBy('app_id')
      .execute();
    expect(left).toEqual([
      { app_id: appIdOf(0), state: 'ignored' },
      { app_id: appIdOf(MATCHED), state: 'open' },
      { app_id: appIdOf(MATCHED + 1), state: 'open' },
    ]);
  });

  it('skips, in the daily run, an account whose SteamID was refused', async () => {
    const { userId } = await linked(library().slice(0, 1));
    await t.db
      .insertInto('imports')
      .values({ user_id: userId, state: 'failed', reason: 'invalid_steam_id' })
      .execute();
    t.steam.enqueued.length = 0;

    await t.imports.startAll();

    expect(await t.imports.latest(userId)).toMatchObject({ state: 'failed' });
    t.steam.enqueued.length = 0;
  });

  it('gives up as unavailable only on the last attempt', async () => {
    const { userId } = await linked(library().slice(0, 1));
    const failing = createImportService({
      repository: createImportRepository(t.db),
      steam: { getOwnedGames: async () => ({ kind: 'ok', games: library(), unreadable: 0 }) },
      catalog: {
        resolveSteamApps: async () => {
          throw new Error('IGDB down');
        },
        getGames: async () => ({ games: [], stale: true }),
      },
      enqueue: async () => undefined,
      logger: { warn: () => undefined },
      now: t.clock.now,
    });
    const started = await t.imports.start(userId);
    t.steam.enqueued.length = 0;
    const id = started?.id ?? '';

    await expect(failing.run(id, { finalAttempt: false })).rejects.toThrow(/IGDB down/);
    expect(await t.imports.byId(userId, id)).toMatchObject({ state: 'running' });
    await failing.run(id, { finalAttempt: true });
    expect(await t.imports.byId(userId, id)).toMatchObject({
      state: 'failed',
      reason: 'unavailable',
    });
  });
});

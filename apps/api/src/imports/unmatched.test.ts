import { unmatchedResponseSchema } from '@gameplan/contracts';
import type { Game } from '@gameplan/domain';
import { entryId } from '@gameplan/sync';
import type { Hono } from 'hono';
import { beforeAll, describe, expect, it } from 'vitest';
import type { OwnedSteamGame } from '../steam/client';
import { createTestApp } from '../testing/auth';
import type { TestAuth, TestSteam } from '../testing/auth';
import { createSyncTestKit } from '../testing/sync';
import type { SyncTestKit } from '../testing/sync';
import type { ImportService } from './service';

const game = (id: number, name: string): Game => ({
  id,
  name,
  slug: `game-${id}`,
  summary: null,
  firstReleaseDate: null,
  coverImageId: null,
  genreIds: [],
  platformIds: [],
  developer: null,
});

const KNOWN = game(1942, 'The Witcher 3');
const EDITION = game(7346, 'Hollow Knight');

const owned = (oddMinutes = 120): OwnedSteamGame[] => [
  { appId: 292030, name: 'The Witcher 3', playtimeMinutes: 10, playedRecently: false },
  { appId: 900100, name: 'Odd Edition', playtimeMinutes: oddMinutes, playedRecently: true },
  { appId: 900101, name: 'Another Odd One', playtimeMinutes: 5, playedRecently: false },
];

let steamIds = 0;

describe('unmatched Steam games', () => {
  let t: TestAuth & { app: Hono; steam: TestSteam; imports: ImportService };
  let kit: SyncTestKit;

  beforeAll(async () => {
    t = await createTestApp({
      catalogGames: [KNOWN, EDITION],
      steamMatches: [{ appId: 292030, gameId: KNOWN.id }],
    });
    kit = createSyncTestKit(t);
  });

  const linked = async () => {
    const { token, userId } = await kit.account();
    steamIds += 1;
    const steamId = `7656119900${String(steamIds).padStart(7, '0')}`;
    await t.db.insertInto('steam_links').values({ user_id: userId, steam_id: steamId }).execute();
    t.steam.libraries[steamId] = owned();
    return { token, userId, steamId };
  };

  const importNow = async (userId: string) => {
    await t.imports.start(userId);
    for (let id = t.steam.enqueued.shift(); id !== undefined; id = t.steam.enqueued.shift()) {
      await t.imports.run(id, { finalAttempt: false });
    }
  };

  const request = (token: string, path: string, body?: unknown) =>
    t.app.request(path, {
      method: body === undefined ? 'GET' : 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        ...(body !== undefined && { 'Content-Type': 'application/json' }),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    });

  const unmatched = async (token: string) =>
    unmatchedResponseSchema.parse(await (await request(token, '/imports/unmatched')).json()).games;

  const entry = (userId: string, gameId: number) =>
    t.db
      .selectFrom('library_entries')
      .select(['status', 'playtime_minutes', 'owned_on_steam'])
      .where('user_id', '=', userId)
      .where('id', '=', entryId(gameId))
      .executeTakeFirst();

  it('lists what IGDB could not match, and writes a hand match as the import would', async () => {
    const { token, userId, steamId } = await linked();
    await importNow(userId);

    expect(await unmatched(token)).toEqual([
      { appId: 900101, name: 'Another Odd One' },
      { appId: 900100, name: 'Odd Edition' },
    ]);

    expect((await request(token, '/imports/unmatched/900100', { gameId: EDITION.id })).status).toBe(
      204,
    );
    expect(await entry(userId, EDITION.id)).toEqual({
      status: 'playing',
      playtime_minutes: 120,
      owned_on_steam: true,
    });
    expect((await request(token, '/imports/unmatched/900101', { ignore: true })).status).toBe(204);
    expect(await unmatched(token)).toEqual([]);

    t.steam.libraries[steamId] = owned(150);
    await importNow(userId);
    expect(await unmatched(token)).toEqual([]);
    expect(await entry(userId, EDITION.id)).toMatchObject({ playtime_minutes: 150 });
  });

  it('adds a hand match to a game the import already has, once, and takes a retry calmly', async () => {
    const { token, userId } = await linked();
    await importNow(userId);
    const opsOf = async () =>
      (await t.db.selectFrom('ops').select('op_id').where('user_id', '=', userId).execute()).length;

    const match = () => request(token, '/imports/unmatched/900100', { gameId: KNOWN.id });
    expect((await match()).status).toBe(204);
    const ops = await opsOf();
    expect((await match()).status).toBe(204);
    expect(await opsOf()).toBe(ops);
    expect(await entry(userId, KNOWN.id)).toMatchObject({ playtime_minutes: 130 });

    await importNow(userId);
    expect(await entry(userId, KNOWN.id)).toMatchObject({ playtime_minutes: 130 });
    expect((await request(token, '/imports/unmatched/900100', { gameId: EDITION.id })).status).toBe(
      404,
    );
    expect((await request(token, '/imports/unmatched/900101', { ignore: true })).status).toBe(204);
    expect((await request(token, '/imports/unmatched/900101', { ignore: true })).status).toBe(404);
    expect(await entry(userId, EDITION.id)).toBeUndefined();
  });

  it('keeps one user’s choices out of another user’s import', async () => {
    const first = await linked();
    const second = await linked();
    await importNow(first.userId);
    await request(first.token, '/imports/unmatched/900100', { gameId: EDITION.id });

    expect(
      (await request(second.token, '/imports/unmatched/900100', { gameId: EDITION.id })).status,
    ).toBe(404);

    await importNow(second.userId);
    expect(await unmatched(second.token)).toEqual([
      { appId: 900101, name: 'Another Odd One' },
      { appId: 900100, name: 'Odd Edition' },
    ]);
    expect(await entry(second.userId, EDITION.id)).toBeUndefined();
  });

  it('refuses a game the catalog does not know, and a malformed choice', async () => {
    const { token, userId } = await linked();
    await importNow(userId);

    expect((await request(token, '/imports/unmatched/900100', { gameId: 999_999 })).status).toBe(
      400,
    );
    expect((await request(token, '/imports/unmatched/900100', { gameId: -1 })).status).toBe(400);
    expect(
      (await request(token, '/imports/unmatched/900100', { gameId: EDITION.id, ignore: true }))
        .status,
    ).toBe(400);
    expect((await request(token, '/imports/unmatched/abc', { ignore: true })).status).toBe(404);
    expect(await entry(userId, 999_999)).toBeUndefined();
    expect(await unmatched(token)).toHaveLength(2);
  });
});

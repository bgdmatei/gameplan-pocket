import { webcrypto } from 'node:crypto';
import type { Game } from '@gameplan/domain';
import { countPendingOps, listLibraryGrid, listNowPlaying, upsertGames } from '@gameplan/storage';
import { createMigratedNodeAdapter } from '@gameplan/storage/node';
import { IMPORT_NODE_ID, entryId } from '@gameplan/sync';
import type { SyncEnv } from '@gameplan/sync';
import { describe, expect, it } from 'vitest';
import { editEntry } from '../entry/edit-entry';
import { addGame } from './add-game';
import { setStatusFromShelf } from './now-playing';

const envOn = (day: string): SyncEnv => ({
  now: () => Date.parse(`${day}T18:00:00Z`),
  randomBytes: (length) => webcrypto.getRandomValues(new Uint8Array(length)),
});
const env = envOn('2026-10-02');

const game = (id: number): Game => ({
  id,
  name: `Game ${String(id)}`,
  slug: `game-${String(id)}`,
  summary: null,
  firstReleaseDate: null,
  coverImageId: null,
  genreIds: [],
  platformIds: [],
  developer: null,
});

describe('Now Playing', () => {
  // Every game being played lives on the shelf, most recently moved to Playing first;
  // taking one off the shelf by status moves it to that status's grid, as one op.
  it('holds every Playing game, newest move to Playing first, and hands one to a grid', async () => {
    const adapter = await createMigratedNodeAdapter();
    await upsertGames(adapter, {
      games: [1, 2, 3, 4].map(game),
      fetchedAt: '2026-10-02T18:00:00Z',
    });
    const added = [
      [1, 'playing', '2026-09-01'],
      [4, 'playing', '2026-09-10'],
      [2, 'playing', '2026-09-20'],
      [3, 'backlog', '2026-09-25'],
    ] as const;
    for (const [gameId, status, today] of added) {
      await addGame(adapter, envOn(today), { gameId, status, today });
    }

    const shelf = async () =>
      (await listNowPlaying(adapter, IMPORT_NODE_ID)).map((row) => row.gameId);
    const paused = async () =>
      (await listLibraryGrid(adapter, { status: 'paused', limit: 50 })).rows.map(
        (row) => row.gameId,
      );
    expect(await shelf()).toEqual([2, 4, 1]);
    expect(await paused()).toEqual([]);

    const opsBefore = await countPendingOps(adapter);
    await setStatusFromShelf(adapter, env, {
      entryId: entryId(2),
      status: 'paused',
      today: '2026-10-02',
    });
    expect(await countPendingOps(adapter)).toBe(opsBefore + 1);
    expect(await shelf()).toEqual([4, 1]);
    expect(await paused()).toEqual([2]);

    await editEntry(adapter, envOn('2026-10-05'), {
      entryId: entryId(2),
      patch: { status: 'playing' },
      today: '2026-10-05',
      gamePlatformIds: [],
    });
    const resumed = await listNowPlaying(adapter, IMPORT_NODE_ID);
    expect(resumed.map((row) => [row.gameId, row.playingSince.slice(0, 10)])).toEqual([
      [2, '2026-10-05'],
      [4, '2026-09-10'],
      [1, '2026-09-01'],
    ]);
  });
});

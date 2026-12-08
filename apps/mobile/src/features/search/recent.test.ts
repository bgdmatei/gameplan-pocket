import { webcrypto } from 'node:crypto';
import type { Game } from '@gameplan/domain';
import { upsertGames } from '@gameplan/storage';
import { createMigratedNodeAdapter } from '@gameplan/storage/node';
import type { SyncEnv } from '@gameplan/sync';
import { IMPORT_CREATE_CLOCK, entryId } from '@gameplan/sync';
import { describe, expect, it } from 'vitest';
import { addGame } from '../library/add-game';
import { listRecentGames } from './recent';

const env: SyncEnv = {
  now: () => Date.UTC(2026, 11, 8, 18),
  randomBytes: (length) => webcrypto.getRandomValues(new Uint8Array(length)),
};

const game = (id: number, name: string): Game => ({
  id,
  name,
  slug: `game-${String(id)}`,
  summary: null,
  firstReleaseDate: null,
  coverImageId: null,
  genreIds: [],
  platformIds: [],
  developer: null,
});

describe('Search before typing', () => {
  it('lists games added on a device, not Steam imports nobody has sorted', async () => {
    const adapter = await createMigratedNodeAdapter();
    await upsertGames(adapter, {
      games: [game(1, 'Added by hand'), game(2, 'Imported, unsorted')],
      fetchedAt: '2026-12-08T18:00:00Z',
    });
    for (const gameId of [1, 2]) {
      await addGame(adapter, env, { gameId, status: 'backlog', today: '2026-12-08' });
    }
    await adapter.execute(
      `UPDATE library_entries SET owned_on_steam = 1, field_hlc = json_set(field_hlc, '$.status', ?)
       WHERE id = ?`,
      [IMPORT_CREATE_CLOCK, entryId(2)],
    );

    expect((await listRecentGames(adapter)).map((row) => row.name)).toEqual(['Added by hand']);
  });
});

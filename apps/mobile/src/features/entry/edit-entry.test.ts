import { webcrypto } from 'node:crypto';
import { DomainValidationError } from '@gameplan/domain';
import type { Game } from '@gameplan/domain';
import {
  countPendingOps,
  getLibraryEntryByGame,
  isUnsortedImport,
  upsertGames,
} from '@gameplan/storage';
import { createMigratedNodeAdapter } from '@gameplan/storage/node';
import type { SyncEnv } from '@gameplan/sync';
import { IMPORT_CREATE_CLOCK, IMPORT_NODE_ID, entryId } from '@gameplan/sync';
import { describe, expect, it } from 'vitest';
import { addGame } from '../library/add-game';
import { editEntry } from './edit-entry';

const TODAY = '2026-09-29';
const env: SyncEnv = {
  now: () => Date.UTC(2026, 8, 29, 18),
  randomBytes: (length) => webcrypto.getRandomValues(new Uint8Array(length)),
};

const HADES: Game = {
  id: 113112,
  name: 'Hades',
  slug: 'hades',
  summary: null,
  firstReleaseDate: '2020-09-17',
  coverImageId: null,
  genreIds: [],
  platformIds: [],
  developer: null,
};

describe('editing an entry', () => {
  // Attack: the screen offers only allowed transitions, but a crafted patch
  // must still be refused by the save itself, with nothing written.
  it('refuses a transition the table forbids, writes nothing, and says why', async () => {
    const adapter = await createMigratedNodeAdapter();
    await upsertGames(adapter, { games: [HADES], fetchedAt: '2026-09-29T18:00:00Z' });
    await addGame(adapter, env, { gameId: HADES.id, status: 'wishlist', today: TODAY });
    const before = await getLibraryEntryByGame(adapter, HADES.id);

    const edit = editEntry(adapter, env, {
      entryId: entryId(HADES.id),
      patch: { status: 'completed' },
      today: TODAY,
      gamePlatformIds: [],
    });

    await expect(edit).rejects.toThrow(DomainValidationError);
    await edit.catch((error: unknown) => {
      expect(error instanceof DomainValidationError && error.messages).toEqual([
        'Cannot change status from wishlist to completed.',
      ]);
    });
    expect(await getLibraryEntryByGame(adapter, HADES.id)).toEqual(before);
    expect(await countPendingOps(adapter)).toBe(1);
  });

  const imported = async () => {
    const adapter = await createMigratedNodeAdapter();
    await upsertGames(adapter, { games: [HADES], fetchedAt: '2026-09-29T18:00:00Z' });
    await addGame(adapter, env, { gameId: HADES.id, status: 'backlog', today: TODAY });
    await adapter.execute(
      `UPDATE library_entries SET owned_on_steam = 1, field_hlc = json_set(field_hlc, '$.status', ?)`,
      [IMPORT_CREATE_CLOCK],
    );
    const pick = (status: 'backlog' | 'paused' | 'completed', claimStatus: boolean) =>
      editEntry(adapter, env, {
        entryId: entryId(HADES.id),
        patch: { status },
        today: TODAY,
        gamePlatformIds: [],
        claimStatus,
      });
    const unsorted = () => isUnsortedImport(adapter, entryId(HADES.id), IMPORT_NODE_ID);
    return { pick, unsorted };
  };

  it('sorts an imported Steam game when its current status is picked again', async () => {
    const { pick, unsorted } = await imported();
    expect(await pick('backlog', false)).toBe(false);
    expect(await unsorted()).toBe(true);
    expect(await pick('backlog', true)).toBe(true);
    expect(await unsorted()).toBe(false);
  });

  it('places an imported Steam game in a status its imported one could not move to', async () => {
    const { pick, unsorted } = await imported();
    await expect(pick('paused', false)).rejects.toThrow(DomainValidationError);
    expect(await pick('paused', true)).toBe(true);
    expect(await unsorted()).toBe(false);
  });

  it('holds a sorted game to the transition table, even if the screen still claims it', async () => {
    const { pick } = await imported();
    expect(await pick('completed', true)).toBe(true);
    await expect(pick('paused', true)).rejects.toThrow(DomainValidationError);
  });
});

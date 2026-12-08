import { applyEntryChange } from '@gameplan/domain';
import type { EntryPatch } from '@gameplan/domain';
import { isUnsortedImport } from '@gameplan/storage';
import type { StorageAdapter } from '@gameplan/storage';
import { IMPORT_NODE_ID, commitLocalEdit } from '@gameplan/sync';
import type { SyncEnv } from '@gameplan/sync';

export type EntryEdit = {
  entryId: string;
  patch: EntryPatch;
  today: string;
  /** The game's platforms, so a platform it doesn't run on is refused. */
  gamePlatformIds: readonly number[];
  claimStatus?: boolean;
};

/**
 * Every editor control saves through here: one field, one domain check, one
 * op. The domain rule runs against the row as stored, inside the transaction,
 * so a patch the screen should never have offered is still refused.
 *
 * Returns `false` when nothing changed, so re-saving a value adds no op.
 *
 * @throws {DomainValidationError} with every reason, and writes nothing.
 */
export const editEntry = async (
  adapter: StorageAdapter,
  env: SyncEnv,
  { entryId, patch, today, gamePlatformIds, claimStatus = false }: EntryEdit,
): Promise<boolean> => {
  const placing = claimStatus && (await isUnsortedImport(adapter, entryId, IMPORT_NODE_ID));
  const op = await commitLocalEdit(adapter, env, {
    entity: 'library_entry',
    id: entryId,
    update: (current) => {
      const change = applyEntryChange(current, patch, {
        today,
        gamePlatformIds,
        placing,
      });
      if (!placing || change.changed.status !== undefined) return change;
      return { ...change, changed: { ...change.changed, status: change.next.status } };
    },
  });
  return op !== null;
};

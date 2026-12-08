import { getGamesByIds, listLibraryGrid } from '@gameplan/storage';
import type { LibraryGridRow, StorageAdapter } from '@gameplan/storage';
import { IMPORT_NODE_ID } from '@gameplan/sync';

export type RecentGame = LibraryGridRow & { platformIds: readonly number[] };

export const listRecentGames = async (db: StorageAdapter): Promise<RecentGame[]> => {
  const page = await listLibraryGrid(db, {
    sort: 'recent',
    limit: 20,
    hideUnsortedFrom: IMPORT_NODE_ID,
  });
  const games = await getGamesByIds(db, [...new Set(page.rows.map((row) => row.gameId))]);
  const platformIds = new Map(games.map((game) => [game.id, game.platformIds]));
  return page.rows.map((row) => ({ ...row, platformIds: platformIds.get(row.gameId) ?? [] }));
};

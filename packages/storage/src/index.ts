export type {
  NotifyScheduler,
  SqlParams,
  SqlValue,
  StorageAdapter,
  Transaction,
  Unsubscribe,
} from './adapter';
export { tablesWritten } from './sql-tables';

export {
  LIBRARY_ENTRY_TABLES,
  getLibraryEntry,
  getLibraryEntryByGame,
  SHELF_SIZE,
  listGenresInLibrary,
  hasSteamGames,
  isUnsortedImport,
  listLibraryGrid,
  listNowPlaying,
} from './repositories/library-entries';
export type {
  LibraryGridRow,
  LibraryPage,
  LibrarySort,
  ShelfGame,
  SortDirection,
  ListLibraryOptions,
} from './repositories/library-entries';
export {
  STATS_TABLES,
  TOP_GENRES,
  getBacklogStats,
  getGenreStats,
  getMostPlayed,
  getRatingStats,
  getStatsSummary,
  getSteamCounts,
  listFinishedPerYear,
  listPlatformCounts,
} from './repositories/stats';
export type {
  BacklogStats,
  FinishedInYear,
  GenreHours,
  GenreStats,
  MostPlayed,
  PlatformCount,
  RatingStats,
  StatsGame,
  StatsSummary,
  SteamCounts,
} from './repositories/stats';
export { writeRows } from './repositories/write';
export type { AtomicWrite, PendingOp, Row, RowWrite } from './repositories/write';

export { ENTRY_TAG_TABLES, listEntryTags, listTagsInUse } from './repositories/entry-tags';
export {
  NOTE_ITEM_TABLES,
  countOpenNotes,
  getNoteItem,
  listNoteItems,
} from './repositories/note-items';
export type { ListNoteOptions } from './repositories/note-items';
export {
  NOTE_CONFLICT_TABLES,
  listConflictedNoteIds,
  listGamesWithOpenConflicts,
  listOpenConflicts,
} from './repositories/note-conflicts';
export { LIST_TABLES, getList, listGamesOf, listItemsOf, listLists } from './repositories/lists';

export {
  CATALOG_TABLES,
  getGame,
  getGamesByIds,
  getReference,
  listUncachedGameIds,
  pruneCatalog,
  searchGames,
  upsertGames,
} from './repositories/games';
export type { PruneOptions, SearchOptions, UpsertGamesInput } from './repositories/games';

export {
  PENDING_OP_TABLES,
  appendPendingOp,
  countPendingOps,
  deletePendingOps,
  latestPendingSeq,
  listPendingOps,
} from './repositories/pending-ops';
export type { ListPendingOptions } from './repositories/pending-ops';
export { REJECTED_OP_TABLES, listRejectedOps, rejectPendingOps } from './repositories/rejected-ops';
export type { RejectedOp, Rejection } from './repositories/rejected-ops';
export {
  SYNC_STATE_TABLES,
  THEME_PREFERENCES,
  getSyncState,
  updateSyncState,
} from './repositories/sync-state';
export type { SyncState, SyncStatePatch, ThemePreference } from './repositories/sync-state';
export { SYNCED_ROWS, clearSyncedRows, readSyncedRow } from './repositories/synced-rows';
export type { RowMeta, StoredRow, SyncedRowCodec } from './repositories/synced-rows';

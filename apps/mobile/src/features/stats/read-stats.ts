import type { Platform } from '@gameplan/domain';
import {
  STATS_TABLES,
  getBacklogStats,
  getGenreStats,
  getMostPlayed,
  getRatingStats,
  getReference,
  getStatsSummary,
  getSteamCounts,
  listFinishedPerYear,
  listPlatformCounts,
} from '@gameplan/storage';
import type {
  BacklogStats,
  FinishedInYear,
  GenreStats,
  MostPlayed,
  PlatformCount,
  RatingStats,
  StatsSummary,
  SteamCounts,
  StorageAdapter,
} from '@gameplan/storage';

export type LibraryStats = {
  summary: StatsSummary;
  mostPlayed: MostPlayed | null;
  genres: GenreStats;
  finished: FinishedInYear[];
  backlog: BacklogStats;
  platforms: PlatformCount[];
  knownPlatforms: Platform[];
  rating: RatingStats;
  steam: SteamCounts;
};

export const LIBRARY_STATS_TABLES = [...STATS_TABLES, 'platforms'] as const;

export const readStats = async (
  adapter: StorageAdapter,
  importNodeId: string,
): Promise<LibraryStats> => ({
  summary: await getStatsSummary(adapter, importNodeId),
  mostPlayed: await getMostPlayed(adapter),
  genres: await getGenreStats(adapter),
  finished: await listFinishedPerYear(adapter, importNodeId),
  backlog: await getBacklogStats(adapter, importNodeId),
  platforms: await listPlatformCounts(adapter),
  knownPlatforms: (await getReference(adapter)).platforms,
  rating: await getRatingStats(adapter),
  steam: await getSteamCounts(adapter),
});

import { PC_PLATFORM_ID, PLAYTIME_MAX_MINUTES, ratingToStars } from '@gameplan/domain';
import type { Game, Genre, LibraryEntry } from '@gameplan/domain';
import type { StorageAdapter } from '../adapter';
import { LIBRARY_ENTRY_TABLES, statusSince, unsortedImport } from './library-entries';

export const STATS_TABLES = [...LIBRARY_ENTRY_TABLES, 'genres'] as const;

export const TOP_GENRES = 6;

export type StatsSummary = {
  games: number;
  minutes: number;
  completionRate: number | null;
};

export type MostPlayed = StatsGame & { minutes: number };

export type GenreHours = Pick<Genre, 'id' | 'name'> & { minutes: number };

export type GenreStats = {
  top: GenreHours[];
  otherMinutes: number | null;
  favourite: Pick<Genre, 'id' | 'name'> | null;
};

export type FinishedInYear = { year: number; games: number };

export type BacklogStats = {
  games: number;
  oldest: (StatsGame & { waitingSince: string }) | null;
};

export type PlatformCount = { platformId: LibraryEntry['platformId']; games: number };

export type RatingStats = { averageStars: number | null; rated: number };

export type SteamCounts = { onSteam: number; addedByYou: number };

export type StatsGame = { entryId: LibraryEntry['id'] } & Pick<LibraryEntry, 'gameId'> &
  Pick<Game, 'name'>;

const minutesOf = (alias: string): string =>
  `(CASE WHEN typeof(${alias}.playtime_minutes) IN ('integer', 'real') AND ${alias}.playtime_minutes > 0
     THEN CAST(MIN(${alias}.playtime_minutes, ${String(PLAYTIME_MAX_MINUTES)}) AS INTEGER) ELSE 0 END)`;

const COUNTED = `
  FROM library_entries e
  JOIN games g ON g.id = e.game_id
  WHERE e.deleted = 0
`;

export const getStatsSummary = async (
  adapter: StorageAdapter,
  importNodeId: string,
): Promise<StatsSummary> => {
  const rows = await adapter.execute<{
    games: number;
    minutes: number | null;
    started: number | null;
    completed: number | null;
  }>(
    `SELECT COUNT(*) AS games,
            SUM(minutes) AS minutes,
            SUM(sorted AND (started_on IS NOT NULL OR status = 'completed')) AS started,
            SUM(sorted AND status = 'completed') AS completed
     FROM (
       SELECT ${minutesOf('e')} AS minutes, e.started_on, e.status,
              NOT ${unsortedImport('e')} AS sorted
       ${COUNTED}
     )`,
    [importNodeId],
  );
  const row = rows[0];
  const started = row?.started ?? 0;
  return {
    games: row?.games ?? 0,
    minutes: row?.minutes ?? 0,
    completionRate: started === 0 ? null : (row?.completed ?? 0) / started,
  };
};

export const getMostPlayed = async (adapter: StorageAdapter): Promise<MostPlayed | null> => {
  const rows = await adapter.execute<{
    id: string;
    game_id: number;
    name: string;
    minutes: number;
  }>(
    `SELECT e.id, e.game_id, g.name, ${minutesOf('e')} AS minutes
     ${COUNTED}
       AND ${minutesOf('e')} > 0
     ORDER BY minutes DESC, g.name, e.id
     LIMIT 1`,
  );
  const row = rows[0];
  return row === undefined
    ? null
    : { entryId: row.id, gameId: row.game_id, name: row.name, minutes: row.minutes };
};

export const getGenreStats = async (adapter: StorageAdapter): Promise<GenreStats> => {
  const rows = await adapter.execute<{ id: number; name: string; minutes: number }>(
    `SELECT ge.id, ge.name, SUM(${minutesOf('e')}) AS minutes, COUNT(*) AS games
     FROM library_entries e
     JOIN games g ON g.id = e.game_id
     JOIN game_genres gg ON gg.game_id = e.game_id
     JOIN genres ge ON ge.id = gg.genre_id
     WHERE e.deleted = 0
     GROUP BY ge.id, ge.name
     ORDER BY minutes DESC, games DESC, ge.name, ge.id`,
  );
  const rest = rows.slice(TOP_GENRES);
  const first = rows[0];
  return {
    top: rows.slice(0, TOP_GENRES).map(({ id, name, minutes }) => ({ id, name, minutes })),
    otherMinutes: rest.length === 0 ? null : rest.reduce((sum, row) => sum + row.minutes, 0),
    favourite: first === undefined ? null : { id: first.id, name: first.name },
  };
};

export const listFinishedPerYear = async (
  adapter: StorageAdapter,
  importNodeId: string,
): Promise<FinishedInYear[]> =>
  adapter.execute<FinishedInYear>(
    `SELECT CAST(substr(e.finished_on, 1, 4) AS INTEGER) AS year, COUNT(*) AS games
     ${COUNTED}
       AND e.status = 'completed'
       AND e.finished_on GLOB '[0-9][0-9][0-9][0-9]-*'
       AND NOT ${unsortedImport('e')}
     GROUP BY year
     ORDER BY year DESC`,
    [importNodeId],
  );

export const getBacklogStats = async (
  adapter: StorageAdapter,
  importNodeId: string,
): Promise<BacklogStats> => {
  const rows = await adapter.execute<{
    id: string;
    game_id: number;
    name: string;
    waiting_since: string;
    games: number;
  }>(
    `SELECT e.id, e.game_id, g.name,
       ${statusSince('e')} AS waiting_since,
       COUNT(*) OVER () AS games
     ${COUNTED}
       AND e.status = 'backlog'
       AND NOT ${unsortedImport('e')}
     ORDER BY waiting_since, g.name, e.id
     LIMIT 1`,
    [importNodeId],
  );
  const row = rows[0];
  return row === undefined
    ? { games: 0, oldest: null }
    : {
        games: row.games,
        oldest: {
          entryId: row.id,
          gameId: row.game_id,
          name: row.name,
          waitingSince: row.waiting_since,
        },
      };
};

export const listPlatformCounts = async (adapter: StorageAdapter): Promise<PlatformCount[]> =>
  (
    await adapter.execute<{ platform: number | null; games: number }>(
      `SELECT COALESCE(e.platform_id, CASE WHEN e.owned_on_steam = 1 THEN ? END) AS platform,
              COUNT(*) AS games
       ${COUNTED}
       GROUP BY 1
       ORDER BY games DESC, platform IS NULL, platform`,
      [PC_PLATFORM_ID],
    )
  ).map((row) => ({ platformId: row.platform, games: row.games }));

export const getRatingStats = async (adapter: StorageAdapter): Promise<RatingStats> => {
  const rows = await adapter.execute<{ average: number | null; rated: number }>(
    `SELECT AVG(MIN(MAX(e.rating, 0), 100)) AS average, COUNT(*) AS rated
     ${COUNTED}
       AND typeof(e.rating) IN ('integer', 'real')`,
  );
  const average = rows[0]?.average ?? null;
  return {
    averageStars: average === null ? null : Math.round(ratingToStars(average) * 10) / 10,
    rated: rows[0]?.rated ?? 0,
  };
};

export const getSteamCounts = async (adapter: StorageAdapter): Promise<SteamCounts> => {
  const rows = await adapter.execute<{ on_steam: number | null; games: number }>(
    `SELECT SUM(e.owned_on_steam = 1) AS on_steam, COUNT(*) AS games
     ${COUNTED}`,
  );
  const onSteam = rows[0]?.on_steam ?? 0;
  return { onSteam, addedByYou: (rows[0]?.games ?? 0) - onSteam };
};

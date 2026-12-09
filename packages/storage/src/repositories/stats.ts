import { PLAYTIME_MAX_MINUTES } from '@gameplan/domain';
import type { Game, Genre, LibraryEntry } from '@gameplan/domain';
import type { StorageAdapter } from '../adapter';
import { LIBRARY_ENTRY_TABLES, unsortedImport } from './library-entries';

export const STATS_TABLES = [...LIBRARY_ENTRY_TABLES, 'genres'] as const;

export const TOP_GENRES = 6;

export type StatsSummary = {
  games: number;
  minutes: number;
  completionRate: number | null;
};

export type MostPlayed = { entryId: LibraryEntry['id'] } & Pick<LibraryEntry, 'gameId'> &
  Pick<Game, 'name'> & { minutes: number };

export type GenreHours = Pick<Genre, 'id' | 'name'> & { minutes: number };

export type GenreStats = {
  top: GenreHours[];
  otherMinutes: number | null;
  favourite: Pick<Genre, 'id' | 'name'> | null;
};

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

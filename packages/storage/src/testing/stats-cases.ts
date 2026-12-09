import { migrate } from '@gameplan/db-schema';
import { PLAYTIME_MAX_MINUTES, createEntry } from '@gameplan/domain';
import type { EntryStatus, LibraryEntry } from '@gameplan/domain';
import type { StorageAdapter } from '../adapter';
import {
  getBacklogStats,
  getGenreStats,
  getMostPlayed,
  getRatingStats,
  getStatsSummary,
  getSteamCounts,
  listFinishedPerYear,
  listPlatformCounts,
} from '../repositories/stats';
import { SYNCED_ROWS } from '../repositories/synced-rows';
import { writeRows } from '../repositories/write';
import { assertEqual } from './assert';
import type { AdapterCase } from './cases';

const IMPORT_NODE = '0000000000000001';
const DEVICE_NODE = 'a1b2c3d4e5f60718';
const CREATED_AT = '2026-12-01T10:00:00.000Z';

type Fixture = {
  gameId: number;
  status?: EntryStatus;
  minutes?: number;
  genres?: string[];
  cached?: boolean;
  deleted?: boolean;
  importedUnsorted?: boolean;
  statusClock?: string | null;
  entry?: Partial<LibraryEntry>;
};

const addGames = async (adapter: StorageAdapter, fixtures: readonly Fixture[]): Promise<void> => {
  const genreIds = new Map<string, number>();
  for (const { gameId, genres = [], cached = true } of fixtures) {
    if (!cached) continue;
    await adapter.execute('INSERT INTO games (id, name, slug, fetched_at) VALUES (?, ?, ?, ?)', [
      gameId,
      `Game ${String(gameId)}`,
      `game-${String(gameId)}`,
      CREATED_AT,
    ]);
    for (const genre of genres) {
      let genreId = genreIds.get(genre);
      if (genreId === undefined) {
        genreId = genreIds.size + 1;
        genreIds.set(genre, genreId);
        await adapter.execute('INSERT INTO genres (id, name, slug) VALUES (?, ?, ?)', [
          genreId,
          genre,
          genre.toLowerCase(),
        ]);
      }
      await adapter.execute('INSERT INTO game_genres (game_id, genre_id) VALUES (?, ?)', [
        gameId,
        genreId,
      ]);
    }
  }
};

const putEntries = async (
  adapter: StorageAdapter,
  fixtures: readonly Fixture[],
  now = CREATED_AT,
): Promise<void> => {
  const codec = SYNCED_ROWS.library_entries;
  await adapter.transaction((tx) =>
    writeRows(tx, {
      rows: fixtures.map(
        ({
          gameId,
          status = 'backlog',
          minutes = 0,
          deleted = false,
          importedUnsorted,
          statusClock = '001764583200000',
          entry,
        }) => ({
          table: codec.table,
          row: codec.toRow(
            {
              ...createEntry(
                { id: `entry-${String(gameId)}`, gameId, status, createdAt: CREATED_AT },
                { today: '2026-12-01' },
              ),
              playtimeMinutes: minutes,
              ...(importedUnsorted !== undefined && { ownedOnSteam: true }),
              ...entry,
            },
            {
              fieldHlc: JSON.stringify(
                importedUnsorted === true
                  ? { status: `000000000000000:00000:${IMPORT_NODE}` }
                  : statusClock === null
                    ? {}
                    : { status: `${statusClock}:00000:${DEVICE_NODE}` },
              ),
              deleted,
              now,
            },
          ),
        }),
      ),
    }),
  );
};

const seedLibrary = async (adapter: StorageAdapter, fixtures: readonly Fixture[]) => {
  await migrate(adapter);
  await addGames(adapter, fixtures);
  await putEntries(adapter, fixtures);
};

const allStats = async (adapter: StorageAdapter) => ({
  summary: await getStatsSummary(adapter, IMPORT_NODE),
  mostPlayed: await getMostPlayed(adapter),
  genres: await getGenreStats(adapter),
  finished: await listFinishedPerYear(adapter, IMPORT_NODE),
  backlog: await getBacklogStats(adapter, IMPORT_NODE),
  platforms: await listPlatformCounts(adapter),
  rating: await getRatingStats(adapter),
  steam: await getSteamCounts(adapter),
});

export const statsCases: readonly AdapterCase[] = [
  {
    name: 'counts archived games in stats, and leaves out deleted and uncached ones',
    run: async (adapter) => {
      await seedLibrary(adapter, [
        { gameId: 1, minutes: 60 },
        { gameId: 2, minutes: 120, entry: { archived: true } },
        { gameId: 3, minutes: 600, deleted: true },
        { gameId: 4, minutes: 900, cached: false },
      ]);

      const { games, minutes } = await getStatsSummary(adapter, IMPORT_NODE);
      assertEqual([games, minutes], [2, 180], 'games and minutes');
      assertEqual(
        await getMostPlayed(adapter),
        { entryId: 'entry-2', gameId: 2, name: 'Game 2', minutes: 120 },
        'most played',
      );
    },
  },
  {
    name: 'counts an unsorted Steam import in hours, but not in the completion rate',
    run: async (adapter) => {
      await seedLibrary(adapter, [
        { gameId: 1, status: 'completed' },
        { gameId: 2, status: 'playing' },
        { gameId: 3, status: 'completed', minutes: 300, importedUnsorted: true },
        { gameId: 4, status: 'completed', minutes: 30, importedUnsorted: false },
      ]);

      assertEqual(
        await getStatsSummary(adapter, IMPORT_NODE),
        { games: 4, minutes: 330, completionRate: 2 / 3 },
        'summary',
      );
    },
  },
  {
    name: 'rates completion over every game ever started, a completed one counting as started',
    run: async (adapter) => {
      await seedLibrary(adapter, [
        { gameId: 1, status: 'completed' },
        { gameId: 2, status: 'playing' },
        { gameId: 3, status: 'backlog', entry: { startedOn: '2026-11-01' } },
        { gameId: 4, status: 'dropped', entry: { startedOn: '2026-10-01' } },
        { gameId: 5, status: 'backlog' },
        { gameId: 6, status: 'wishlist' },
        { gameId: 7, status: 'completed', entry: { startedOn: null } },
      ]);

      assertEqual(
        (await getStatsSummary(adapter, IMPORT_NODE)).completionRate,
        2 / 5,
        'completion rate',
      );
    },
  },
  {
    name: "counts a game's full hours in each of its genres, top six then Other",
    run: async (adapter) => {
      await seedLibrary(adapter, [
        { gameId: 1, minutes: 600, genres: ['RPG', 'Action'] },
        { gameId: 2, minutes: 60, genres: ['Action'] },
        {
          gameId: 3,
          minutes: 10,
          genres: ['Arcade', 'Indie', 'Puzzle', 'Racing', 'Shooter', 'Sport'],
        },
      ]);

      assertEqual(
        await getGenreStats(adapter),
        {
          top: [
            { id: 2, name: 'Action', minutes: 660 },
            { id: 1, name: 'RPG', minutes: 600 },
            { id: 3, name: 'Arcade', minutes: 10 },
            { id: 4, name: 'Indie', minutes: 10 },
            { id: 5, name: 'Puzzle', minutes: 10 },
            { id: 6, name: 'Racing', minutes: 10 },
          ],
          otherMinutes: 20,
          favourite: { id: 2, name: 'Action' },
        },
        'genres',
      );
    },
  },
  {
    name: 'picks the favourite genre by number of games when nothing has playtime',
    run: async (adapter) => {
      await seedLibrary(adapter, [
        { gameId: 1, genres: ['Action'] },
        { gameId: 2, genres: ['Puzzle'] },
        { gameId: 3, genres: ['Puzzle'] },
      ]);

      assertEqual(
        (await getGenreStats(adapter)).favourite,
        { id: 2, name: 'Puzzle' },
        'favourite genre',
      );
      assertEqual(await getMostPlayed(adapter), null, 'most played');
    },
  },
  {
    name: 'clamps crafted playtime from sync, so totals stay finite and never negative',
    run: async (adapter) => {
      await seedLibrary(adapter, [
        { gameId: 1, minutes: 30, genres: ['RPG'] },
        { gameId: 2, genres: ['RPG'] },
        { gameId: 3, genres: ['RPG'] },
        { gameId: 4, genres: ['RPG'] },
        { gameId: 5, genres: ['RPG'] },
      ]);
      const craft = async (gameId: number, value: number | string) =>
        adapter.execute('UPDATE library_entries SET playtime_minutes = ? WHERE id = ?', [
          value,
          `entry-${String(gameId)}`,
        ]);
      await craft(2, -500);
      await craft(3, 2 ** 62);
      await craft(4, 2 ** 62);
      await craft(5, 'lots');

      const total = 2 * PLAYTIME_MAX_MINUTES + 30;
      assertEqual(
        [
          (await getStatsSummary(adapter, IMPORT_NODE)).minutes,
          (await getMostPlayed(adapter))?.minutes,
          (await getGenreStats(adapter)).top,
        ],
        [total, PLAYTIME_MAX_MINUTES, [{ id: 1, name: 'RPG', minutes: total }]],
        'clamped minutes',
      );
    },
  },
  {
    name: 'dates the oldest backlog game from its move to Backlog, leaving unsorted imports out',
    run: async (adapter) => {
      await seedLibrary(adapter, [
        { gameId: 1, status: 'backlog', statusClock: '001764583200000' },
        { gameId: 2, status: 'backlog', statusClock: '001748772000000' },
        { gameId: 3, status: 'backlog', statusClock: null },
        { gameId: 4, status: 'backlog', importedUnsorted: true },
        { gameId: 5, status: 'playing', statusClock: '001700000000000' },
        { gameId: 6, status: 'backlog', statusClock: '12' },
        { gameId: 7, status: 'backlog', statusClock: '000000000000000' },
      ]);

      assertEqual(
        await getBacklogStats(adapter, IMPORT_NODE),
        {
          games: 5,
          oldest: {
            entryId: 'entry-2',
            gameId: 2,
            name: 'Game 2',
            waitingSince: '2025-06-01T10:00:00.000Z',
          },
        },
        'backlog',
      );
    },
  },
  {
    name: 'counts finished games by year, leaving unsorted imports out',
    run: async (adapter) => {
      await seedLibrary(adapter, [
        { gameId: 1, status: 'completed', entry: { finishedOn: '2025-05-01' } },
        { gameId: 2, status: 'completed', entry: { finishedOn: '2025-11-01' } },
        { gameId: 3, status: 'completed', entry: { finishedOn: '2024-03-01' } },
        {
          gameId: 4,
          status: 'completed',
          importedUnsorted: true,
          entry: { finishedOn: '2023-01-01' },
        },
        { gameId: 5, status: 'dropped', entry: { finishedOn: '2022-01-01' } },
      ]);

      assertEqual(
        await listFinishedPerYear(adapter, IMPORT_NODE),
        [
          { year: 2025, games: 2 },
          { year: 2024, games: 1 },
        ],
        'finished per year',
      );
    },
  },
  {
    name: 'averages the rating over rated games only, clamping a crafted one',
    run: async (adapter) => {
      await seedLibrary(adapter, [
        { gameId: 1, entry: { rating: 80 } },
        { gameId: 2, entry: { rating: 70 } },
        { gameId: 3 },
        { gameId: 4 },
        { gameId: 5 },
      ]);
      const craft = async (gameId: number, value: number | string) =>
        adapter.execute('UPDATE library_entries SET rating = ? WHERE id = ?', [
          value,
          `entry-${String(gameId)}`,
        ]);
      await craft(4, 250);
      await craft(5, 'great');

      assertEqual(await getRatingStats(adapter), { averageStars: 4.2, rated: 3 }, 'rating');
    },
  },
  {
    name: 'counts games per platform, and on Steam against added by you',
    run: async (adapter) => {
      await seedLibrary(adapter, [
        { gameId: 1, entry: { platformId: 167 } },
        { gameId: 2, importedUnsorted: false, entry: { platformId: 48 } },
        { gameId: 3, importedUnsorted: false, entry: { platformId: 48, archived: true } },
        { gameId: 4, importedUnsorted: true },
        { gameId: 5 },
        { gameId: 6, deleted: true, entry: { platformId: 6 } },
        { gameId: 7, importedUnsorted: true },
        { gameId: 8 },
      ]);

      assertEqual(
        await listPlatformCounts(adapter),
        [
          { platformId: 6, games: 2 },
          { platformId: 48, games: 2 },
          { platformId: null, games: 2 },
          { platformId: 167, games: 1 },
        ],
        'platforms',
      );
      assertEqual(await getSteamCounts(adapter), { onSteam: 4, addedByYou: 3 }, 'Steam');
    },
  },
  {
    name: 'gives the same stats on two devices holding the same rows edited at different times',
    run: async (adapter) => {
      const library: Fixture[] = [
        { gameId: 1, status: 'completed', minutes: 120, genres: ['RPG', 'Action'] },
        { gameId: 2, status: 'playing', minutes: 120, genres: ['Puzzle', 'Indie'] },
        {
          gameId: 3,
          status: 'backlog',
          genres: ['Shooter', 'Sport'],
          entry: { platformId: 6, rating: 80 },
        },
        {
          gameId: 4,
          status: 'backlog',
          genres: ['Arcade', 'Racing'],
          entry: { platformId: 48, rating: 50 },
        },
      ];
      await seedLibrary(adapter, library);
      const first = await allStats(adapter);

      await adapter.execute('DELETE FROM library_entries');
      await putEntries(adapter, [...library].reverse(), '2026-12-09T08:00:00.000Z');
      const second = await allStats(adapter);

      assertEqual(second, first, 'stats on the second device');
    },
  },
];

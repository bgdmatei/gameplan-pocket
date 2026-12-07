import type { Game, Genre, Platform } from '@gameplan/domain';
import type { Logger } from '../logger';
import { IgdbError } from './igdb/client';
import type { IgdbClient } from './igdb/client';
import { IGDB_MAX_LIMIT, STEAM_BATCH } from './igdb/query';
import { QueueFullError } from './igdb/queue';
import type { CatalogRepository } from './repository';

/** Fewer good local matches than this, and IGDB is asked too. */
const ENOUGH_LOCAL_MATCHES = 5;

/** `stale`: IGDB could not be asked, so this is the cache alone. */
export type Stale<T> = T & { stale: boolean };

/** Trimmed, lowercased, inner whitespace collapsed: one cache key per search. */
export const normaliseQuery = (text: string): string =>
  text.trim().replace(/\s+/g, ' ').toLowerCase();

/** A failure kind for the log line; never the error's message. */
const describeFailure = (error: unknown): string => {
  if (error instanceof IgdbError) return error.failure;
  if (error instanceof QueueFullError) return 'queue-full';
  return 'unexpected';
};

const chunks = <T>(items: readonly T[], size: number): T[][] =>
  Array.from({ length: Math.ceil(items.length / size) }, (_, i) =>
    items.slice(i * size, (i + 1) * size),
  );

export type CatalogService = ReturnType<typeof createCatalogService>;

/**
 * The catalog's decisions: answer from the cache when it can, ask IGDB when
 * it must, and when IGDB cannot answer, serve the cache marked `stale`.
 *
 * Only IGDB's failures become `stale`. A database failure is ours, and still
 * surfaces as an error rather than an empty result that hides an outage.
 */
export const createCatalogService = ({
  repository,
  igdb,
  logger,
}: {
  repository: CatalogRepository;
  igdb: IgdbClient;
  logger: Logger;
}) => {
  /** Runs an IGDB call; `null` when IGDB could not answer. */
  const ask = async <T>(what: string, call: () => Promise<T>): Promise<T | null> => {
    try {
      return await call();
    } catch (error) {
      logger.warn(`IGDB ${what} failed (${describeFailure(error)}); serving the cache.`);
      return null;
    }
  };

  const getGames = async (ids: readonly number[]): Promise<Stale<{ games: Game[] }>> => {
    const cached = await repository.getGames(ids);
    const outdated = new Set(await repository.getOutdatedIds(ids));
    const known = new Set(cached.map((game) => game.id));
    // A row fetched before a field was added counts as missing, so it fills in.
    const missing = ids.filter((id) => !known.has(id) || outdated.has(id));
    if (missing.length === 0) return { games: cached, stale: false };

    // One request for every missing game, never one per game.
    const fetched = await ask('lookup', () => igdb.getGames(missing));
    // Outdated rows are still a valid answer; only absent games make it stale.
    if (fetched === null) return { games: cached, stale: ids.some((id) => !known.has(id)) };

    await repository.upsertGames(fetched);
    return { games: await repository.getGames(ids), stale: false };
  };

  return {
    search: async (text: string, limit: number): Promise<Stale<{ games: Game[] }>> => {
      const query = normaliseQuery(text);

      const cachedIds = await repository.getCachedSearch(query);
      if (cachedIds !== null) {
        const cached = await repository.getGames(cachedIds.slice(0, limit));
        if (cached.length >= limit) return { games: cached, stale: false };
        // A stored answer, empty or short, mustn't hide games cached since that match.
        const seen = new Set(cached.map((game) => game.id));
        const local = (await repository.searchByName(query, limit)).filter((g) => !seen.has(g.id));
        return { games: [...cached, ...local].slice(0, limit), stale: false };
      }

      const local = await repository.searchByName(query, limit);
      if (local.length >= ENOUGH_LOCAL_MATCHES) return { games: local, stale: false };

      const words = await ask('search', () => igdb.searchGames(query, limit));
      const remote =
        words !== null && words.length === 0
          ? await ask('search', () => igdb.findGamesByName(query, limit))
          : words;
      if (remote === null) return { games: local, stale: true };

      await repository.upsertGames(remote);
      await repository.saveSearch(
        query,
        remote.map((game) => game.id),
      );
      const seen = new Set(remote.map((game) => game.id));
      return {
        games: [...remote, ...local.filter((game) => !seen.has(game.id))].slice(0, limit),
        stale: false,
      };
    },

    getGames,

    resolveSteamApps: async (appIds: readonly number[]): Promise<Map<number, number>> => {
      const unique = [...new Set(appIds)].filter((id) => Number.isSafeInteger(id) && id > 0);
      const resolved = await repository.getSteamMatches(unique);
      const unknown = unique.filter((appId) => !resolved.has(appId));
      for (const batch of chunks(unknown, STEAM_BATCH)) {
        const candidates = new Map<number, Set<number>>();
        for (const { appId, gameId } of await igdb.findSteamGames(batch)) {
          candidates.set(appId, (candidates.get(appId) ?? new Set()).add(gameId));
        }
        const found = new Map(
          [...candidates].flatMap(([appId, games]) =>
            games.size === 1 ? [[appId, [...games][0] ?? 0] as const] : [],
          ),
        );
        const gameIds = [...new Set(found.values())];
        const outdated = new Set(await repository.getOutdatedIds(gameIds));
        const cached = new Set(
          (await repository.getGames(gameIds))
            .map((game) => game.id)
            .filter((id) => !outdated.has(id)),
        );
        for (const ids of chunks(
          gameIds.filter((id) => !cached.has(id)),
          IGDB_MAX_LIMIT,
        )) {
          const fetched = await igdb.getGamesInBackground(ids);
          await repository.upsertGames(fetched);
          for (const game of fetched) cached.add(game.id);
        }
        const matches = [...found]
          .filter(([, gameId]) => cached.has(gameId))
          .map(([appId, gameId]) => ({ appId, gameId }));
        await repository.saveSteamMatches(matches);
        for (const { appId, gameId } of matches) resolved.set(appId, gameId);
      }
      return resolved;
    },

    getGame: async (id: number): Promise<Stale<{ game: Game | null }>> => {
      const { games, stale } = await getGames([id]);
      return { game: games[0] ?? null, stale };
    },

    getReference: async (): Promise<Stale<{ genres: Genre[]; platforms: Platform[] }>> => {
      const cached = await repository.getReference();
      if (cached.fresh) return { genres: cached.genres, platforms: cached.platforms, stale: false };

      const fetched = await ask('reference', async () => ({
        genres: await igdb.getGenres(),
        platforms: await igdb.getPlatforms(),
      }));
      if (fetched === null)
        return { genres: cached.genres, platforms: cached.platforms, stale: true };

      await repository.upsertReference(fetched);
      const { genres, platforms } = await repository.getReference();
      return { genres, platforms, stale: false };
    },
  };
};

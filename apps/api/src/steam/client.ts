import type { SteamPlaytime } from '@gameplan/sync';
import { z } from 'zod';

const OWNED_GAMES_URL = 'https://api.steampowered.com/IPlayerService/GetOwnedGames/v1/';

const STEAM_ID = /^7656119\d{10}$/;

export type OwnedSteamGame = SteamPlaytime & { appId: number; name: string };

export type OwnedGames =
  { kind: 'ok'; games: OwnedSteamGame[]; unreadable: number } | { kind: 'private_profile' };

export type SteamFailure =
  'rate-limited' | 'unavailable' | 'timeout' | 'key-refused' | 'invalid-steam-id';

export class SteamError extends Error {
  constructor(readonly failure: SteamFailure) {
    super(`Steam request failed: ${failure}.`);
    this.name = 'SteamError';
  }
}

export type SteamClient = { getOwnedGames: (steamId: string) => Promise<OwnedGames> };

const gameSchema = z.object({
  appid: z.number().int().positive().max(Number.MAX_SAFE_INTEGER),
  name: z.string().default(''),
  playtime_forever: z.number().int().nonnegative().default(0),
  playtime_2weeks: z.number().int().nonnegative().default(0),
});

const answerSchema = z.object({
  response: z.object({
    game_count: z.number().int().nonnegative().optional(),
    games: z.array(z.unknown()).optional(),
  }),
});

export const isSteamId = (steamId: string): boolean => STEAM_ID.test(steamId);

const failureOf = (error: unknown): SteamError => {
  if (error instanceof SteamError) return error;
  if (error instanceof DOMException && error.name === 'TimeoutError') {
    return new SteamError('timeout');
  }
  return new SteamError('unavailable');
};

export const parseOwnedGames = (raw: unknown): OwnedGames => {
  const answer = answerSchema.safeParse(raw);
  if (!answer.success) throw new SteamError('unavailable');
  const { game_count: count, games = [] } = answer.data.response;
  if (count === undefined) return { kind: 'private_profile' };
  const read = games.flatMap((record) => {
    const game = gameSchema.safeParse(record);
    if (!game.success) return [];
    return [
      {
        appId: game.data.appid,
        name: game.data.name,
        playtimeMinutes: game.data.playtime_forever,
        playedRecently: game.data.playtime_2weeks > 0,
      },
    ];
  });
  return { kind: 'ok', games: read, unreadable: games.length - read.length };
};

export const createSteamClient = ({
  apiKey,
  timeoutMs = 10_000,
  fetch = globalThis.fetch,
}: {
  apiKey: string;
  timeoutMs?: number;
  fetch?: typeof globalThis.fetch;
}): SteamClient => ({
  getOwnedGames: async (steamId) => {
    if (!isSteamId(steamId)) throw new SteamError('invalid-steam-id');
    const url = new URL(OWNED_GAMES_URL);
    url.search = new URLSearchParams({
      key: apiKey,
      steamid: steamId,
      include_appinfo: '1',
      include_played_free_games: '1',
      format: 'json',
    }).toString();

    let response: Response;
    try {
      response = await fetch(url, { signal: AbortSignal.timeout(timeoutMs) });
    } catch (error) {
      throw failureOf(error);
    }
    if (response.status === 429) throw new SteamError('rate-limited');
    if (response.status === 401 || response.status === 403) throw new SteamError('key-refused');
    if (!response.ok) throw new SteamError('unavailable');
    try {
      return parseOwnedGames(await response.json());
    } catch (error) {
      throw failureOf(error);
    }
  },
});

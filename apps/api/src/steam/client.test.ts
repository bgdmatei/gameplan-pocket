import { describe, expect, it } from 'vitest';
import { SteamError, createSteamClient, parseOwnedGames } from './client';

const STEAM_ID = '76561197960287930';
const KEY = 'steam-key-0123456789abcdef';

const ANSWER = {
  response: {
    game_count: 4,
    games: [
      {
        appid: 292030,
        name: 'The Witcher 3: Wild Hunt',
        playtime_forever: 6120,
        playtime_2weeks: 95,
        img_icon_url: 'abc',
        has_community_visible_stats: true,
      },
      { appid: 367520, name: 'Hollow Knight', playtime_forever: 0 },
      { appid: 570, name: 'Dota 2', playtime_forever: 31 },
      { name: 'No app id', playtime_forever: 3 },
    ],
  },
};

const clientAnswering = (answer: Response | (() => never)) => {
  const urls: URL[] = [];
  const client = createSteamClient({
    apiKey: KEY,
    fetch: async (input) => {
      urls.push(new URL(String(input)));
      return typeof answer === 'function' ? answer() : answer;
    },
  });
  return { client, urls };
};

describe('Steam owned games', () => {
  it('reads an answer, game by game, leaving out what it cannot read', () => {
    expect(parseOwnedGames(ANSWER)).toEqual({
      kind: 'ok',
      games: [
        {
          appId: 292030,
          name: 'The Witcher 3: Wild Hunt',
          playtimeMinutes: 6120,
          playedRecently: true,
        },
        { appId: 367520, name: 'Hollow Knight', playtimeMinutes: 0, playedRecently: false },
        { appId: 570, name: 'Dota 2', playtimeMinutes: 31, playedRecently: false },
      ],
      unreadable: 1,
    });
  });

  it.each([
    { label: 'a private profile', answer: { response: {} }, owned: { kind: 'private_profile' } },
    {
      label: 'a public, empty library',
      answer: { response: { game_count: 0 } },
      owned: { kind: 'ok', games: [], unreadable: 0 },
    },
  ])('tells $label apart', ({ answer, owned }) => {
    expect(parseOwnedGames(answer)).toEqual(owned);
  });

  it('asks Steam alone, with the free games and their names', async () => {
    const { client, urls } = clientAnswering(Response.json(ANSWER));

    await client.getOwnedGames(STEAM_ID);

    expect(urls).toHaveLength(1);
    expect(urls[0]?.origin).toBe('https://api.steampowered.com');
    expect(Object.fromEntries(urls[0]?.searchParams ?? [])).toMatchObject({
      key: KEY,
      steamid: STEAM_ID,
      include_appinfo: '1',
      include_played_free_games: '1',
    });
  });

  it.each([
    { label: '429', answer: new Response(null, { status: 429 }), failure: 'rate-limited' },
    { label: '403', answer: new Response(null, { status: 403 }), failure: 'key-refused' },
    { label: '500', answer: new Response(null, { status: 500 }), failure: 'unavailable' },
    { label: 'a body that is not an answer', answer: Response.json([]), failure: 'unavailable' },
    {
      label: 'a body that times out',
      answer: new Response(
        new ReadableStream({
          start: (controller) => controller.error(new DOMException('slow', 'TimeoutError')),
        }),
      ),
      failure: 'timeout',
    },
    {
      label: 'a timeout',
      answer: () => {
        throw new DOMException('slow', 'TimeoutError');
      },
      failure: 'timeout',
    },
  ])('reports $label as $failure, never naming the key', async ({ answer, failure }) => {
    const { client } = clientAnswering(answer);

    const error = await client.getOwnedGames(STEAM_ID).catch((caught: unknown) => caught);

    expect(error).toEqual(new SteamError(failure as SteamError['failure']));
    expect(String(error)).not.toContain(KEY);
  });

  it('refuses an id that is not a SteamID64 before asking Steam', async () => {
    const { client, urls } = clientAnswering(Response.json(ANSWER));

    await expect(client.getOwnedGames('76561197960287930&key=x')).rejects.toEqual(
      new SteamError('invalid-steam-id'),
    );
    expect(urls).toEqual([]);
  });
});

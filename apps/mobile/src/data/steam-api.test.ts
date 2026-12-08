import { describe, expect, it } from 'vitest';
import { createSteamApi } from './steam-api';

const api = (respond: (request: Request) => Response | Promise<Response>, ended: string[] = []) =>
  createSteamApi({
    baseUrl: 'https://api.test',
    appVersion: '1.2.3',
    auth: {
      accessToken: async () => ({ kind: 'ok', token: 'access-1' }),
      rejected: async () => ({ kind: 'ok', token: 'access-2' }),
      end: async () => {
        ended.push('ended');
      },
    },
    fetch: async (input, init) => respond(new Request(input, init)),
  });

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

describe('steam api', () => {
  it.each([
    [json(503, { error: 'steam_unavailable' }), 'unavailable'],
    [json(409, { error: 'steam_not_linked' }), 'not_linked'],
    [new Response('bad gateway', { status: 502 }), 'offline'],
    [json(200, { import: { id: 'not-a-uuid' } }), 'failed'],
    [new Response('404 Not Found', { status: 404 }), 'failed'],
  ])('answer %# reads as %s', async (response, kind) => {
    expect((await api(() => response).startImport()).kind).toBe(kind);
  });

  it('sends a hide as the contract says, and reads a game gone elsewhere as not_found', async () => {
    const sent: { url: string; method: string; body: string }[] = [];
    const result = await api(async (request) => {
      sent.push({ url: request.url, method: request.method, body: await request.text() });
      return json(404, { error: 'not_found', stale: false });
    }).choose(440, { ignore: true });
    expect({ result, sent }).toEqual({
      result: { kind: 'not_found' },
      sent: [
        {
          url: 'https://api.test/imports/unmatched/440',
          method: 'POST',
          body: '{"ignore":true}',
        },
      ],
    });
  });

  it('ends the session when a refreshed token is refused too', async () => {
    const ended: string[] = [];
    const tokens: (string | null)[] = [];
    const result = await api((request) => {
      tokens.push(request.headers.get('Authorization'));
      return json(401, { error: 'unauthorized' });
    }, ended).status();
    expect({ result, tokens, ended }).toEqual({
      result: { kind: 'signed_out' },
      tokens: ['Bearer access-1', 'Bearer access-2'],
      ended: ['ended'],
    });
  });
});

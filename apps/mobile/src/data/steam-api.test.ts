import { describe, expect, it } from 'vitest';
import { createSteamApi } from './steam-api';

const api = (respond: (request: Request) => Response, ended: string[] = []) =>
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
  ])('answer %# reads as %s', async (response, kind) => {
    expect((await api(() => response).startImport()).kind).toBe(kind);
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

import { randomUUID } from 'node:crypto';
import { steamLinkStartResponseSchema, steamLinkStatusSchema } from '@gameplan/contracts';
import type { Hono } from 'hono';
import { beforeAll, describe, expect, it } from 'vitest';
import { createTestApp, signIn } from '../testing/auth';
import type { TestAuth, TestSteam } from '../testing/auth';
import { STEAM_OPENID } from './openid';

const STEAM_ID = '76561197960287930';
const OTHER_STEAM_ID = '76561198000000001';
const THIRD_STEAM_ID = '76561198000000002';
const VALID = 'ns:http://specs.openid.net/auth/2.0\nis_valid:true\n';

type Overrides = Record<string, string>;

describe('Log in with Steam', () => {
  let t: TestAuth & { app: Hono; steam: TestSteam };

  beforeAll(async () => {
    t = await createTestApp();
  });

  const account = async () => {
    const session = await signIn(
      t,
      `steam-${randomUUID()}@example.com`,
      randomUUID().slice(0, 16).replaceAll('-', 'a'),
    );
    return { token: session.accessToken, userId: session.user.id };
  };

  const call = (token: string, method: string) =>
    t.app.request('/steam/link', { method, headers: { Authorization: `Bearer ${token}` } });

  const start = async (token: string): Promise<string> => {
    const { url } = steamLinkStartResponseSchema.parse(await (await call(token, 'POST')).json());
    const returnTo = new URL(url).searchParams.get('openid.return_to');
    if (returnTo === null) throw new Error('No return_to in the login URL.');
    return returnTo;
  };

  const assertion = (returnTo: string, steamId: string, overrides: Overrides = {}) => ({
    'openid.ns': 'http://specs.openid.net/auth/2.0',
    'openid.mode': 'id_res',
    'openid.op_endpoint': STEAM_OPENID,
    'openid.claimed_id': `https://steamcommunity.com/openid/id/${steamId}`,
    'openid.identity': `https://steamcommunity.com/openid/id/${steamId}`,
    'openid.return_to': returnTo,
    'openid.response_nonce': '2026-12-07T12:00:00Zr4nd0m',
    'openid.assoc_handle': '1234567890',
    'openid.signed': 'signed,op_endpoint,claimed_id,identity,return_to,response_nonce,assoc_handle',
    'openid.sig': 'c2lnbmF0dXJl',
    ...overrides,
  });

  const comeBack = async (returnTo: string, params: Overrides): Promise<string | null> => {
    const back = new URL(returnTo);
    for (const [name, value] of Object.entries(params)) back.searchParams.set(name, value);
    const response = await t.app.request(back.pathname + back.search);
    expect(response.status).toBe(302);
    return response.headers.get('Location');
  };

  const status = async (token: string) =>
    steamLinkStatusSchema.parse(await (await call(token, 'GET')).json());

  it('links the account Steam confirms, and queues the first import', async () => {
    t.steam.answer = VALID;
    const { token, userId } = await account();

    const returnTo = await start(token);
    const location = await comeBack(returnTo, assertion(returnTo, STEAM_ID));

    expect(location).toBe('gameplan://steam?result=linked');
    expect(await status(token)).toMatchObject({ linked: true });
    expect(t.steam.queued).toContain(userId);
    expect(t.steam.asked.at(-1)?.get('openid.mode')).toBe('check_authentication');
  });

  it.each<{ label: string; answer: string; overrides: Overrides }>([
    { label: 'an assertion Steam does not confirm', answer: 'is_valid:false\n', overrides: {} },
    {
      label: 'a claimed id that is not Steam’s',
      answer: VALID,
      overrides: {
        'openid.claimed_id': `https://evil.example/openid/id/${STEAM_ID}`,
        'openid.identity': `https://evil.example/openid/id/${STEAM_ID}`,
      },
    },
    {
      label: 'an endpoint that is not Steam’s',
      answer: VALID,
      overrides: { 'openid.op_endpoint': 'https://evil.example/openid/login' },
    },
    {
      label: 'an assertion made for another site',
      answer: VALID,
      overrides: { 'openid.return_to': 'https://evil.example/steam/callback' },
    },
    {
      label: 'an assertion that leaves return_to unsigned',
      answer: VALID,
      overrides: { 'openid.signed': 'signed,op_endpoint,claimed_id,identity,response_nonce' },
    },
  ])('refuses $label, linking nothing', async ({ answer, overrides }) => {
    t.steam.answer = answer;
    const { token, userId } = await account();

    const returnTo = await start(token);
    const location = await comeBack(returnTo, assertion(returnTo, STEAM_ID, overrides));

    expect(location).toBe('gameplan://steam?result=failed');
    expect(await status(token)).toEqual({ linked: false, linkedAt: null });
    expect(t.steam.queued).not.toContain(userId);
  });

  it('spends a nonce once, and not after it expires', async () => {
    t.steam.answer = VALID;
    const replayed = await account();
    const late = await account();

    const first = await start(replayed.token);
    await comeBack(first, assertion(first, STEAM_ID));
    await call(replayed.token, 'DELETE');
    expect(await comeBack(first, assertion(first, STEAM_ID))).toBe(
      'gameplan://steam?result=failed',
    );
    expect(await status(replayed.token)).toMatchObject({ linked: false });

    const second = await start(late.token);
    t.clock.advance(11 * 60 * 1000);
    expect(await comeBack(second, assertion(second, STEAM_ID))).toBe(
      'gameplan://steam?result=failed',
    );
    expect(await status(late.token)).toMatchObject({ linked: false });
  });

  it('keeps only the latest attempt, and links even when the import cannot be queued', async () => {
    t.steam.answer = VALID;
    const { token, userId } = await account();

    const abandoned = await start(token);
    const latest = await start(token);
    expect(await comeBack(abandoned, assertion(abandoned, THIRD_STEAM_ID))).toBe(
      'gameplan://steam?result=failed',
    );

    t.steam.queueFails = true;
    try {
      expect(await comeBack(latest, assertion(latest, THIRD_STEAM_ID))).toBe(
        'gameplan://steam?result=linked',
      );
    } finally {
      t.steam.queueFails = false;
    }
    expect(await status(token)).toMatchObject({ linked: true });
    expect(t.steam.queued).not.toContain(userId);
    await call(token, 'DELETE');
  });

  it('links only the account that asked, and a Steam account to one account', async () => {
    t.steam.answer = VALID;
    const first = await account();
    const second = await account();

    const firstReturn = await start(first.token);
    await start(second.token);
    expect(await comeBack(firstReturn, assertion(firstReturn, OTHER_STEAM_ID))).toBe(
      'gameplan://steam?result=linked',
    );
    expect(await status(second.token)).toMatchObject({ linked: false });

    const secondReturn = await start(second.token);
    expect(await comeBack(secondReturn, assertion(secondReturn, OTHER_STEAM_ID))).toBe(
      'gameplan://steam?result=already_linked',
    );
    expect(await status(second.token)).toMatchObject({ linked: false });
    expect(await status(first.token)).toMatchObject({ linked: true });
  });

  it('unlinks, and answers only a signed-in user', async () => {
    const { token } = await account();
    expect((await call(token, 'DELETE')).status).toBe(204);
    expect(await status(token)).toEqual({ linked: false, linkedAt: null });
    for (const method of ['POST', 'GET', 'DELETE']) {
      expect((await t.app.request('/steam/link', { method })).status).toBe(401);
    }
  });

  it('never logs a SteamID', () => {
    const logged = t.logs.join('\n');
    expect(logged).not.toContain(STEAM_ID);
    expect(logged).not.toContain(OTHER_STEAM_ID);
    expect(logged).not.toContain(THIRD_STEAM_ID);
  });
});

import { describe, expect, it } from 'vitest';
import type { SteamResult } from '@/data/steam-api';
import { linkSteam, resultOfReturn } from './link-steam';
import type { AuthSessionResult } from './link-steam';

describe('resultOfReturn', () => {
  it.each([
    ['gameplan://steam?result=linked', 'linked'],
    ['gameplan://steam?result=already_linked', 'already_linked'],
    ['gameplan://steam?result=failed', 'failed'],
    ['gameplan://steam?result=hacked', 'failed'],
    ['gameplan://steam', 'failed'],
    ['gameplan://steam?result=linked&result=failed', 'failed'],
    ['gameplan://steamx?result=linked', 'failed'],
    ['other://steam?result=linked', 'failed'],
  ])('%s → %s', (url, expected) => {
    expect(resultOfReturn(url)).toBe(expected);
  });
});

describe('linkSteam', () => {
  const run = async (started: SteamResult<string>, session: AuthSessionResult) => {
    const opened: string[] = [];
    const outcome = await linkSteam({
      api: { startLink: async () => started },
      openAuthSession: async (url) => {
        opened.push(url);
        return session;
      },
    });
    return { outcome, opened };
  };

  it('opens the login page the server gave and reads the return', async () => {
    const login = 'https://steamcommunity.com/openid/login?x=1';
    const { outcome, opened } = await run(
      { kind: 'ok', value: login },
      { type: 'success', url: 'gameplan://steam?result=linked' },
    );
    expect({ outcome, opened }).toEqual({ outcome: 'linked', opened: [login] });
  });

  it('never opens a browser when the server could not start a login', async () => {
    const { outcome, opened } = await run(
      { kind: 'offline' },
      { type: 'success', url: 'gameplan://steam?result=linked' },
    );
    expect({ outcome, opened }).toEqual({ outcome: 'offline', opened: [] });
  });

  it('a closed login page is a cancel, not a failure', async () => {
    const { outcome } = await run({ kind: 'ok', value: 'https://s.test' }, { type: 'cancel' });
    expect(outcome).toBe('cancelled');
  });
});

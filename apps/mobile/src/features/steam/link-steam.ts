import { steamLinkResultSchema } from '@gameplan/contracts';
import type { SteamLinkResult } from '@gameplan/contracts';
import type { SteamApi } from '@/data/steam-api';

export const STEAM_RETURN_URL = 'gameplan://steam';

export type AuthSessionResult = { type: 'success'; url: string } | { type: 'cancel' | 'dismiss' };

export type LinkOutcome = SteamLinkResult | 'cancelled' | 'offline' | 'unavailable' | 'signed_out';

export const resultOfReturn = (url: string): SteamLinkResult => {
  const [base, query = ''] = url.split('?', 2);
  if (base !== STEAM_RETURN_URL) return 'failed';
  const results = query
    .split('&')
    .map((pair) => pair.split('='))
    .filter(([key]) => key === 'result')
    .map(([, value]) => value);
  if (results.length !== 1) return 'failed';
  const parsed = steamLinkResultSchema.safeParse(results[0]);
  return parsed.success ? parsed.data : 'failed';
};

type Deps = {
  api: Pick<SteamApi, 'startLink'>;
  openAuthSession: (url: string, returnUrl: string) => Promise<AuthSessionResult>;
};

export const linkSteam = async ({ api, openAuthSession }: Deps): Promise<LinkOutcome> => {
  const started = await api.startLink();
  if (started.kind === 'offline' || started.kind === 'unavailable' || started.kind === 'signed_out')
    return started.kind;
  if (started.kind !== 'ok') return 'failed';
  const session = await openAuthSession(started.value, STEAM_RETURN_URL);
  if (session.type !== 'success') return 'cancelled';
  return resultOfReturn(session.url);
};

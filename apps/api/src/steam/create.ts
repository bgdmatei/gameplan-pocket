import type { Env } from '../env';
import { createSteamClient } from './client';
import type { SteamClient } from './client';

export const createSteamFromEnv = (env: Env): SteamClient | null =>
  env.STEAM_API_KEY === undefined || env.PUBLIC_URL === undefined
    ? null
    : createSteamClient({ apiKey: env.STEAM_API_KEY });

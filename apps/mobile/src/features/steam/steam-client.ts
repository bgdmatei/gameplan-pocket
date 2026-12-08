import { appVersion } from '@/data/env';
import { createSteamApi } from '@/data/steam-api';
import { authApi, session } from '@/features/account/auth-client';
import { endRefusedSession } from '@/features/account/session';

const baseUrl = process.env.EXPO_PUBLIC_API_URL;

const notConfigured = (): Promise<Response> =>
  Promise.reject(new Error('EXPO_PUBLIC_API_URL is not set.'));

export const steamApi = createSteamApi({
  baseUrl: baseUrl ?? '',
  appVersion,
  auth: {
    accessToken: session.accessToken,
    rejected: session.rejected,
    end: () => endRefusedSession(session, (refreshToken) => authApi.logout(refreshToken)),
  },
  ...(baseUrl === undefined ? { fetch: notConfigured } : {}),
});

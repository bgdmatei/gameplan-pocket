import { createHash, randomBytes } from 'node:crypto';
import type { SteamLinkResult, SteamLinkStatus } from '@gameplan/contracts';
import type { Logger } from '../logger';
import type { SteamLinkRepository } from './link-repository';
import { claimedSteamId, confirmedBySteam, steamLoginUrl } from './openid';

const NONCE_TTL_MS = 10 * 60 * 1000;

export const STEAM_CALLBACK_PATH = '/steam/callback';

const hashOf = (nonce: string): string => createHash('sha256').update(nonce).digest('hex');

export type SteamLinkService = ReturnType<typeof createSteamLinkService>;

export const createSteamLinkService = ({
  repository,
  publicUrl,
  queueImport,
  logger,
  now,
  fetch = globalThis.fetch,
}: {
  repository: SteamLinkRepository;
  publicUrl: string;
  queueImport: (userId: string) => Promise<void>;
  logger: Logger;
  now: () => number;
  fetch?: typeof globalThis.fetch;
}) => {
  const origin = new URL(publicUrl).origin;
  const returnTo = (nonce: string): string => {
    const url = new URL(STEAM_CALLBACK_PATH, origin);
    url.searchParams.set('nonce', nonce);
    return url.toString();
  };

  return {
    start: async (userId: string): Promise<string> => {
      const nonce = randomBytes(32).toString('base64url');
      await repository.saveNonce(hashOf(nonce), userId, {
        now: new Date(now()),
        expiresAt: new Date(now() + NONCE_TTL_MS),
      });
      return steamLoginUrl(returnTo(nonce), origin);
    },

    callback: async (
      nonce: string,
      params: Readonly<Record<string, string>>,
    ): Promise<SteamLinkResult> => {
      const steamId = claimedSteamId(params, returnTo(nonce));
      if (steamId === null) {
        logger.warn('steam link refused: assertion not acceptable');
        return 'failed';
      }
      const userId = await repository.spendNonce(hashOf(nonce), new Date(now()));
      if (userId === null) {
        logger.warn('steam link refused: unknown or expired nonce');
        return 'failed';
      }
      if (!(await confirmedBySteam(params, fetch))) {
        logger.warn('steam link refused: not confirmed by Steam');
        return 'failed';
      }
      if ((await repository.link(userId, steamId)) === 'taken') return 'already_linked';
      try {
        await queueImport(userId);
      } catch {
        logger.warn('steam linked, but the first import could not be queued');
      }
      return 'linked';
    },

    status: async (userId: string): Promise<SteamLinkStatus> => {
      const linkedAt = await repository.linkedAt(userId);
      return { linked: linkedAt !== null, linkedAt: linkedAt?.toISOString() ?? null };
    },

    unlink: (userId: string): Promise<void> => repository.unlink(userId),
  };
};

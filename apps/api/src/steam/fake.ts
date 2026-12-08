import { SteamError, isSteamId } from './client';
import type { OwnedGames, OwnedSteamGame, SteamClient } from './client';

export type FakeSteam = {
  client: SteamClient;
  calls: () => number;
  failWith: (error: Error | null) => void;
};

export const createFakeSteam = (
  libraries: Readonly<Record<string, readonly OwnedSteamGame[] | 'private'>>,
): FakeSteam => {
  let calls = 0;
  let failure: Error | null = null;
  return {
    client: {
      getOwnedGames: async (steamId): Promise<OwnedGames> => {
        if (!isSteamId(steamId)) throw new SteamError('invalid-steam-id');
        calls += 1;
        if (failure !== null) throw failure;
        const library = libraries[steamId];
        if (library === 'private') return { kind: 'private_profile' };
        return { kind: 'ok', games: [...(library ?? [])], unreadable: 0 };
      },
    },
    calls: () => calls,
    failWith: (error) => {
      failure = error;
    },
  };
};

import type { Kysely } from 'kysely';
import type { Database } from '../db/schema';

const UNIQUE_VIOLATION = '23505';

export type SteamLinkRepository = ReturnType<typeof createSteamLinkRepository>;

export const createSteamLinkRepository = (db: Kysely<Database>) => ({
  saveNonce: async (
    nonceHash: string,
    userId: string,
    { now, expiresAt }: { now: Date; expiresAt: Date },
  ): Promise<void> => {
    await db.transaction().execute(async (tx) => {
      await tx
        .deleteFrom('steam_link_nonces')
        .where((eb) => eb.or([eb('user_id', '=', userId), eb('expires_at', '<=', now)]))
        .execute();
      await tx
        .insertInto('steam_link_nonces')
        .values({ nonce_hash: nonceHash, user_id: userId, expires_at: expiresAt })
        .execute();
    });
  },

  spendNonce: async (nonceHash: string, now: Date): Promise<string | null> => {
    const row = await db
      .deleteFrom('steam_link_nonces')
      .where('nonce_hash', '=', nonceHash)
      .returning(['user_id', 'expires_at'])
      .executeTakeFirst();
    return row !== undefined && row.expires_at > now ? row.user_id : null;
  },

  link: async (userId: string, steamId: string): Promise<'linked' | 'taken'> => {
    try {
      await db
        .insertInto('steam_links')
        .values({ user_id: userId, steam_id: steamId })
        .onConflict((conflict) =>
          conflict.column('user_id').doUpdateSet({ steam_id: steamId, linked_at: new Date() }),
        )
        .execute();
      return 'linked';
    } catch (error) {
      if ((error as { code?: unknown }).code === UNIQUE_VIOLATION) return 'taken';
      throw error;
    }
  },

  linkedAt: async (userId: string): Promise<Date | null> =>
    (
      await db
        .selectFrom('steam_links')
        .select('linked_at')
        .where('user_id', '=', userId)
        .executeTakeFirst()
    )?.linked_at ?? null,

  unlink: async (userId: string): Promise<void> => {
    await db.deleteFrom('steam_links').where('user_id', '=', userId).execute();
  },
});

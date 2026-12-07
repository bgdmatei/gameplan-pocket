import { sql } from 'kysely';
import type { Kysely } from 'kysely';
import type { Migration } from 'kysely/migration';

export const migration010: Migration = {
  up: async (db: Kysely<unknown>) => {
    await db.schema
      .createTable('steam_links')
      .addColumn('user_id', 'uuid', (col) =>
        col.primaryKey().references('users.id').onDelete('cascade'),
      )
      .addColumn('steam_id', 'text', (col) => col.notNull().unique())
      .addColumn('linked_at', 'timestamptz', (col) => col.notNull().defaultTo(sql`now()`))
      .execute();
    await db.schema
      .createTable('steam_link_nonces')
      .addColumn('nonce_hash', 'text', (col) => col.primaryKey())
      .addColumn('user_id', 'uuid', (col) =>
        col.notNull().references('users.id').onDelete('cascade'),
      )
      .addColumn('expires_at', 'timestamptz', (col) => col.notNull())
      .execute();
  },
};

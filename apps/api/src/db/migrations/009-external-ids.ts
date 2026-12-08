import { sql } from 'kysely';
import type { Kysely } from 'kysely';
import type { Migration } from 'kysely/migration';

export const migration009: Migration = {
  up: async (db: Kysely<unknown>) => {
    await db.schema
      .createTable('external_ids')
      .addColumn('source', 'text', (col) => col.notNull())
      .addColumn('external_id', 'text', (col) => col.notNull())
      .addColumn('game_id', 'integer', (col) => col.notNull().references('games.id'))
      .addColumn('fetched_at', 'timestamptz', (col) => col.notNull().defaultTo(sql`now()`))
      .addPrimaryKeyConstraint('external_ids_pkey', ['source', 'external_id'])
      .execute();
  },
};

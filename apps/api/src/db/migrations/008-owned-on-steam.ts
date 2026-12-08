import { sql } from 'kysely';
import type { Kysely } from 'kysely';
import type { Migration } from 'kysely/migration';

export const migration008: Migration = {
  up: async (db: Kysely<unknown>) => {
    await db.schema
      .alterTable('library_entries')
      .addColumn('owned_on_steam', 'boolean', (col) => col.notNull().defaultTo(sql`false`))
      .execute();
  },
};

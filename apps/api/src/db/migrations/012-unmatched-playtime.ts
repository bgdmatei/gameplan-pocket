import { sql } from 'kysely';
import type { Kysely } from 'kysely';
import type { Migration } from 'kysely/migration';

export const migration012: Migration = {
  up: async (db: Kysely<unknown>) => {
    await db.schema
      .alterTable('import_unmatched')
      .addColumn('playtime_minutes', 'integer', (col) => col.notNull().defaultTo(sql`0`))
      .addColumn('played_recently', 'boolean', (col) => col.notNull().defaultTo(sql`false`))
      .execute();
  },
};

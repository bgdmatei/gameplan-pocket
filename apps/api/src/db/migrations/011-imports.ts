import { sql } from 'kysely';
import type { Kysely } from 'kysely';
import type { Migration } from 'kysely/migration';

export const migration011: Migration = {
  up: async (db: Kysely<unknown>) => {
    await db.schema
      .createTable('imports')
      .addColumn('id', 'uuid', (col) => col.primaryKey().defaultTo(sql`gen_random_uuid()`))
      .addColumn('user_id', 'uuid', (col) =>
        col.notNull().references('users.id').onDelete('cascade'),
      )
      .addColumn('state', 'text', (col) =>
        col.notNull().check(sql`state IN ('queued', 'running', 'done', 'failed')`),
      )
      .addColumn('reason', 'text')
      .addColumn('total', 'integer', (col) => col.notNull().defaultTo(0))
      .addColumn('done', 'integer', (col) => col.notNull().defaultTo(0))
      .addColumn('matched', 'integer', (col) => col.notNull().defaultTo(0))
      .addColumn('unmatched', 'integer', (col) => col.notNull().defaultTo(0))
      .addColumn('last_clock', 'text')
      .addColumn('created_at', 'timestamptz', (col) => col.notNull().defaultTo(sql`now()`))
      .addColumn('started_at', 'timestamptz')
      .addColumn('finished_at', 'timestamptz')
      .execute();
    await sql`CREATE UNIQUE INDEX imports_one_open ON imports (user_id) WHERE state IN ('queued', 'running')`.execute(
      db,
    );
    await db.schema
      .createIndex('imports_by_user')
      .on('imports')
      .columns(['user_id', 'created_at'])
      .execute();

    await db.schema
      .createTable('import_games')
      .addColumn('user_id', 'uuid', (col) =>
        col.notNull().references('users.id').onDelete('cascade'),
      )
      .addColumn('game_id', 'integer', (col) => col.notNull())
      .addColumn('steam_minutes', 'integer', (col) => col.notNull())
      .addPrimaryKeyConstraint('import_games_pkey', ['user_id', 'game_id'])
      .execute();

    await db.schema
      .createTable('import_unmatched')
      .addColumn('user_id', 'uuid', (col) =>
        col.notNull().references('users.id').onDelete('cascade'),
      )
      .addColumn('app_id', 'integer', (col) => col.notNull())
      .addColumn('name', 'text', (col) => col.notNull())
      .addColumn('state', 'text', (col) =>
        col
          .notNull()
          .defaultTo('open')
          .check(sql`state IN ('open', 'matched', 'ignored')`),
      )
      .addColumn('game_id', 'integer')
      .addPrimaryKeyConstraint('import_unmatched_pkey', ['user_id', 'app_id'])
      .execute();
  },
};

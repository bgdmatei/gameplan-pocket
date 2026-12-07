import type { Migration } from './types';

export const migration012: Migration = {
  number: 12,
  name: 'owned-on-steam',
  statements: [
    `ALTER TABLE library_entries ADD COLUMN owned_on_steam INTEGER NOT NULL DEFAULT 0`,
    `UPDATE sync_state SET resync = 1 WHERE bootstrapped = 1`,
  ],
};

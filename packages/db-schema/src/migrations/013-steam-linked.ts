import type { Migration } from './types';

export const migration013: Migration = {
  number: 13,
  name: 'steam-linked',
  statements: [`ALTER TABLE sync_state ADD COLUMN steam_linked INTEGER NOT NULL DEFAULT 0`],
};

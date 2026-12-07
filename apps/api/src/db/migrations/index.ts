import type { Migration } from 'kysely/migration';
import { migration001 } from './001-catalog';
import { migration002 } from './002-auth';
import { migration003 } from './003-sync';
import { migration004 } from './004-game-developer';
import { migration005 } from './005-rating-scale';
import { migration006 } from './006-note-conflicts';
import { migration007 } from './007-op-base-hlc';
import { migration008 } from './008-owned-on-steam';
import { migration009 } from './009-external-ids';
import { migration010 } from './010-steam-links';
import { migration011 } from './011-imports';
import { migration012 } from './012-unmatched-playtime';

/**
 * Every migration, keyed by a name that sorts in the order they run.
 * Append-only: a migration that has run anywhere is never edited.
 */
export const MIGRATIONS: Readonly<Record<string, Migration>> = {
  '001-catalog': migration001,
  '002-auth': migration002,
  '003-sync': migration003,
  '004-game-developer': migration004,
  '005-rating-scale': migration005,
  '006-note-conflicts': migration006,
  '007-op-base-hlc': migration007,
  '008-owned-on-steam': migration008,
  '009-external-ids': migration009,
  '010-steam-links': migration010,
  '011-imports': migration011,
  '012-unmatched-playtime': migration012,
};

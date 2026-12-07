import { sql } from 'kysely';
import type { Kysely } from 'kysely';
import { PgBoss, getConstructionPlans, getMigrationPlans } from 'pg-boss';
import pgBossPackage from 'pg-boss/package.json' with { type: 'json' };
import { APP_ROLE, JOB_SCHEMA } from '../db/roles';
import type { Database } from '../db/schema';
import type { Logger } from '../logger';

export const STEAM_IMPORT_QUEUE = 'steam-import';
export const STEAM_IMPORT_DAILY = 'steam-import-daily';
export const IMPORT_RETRY_LIMIT = 5;

const QUEUES = {
  [STEAM_IMPORT_QUEUE]: {
    retryLimit: IMPORT_RETRY_LIMIT,
    retryDelay: 60,
    retryBackoff: true,
    expireInSeconds: 30 * 60,
  },
  [STEAM_IMPORT_DAILY]: { retryLimit: 2, retryDelay: 300, expireInSeconds: 30 * 60 },
} as const;

export const createQueues = async (boss: PgBoss): Promise<void> => {
  for (const [name, options] of Object.entries(QUEUES)) {
    await boss.createQueue(name, options);
    await boss.updateQueue(name, options);
  }
};

const BUNDLED_VERSION = pgBossPackage.pgboss.schema;

const INSTALL_LOCK = sql`hashtext('gameplan.job-queue.install')`;

export type JobQueuePlan = { transaction: string; concurrent: string[] };

export const splitPlan = (plan: string): JobQueuePlan => {
  const end = plan.lastIndexOf('COMMIT;');
  if (end === -1) throw new Error('A pg-boss plan without COMMIT: check the pg-boss upgrade.');
  const after = end + 'COMMIT;'.length;
  return {
    transaction: plan.slice(0, after),
    concurrent: plan
      .slice(after)
      .split(';\n')
      .map((statement) => statement.trim().replace(/;$/, ''))
      .filter((statement) => statement.length > 0),
  };
};

const installedVersion = async (db: Kysely<Database>): Promise<number | null> => {
  const { rows } = await sql<{ found: boolean }>`
    SELECT to_regclass(${`${JOB_SCHEMA}.version`}) IS NOT NULL AS found`.execute(db);
  if (rows[0]?.found !== true) return null;
  const version = await sql<{ version: number }>`
    SELECT version::int AS version FROM ${sql.table(`${JOB_SCHEMA}.version`)}`.execute(db);
  return version.rows[0]?.version ?? null;
};

const planFor = (version: number | null): JobQueuePlan | null => {
  if (version === null) return splitPlan(getConstructionPlans(JOB_SCHEMA));
  if (version < BUNDLED_VERSION) return splitPlan(getMigrationPlans(JOB_SCHEMA, version));
  return null;
};

export const installJobQueue = async (db: Kysely<Database>): Promise<void> => {
  const schema = sql.id(JOB_SCHEMA);
  const app = sql.id(APP_ROLE);
  await db.connection().execute(async (connection) => {
    await sql`SELECT pg_advisory_lock(${INSTALL_LOCK})`.execute(connection);
    try {
      const plan = planFor(await installedVersion(connection));
      if (plan !== null) {
        await sql.raw(plan.transaction).execute(connection);
        for (const statement of plan.concurrent) await sql.raw(statement).execute(connection);
      }
      await sql`GRANT USAGE ON SCHEMA ${schema} TO ${app}`.execute(connection);
      await sql`GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA ${schema} TO ${app}`.execute(
        connection,
      );
      await sql`GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA ${schema} TO ${app}`.execute(
        connection,
      );
      await sql`GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA ${schema} TO ${app}`.execute(connection);
    } finally {
      await sql`SELECT pg_advisory_unlock(${INSTALL_LOCK})`.execute(connection);
    }
  });
};

const errorCode = (error: Error): string =>
  'code' in error && typeof error.code === 'string' ? ` (${error.code})` : '';

export const createJobQueue = ({
  connectionString,
  logger,
}: {
  connectionString: string;
  logger: Logger;
}): PgBoss => {
  const boss = new PgBoss({
    connectionString,
    schema: JOB_SCHEMA,
    migrate: false,
    reindex: false,
    max: 4,
  });
  boss.on('error', (error) => logger.warn(`job queue error: ${error.name}${errorCode(error)}`));
  boss.on('warning', ({ message }) => logger.warn(`job queue ${message}`));
  return boss;
};

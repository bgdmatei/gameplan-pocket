import { afterAll, describe, expect, it, vi } from 'vitest';
import type { Logger } from '../logger';
import { createTestDatabase } from '../testing/database';
import { getMigrationPlans } from 'pg-boss';
import { sql } from 'kysely';
import { JOB_SCHEMA } from '../db/roles';
import { createJobQueue, installJobQueue, splitPlan } from './queue';

const { app, migrator, appUrl } = await createTestDatabase();
afterAll(async () => {
  await Promise.all([app.destroy(), migrator.destroy()]);
});

const logger: Logger = { warn: vi.fn() };

describe('job queue', () => {
  it('runs a job sent before a restart once, as the app role', async () => {
    const before = createJobQueue({ connectionString: appUrl, logger });
    await before.start();
    await before.createQueue('restart-check');
    await before.send('restart-check', { importId: 'one' });
    await before.stop({ graceful: true });

    const after = createJobQueue({ connectionString: appUrl, logger });
    await after.start();
    const seen: unknown[] = [];
    await after.work('restart-check', { pollingIntervalSeconds: 0.5 }, async ([job]) => {
      seen.push(job?.data);
    });

    await vi.waitFor(() => expect(seen).toHaveLength(1), { timeout: 10_000 });
    await new Promise((resolve) => setTimeout(resolve, 1_500));
    await after.stop({ graceful: true });

    expect(seen).toEqual([{ importId: 'one' }]);
    expect(logger.warn).not.toHaveBeenCalled();
  });

  it('runs concurrent index builds one by one, after the transaction', () => {
    const { transaction, concurrent } = splitPlan(getMigrationPlans(JOB_SCHEMA, 0));
    expect(transaction.trimEnd()).toMatch(/COMMIT;$/);
    expect(concurrent.length).toBeGreaterThan(0);
    const statements = concurrent.map((statement) =>
      statement
        .split('\n')
        .filter((line) => !line.trim().startsWith('--'))
        .join(' ')
        .trim(),
    );
    for (const statement of statements) {
      expect(statement).toMatch(/^(CREATE (UNIQUE )?INDEX|DROP INDEX) CONCURRENTLY [^;]*$/);
    }
  });

  it('installs once when two migrations run at the same time', async () => {
    const fresh = await createTestDatabase();
    await sql`DROP SCHEMA pgboss CASCADE`.execute(fresh.migrator);
    await Promise.all([installJobQueue(fresh.migrator), installJobQueue(fresh.migrator)]);
    const { rows } = await sql<{ version: number }>`
      SELECT version::int AS version FROM pgboss.version`.execute(fresh.app);
    expect(rows).toHaveLength(1);
    await Promise.all([fresh.app.destroy(), fresh.migrator.destroy()]);
  });
});

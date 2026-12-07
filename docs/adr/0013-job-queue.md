# ADR-013: Background jobs with pg-boss, inside the API

Status: Accepted (2026-12-07, module `steam-import`).

## Context

A Steam import reads a library of 1,000+ games, matches each against IGDB at 4 requests a second and writes the results into the user's op log. That takes minutes. It can't run inside the request that starts it: the phone may close, and Render restarts or puts the instance to sleep. The work must survive a restart, run once per user at a time, and also run on a daily schedule for every linked account.

The API connects as `gameplan_app`, which holds no schema rights and refuses to start otherwise (`assertAppRole`, `SPEC-sync-transport.md`). Whatever runs the jobs must live with that.

## Options considered

1. **In-process, not durable.** Start the work after the request answers. Nothing new to run, but a restart or a sleep loses the import half done.
2. **Our own jobs table.** A loop in the API claims rows with `FOR UPDATE SKIP LOCKED`. No dependency, but retries, a lost worker's job coming back and schedules are ours to write and to get right.
3. **pg-boss.** A job queue stored in Postgres, the database we already run: retries, expiry of a lost worker's job, singleton jobs and cron schedules.
4. **BullMQ with Redis.** The common choice in Node, but a second service to run, pay for, secure and monitor, for a handful of jobs a day.

## Decision

Option 3.

- **Inside `apps/api`.** The boss starts and stops with the API process. A separate worker process waits until measured contention justifies it (`SPEC-map.md`, ground rules).
- **The migrator installs pg-boss's schema** (`pgboss`), as a step of every `migrate` after our numbered migrations: pg-boss's own SQL for its bundled version, installing or upgrading it, under a lock so two migrations can't both run it. It then grants `gameplan_app` row access to pg-boss's tables, and nothing more. The API starts the boss with `migrate: false` (it only checks the schema is current, and refuses to start otherwise) and `reindex: false` (rebuilding indexes needs ownership). The start-up role check refuses an app role that can change `pgboss` as well as `public`.
- **Queues share pg-boss's one job table.** A queue with `partition: true` creates a table at run time, which the app role can't do: never use it.
- **Job data holds ids, never content.** A job names a user and an import; it never carries a SteamID, game names or note text, and the boss's logging never prints job data.
- **Progress lives on our `imports` row**, not in pg-boss's tables, so the phone's polling reads a table we own and pg-boss can be replaced without changing the API.

## Consequences

- Jobs survive restarts and Render's sleep: a job claimed by a process that died is picked up again once it expires, so every job step must be safe to run twice.
- pg-boss's tables share the database with sync; it holds its own pool of up to 4 connections. Its polling adds a small, steady load.
- pg-boss is pinned to an exact version, so its schema changes only when we bump it. The next `migrate` upgrades it. An upgrade's concurrent index builds run one by one after its transaction has stamped the new version, so if one fails, `migrate` fails and won't retry it: run the statement by hand (each is `IF NOT EXISTS`; `getMigrationPlans` prints them).
- On Render's free instance a schedule fires only while the instance is awake; a daily run can come late.

## Revisit if

- Import or other job load shows up in push latency (p95): split the boss into `apps/worker`, keeping the same queue.
- pg-boss can't run under a role without schema rights: bring options before loosening the role.

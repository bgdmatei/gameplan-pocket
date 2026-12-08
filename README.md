# gameplan-pocket

An offline-first game logbook for your phone. Search a catalog of real games (IGDB), add them to your library, set a status (Backlog, Playing, Completed…), rate them, and keep notes on puzzles, secrets and hints while you play. Everything works with no network; the app is built so that the same library can later sync across devices without losing edits.

Expo (React Native) app + Hono API, in a pnpm/Turborepo monorepo, with a hand-written sync engine underneath.

- [Running it](#running-it)
- [Running the tests](#running-the-tests)
- [How it is put together](#how-it-is-put-together)
- [Decisions, and why](#decisions-and-why)
- [What is done, and what is not](#what-is-done-and-what-is-not)

---

## Running it

### Prerequisites

| Tool                           | Why                                                   |
| ------------------------------ | ----------------------------------------------------- |
| Node 24 (`.nvmrc`)             | Everything                                            |
| pnpm 11, via Corepack          | Pinned in `package.json` (`packageManager`)           |
| Docker (OrbStack or Desktop)   | Postgres for the API, and for the API's tests         |
| Xcode + an iOS simulator       | The app uses native modules, so Expo Go cannot run it |
| Twitch developer app (free)    | IGDB is reached with Twitch client credentials        |
| [Maestro](https://maestro.dev) | Optional: the end-to-end flows                        |

Android builds too (`pnpm dev:android`), but iOS is the platform everything was checked on.

### 1. Install

```sh
corepack enable
pnpm install
git config core.hooksPath .githooks   # the repo's git hooks, once per clone
```

### 2. Start the API

```sh
cd apps/api
cp .env.example .env          # then fill it in, see below
docker compose up -d          # Postgres 17 on :5432
pnpm db:roles                 # the two database roles, once per database
pnpm migrate                  # create the tables, as gameplan_migrator
pnpm dev                      # Hono on http://localhost:3000, check /health
```

In `apps/api/.env`:

- `DATABASE_URL`, `MIGRATION_DATABASE_URL` and `ADMIN_DATABASE_URL`: keep the example's values locally. The API runs as `gameplan_app`, which can read and write rows but not change the schema; migrations run as `gameplan_migrator`, which owns it. `pnpm db:roles` creates both, using the passwords in those two URLs, and is safe to run again.
- `TWITCH_CLIENT_ID` and `TWITCH_CLIENT_SECRET`: from a Twitch developer application ([dev.twitch.tv/console](https://dev.twitch.tv/console)). The API uses them to talk to IGDB.
- `CATALOG_API_KEY`: any long random string (`openssl rand -hex 24`). The app sends it with every catalog request.
- `JWT_SECRET` and `CODE_SECRET`: `openssl rand -hex 32` each.
- Leave `EMAIL_TRANSPORT=console`: sign-in codes are printed in the API's terminal instead of emailed.
- Optional, for Steam import: `STEAM_API_KEY` (steamcommunity.com/dev/apikey) and `PUBLIC_URL=http://localhost:3000`, so Log in with Steam returns to this API. Without both, Steam is off and Account shows no Link platforms group.

### 3. Start the app

```sh
cd apps/mobile
cp .env.example .env          # EXPO_PUBLIC_API_KEY = the same CATALOG_API_KEY
pnpm dev:ios                  # from the repo root: builds the native app and opens the simulator
```

The first build takes a few minutes. After that, `pnpm dev` (Metro alone) is enough for JavaScript changes; a change that adds a native module (as `expo-web-browser` and `react-native-gesture-handler` did, for Steam) needs `pnpm dev:ios` again.

The simulator reaches your Mac as `localhost`. A physical phone needs the Mac's LAN address in `EXPO_PUBLIC_API_URL`.

On a phone against staging, `pnpm --filter mobile ios:staging` is a Release build: the JavaScript is bundled in, so every change needs a rebuild. For Fast Refresh, `pnpm --filter mobile ios:staging:dev` builds a Debug app with the same `.env.staging` and serves JavaScript from Metro; the phone must be on the Mac's Wi-Fi. It clears Metro's cache first, since Metro would otherwise keep the previous env's `EXPO_PUBLIC_*` values.

### 4. Get some data in

The library starts empty. Either search for a game and add it, or open **Library → Debug (wrench) → Seed 5,000 real games** to fill it with real catalog data: that is the data set the performance numbers were measured on.

Signing in is optional; the app works fully signed out. To try it, go to **Account**, enter any email, and copy the 6-digit code from the API's terminal.

---

### Staging (Render and Neon)

`render.yaml` describes the staging API; its secrets live in Render's dashboard. The database needs the same two roles as locally, created once per Neon database:

1. Generate two passwords: `openssl rand -hex 24`, twice.
2. From Neon's **Connect** dialog: the owner role's direct connection string (pooling off), and the pooled host (with `-pooler`).
3. In a terminal, export three URLs, without writing them to a file: `ADMIN_DATABASE_URL` (the owner, direct), `MIGRATION_DATABASE_URL` (`gameplan_migrator`, the direct host) and `DATABASE_URL` (`gameplan_app`, the pooled host), each ending in `?sslmode=require`. Variables you don't export fall back to `apps/api/.env`, so check all three point at Neon first.
4. `pnpm --filter api db:roles`, then `pnpm --filter api migrate`, then unset the three.
5. In Render, set `DATABASE_URL` (app, pooled), `LISTEN_DATABASE_URL` (app, direct: the poke listener, since a pooled connection can't `LISTEN`; ADR-012) and `MIGRATION_DATABASE_URL` (migrator, direct). `ADMIN_DATABASE_URL` never goes to Render.
6. For Steam import, a Steam Web API key (steamcommunity.com/dev/apikey): set it as `STEAM_API_KEY` in Render, and as the GitHub Actions secret `STAGING_STEAM_API_KEY`, which CI's bundle check searches for. Also set `PUBLIC_URL` in Render to the service's own `https://…onrender.com` address: Log in with Steam sends the browser back there. Without both in Render, Steam is off; without the GitHub secret, that CI job fails.

Each deploy migrates as `gameplan_migrator`, then starts the API without that credential in its environment. The API refuses to start unless `DATABASE_URL` and `LISTEN_DATABASE_URL` connect as `gameplan_app`.

## Running the tests

```sh
pnpm test                 # every workspace's Vitest suite (Docker must be running)
pnpm typecheck            # tsc, strict, across every workspace
pnpm lint                 # ESLint, including the architecture rules
pnpm lint:boundaries      # proves the architecture rules still fire (see below)
```

All four pass on `dev` and run in CI on every push and pull request. A change counts as done only when all four pass and Prettier is clean.

`pnpm test` starts a throwaway Postgres container (Testcontainers) for the API's tests, so the first run pulls the image. Without Docker the API's tests stop with a message saying so; the other workspaces don't need it.

Run one workspace with `pnpm --filter <name> test`, e.g. `pnpm --filter @gameplan/sync test`.

### What the tests cover

There are deliberately few tests, and each one pins a rule that could actually break:

- **Domain rules**, such as status transitions and the rating scale, as table-driven tests.
- **Sync convergence as property tests** (fast-check). Random sequences of edits, applied in any order on any number of simulated devices, must end in the same state. Merges are idempotent and commutative, and a delete beats a concurrent edit only when it should.
- **A storage contract**: one suite that any `StorageAdapter` must pass. It runs against Node's SQLite in CI and against op-sqlite on the phone (next section).
- **Pokes end to end**, against real Postgres and a real HTTP server: a push on one device reaches another device's stream, a second API instance, and a listener whose connection was killed. Another account hears nothing, and after a note is pushed the stream's raw bytes hold only positions and heartbeats.
- **The API against real Postgres**, including attacks rather than just the happy path. A known and an unknown email get exactly the same answer. A code sent to one address can't sign in another. Another account's device id is refused. A replayed refresh token revokes its whole family. No log line contains an email, a code or a token.
- **The previous app against the current server** (ADR-017). `apps/api/src/sync/compat/client-v2.bundle.js` is the phone's sync code as an earlier commit built it (protocol 2, from before note conflicts). A test signs it and today's client in to one account that has conflicts and checks it keeps syncing, never sent one it can't apply. It is generated, and only re-pinned on purpose: `node scripts/pin-client.mjs <commit> <protocol>`. Its header records a hash of the bundled code, and a test fails if that code changes any other way.
- **Regressions**: a test that a real bug once caused says so in a comment.

Things the tests don't cover: the libraries themselves (zod, SQLite), every field of every schema, or rendering.

### Tests that run on a device

Node's SQLite is more forgiving than the phone's: FTS5 is built into Node but has to be switched on for op-sqlite. So CI alone can't prove the storage layer. Two checks run on the simulator or a phone:

- **Debug → Run the storage contract** runs the same contract suite against the real op-sqlite database inside the app.
- **Maestro flows** in `apps/mobile/e2e/` find controls by their accessibility label, the way VoiceOver reads them:

  ```sh
  # A game added to the library survives a force-quit. Runs on a Release build.
  pnpm --filter mobile ios:staging
  maestro test apps/mobile/e2e/smoke.yaml

  # Walks and screenshots every screen in one theme (needs the seeded library).
  maestro test -e THEME=Dark --test-output-dir out apps/mobile/e2e/screens.yaml
  ```

### Other checks

- **Git hooks** (`.githooks/`): Prettier on staged files before a commit, no AI attribution in commit messages, and no push to `main`.
- **Claude Code guard** (`.claude/hooks/guard-bash.mjs`): when an AI agent works in the repo, a hook refuses commands that break the repo's git and workspace rules: a blanket `git add` or `git commit -a`, `--no-verify` or switching the hooks off, force pushes, pushes to `main`, a relative `cd`, and AI attribution in commits. Its tests run with `pnpm exec vitest run .claude/hooks`, and the pre-commit hook runs them whenever the guard changes.
- `pnpm check:secrets` exports the iOS and Android bundles and searches them for the API's secrets, so "secrets never ship to the app" is checked by a tool rather than taken on trust. It runs as its own CI job.
- `apps/mobile/PERFORMANCE.md` records budgets measured on a phone against the 5,000-game seed (cold start, keystroke to results, filter to grid, scroll fps, heap), including the one budget that was missed and why.

---

## How it is put together

```
apps/
  mobile/       Expo Router app (SDK 57): screens, features, UI kit
  api/          Hono API: IGDB proxy with a Postgres cache, email-code auth, sync, poke stream
packages/
  domain/       Entities and rules. Pure TypeScript: no React, no I/O, no clock
  sync/         Hybrid logical clock, ops, per-field merges, the local write path, the sync loop
  sync-server/  The server's door checks and merge, plus an in-memory server for tests
  storage/      StorageAdapter interface; op-sqlite on the phone, Node SQLite in tests
  db-schema/    The phone's SQLite schema and numbered migrations
  contracts/    The wire format shared by the API and the app (zod)
  config/       Shared tsconfig, ESLint and Prettier presets
  test-utils/   Shared test helpers
docs/adr/       Architecture decision records
docs/style-guide.md
                The mobile design system: tokens, components, states
```

Dependencies only point inward: `apps → packages`, never the reverse, and `domain` imports nothing from the other packages. Only the API may import `sync-server`, so server logic never ships in the app. ESLint enforces this (`eslint-plugin-boundaries`). `pnpm lint:boundaries` keeps fixtures that break the rules on purpose and fails if lint ever stops flagging them, so a rule can't be switched off by accident.

**How a write flows.** A screen calls a commit function in `sync`. It checks the change against the domain rules, stamps each changed field with a hybrid logical clock, and in one SQLite transaction writes both the row and an op describing the change into an outbox. Screens subscribe to reactive queries, so the database's copy re-renders on its own. Screens have no other way to write: storage's own write functions were removed.

---

## Decisions, and why

The full reasoning is in [`docs/adr/`](docs/adr). In short:

- **Offline-first, with the phone as the source of truth.** A game logbook is used on the sofa, on a train, in airplane mode. Every read and write is local SQLite, and the network only ever brings in catalog data or (later) other devices' edits. Nothing waits on a spinner.
- **Build the sync engine rather than adopt one** (ADR-010). The data is small: one user's library, which fits whole on a device, so partial replication (the main reason to buy PowerSync or ElectricSQL) isn't needed. Per-field last-writer-wins with hybrid logical clocks (ADR-007, 008) fits it, and correctness rests on the property tests. The ADR is candid that for a team shipping to many users, buying would save months. Here, building it is part of the point: the project is practice in architecture and system design.
- **Sync-ready from the first write.** Every local change already records its clock and its op, even though nothing is sent anywhere yet. Adding sync later is then a transport problem, not a data migration on every phone.
- **IDs are made on the device** (ADR-006). They have to be, because rows are created offline, before any server or sign-in exists. A library entry's id is derived from the game's id, so two phones that add the same game offline end up with the same row, not a duplicate.
- **Validate local writes, never merges.** The status rules (for example, a Completed game can only go back to Playing) apply to what this user is doing now. A merge that rejected a remote state would leave two devices that never agree.
- **op-sqlite rather than expo-sqlite** (ADR-003). It runs queries off the JS thread, so scrolling doesn't stutter, and it lets SQLite's build options be chosen, FTS5 among them, for search on every keystroke. On a 5,000-game library a keystroke reaches local results in 16 ms.
- **Share logic, not UI** (ADR-002). The web app planned for later is its own Next.js app sharing `domain`, `storage` and `sync`. It is not React Native Web. The domain is kept pure so it runs unchanged anywhere.
- **The API is a thin, cached proxy to IGDB** (ADR-015, 016), so the app never holds Twitch credentials. Catalog data lives in Postgres, rate-limited to IGDB's 4 requests per second, with fuzzy matching (`pg_trgm`). User data and catalog data are kept strictly apart.
- **Email codes, not passwords** (ADR-014). Short-lived JWTs, rotating refresh tokens with reuse detection, and tokens kept in the Keychain. Going offline never signs you out.
- **Hono rather than Fastify** (ADR-022): small, built on the web-standard Request and Response, and routes can be tested in memory without a server. Moving to an edge runtime later would mostly be a change of adapter.
- **pnpm and Turborepo** (ADR-001): strict dependency resolution, so packages can't use what they don't declare, plus cached task graphs.
- **Privacy rules set early, because they're cheap now and hard to retrofit.** Note text never leaves the phone except through sync: it is kept out of logs and error reports. Signing out erases the local database rather than just closing it, and the library covers stored for offline use with it. The server will accept only allowlisted columns from a client, and the user id always comes from the token.
- **Poke, then pull** (ADR-011, 012). The server tells an open app only that the account's log has moved on (`{ seq }`, over Server-Sent Events), and the app runs its normal sync. Data keeps one path, so realtime adds no new way for state to change and no new merge. A push notifies through Postgres `LISTEN/NOTIFY`, which every API instance hears, so no broker is needed yet. A stream that drops reconnects, and the first poke on every connection carries the current position, so nothing is missed, only delayed.
- **Old apps keep syncing after a breaking change** (ADR-017). Each request says which protocol the app reads and each op says which schema it is in. The server converts old ops on the way in, keeps only the current version, and serves an app one version behind only what it can apply; an upgraded app re-reads the snapshot. An app older than that stops syncing but keeps working offline. The first breaking change was the rating moving from 0–10 to 0–100; the second, note conflicts (protocol 3), which a protocol-2 app is never sent.
- **No note text lost to a merge** (ADR-009). Two devices that edit the same note's text without seeing each other's edit both keep writing: the later text wins, and the losing one is kept as a note conflict that syncs like any row. A text edit says which text it was built on, and a race is an exact mismatch of that base, never clock order. The user resolves a conflict (keep current, keep the other, or keep both, which adds the other version's missing lines); nothing is resolved automatically.
- **Background jobs in Postgres** (ADR-013). Steam imports run as pg-boss jobs inside the API process, stored in the database we already run, so an import survives a restart and no Redis is needed. Its schema is created by the migration role; the API still can't change the schema.
- **An import never undoes your edits** (ADR-018). Imported games enter the op log like a device's edits, under a node id reserved for imports. A re-import only marks a game as owned on Steam and adds Steam's new playtime to the app's; status, rating and everything else stay as you set them. The Library's Steam chip lists every game you own on Steam; an imported game joins a status chip only once you give it a status, so an import never fills your Backlog; the phone tells them apart by which node last set the status.
- **Few, meaningful tests** over a high count or a coverage target. Rules, invariants as property tests, attacks on every exposed surface, and every real bug pinned.

---

## What is done, and what is not

The project is planned as 15 modules (foundation → domain → storage → sync core → catalog → mobile library → auth → visual design → sync transport → realtime → conflicts → schema evolution → Steam import → stats → web).

**Done:** the foundation, domain model, storage adapter, offline sync core, catalog service, the mobile library app (search, library grid and filters, favourites, game detail, notes, archive), auth, the visual design (image-led covers, Fraunces headlines, frosted chrome, a floating tab bar, and light and dark themes with a switch in Account), and sync between devices: a server op log with push, pull and snapshot, per-field merges on the server with the client's own functions, sync triggers with backoff, a sync status in the Library header and on Account, and library covers stored on the phone (on Wi-Fi, 50 per sync) so they show offline. And schema evolution (ADR-017, above), built ahead of realtime and conflicts since it depends on neither. And realtime pokes (ADR-011, 012): an edit reaches another open device in a couple of seconds. And note conflicts (ADR-009): a note edited on two devices at once keeps both texts, marked on the note and its library cover until the user picks one or keeps both. And Steam import (ADR-013, 018): link Steam from Account and the library imports in the background, keeps importing daily and on Sync, never undoes your edits, and lists the games it couldn't place to match or hide. A staging API runs on Render with Neon Postgres, as a database role that can't change the schema.

**How work is tracked:** each module starts from an approved spec; its tasks are GitHub Issues in a milestone named after it, and an issue is built only once the owner labels it `ready-for-agent` (`docs/agents/`). `CONTEXT.md` is the glossary.

**Not yet:** stats and the web app.

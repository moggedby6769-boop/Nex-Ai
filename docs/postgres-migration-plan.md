# PostgreSQL migration plan

Branch: `postgres-migration`  
Production branch: `nex-fixes` (must remain unchanged until verification).

## Current state

- The application currently opens `data/nex.db` with `better-sqlite3`.
- `DATABASE_URL` is not read by the current database module; adding it in Railway does not switch the application to PostgreSQL.
- The SQLite schema currently declares 49 tables.
- Server routes and realtime code use the better-sqlite3 API extensively (`prepare`, `run`, `get`, `all`, `transaction`).
- SQL uses SQLite-specific features including `?` parameters, `INSERT OR IGNORE`, `datetime('now')`, `PRAGMA`, and `AUTOINCREMENT`.

## Data that must be preserved

The migration must preserve primary keys and relationships for accounts, sessions, device accounts, contacts, chats, members, messages, message reads/reactions, stories, calls, gifts, wallets/ledger, purchases/payments, notifications, moderation history, quiz progress/events, and marketplace orders.

The 49 currently declared tables are:

`quiz_progress`, `quiz_sessions`, `quiz_events`, `quiz_messages`, `system_config`, `email_verifications`, `platform_settings`, `users`, `sessions`, `device_vaults`, `device_accounts`, `password_resets`, `contacts`, `friend_locations`, `contact_requests`, `blocked_users`, `close_friends`, `chats`, `chat_members`, `messages`, `message_deletions`, `message_reactions`, `message_reads`, `poll_votes`, `stories`, `story_views`, `story_reactions`, `calls`, `gifts`, `gift_inventory`, `gift_favorites`, `gift_ownership_history`, `gift_marketplace_listings`, `stars_wallets`, `stars_ledger`, `stars_packages`, `premium_plans`, `store_items`, `user_purchases`, `payment_transactions`, `notifications`, `reports`, `announcements`, `admin_audit_logs`, `moderation_history`, `giveaways`, `giveaway_entries`, `telegram_purchase_orders`, `marketplace_orders`.

## Safe implementation order

1. Keep this branch isolated; do not deploy it to the production Railway service.
2. Implement a PostgreSQL schema matching all current SQLite columns, constraints, indexes, and foreign keys.
3. Add a separate, explicit migration/export command. It must never run automatically during normal server startup.
4. Export a consistent SQLite snapshot and import it in dependency order, preserving IDs and values.
5. Reset PostgreSQL sequences after importing explicit IDs.
6. Add a PostgreSQL data-access layer and convert every SQLite-specific query. Do not silently route production traffic to PostgreSQL while any route still depends on SQLite.
7. Run typecheck/build and integration tests for registration/login, session persistence, account switching, contacts, chats/messages, media metadata, quiz, admin history, wallet/ledger, and marketplace orders.
8. Compare source and destination row counts and key relationships. Keep the SQLite file and uploads untouched as rollback material.
9. Only after all checks pass, schedule a controlled cutover. Keep the production branch and Railway deployment unchanged until explicit approval.

## Non-negotiable safeguards

- Never delete or overwrite `data/nex.db` as part of migration.
- Never run destructive schema resets against either database.
- Never log or commit database credentials.
- Do not claim persistence is fixed merely because a PostgreSQL connection succeeds.
- The Railway variable `DATABASE_URL` is only configuration; it does not change the current SQLite code path.

## Export tool (now available)

The export utility is intentionally separate from server startup and never writes to the source database.

Run it in an environment that has access to the existing SQLite file:

```bash
bun run db:export-sqlite
```

Or choose a destination directory:

```bash
bun run db:export-sqlite ./private-nex-export
```

Set `NEX_SQLITE_PATH` if the database is not at `data/nex.db`. The output contains account and session hashes, so keep the export private and never commit it to Git. The utility stops if SQLite's integrity check fails.

## Implementation audit (2026-12-04)

The first code audit confirms the scope before changing the database driver:

| Module | `db.prepare` calls | `db.transaction` calls |
|---|---:|---:|
| `server/routes/auth.ts` | 39 | 0 |
| `server/routes/social.ts` | 27 | 2 |
| `server/routes/messaging.ts` | 81 | 4 |
| `server/routes/stories.ts` | 19 | 1 |
| `server/routes/economy.ts` | 94 | 8 |
| `server/routes/admin.ts` | 128 | 8 |
| `server/routes/quiz.ts` | 19 | 1 |
| `server/realtime.ts` | 6 | 0 |
| `server/security.ts` | 10 | 0 |

The SQLite schema also contains 17 declared indexes and 33 calls to the SQLite-only `ensureColumn` migration helper. The PostgreSQL schema currently defines 18 indexes to cover the reviewed query paths. Some authentication helpers perform database reads and writes synchronously outside route handlers, so converting only Express handlers would still leave SQLite calls in the request path.

### Required implementation approach

- Use the official `pg` Pool with parameterized PostgreSQL queries.
- Make database operations explicitly asynchronous and propagate `await` through route handlers and helper functions.
- Replace SQLite transaction callbacks with explicit PostgreSQL transactions using one checked-out client per transaction (`BEGIN` / `COMMIT` / `ROLLBACK`).
- Convert SQLite SQL deliberately: positional `?` parameters, `INSERT OR IGNORE`, date arithmetic, generated IDs, boolean handling, and conflict clauses each need reviewed PostgreSQL equivalents.
- Build the PostgreSQL schema in dependency-safe order; the current SQLite schema creates some tables before the tables they reference, which PostgreSQL does not allow for inline foreign keys.
- Keep startup migrations idempotent and non-destructive. Do not create or drop tables based on assumptions about an existing production database.

No runtime database code has been switched in this audit commit. This is intentional: a partial adapter would make the app appear migrated while unconverted synchronous calls still depend on SQLite.

## PostgreSQL schema verification

A standalone check is now available:

```bash
bun run db:verify-postgres-schema
```

It checks that the PostgreSQL DDL declares 51 tables, maps all 49 current SQLite source tables, includes the two PostgreSQL-only Quiz caches, defines 18 indexes and 31 generated identity columns, keeps foreign keys within the declared schema and in dependency-safe order (allowing self-references), and contains no obvious SQLite-only syntax.

This is a static schema check only. It does not connect to Railway, execute DDL, or prove that runtime queries have been ported.

## PostgreSQL connection foundation

- Added `pg` and `@types/pg` to the migration branch dependencies; Bun regenerated and committed `bun.lock` through the isolated lock-sync workflow.
- Added `server/postgres.ts` with a bounded connection pool, safe BIGINT parsing, connection verification, explicit schema initialization, and a transaction helper.
- This module is intentionally not imported by `server.ts`. Startup, API routes, and Railway production remain on SQLite.
- GitHub Actions typecheck and production build passed for the new connection module.
- Next implementation stage: convert authentication/session data access and middleware to async PostgreSQL operations, then continue route-by-route. Do not switch runtime storage until all routes/background jobs are migrated and integration-tested against Railway PostgreSQL.

## Authentication repository progress

- Added `server/postgres-auth.ts` with parameterized PostgreSQL operations for user lookup, registration, wallet/Saved Messages bootstrap, device-vault resolution, session creation, and account listing.
- Registration and session creation use explicit PostgreSQL transactions, so a partial account/session setup is rolled back as one unit.
- SQL uses PostgreSQL placeholders (`$1` etc.), `RETURNING id`, and native timestamp comparisons; no SQLite query syntax is used in this repository.
- GitHub Actions TypeScript check and production build passed for this commit.
- This repository is still not wired into `auth.ts` or `security.ts`. Existing auth endpoints and middleware remain SQLite-backed. Next: port the remaining auth operations and async session middleware, then test the full flow before enabling PostgreSQL at runtime.

## Authentication schema compatibility correction

A deeper comparison of `formatSelfUser`, login status handling, and SQLite `ensureColumn('users', ...)` calls found eight user columns missing from the initial PostgreSQL DDL: `emoji_status`, `profile_color`, `profile_music_json`, `send_sound`, `send_by_enter`, `last_login_at`, `suspended_until`, and `suspension_reason`.

The explicit `initializePostgresSchema(pool)` operation now adds these columns with idempotent `ADD COLUMN IF NOT EXISTS` statements inside the same transaction as base schema creation. It remains opt-in and is not called at server startup. This correction is necessary before auth queries can safely rely on the PostgreSQL schema.

The auth route and security middleware audit also confirmed that login, `/me`, session refresh, account switching/removal, logout, session revocation, password changes, password-reset requests, and email verification all use synchronous SQLite calls. They must be converted as one async request-path workflow; no runtime switch is safe yet.


## Session resolution progress

The isolated PostgreSQL auth repository now also has an async session resolver for bearer-token and active device-vault authentication. It:
- rejects revoked or expired sessions;
- checks that the account is approved;
- automatically clears an elapsed temporary suspension;
- refreshes session expiry and last-seen timestamps;
- expires premium status when its end date has passed;
- includes an async equivalent of the admin-claim-needed check.

These are repository functions only. The existing `security.ts` middleware still uses SQLite and has not been switched. The next safe step is to port the auth routes and middleware together, then run integration tests against a non-production PostgreSQL database.


### Timestamp type correction

The PostgreSQL schema intentionally preserves the application's timestamp columns as `TEXT` for compatibility with existing response shapes. A follow-up review caught comparisons and inserts that still treated those columns as native timestamp values. Auth repository queries now cast stored expiry strings to `timestamptz` for comparisons and cast newly calculated expiry values back to text before storing them. This avoids PostgreSQL text/timestamp operator errors without changing the schema's established data representation.


## Credential lookup and login preparation

The auth repository now includes:
- password-hash verification using the same scrypt format as the existing SQLite implementation;
- normalized phone/username lookup for login;
- reading the registration-approval setting from PostgreSQL with the same default behavior;
- transactional login timestamp updates and refreshed-user retrieval.

A further timestamp audit fixed session-token rotation to cast the stored TEXT expiry to `timestamptz` before comparing it with `NOW()`.

The credential helper commit passed GitHub Actions TypeScript check and production build. The latest timestamp-fix commit is running CI. None of these helpers are connected to the live auth router yet; registration, login, and persistence still require route integration and real PostgreSQL integration tests.


## Async PostgreSQL authentication middleware

Added `server/postgres-security.ts` with PostgreSQL-backed async equivalents for authenticated, administrator, and senior-administrator route guards. The middleware resolves bearer-token or device-vault sessions through the PostgreSQL session repository, preserves the existing CSRF check and vault cookie behavior, and returns a temporary service error if the database lookup fails.

The middleware is deliberately separate from `security.ts`; no existing route or live SQLite middleware has been replaced. It must be exercised against a PostgreSQL test database before any route is switched.


## Isolated PostgreSQL register/login routes

Added `server/routes/postgres-auth.ts` with a router factory that implements PostgreSQL-backed `/register`, `/login`, and `/me` endpoints. It reuses the existing phone/username normalization and password-hash format, preserves pending/rejected/suspended account behavior, creates a PostgreSQL session and device-vault attachment transactionally, and returns the same general user/account response structure.

The router is not mounted in `server.ts`; the existing production routes continue using SQLite. The new router requires TypeScript/build verification and PostgreSQL integration tests before it can be enabled. Admin notifications and the remaining account/session/password endpoints are not yet ported.


## Shared auth utilities

Extracted the existing scrypt password hash/verification implementation into `server/password.ts`, while preserving the original exports from `db.ts` for existing SQLite callers. The PostgreSQL auth router now imports the shared password helper directly rather than importing it through the SQLite database module. The super-administrator phone constant was also moved to `server/auth-constants.ts` and re-exported from `db.ts` for compatibility; the PostgreSQL router reads the shared constant without opening the SQLite database module.


## Database-independent auth primitives

Added `server/auth-shared.ts` for rate limiting, phone/username normalization, token generation and hashing, cookie parsing/setting, development-code gating, and CSRF checks. The isolated PostgreSQL router and middleware now import these primitives directly rather than importing runtime helpers from `security.ts`, which imports the SQLite database module. The middleware retains only a type-only reference to the existing request type.

GitHub Actions run `47312008647` passed both the TypeScript check and production build for this decoupling change. The live app is still SQLite-backed; the PostgreSQL router remains unmounted. This is a dependency-isolation milestone, not proof of a completed migration.


## Expanded PostgreSQL authentication endpoints

The isolated PostgreSQL router now also contains async equivalents for administrator portal login, administrator bootstrap status/claim, account switching/removal, logout, active session listing/revocation, password changes, password-reset requests, and email-verification request/confirmation/status. These endpoints use parameterized PostgreSQL queries and the shared database-independent auth primitives.

GitHub Actions run `47312281338` passed TypeScript and production build after these additions. This remains compile/build verification only: the PostgreSQL router is still not mounted, and the endpoints have not yet been exercised against a live PostgreSQL test database. The full app still uses SQLite for runtime requests.


## PostgreSQL integration test: schema correction

The first real PostgreSQL 16 run exposed a schema/index mismatch: the generated schema created an index referencing `messages.client_msg_id`, but the source SQLite `messages` table has no such column. Added the compatibility column explicitly and indexed `(chat_id, sender_id, client_msg_id)`. The current PostgreSQL schema is 51 tables: the 49 SQLite source tables plus two Quiz cache tables.


## PostgreSQL auth and messaging integration verification

GitHub Actions run `47314021430` completed the PostgreSQL 16 integration suite successfully after adding an idempotent `ALTER TABLE messages ADD COLUMN IF NOT EXISTS client_msg_id TEXT` compatibility step. TypeScript check and production build also passed in the same run.

The integration test now exercises registration, login, persistent sessions, two accounts attached to one device vault, account switching, Saved Messages, private chats, group creation, public channel creation/discovery/subscription, message sending and deduplication, history retrieval, reactions, edits, cross-connection persistence, email-verification request/status, and password changes.

This confirms the isolated PostgreSQL auth and covered messaging flows against a disposable PostgreSQL 16 CI database. It does **not** mean the live NEX app has been migrated: `server.ts` still mounts the SQLite-backed routers, and the PostgreSQL routers remain intentionally unmounted. Later sections record the additional stories, economy, admin, Quiz, realtime and route-parity work. Full endpoint-level authorization/side-effect parity and scheduled-message dispatch still require further review before cutover.


## PostgreSQL messaging coverage

Added an isolated `server/routes/postgres-messaging.ts` router with PostgreSQL-backed chat list, Saved Messages, private/group/channel creation, public-channel discovery, subscribe/unsubscribe/invite joining, chat preferences/customization, chat details/settings, member management, message history/send/edit/delete/reactions/pinning/poll voting, and read receipts. The module uses PostgreSQL auth middleware and parameterized queries; it does not import the SQLite-backed realtime or security runtime.

The PostgreSQL 16 CI integration suite now exercises auth/session persistence plus Saved Messages, private/group/channel creation, channel discovery/subscription, message send/history/deduplication/edit/reactions/read receipts, and persistence through a second database connection. Verification passed TypeScript, production build, and PostgreSQL integration tests. The new messaging router remains isolated and unmounted; realtime websocket delivery, scheduled-message dispatch, and remaining messaging endpoints still need porting and tests.


## PostgreSQL Quiz, economy and administration coverage

Added an isolated PostgreSQL Quiz router for learning-session time, quiz events, progress persistence, unread quiz messages, leaderboard, vocabulary cache/generation fallback, practice cache and homework checks. The integration mode disables outbound Gemini calls and verifies the offline vocabulary fallback.

Added PostgreSQL marketplace and wallet routes, plus administrator economy controls for Stars packages, Premium plans, payment records, manual Telegram orders, Stars ledger adjustments and Premium grants. Added the core administrator router for dashboard metrics, registration history, user search, approval/rejection/status/verification/role changes, platform settings, reports, audit logs, student activity, teacher messages, user details, session management, announcements and administrator password resets.

The PostgreSQL 16 integration suite now passes auth, chat/messaging, contacts/profile, stories, marketplace, wallet, Quiz, admin dashboard/economy, teacher tools, user details, sessions and announcements. TypeScript and production build also pass. These routers remain isolated from the live SQLite runtime; they have not yet been mounted in the production server.


## Additional PostgreSQL profile/search and admin verification

The PostgreSQL social router now includes privacy-aware public user profiles with mutual contacts/groups, private-chat lookup, shared media and displayed gifts. Global search covers users, contacts, chats, public communities and messages. Integration coverage verifies user search, message search and profile relationships.

The PostgreSQL admin core now includes teacher/student progress views, student activity details, teacher messages, user details, moderation history, active-session inspection/revocation and announcements in addition to dashboard, settings, reports and registration moderation. The CI test suite has passed after these additions, including TypeScript, production build and the PostgreSQL 16 integration workflow.


## PostgreSQL route parity and staging runtime (2026-12-04)

The isolated PostgreSQL route implementations now cover the current authentication, social, messaging, stories, economy, admin, media, and quiz route sets. Integration coverage includes account/session persistence, private and group messaging, story privacy/replies, media authorization, gift inventory/transfers/resale, Stars and Premium purchases, signed payment callbacks, admin moderation, and quiz workflows.

A separate server-postgres.ts entry point and start:postgres command are available for staging only. It:
- verifies DATABASE_URL and initializes the PostgreSQL schema;
- mounts the PostgreSQL route modules and PostgreSQL WebSocket server;
- mounts the economy router before authenticated routers so signed provider webhooks remain reachable;
- runs the configured registration auto-approval task;
- serves the existing built frontend without importing the SQLite database module.

The normal start command and server.ts remain SQLite-backed. Do not change Railway's production start command or merge this branch without explicit approval.

## Explicit SQLite export import

The importer is separate from server startup and defaults to a dry run:

~~~bash
bun run db:export-sqlite
bun run db:verify-sqlite-export
bun run db:init-postgres
bun run db:import-postgres
~~~

The export verifier checks the manifest, schema metadata, row counts, and SHA-256 checksum of every table file before import. The schema initializer creates missing PostgreSQL tables and indexes without deleting data. The importer dry run reports the dependency-ordered table plan and writes no rows. To execute, first point DATABASE_URL at a fresh, empty PostgreSQL database and use:

~~~bash
bun run db:import-postgres -- --execute
~~~

The importer refuses to run if any PostgreSQL application table already contains rows. It requires the exact reviewed 49-table SQLite source set and exact source/target column parity, preserves IDs, follows PostgreSQL foreign-key dependency order, resets identity sequences, and verifies imported row counts inside the same transaction. A failure rolls the import back. SQLite export files contain private account and session hashes; keep them outside Git and restrict access.

The importer has not been run against the production SQLite database or Railway PostgreSQL service. Keep data/nex.db and the uploads directory untouched as rollback material.


## SQLite-to-PostgreSQL import safeguards and test coverage

- The export format is version 3 and records a SHA-256 checksum for every table JSON file. Both the standalone export verifier and importer validate each checksum; the importer checks again inside the import transaction immediately before reading each file.
- Export file names must exactly match their table names, be unique, and resolve to regular non-symlink files. This prevents accidental file substitution and symlink-based reads during import.

- The importer now requires the exact reviewed set of 49 SQLite source tables. Missing, duplicate, or unexpected source tables stop the import rather than silently omitting data.
- Every manifest row count and JSON file is validated before connecting to PostgreSQL. File names must be plain JSON basenames within the export directory.
- The target must contain zero rows in every PostgreSQL schema table. The importer repeats this check after acquiring exclusive table locks inside its transaction.
- Import is dependency-ordered, preserves explicit IDs, resets identity sequences, and verifies imported row counts before commit.
- PostgreSQL CI now tests a complete 49-table export fixture in a separate disposable database. Coverage includes dry-run non-mutation, users and sessions, device vault/account relationships, chats and members, messages/replies, identity sequence advancement, and refusal to import into a non-empty target.
- The import integration test database is created and dropped by the test itself; it does not share data with the auth integration suite.


## API route parity audit

A static method/path comparison between the SQLite routers and their PostgreSQL counterparts found matching route declarations across all seven domains:

| Domain | SQLite routes | PostgreSQL routes |
|---|---:|---:|
| Authentication | 16 | 16 |
| Social and contacts | 17 | 17 |
| Messaging | 27 | 27 |
| Stories | 13 | 13 |
| Economy | 26 | 26 |
| Administration (admin + admin-economy routers) | 47 | 47 |
| Quiz | 12 | 12 |
| **Total** | **158** | **158** |

The comparison is enforced by `db:verify-postgres-route-parity` in CI. It found no missing or extra method/path declarations and no duplicate declarations after removing a redundant PostgreSQL admin audit-log route. This is a route-surface check only; it does not prove identical authorization, response shapes, side effects, or full endpoint behavior. Those still require endpoint-level integration coverage and review.


## Final staging CI coverage checkpoint

GitHub Actions run `47340604198` passed all current PostgreSQL staging checks on the isolated migration branch:

- schema structure and exact SQLite/PostgreSQL column parity;
- all 158 API method/path declarations;
- PostgreSQL 16 schema initialization;
- TypeScript and production build;
- PostgreSQL server health/startup;
- auth, account/session, route-domain integration tests;
- WebSocket authentication, online presence, typing updates and offline presence;
- SQLite export import dry-run and execution fixture, foreign-key relationships, reply links, identity sequence reset, and non-empty-target refusal.

This is a green staging verification checkpoint, not a production cutover. The PostgreSQL routers remain unmounted in `server.ts`; no Railway production switch or merge has been performed. A real export from the production SQLite file and a controlled test import into a separate Railway PostgreSQL database remain outstanding.


## Latest staging verification (2026-12-04)

GitHub Actions run `47342065133` passed on commit `ce7a2c2`. All 13 verification steps completed successfully, including PostgreSQL schema verification, 158-route parity, schema initialization, TypeScript, production build, PostgreSQL runtime smoke, auth integration, and SQLite import integration.

The import tests now also reject malformed manifests, including unsafe export filenames, duplicate table declarations, and missing source tables. This is still disposable-fixture CI: it does not access the production SQLite file or Railway PostgreSQL. Production remains on SQLite and no cutover has been authorized.

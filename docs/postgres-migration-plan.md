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

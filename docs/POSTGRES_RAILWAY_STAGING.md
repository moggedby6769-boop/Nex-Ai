# NEX PostgreSQL Railway staging checklist

This procedure creates a separate staging service. It must not modify the existing production service.

## Before starting

- Keep the production service on branch `nex-fixes` with its existing start command.
- Keep the PostgreSQL migration code on branch `postgres-migration`.
- Do not merge the migration branch or change the production service's branch, start command, variables, or volume.
- Use a separate Railway PostgreSQL database for staging. Never point staging at a production database.
- Do not paste database URLs, passwords, cookies, or export files into chat or Git.

## Create an isolated staging service

1. In the existing Railway project, create a **new service from the GitHub repository** `moggedby6769-boop/Nex-Ai`.
2. Select branch `postgres-migration`.
3. In the new service's Settings, set the start command to `bun run start:postgres` (or `npm run start:postgres` if that is the configured package manager).
4. Add a reference variable named `DATABASE_URL` pointing to the **staging PostgreSQL service's** `DATABASE_URL`. Use Railway's variable reference picker; do not copy credentials into source code.
5. Ensure the service has `NODE_ENV=production`. Railway provides `PORT`; do not hardcode it.
6. Deploy only this new staging service.

## Safe first boot

The PostgreSQL staging server verifies the connection and initializes missing schema objects. It does not import SQLite data automatically.

Check the staging service's `/api/health` endpoint. A successful response should report `ok: true` and `database: postgresql`.

Do not run `db:import-postgres -- --execute` yet. First create and verify a private export from the source SQLite database, then run the importer in dry-run mode against a fresh, empty staging database. Execute an import only after reviewing the dry-run output and confirming the target is the disposable staging database.

## Post-import validation

- Compare all 49 source-table row counts with imported counts.
- Confirm users, sessions, device accounts, contacts, chats, members, messages, replies, quiz progress, wallet ledger, and marketplace orders retain IDs and relationships.
- Test registration/login, refresh persistence, account switching, messaging, media access, stories, Quiz, admin permissions, and WebSocket presence.
- Verify uploads separately; the SQLite export contains database rows, not the uploaded media files.
- Keep the original SQLite database, uploads, and verified export unchanged as rollback material.

## Cutover is a separate approval

A green CI run or successful staging deployment does not authorize production migration. Production remains on SQLite until the owner explicitly approves a planned cutover after backup, data comparison, full staging smoke tests, and a documented rollback rehearsal.

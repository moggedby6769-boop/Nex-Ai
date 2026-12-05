# NEX: persistent storage and session setup

## Why this matters

NEX stores accounts, chats, Quiz progress, purchase requests, and other application data in SQLite. Uploaded avatars and media are stored separately. The server already supports persistent paths through `NEX_DATA_DIR` and `NEX_UPLOADS_DIR`.

A Railway redeploy does **not** make the container filesystem persistent. If these paths point to the container's ordinary filesystem, data can disappear when Railway replaces the container.

## Railway setup

1. Open the NEX service in Railway.
2. Open **Settings → Volumes** and add a Volume mounted at `/data`.
3. In the service's **Variables**, set:
   - `NEX_DATA_DIR=/data`
   - `NEX_UPLOADS_DIR=/data/uploads`
4. Keep the service at one replica while using the local SQLite database.
5. Redeploy and verify that the service starts successfully.

The server creates the database and uploads directories when they do not exist.

## Important: preserve existing data

Do not simply change the two variables if the current production database contains accounts or messages that must be kept. First make a backup of the existing `data/nex.db` and the `uploads` directory, then copy them into the mounted volume before switching the environment variables. Keep the backup until the new deployment has been verified.

SQLite may create `nex.db-wal` and `nex.db-shm` while running. Use a SQLite-consistent backup or stop the service before copying the database files.

## Sessions

NEX uses server-side opaque sessions stored as hashes in SQLite and a 30-day HttpOnly device-vault cookie. Authenticated activity now extends the session expiry and refreshes the cookie, so active users do not hit a fixed 30-day logout. This is a rolling server session, not a JWT access/refresh-token implementation.

## Verification checklist

- Sign in, refresh the page, and confirm the account remains signed in.
- Send a test message and complete a Quiz question.
- Redeploy the service.
- Confirm the message and Quiz progress are still present.
- Confirm uploaded avatars/media still load.
- Check Railway logs for SQLite or filesystem permission errors.

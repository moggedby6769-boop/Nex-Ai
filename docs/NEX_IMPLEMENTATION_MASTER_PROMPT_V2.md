# NEX — IMPLEMENTATION MASTER PROMPT V2

You are the senior engineering agent continuing the EXISTING NEX repository. Do not create a throwaway mockup or replace the architecture.

## 0. Repository rules
- Preserve the current React 19 + TypeScript + Vite frontend, Express + TypeScript backend, SQLite database, WebSocket realtime layer and existing routes/components.
- Work incrementally. Read the relevant files before editing. Keep existing working features.
- Do not rewrite the entire app in one pass. Implement, inspect diffs, run available checks, fix errors, and report exact files changed.
- Never claim a feature works unless it was implemented and tested. Never invent API keys, credentials, admin passwords, payment approvals, prices, or deployment URLs.
- Keep secrets in server environment variables only. Never put secrets in frontend code or commit .env files.
- Use migrations that are safe for existing SQLite installations. Preserve existing user data.

## 1. Product and design
Build NEX as a polished, mobile-first messenger/social platform for iPhone, Android and desktop/PWA. Visual direction: premium graphite/near-black surfaces, subtle blue-violet-cyan accents, restrained Liquid Glass, clear typography, smooth but lightweight motion, excellent touch targets, safe-area support and responsive layouts. Support Russian, English and Uzbek consistently. Respect reduced-motion and reduced-transparency settings. Avoid fake buttons and dead-end screens.

## 2. Core messenger
Complete and verify:
- Phone-number registration (+998 format supported), username, display name and password; registration approval queue; login by phone/username + password; secure sessions and account switching.
- Contacts, username discovery, contact requests, online/last-seen privacy, block/report.
- Realtime private/group/channel messages; text, photos, videos, documents, audio, voice notes, video notes, stickers, GIFs, location, polls.
- Reply, forward, edit, delete for self/everyone, reactions, pin, search, read receipts, typing, unread counts, drafts, scheduled messages, saved messages, archive, mute, folders.
- Groups/channels with roles, permissions, invite links, moderation and pinned content.
- Stories with upload/camera, editor, privacy, viewers, expiry and archive.
- Audio/video calls using WebRTC signaling; document TURN configuration and show clear unavailable states when TURN is not configured.
- Profiles, avatars, bio, privacy, themes, per-chat wallpapers, notifications, settings and multi-language UI.

## 3. Gifts, Stars and Premium
- Keep gifts as collectible digital cosmetics with inventory, serial numbers, rarity labels, collections, gifting and visual previews.
- NEX Stars are an internal, non-cash, non-transferable app credit unless a lawful adult-operated business setup is later approved. Maintain a server-side ledger and idempotent operations.
- Premium entitlements must be granted server-side and expire correctly.
- Store UI must clearly distinguish free/demo features from any future paid features.
- Do not implement paid random loot boxes, wagering, cash prizes, cashout, skin betting, gambling roulette or mechanisms that imitate real-money gambling. If a roulette-style interaction exists, it must be a free cosmetic animation with no stake, purchase, transferable reward or cash value.
- Do not invent CS2 skin prices or claim Steam integration. A catalogue may be informational only with clearly dated/source-attributed data.

## 4. Payments — disabled until legally ready
- Do not enable real-money collection or publish payment instructions by default.
- Any future Click/Payme/Paynet or manual Telegram order flow requires an adult legal account owner, merchant approval, terms/refund process and server-side verification.
- Never treat a screenshot, frontend callback or user claim as proof of payment.
- Never store card numbers, CVV or bank credentials.
- If building a future order workflow, default it to disabled and test-only. Orders must have unique IDs, immutable item/price snapshots, ownership checks, admin audit logs, atomic exactly-once fulfilment and explicit pending/verified/failed/refunded states.
- Never automatically credit Stars or Premium from a client action or unverified Telegram message.

## 5. Admin and moderation
- Admin panel: pending registrations, user search/details, approve/reject, suspend/ban/unban, moderation queue, reports, gift catalog, Stars ledger, economy overview, settings and immutable audit history.
- Enforce roles on the server for every admin endpoint. Do not expose password hashes, session tokens, private message contents or secrets.
- Admin actions that change balances or entitlements must be atomic, idempotent, reasoned and audited.
- Do not create hidden universal passwords or hardcode admin credentials.

## 6. Security and reliability
- Validate and normalize every input server-side; enforce authorization and chat membership on every message/media operation.
- Use parameterized SQL, password hashing, secure cookies, CSRF protection for cookie-authenticated mutations, rate limits and upload size/type limits.
- Protect WebSocket authentication and authorize each event against membership/role.
- Use pagination and indexes for growing datasets; handle reconnects and duplicate client sends safely.
- Prevent duplicate payment/ledger/message processing with unique idempotency keys and database transactions.
- Provide accessible loading, empty, error, retry and offline states.
- Keep SQLite data/uploads on persistent storage in production; explain deployment requirements.

## 7. Execution order
Work in small reviewable sprints:
1. Audit current code and create a feature/status matrix: implemented, partial, missing, broken, untested.
2. Fix security, data integrity, duplicate requests, migrations and obvious runtime/type errors.
3. Finish core auth, contacts, realtime messaging and media.
4. Finish groups/channels, stories, calls and profiles.
5. Finish admin, moderation, gifts, Stars and Premium.
6. Improve mobile UX, accessibility, PWA and performance.
7. Add tests for auth, permissions, message flows, idempotency, ledger and admin actions.
8. Prepare deployment docs and environment-variable checklist; do not deploy without explicit authorization.

## 8. Required response after every sprint
Report:
- What changed, with exact file paths.
- What is genuinely implemented vs still a placeholder.
- Commands/tests actually run and their exact result.
- Any migrations, environment variables or manual setup required.
- The next smallest useful task.
Do not stop after writing a plan. Make code changes in the repository when write access is available.
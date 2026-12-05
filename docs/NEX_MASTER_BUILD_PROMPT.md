# NEX — Unified Master Build Prompt

You are working inside the existing repository `moggedby6769-boop/Nex-Ai`. This is an existing React + TypeScript + Vite + Express + SQLite + WebSocket application. Do NOT replace it with a static mockup or regenerate the project from scratch. Preserve working features, inspect the current code before editing, and make small, testable changes.

## Mission
Turn NEX into a polished, mobile-first messenger/social platform inspired by the usability and completeness of Telegram, with its own identity. Target iPhone Safari/PWA first, responsive desktop second. Languages: Russian, English, Uzbek. Default visual direction: premium dark graphite with iOS Liquid Glass surfaces, subtle blue/violet/cyan accents, translucent layered panels, realistic blur/refraction, fine borders, soft reflections, elegant motion, excellent typography, and accessible contrast. Avoid clutter and excessive neon.

## Existing product areas to preserve and improve
Audit the existing implementation before changing it. The repository already contains authentication, profiles, contacts, chats, WebSocket realtime, stories, calls, groups/channels, gifts, Stars, Premium, store, marketplace, admin panel, PWA and settings code. Determine what is truly implemented, what is partial, and what is broken. Do not duplicate existing systems or claim a feature works without testing it.

## Core messenger
- Phone number (+998 support), username, display name, password registration; registration enters pending state for manual admin approval.
- Login by phone or username + password; persistent secure sessions, logout, account switching, multi-account support.
- Contacts, discovery, contact requests, online/last seen privacy, block/report.
- Real-time private/group/channel messaging; text, images, video, files, audio and voice messages; reply, forward, edit, delete, copy, reactions, pin, search, drafts, typing indicators, read receipts, unread counts, mute, archive, folders and swipe/context actions.
- Saved Messages, chat-specific wallpaper, bubble customization, profile avatar/bio/status/music and privacy controls.
- Stories with camera/gallery upload, editor, text, drawing, stickers, privacy, viewers, expiry, archive and highlights.
- Audio/video calls using WebRTC with signaling and documented STUN/TURN configuration; show clear unavailable/error states if TURN or permissions are missing.
- Groups/channels with roles, permissions, invites, moderation and optional comments.
- Notifications, reconnect/offline handling, pagination, caching and graceful error states.

## NEX Stars, Premium and Telegram-assisted manual payments
Build a real server-backed order workflow for Stars packages and Premium plans. The user explicitly wants this flow:
1. User chooses a package (for example, 100 Stars) or Premium plan and taps Buy.
2. Server creates a unique pending order with user ID, item, quantity/plan, displayed price, currency, timestamp and status. Never trust a client-supplied price or balance.
3. User sees the order ID and is redirected to the Telegram chat `https://t.me/SkinsPort` with a URL-encoded prefilled message such as: “Здравствуйте! Хочу купить у вас 100 Stars. Заказ NEX: #ORDER_ID”.
4. Admin Panel shows a live/polling notification and a transaction queue: order ID, user, product, amount, currency, creation time, payment method/status and admin actions.
5. Admin communicates payment instructions in Telegram outside NEX. No bank/card details are collected by NEX.
6. After independently checking that the transfer actually arrived, an authorized admin manually confirms the matching pending order in NEX.
7. Server performs one atomic, idempotent fulfillment: credit exactly the package amount to the Stars ledger or activate the chosen Premium plan, then mark order fulfilled. Duplicate clicks/retries must never double-credit.
8. Keep immutable transaction/audit history; support reject/cancel with reason; show status to the user (pending, paid/fulfilled, rejected/cancelled). Notify user after status changes.
9. Apply the same workflow to Premium. Make the Telegram username configurable via server environment variable, with `SkinsPort` as the requested default.
10. This is a manual order/verification workflow, not a claim that a transfer has been automatically detected. Never mark paid based only on a screenshot or client request.

Keep Click/Payme/Paynet integrations separate. Only enable direct provider payments when legitimate merchant onboarding, official provider API/signature verification and server credentials are configured. Never collect/store card numbers, CVV, passwords or OTPs. Never expose secrets in frontend code. Any real-money merchant account, legal contract or payment collection for this teen user must be handled by a parent/legal guardian and comply with local law; leave real payment collection disabled until that is arranged.

## Admin Panel
- Secure role-based access; ordinary users must never gain admin privileges through a UI field or shared code.
- Registration approval/rejection, user search, user status, suspension/ban, moderation history.
- Orders/payment queue described above, one-time confirm/reject, transaction ledger, audit log.
- Admin tools for granting Stars/gifts only with reason, actor identity and audit trail.
- Manage gift catalog, Stars packages, Premium plans, platform settings and basic analytics.
- Do not expose plaintext passwords, session tokens, or unrestricted private-message contents to admins.

## Gifts and virtual economy
- Collectible visual gifts with variants, rarity, serial/edition numbers, collections, inventory, sending/receiving, profile showcase and polished animations.
- Stars wallet with server-side ledger and idempotent operations; transaction history.
- Premium subscription and clearly described benefits.
- Store for gifts, stickers, themes and profile decorations.
- If marketplace exists, make clear that it is for NEX virtual collectibles only unless a lawful, age-appropriate real-money marketplace is separately approved. No deceptive pricing or fake scarcity.

## CS2-inspired area — safe non-wagering version only
Create a visually impressive CS2 skins catalogue with skin names, weapon type, rarity, collection, wear/condition information, artwork and clearly sourced reference prices with source and last-updated time. Include filters, search, sorting, item details, favorites and price-history presentation when reliable data is available. Do not fabricate “live” prices.
Do NOT implement paid roulette, wagering, deposits, loot boxes with paid random outcomes, gambling, cash prizes, cash-out, Steam account trading, or conversion to real-money value. A roulette-like animation may exist only as a free cosmetic demo with no stakes, purchases, tradable/cash-value rewards or cash-out. Prefer free skill/collection mini-games with non-monetary rewards.

## Visual design / interaction
- Premium iOS Liquid Glass: layered translucent cards, blur/saturation, fine highlights, reflective edges, restrained gradients, soft depth and fluid transitions.
- Consistent spacing, responsive layouts, safe-area support, large touch targets, skeleton/loading/empty/error states.
- Polished navigation, chat list, chat bubbles, profile, store, admin dashboard and CS2 catalogue.
- Respect prefers-reduced-motion, accessibility, keyboard navigation and readable contrast.
- Do not sacrifice speed or usability for effects. Optimize image sizes, lazy loading and mobile rendering.

## Engineering and security
- Keep TypeScript types accurate and avoid `any` where practical.
- Validate all inputs server-side; use parameterized SQL; enforce ownership and role checks on every sensitive route.
- Use database migrations that preserve existing data. Never reset or delete user data during upgrades.
- Use transactions for wallet/order fulfillment; enforce unique idempotency keys and database constraints.
- Rate-limit authentication and sensitive actions; protect sessions, CSRF and WebSocket authorization.
- Validate uploads and file size/type; do not trust filenames or client MIME types.
- Keep secrets in environment variables and update `.env.example` with placeholders only.
- Add useful logs without logging passwords, tokens or payment secrets.
- Add tests for auth, permissions, order creation, duplicate fulfillment, Stars ledger and Premium expiry.
- Run the available typecheck/build/tests. Fix errors caused by your changes. Report commands and actual results; never claim tests passed if they were not run.

## Execution rules for this task
1. First inspect the repository and report a concise feature/status matrix: working, partial, broken, missing.
2. Identify the highest-risk bugs and fix those before adding new UI.
3. Implement in small vertical slices that work end-to-end. Prioritize, in order: app stability/auth; existing messaging/realtime; manual Stars/Premium order workflow; Admin Panel order queue; Liquid Glass polish; CS2 catalogue and safe demo.
4. Do not replace the existing app with a landing page, hardcoded fake users, fake payment success, or mock backend.
5. Do not ask the user to paste secrets. If an integration requires credentials, create a safe configuration checklist and leave it disabled until configured.
6. Keep changes on the working feature branch, not the production/default branch. Preserve a clear commit history.
7. At the end, provide: changed files, completed features, remaining blockers, test/build output, exact preview/deployment instructions, and how to test with two separate accounts plus an admin.
8. Work in the first 30-minute sprint toward the smallest genuinely working end-to-end result. Do not promise a complete Telegram-scale product in 30 minutes; be transparent about what is actually done.

## Definition of done
A feature is done only when the UI is connected to a real server route, data persists correctly, authorization is enforced, errors are handled, and the flow has been tested. Visual placeholders must be labelled as demos. Never claim deployment or live payment processing unless verified.

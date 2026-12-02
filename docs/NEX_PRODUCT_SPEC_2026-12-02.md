# NEX — Product & Engineering Specification
Updated: 2026-12-02

## Product direction
NEX is an existing messenger/social application. Preserve the current React + TypeScript + Vite frontend, Express backend, SQLite database and WebSocket layer. Extend the current code; never regenerate the app from scratch or replace working screens with a static mockup.

Use Telegram as the interaction and information-architecture reference: chats are the default landing screen; familiar chat list, stories tray, search, folders, contacts, profile/settings, groups, channels, media sharing and calling. Do not copy Telegram branding, assets, source code or proprietary UI assets. Keep NEX identity.

Visual direction: premium dark graphite Liquid Glass with restrained blue/violet/cyan accents, crisp typography, subtle translucency, refined motion, accessible contrast, iPhone-first safe areas and responsive desktop. Keep the current UI's working behaviors.

## Navigation
- Regular user: exactly 4 bottom destinations — Contacts, Chats, DEP, Profile.
- Admin/moderator: exactly 5 — Contacts, Chats, DEP, Profile, Admin.
- Chats remains the default screen after login, matching the familiar Telegram flow.
- Profile replaces the current Settings destination in the bottom navigation. Settings remain accessible from the user's own profile.
- Hide the bottom navigation while an individual chat is open on mobile, preserving current Telegram-like behavior.
- Admin destination is rendered only for authorized roles; server-side authorization remains mandatory.

## Core messenger
Preserve and complete existing features:
- Phone registration (+998), username, display name and password; pending registration queue and manual admin approval.
- Login by phone or username + password, secure sessions, logout, account switching and multiple accounts.
- Contacts, discovery, contact requests, presence/last-seen privacy, block and report.
- Realtime private/group/channel messaging; text, images, video, documents, audio, voice notes, video notes, stickers, GIFs, location and polls.
- Reply, forward, edit, delete, reactions, pin, search, drafts, typing, read receipts, unread counts, archive, mute, folders and saved messages.
- Group/channel roles, permissions, invites, moderation and comments.
- Stories with camera/gallery, editor, stickers, drawing, privacy, viewers, expiry and archive.
- WebRTC audio/video calls with explicit setup/error states if camera/microphone/TURN is unavailable.
- Profiles, avatars, bio, status, profile music, privacy, themes, chat wallpapers, notifications and multilingual RU/EN/UZ UI.

## NEX Stars and DEP balances
There are two distinct concepts:
1. NEX Stars: one stable internal virtual-credit balance. Stars do not fluctuate with market prices. The same Stars balance is visible from the Profile and DEP areas. Use it for eligible NEX virtual items and features.
2. DEP money balances: separate currency-denominated balances (UZS, USD and RUB) shown only inside the DEP area. Never merge these with Stars or silently convert between them. Show currency code beside every amount and preserve a transaction ledger.

Any real-money deposits, withdrawals, cash-out, peer-to-peer cash transfers, or monetized marketplace must remain disabled until an adult legal operator has completed the required business, age, payment-provider and local-law arrangements. Do not imply a balance is withdrawable or redeemable unless that is actually supported and legally approved. No card details, CVV, bank passwords or OTPs are collected in NEX.

## DEP information architecture
DEP is a dedicated area containing:
- Games and non-wagering mini-games.
- CS2 skin catalogue with weapon, skin, rarity, wear/condition, collection, search, filters, favorites and item detail.
- Reference market price and history for CS2 skins, with source attribution, currency and last-updated timestamp. Refresh target is once per minute only when a trustworthy provider permits it; cache results, respect provider limits and show stale/unavailable states. Never invent prices or scrape private chats / restricted sources.
- User inventory and collection views.
- Telegram Gifts and NEX collectible/NFT-style cosmetic gifts.
- Marketplace for eligible digital collectibles. Users may list NEX/Telegram-style gifts for Stars; NEX Store can also list platform-owned catalog items. Listings need ownership checks, fixed asking price, listing state, immutable trade history and atomic fulfillment.
- Upgrade and roulette-like features only as free, non-wagering cosmetic/skill experiences. No entry fee, stake, paid random outcome, cash-value prize, cashout or odds-based money multiplier. A free animation must not alter a money balance or create a redeemable reward.
- Unified Stars display and separate DEP currency balances.
- Purchase, listing, trade and credit history.

CS2 reference-price data is informational and is not itself a cash balance. Real-money CS2 skin sales, escrow, Steam transfers and money withdrawals are gated off pending lawful adult-operated arrangements and a verified supported integration. Do not claim Steam Trade API access exists until implemented and tested. Manual submissions require clear review state and must not be presented as completed ownership transfer until independently verified.

## Store and Telegram-assisted order requests
- NEX Store may present Stars packages, Premium and digital gifts.
- The requested contact flow is through the Telegram account @SkinsPort: create a unique pending request server-side, show request ID and a prefilled Telegram message, then allow an authorized adult operator to verify any external payment independently.
- Do not mark a request paid from a screenshot, user claim, Telegram deep-link opening or client callback.
- Fulfillment, if legally enabled, must be server-side, atomic, idempotent and audited. Duplicate admin clicks must not double-credit.
- Do not enable real-money collection or crediting by default. Click/Payme/Paynet integrations are not part of the requested current flow and must not be exposed as active checkout options.
- Keep all prices server-authoritative; never trust a client-supplied amount.

## Profile and settings
- Own profile: avatar, cover, display name, username, bio/status, verification/Premium markers, Stars balance, DEP shortcut, inventory, collectible showcase, achievements and activity history.
- Public profile visibility is controlled by privacy settings. Users choose which optional profile sections are visible.
- Settings are opened from the profile and include account/security, email verification, privacy, devices/sessions, appearance, notifications, language, storage and help.
- Email verification request flow: user submits email; Admin Panel displays a pending request; server generates a short-lived, single-use code and stores only a secure hash; authorized admin may open a prefilled email composer to send it manually. Opening a composer does not send mail. Rate-limit requests and attempts; expire and consume codes once. Do not display plaintext codes in ordinary admin lists or logs.

## Admin panel
- Role-protected admin area, visible as the fifth navigation destination only for authorized roles.
- Registration approvals/rejections, user search/details, account status, suspend/ban/unban and moderation history.
- Email verification requests and status.
- Telegram order request queue, only if the adult-operated manual payment workflow is enabled.
- Stars ledger and audited manual adjustments with reason; collectible catalog management; Premium plans; platform settings; announcements; reports; analytics; immutable audit trail.
- Never expose plaintext passwords, session tokens, private-message contents or secret verification material.
- Every privileged endpoint must enforce role checks on the server, not merely hide UI.

## Engineering rules
- Inspect before editing. Preserve existing architecture, database data and working routes/components.
- Use safe additive SQLite migrations; never reset production data.
- Validate every input on the server, use parameterized SQL, ownership checks, authorization, rate limits and upload constraints.
- Use atomic DB transactions and unique idempotency keys for balances, listings and fulfillment.
- Use pagination and indexes for growing datasets.
- Keep secrets in server environment variables; never commit .env or frontend secrets.
- Do not add fake buttons. If a feature is not implemented, label it clearly as unavailable/coming later.
- Test at least two ordinary users and an admin for auth, messaging, permissions and economy invariants.
- Respect reduced motion, accessibility, keyboard navigation and mobile safe areas.
- Do not claim a feature, integration, market price or deployment is working unless actually tested.

## Delivery sequence
1. Audit current source and report implemented / partial / missing / broken / untested.
2. Stabilize current authentication, authorization, migrations, messaging and admin routes.
3. Implement four/five destination navigation and profile-first settings entry without breaking chat behavior.
4. Complete Stars ledger, DEP information architecture and safe catalog/collectible features.
5. Complete email verification workflow and admin queue.
6. Complete eligible marketplace listing/transfer invariants and source-attributed CS2 catalogue.
7. Improve Liquid Glass UI, PWA, performance and accessibility.
8. Add tests, deployment notes and environment checklist.
9. Keep changes in a review branch and do not merge or deploy without explicit user authorization.

# NEX Store — Telegram Mini App

This is an isolated storefront prototype served by the existing NEX Express process at `/store/`. It does not modify NEX authentication, database tables, or the existing marketplace routes.

## Current scope
- Responsive Telegram Mini App-style storefront.
- Stars, Telegram Premium, and Steam catalog screens.
- Package selection and account-name input.
- Telegram Web App SDK initialization and haptic feedback when opened inside Telegram.

## Not connected yet
- BotFather bot token and webhook.
- Telegram `initData` server-side signature verification.
- Persistent order creation and admin order management.
- Payment provider integration and fulfillment.

Do not accept payment or promise fulfillment from this prototype. Before enabling real orders, implement Telegram initData verification on the server, rate limits, server-owned product pricing, idempotent order creation, admin authorization, and verified payment callbacks. Never expose the bot token or payment secrets to browser code.

## Deployment
The app is served by the same NEX Railway service at `https://YOUR_DOMAIN/store/`. Configure the Telegram bot's Mini App URL to that HTTPS address only after the production deploy is verified.

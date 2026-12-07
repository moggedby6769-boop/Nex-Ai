# NEX — Claude handoff

This archive contains the NEX application source from branch `postgres-migration`.

## Project overview
NEX is a Telegram-style messenger and English-learning application. The repository includes messaging, contacts, stories, calls, profile, settings, Quiz, Speaking practice, Premium/Stars commerce, and an Admin Panel.

## Critical instructions
- Preserve existing authentication, PostgreSQL schema and data, API routes, Telegram integration, message/story/call flows, quiz scoring/progress, speaking recordings, commerce order creation, and admin permissions.
- Do not replace live features with mock data, static demos, or fake handlers.
- Prefer targeted UI/CSS changes unless a functional change is explicitly requested.
- Inspect existing components, API handlers, database schema, and tests before editing.
- Keep mobile Safari/iPhone safe-area and viewport behavior correct; test at narrow viewport sizes.
- Run the repository's typecheck, production build, and PostgreSQL tests after changes.
- Do not expose, print, or commit secrets. Environment files and credentials are intentionally excluded from this archive.

## Payment integration
The correct Telegram payment recipient is **SkinPorts**. Preserve the existing Telegram order flow and Admin Panel → Orders integration. Do not introduce Payme/Click flows unless explicitly requested.

## Current branch
`postgres-migration`

## Working agreement
Before making broad changes, summarize the affected files and behavior. Preserve unrelated code. Report what was changed and which checks actually passed; never claim a test passed unless it was run successfully.

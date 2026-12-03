# NEX Marketplace Beta setup

Marketplace Beta is disabled by default. Students can see the entry in NEX Store only after the server flag and the required pricing/payment settings are configured.

## Required Railway variables

Set these in the NEX service Variables:

- `NEX_MARKETPLACE_BETA_ENABLED=true`
- `NEX_MARKETPLACE_CARD_NUMBER` — the business payment card number shown to buyers
- `NEX_MARKETPLACE_CARD_HOLDER` — cardholder display name
- `NEX_MARKETPLACE_PAYMENT_WINDOW_MINUTES=20`
- `NEX_MARKETPLACE_STARS_PER_100_UZS` — price for each 100 Telegram Stars
- `NEX_MARKETPLACE_PREMIUM_3_MONTH_UZS`
- `NEX_MARKETPLACE_PREMIUM_6_MONTH_UZS`
- `NEX_MARKETPLACE_PREMIUM_12_MONTH_UZS`
- `NEX_MARKETPLACE_STEAM_USD_RATE_UZS` — UZS rate for 1 USD of Steam top-up

Prices are integer UZS values. Configure only services you are ready to fulfill. A service with no price configured remains unavailable even when another service is enabled.

## Optional notifications and receipts

- `NEX_TELEGRAM_BOT_TOKEN` and `NEX_TELEGRAM_ADMIN_CHAT_ID` send new-order notifications to the configured Telegram chat.
- `RESEND_API_KEY` and `NEX_EMAIL_FROM` enable email receipts when an admin marks an order completed.

Email receipts use Resend's email API. Verify the sender domain/address with Resend before enabling it.

## Order workflow

1. A student selects Stars, Premium, or Steam and enters the required contact details.
2. NEX validates the order, calculates the amount on the server, stores it in SQLite, and shows the configured payment instructions and expiry timer.
3. The student presses **Я оплатил**. The order moves to `awaiting_verification`.
4. A senior admin independently checks the incoming transfer and presses **Подтвердить оплату**.
5. After the service has actually been fulfilled, the admin presses **Выполнено**. NEX updates the student's order status and attempts to email a receipt if Resend is configured.
6. The admin can reject an order that has not been completed.

The order API is authenticated. The order list and status-changing API are restricted to admin/super_admin. Students can only read their own orders. NEX never asks for or stores a buyer's bank-card details or Steam password.

## Before accepting real payments

- Verify the business owns or is authorized to use the configured receiving card.
- Confirm prices, service availability, refund rules, and fulfillment responsibilities.
- Test with the feature flag off first, then enable it for a controlled beta.
- Do not enable real orders until the payment recipient, Resend sender, and Telegram bot settings have been checked.

# Afia

Your store online and on the map. Sellers run their business from a phone: products and variants, stock, staff, invoices and receipts. Buyers find physical shops on the Enugu map ("Visit in store"), and every store, physical or online-only, gets its own public store page.

The feature backlog is in `docs/FEATURES.md` and the phased build plan in `docs/BUILD_PLAN.md`.

- `backend/`: Express 5 + Prisma 7 + PostgreSQL/PostGIS API
- `frontend/`: Next.js 16 web app (PWA) with a MapLibre map

## Run it locally

1. Start Postgres with PostGIS:
   ```sh
   docker compose up -d db
   ```
   (Or a local Postgres with the `postgis` package installed; update `DATABASE_URL` to match.)

2. Backend:
   ```sh
   cd backend
   cp .env.example .env        # fill in the three secrets
   npm install
   npx prisma migrate deploy
   npm run db:seed             # categories
   npm run dev                 # http://localhost:4000
   ```
   With `SMS_PROVIDER=console`, OTP codes are printed in this terminal.

   To make someone an Afia admin (they must have logged in once):
   ```sh
   npm run admin:grant -- 08012345678            # grant
   npm run admin:grant -- 08012345678 --revoke   # revoke
   ```

3. Frontend:
   ```sh
   cd frontend
   cp .env.example .env.local
   npm install
   npm run dev                 # http://localhost:3000
   ```

   Storefronts open at `http://<store-name>.localhost:3000` (every browser sends `*.localhost` to your machine). Each shop's link is its username, picked when the shop is created.

## Tests

```sh
cd backend && npm test
cd frontend && npm run lint && npx tsc --noEmit
```

## API overview

| Method | Path | Auth | Purpose |
| --- | --- | --- | --- |
| POST | `/api/auth/otp/request` | – | Text a login code |
| POST | `/api/auth/otp/verify` | – | Log in (creates account on first use) |
| POST | `/api/auth/refresh` | cookie | New access token |
| GET/PATCH | `/api/auth/me` | user | Profile |
| GET | `/api/auth/options` | – | Which logins are on: `google` (client id) and `emailCodes` |
| POST | `/api/auth/signup`, `/signup/verify`, `/signup/resend` | – | Email + password sign-up: emails a code; the account opens only when the code is entered |
| POST | `/api/auth/password/login` | – | Email + password log in (an unconfirmed email gets a code instead of a session) |
| POST | `/api/auth/password/forgot`, `/password/reset` | – | Reset a password with an emailed code (needs email set up) |
| POST | `/api/auth/email/code`, `/email/verify` | – | Log in with an emailed code (needs email set up; makes the account on first use) |
| POST | `/api/auth/google` (`credential`) | – | Sign in with Google (an ID token from Google's button) |
| POST/PUT/DELETE | `/api/auth/me/email-login`, `/me/email`, `/me/password`, `/me/email/code`, `/me/email/verify`, `/me/phone/code`, `/me/phone`, `/me/google` | user (not on a shop phone) | Add or change ways to log in |
| GET/POST | `/api/shops` | user | Shops I own or work at (with `myRole`, `permissions`) / add a branch |
| GET/PATCH/DELETE | `/api/shops/:shopId` | `shop.view` / owner | One branch |
| POST | `/api/shops/:shopId/logo`, `/cover`, `/front` | owner | Upload logo, cover, shop-front photo |
| POST | `/api/shops/:shopId/closed` | `shop.status` | "Closed today" switch: `{ reopenOn: "YYYY-MM-DD" \| null, note }` |
| GET/POST | `/api/shops/:shopId/members` | owner | Staff list / invite by phone |
| PATCH/DELETE | `/api/shops/:shopId/members/:memberId` | owner | Change role, suspend/restore, remove |
| GET | `/api/shops/:shopId/activity?filter=&cursor=` | `activity.view` | Who did what (append-only) |
| GET/POST | `/api/shops/:shopId/products` | `product.view` / `product.edit` | List / add products (variants, bulk tiers, cost) |
| GET/PATCH/DELETE | `/api/shops/:shopId/products/:productId` | `product.view` / `product.edit` | One product |
| POST/DELETE | `/api/shops/:shopId/products/:productId/images[/:imageId]` | `product.edit` | Product photos (max 5) |
| GET | `/api/categories` | – | Category tree |
| GET | `/api/discover/map?bbox=` | – | Shops in the visible map area |
| GET | `/api/discover/nearby?lat=&lng=&radius=` | – | Nearest shops |
| GET | `/api/discover/search?q=&lat=&lng=&radius=&category=` | – | Map search: products + shops with a pin, ranked by distance |
| GET | `/api/discover/products?q=&category=&seller=all\|physical\|online&minPrice=&maxPrice=&inStock=1&verified=1&sort=best\|price_asc\|price_desc\|nearest&lat=&lng=&radius=&page=` | – | The search results page (`/search`): walk-in shops and online stores. Prices (kobo) are what the buyer pays now, after any flash sale; page 1 also has matching shops and "related" items. With a location, walk-in shops must be within `radius`; online stores always show |
| POST | `/api/shops/:shopId/products/:productId/stock` | `stock.adjust` | Restock or adjust (`change`, `reason`, `note`, `variantId`) |
| GET | `/api/shops/:shopId/summary` | `shop.view` | Sales today/week/month, unpaid, low stock, last 7 days (staff: their own sales) |
| GET | `/api/shops/:shopId/attention` | `shop.view` | Menu badge counts: open orders, approvals, transfers to confirm, problems, questions, buyer requests (null where the person can't act) |
| GET/POST | `/api/shops/:shopId/invoices` | `sale.create` | List (status, q, cursor) / create; send `paid` to record a sale straight away |
| GET | `/api/shops/:shopId/invoices/:invoiceId` | `sale.create` | One invoice or receipt (staff: only their own) |
| POST | `/api/shops/:shopId/invoices/:invoiceId/pay` | `sale.pay` | Mark paid: issues a receipt number and takes stock |
| POST | `/api/shops/:shopId/invoices/:invoiceId/cancel` | `sale.cancel` | Cancel; stock taken by a paid sale goes back |
| GET | `/api/shops/:shopId/customers?q=` | `customer.view` | Past customers for autocomplete |
| POST | `/api/shops/:shopId/invoices/:invoiceId/payments` | `sale.pay` | Part payment on a credit sale; the last one issues the receipt |
| POST | `/api/shops/:shopId/invoices/:invoiceId/confirm-transfer` | `sale.confirmTransfer` | Tick a bank transfer as received |
| GET | `/api/shops/:shopId/debtors[/:customerId]` | `customer.view` | Who owes me (staff: credit they sold) |
| POST | `/api/shops/:shopId/debtors/:customerId/reminded` | `customer.view` | Note that a WhatsApp reminder was sent |
| PUT | `/api/shops/:shopId/staff-rules` | owner | Staff max discount (`staffMaxDiscountBps`) |
| GET/POST | `/api/shops/:shopId/approvals` | any member | Requests (SALE, CANCEL_SALE, STOCK_CHANGE); approvers see all |
| POST | `/api/shops/:shopId/approvals/:id/approve`, `/reject`, `/withdraw` | `approvals.decide` / requester | Decide or withdraw |
| GET/POST | `/api/shops/:shopId/day-close[?date=]`, GET `/day-closes` | `day.close` | Close of day (staff count blind) |
| GET/POST | `/api/shops/:shopId/stock-counts`, POST `/:countId/apply`, `/discard` | `stock.count` / `stock.adjust` | Spot stock counts (staff count blind) |
| POST | `/api/shops/:shopId/shifts/clock-in`, `/clock-out`; GET `/shifts/me` | `shift.clock` | Clock in/out with one location reading |
| GET | `/api/shops/:shopId/shifts?date=` | `reports.view` | A day's shifts, with distance from the shop pin |
| GET | `/api/shops/:shopId/staff-board?period=today\|week\|month` | `reports.view` | Top sellers |
| GET/POST/DELETE | `/api/shops/:shopId/devices[/:deviceId]` | owner (own phone) | Shared shop phones; POST sets the httpOnly `afia_device` cookie |
| GET/PUT/DELETE | `/api/shops/:shopId/my-pin` | member (own phone) | My 4-digit PIN for the shop phone |
| GET | `/api/device`; POST `/api/device/unlock`, `/forget` | device cookie | Shop phone: people list, PIN unlock (15 min session, one shop) |
| GET/POST/DELETE | `/api/shops/:shopId/expenses[/:expenseId]` | `expense.record` | Expenses (staff: their own; cash comes out of the drawer) |
| GET | `/api/shops/:shopId/reports/profit?from=&to=` | `reports.view` + `product.cost` | Sales − cost of goods − expenses |
| GET/POST/PUT | `/api/shops/:shopId/suppliers[/:supplierId]` | `purchase.manage` | Suppliers with what you owe |
| GET/POST | `/api/shops/:shopId/purchases[/:purchaseId]`, POST `/:purchaseId/payments` | `purchase.manage` | Stock bought in (adds stock, updates cost) and paying suppliers |
| GET | `/api/shops/:shopId/products/barcode/:code` | `product.view` | Product (and option) for a scanned barcode |
| GET | `/api/shops/:shopId/export/sales.csv`, `/products.csv`, `/expenses.csv` | `reports.view` / `product.view` / `expense.manage` | Streamed CSV for Excel (formula-safe) |
| GET/PUT | `/api/notifications/...`, `/api/shops/:shopId/notification-settings` | user | Inbox, unread count, Web Push subscriptions, sale alert settings |
| GET | `/api/stream` | user | Server-sent events (live sales, approvals, access changes) |
| GET | `/api/shops/username/check?name=` | signed in | Is a username free, before the shop exists (rate limited). `POST /api/shops` takes an optional `username` |
| GET | `/api/shops/:shopId/subdomain/check?name=`; PUT `/subdomain` | owner | Change the shop username / store link `<username>.afia.ng`: once every 30 days (`changeableAt`); the old link stops working at once and stays blocked for other shops for 180 days |
| GET/PUT | `/api/shops/:shopId/design` | owner | Storefront theme, colour, font, layout, sections (pick-lists only) |
| GET/PUT | `/api/shops/:shopId/ordering` | `shop.view` / owner | Online orders on/off and delivery areas with fees |
| GET | `/api/shops/:shopId/invoices?orders=open\|done\|all` | `order.manage` | Storefront orders (staff see all of them) |
| POST | `/api/shops/:shopId/orders/:invoiceId/status` | `order.manage` | New → Confirmed → On the way / Ready for pickup → Completed (forward only) |
| GET | `/api/public/shops/by-subdomain/:name` | – | Which shop a store link belongs to (current usernames only) |
| GET | `/api/public/shops/:slug/products?cursor=&q=&category=&ids=` | – | Storefront products, 24 per page; `ids` for the cart |
| POST | `/api/public/shops/:slug/orders` | – | Buyer places an order (priced on the server, `clientRef` makes retries safe, rate limited). Lines can be products, `bundleId`s or an accepted `offerToken`; optional `discountCode` |
| GET/POST/PATCH/DELETE | `/api/shops/:shopId/discount-codes`, `/flash-sales`, `/bundles` | `promo.manage` | Discount codes (percent or naira, minimum order, use limit), flash sales (percent off chosen products for a time), bundles |
| GET/POST | `/api/shops/:shopId/offers`, `/offers/:offerId/decide` | `promo.manage` | Buyers' offers; accept, counter (`counterKobo`) or decline. Accepted offers can be used once within 48 hours |
| POST | `/api/public/shops/:slug/discounts/check` | – | Does this code work? (rate limited so codes can't be guessed) |
| POST | `/api/public/products/:id/offers`; GET `/api/public/offers/:token` | – | Make an offer on a "Take offers" product; the secret link shows the answer (`/o/:token`) |
| GET/POST | `/api/shops/:shopId/questions`, `/questions/:id/answer`, `/hide` | `question.answer` | Buyers' product questions; answers are public |
| GET | `/api/public/products/:id/questions` | – | Answered questions (asker's first name only) |
| GET | `/api/shops/:shopId/insights?days=7\|30\|90` | `reports.view` | Store visits, product views, WhatsApp/call/directions taps, shares, top products and searches |
| POST | `/api/public/events` | – | Views and taps from store pages (batched; bots ignored; rate limited) |
| GET/PUT/DELETE | `/api/me/saved`, `/saved-shops/:shopId` (`follow`), `/wishlist/:productId`, `/stock-alerts/:productId?variantId=` | user, own phone | A buyer's saved shops (following = flash-sale alerts), wishlist, back-in-stock alerts |
| GET / PUT / DELETE | `/api/me/carts`, `/carts/:shopId` (`lines`) | user, own phone | Carts kept with the account, one per shop (ids and quantities only; up to 30 shops). The web app syncs them so a cart follows the buyer to any phone and store link, and clears them from the phone on sign-out |
| GET | `/api/me/orders?cursor=` | user | Every sale and order made with the buyer's phone number, across shops |
| POST | `/api/me/questions` | user, own phone | Ask a shop about a product |
| GET | `/api/shops/:shopId/payments`, `/payments/banks` | `shop.edit` | Online payment set-up: ID check, payout account, options, shop account number |
| POST | `/api/shops/:shopId/payments/verify` | `shop.edit`, own phone | Seller ID check (`kind`: BVN, NIN or CAC; `number`). Only the last 4 digits and a keyed fingerprint are kept |
| PUT | `/api/shops/:shopId/payments/payout` | `shop.edit`, own phone | Payout bank account (name checked with the bank; opens the shop's Bachs account, or points it at the new bank) |
| PATCH | `/api/shops/:shopId/payments/options` | `shop.edit`, own phone | `cardPayments`, `layaway`, `layawayMinBps`, `layawayDays` (needs a verified owner and a payout account) |
| POST | `/api/shops/:shopId/payments/account` | `shop.edit`, own phone | The shop's own account number (Paystack dedicated account; not offered on Bachs yet) |
| GET / POST | `/api/shops/:shopId/transfers`, `/transfers/:id/match` (`invoiceId`) | `sale.confirmTransfer` | Money that came into the shop account and wasn't matched to a sale automatically |
| GET / PUT | `/api/shops/:shopId/orders/:invoiceId/delivery` (`riderName`, `riderPhone`) | `order.manage` | Rider for a delivery order; returns the rider's private link `/r/:token` |
| GET | `/api/shops/:shopId/reviews?cursor=`, PUT `/reviews/:id/reply` | `shop.view` / `review.reply` | Reviews and public replies |
| GET / POST | `/api/shops/:shopId/disputes?open=1`, `/disputes/:id`, `/messages`, `/escalate`, `/resolve` | `order.manage` (`sale.cancel` to resolve) | Buyers' problems with orders. The shop can refund, part refund or replace; only Afia can refuse |
| POST | `/api/public/shops/:slug/orders` with `payment`: `ON_DELIVERY` \| `ONLINE` \| `LAYAWAY` (`depositKobo`) | – | Paying online returns `payment: { reference, authorizationUrl, amountKobo }`; the order reaches the seller once paid |
| GET | `/api/public/payments/:reference` | – | How a payment went, by our reference or the provider's checkout id (a pending one is checked with the provider) |
| POST | `/api/public/payments/orders/:token` (`amountKobo`) | – | Retry an unpaid online order, or pay the next part of pay small small |
| POST | `/api/payments/webhook` | provider signature | Provider events (raw body; Bachs: HMAC-SHA256 in `X-Bachs-Signature-V2`, Paystack: HMAC-SHA512). Every payment is re-checked with the provider before it counts |
| GET / POST | `/api/public/deliveries/:token`, `/status` (`PICKED_UP`, `DELIVERED`) | rider link | The rider's page |
| GET | `/api/public/shops/:slug/reviews?cursor=` | – | Visible reviews and the rating |
| POST | `/api/me/reviews` (`token`, `rating`, `body`), GET `/api/me/reviews/:token` | user, own phone | Review a paid order made with your phone, within 60 days |
| GET / POST | `/api/me/disputes`, `/disputes/:id`, `/messages`, `/escalate`, `/withdraw` | user, own phone | Report a problem with an order (within 30 days of paying) |
| POST | `/api/me/reports` (`slug`, `reason`, `details`) | user, own phone | Report a vendor to Afia |
| GET / POST | `/api/admin/disputes?status=`, `/disputes/:id`, `/messages`, `/resolve` | admin | Problems to decide (refunds go back through the payment provider) |
| GET / POST | `/api/admin/reports`, `/reports/:id`; `/api/admin/kyc`, `/shops/:shopId/kyc`; `/reviews/:id/hidden` | admin | Vendor reports, ID checks waiting for a person, hiding abusive reviews |
| GET | `/api/admin/searches?days=` | admin | Top map searches and searches that found nothing |
| GET | `/api/admin/stats` | admin | Platform numbers |
| GET | `/api/admin/shops?queue=1&status=&type=&q=&cursor=` | admin | Verification queue / all shops |
| GET | `/api/admin/shops/:shopId` | admin | Shop detail with recent activity |
| POST | `/api/admin/shops/:shopId/verify`, `/reject`, `/suspend`, `/unsuspend` | admin | Location check and suspension (`reason` required for reject and suspend) |
| GET/PUT | `/api/shops/:shopId/post-plan`; GET `/posts`, `/posts/:id`; POST `/posts` (`productId?`, `accent?`), `/posts/today`, `/posts/:id/product`, `/posts/:id/shared`; PATCH `/posts/:id` (`caption`, `accent`, `keepAccent`); DELETE `/posts/:id` | `promo.manage` | Daily Post: one planned post a day for the WhatsApp status (fixed list or rotate) plus any the seller adds, each with its colour, picture (`/post-image/:code`, 4:5) and short link (`/d/:code`), visits, orders, streak |
| GET | `/api/public/posts/:code` | – | Data behind a Daily Post picture |
| GET | `/api/shops/:shopId/owner-report?period=day\|week` | `reports.view` | The owner report text; sent at `reportHour` when `report` is `DAILY`/`WEEKLY` in notification settings |
| GET/PUT | `/api/shops/:shopId/loyalty`; GET `/birthdays`; GET `/customers/:id/card`; PUT `/customers/:id/birthday` | `customer.view` (owner sets loyalty) | Stamp card (every N purchases over a minimum, % off the next), birthday reminders. Sales take `loyalty: true` to use a ready reward |
| GET/POST | `/api/shops/:shopId/products/from-photo` (multipart `image`) | `product.edit` | AI reads a product photo and suggests name, category, description; nothing is saved |
| GET | `/api/shops/:shopId/products/import/template`; POST `/import/preview`, `/import` (`csv`) | `product.edit` | Bulk import from the Afia template or a WhatsApp/Facebook catalogue CSV (up to 1,000 rows) |
| GET | `/api/shops/:shopId/products/stale-prices`; POST `/products/:id/confirm-price` | `product.edit` | Prices not changed or confirmed in 30 days |
| GET | `/api/shops/:shopId/demand` | `reports.view` | What buyers searched near the shop in the last 30 days, and whether the shop sells it |
| GET/POST | `/api/me/market`, `/me/market/:id`, `/me/market/:id/close` | user | Ask the market: a buyer asks nearby shops who has an item |
| GET/POST | `/api/shops/:shopId/market-requests`, `/:id`, `/:id/respond` | `question.answer` | Buyer requests sent to this shop, and the shop's reply |
| GET/POST | `/api/me/referral`, `/me/referral/claim` (`code`) | user | Invite code and rewards; claim within 14 days of signing up |
| GET/POST | `/api/agent/me`, `/agent/onboard/code`, `/agent/onboard` | agent | Field agents sign up traders (the trader's SMS code is their consent) |
| GET/PUT/POST | `/api/admin/agents`, `/agents/:userId`, `/agents/:userId/pay`, `/agents/coverage` | admin | Agents, commissions owed and paid, coverage by area |
| GET | `/api/public/shops/:slug`, `/api/public/products/:id` | – | Public pages |
| GET | `/api/public/documents/:token` | – | Invoice/receipt behind a share link (`/i/:token`) |
| GET | `/api/public/documents/:token/pdf` | – | The same document as a downloadable A4 PDF named after its number (60 per 10 min per IP) |

Storefront orders are invoices with `source: STOREFRONT`. Paid on delivery, stock goes out when the seller marks the order paid. Paying online, paying small small and "Reserve in store" keep stock aside with `StockHold` rows: the store shows stock less other buyers' holds, and checkout re-checks with the products locked, so two buyers can't both get the last one. Public endpoints that write are rate limited by a counter in Postgres (`RateLimitBucket`), shared by every server.

Promotions are priced on the server in one place (`buildLines`): a running flash sale lowers the price in the app and on the store alike, bundles are their items plus a discount for the saving, and a discount code applies to what's left. A code's last use and an offer's single use are taken atomically, so two buyers can't both get them. Phone alerts and emails a request creates are finished right after its reply (`backend/src/utils/afterReply.js`; on Vercel `waitUntil` keeps the server awake for it), and a reply also runs the once-a-minute jobs when they're due, since a paused server's timers stop. `/api/health` says whether push keys are set (`phoneAlerts`) and whether the host stays awake (`staysAwake`). Background jobs (run by every API server, safe to run on several): followers hear about a shop's flash sales at most once a day, sent in batches of 500; the shop is told about new followers at most once a day (in the app only, never who they are; `ShopFollowLog` keeps anyone from counting as new twice), and its store page shows the count from 10; a database trigger marks back-in-stock alerts ready whenever stock comes back (any path, even raw SQL) and the worker sends them. Insights are daily counters (`ShopStat`), not one row per event.

**Payments** go through a provider interface (`backend/src/modules/payments/gateway.js`). With `BACHS_SECRET_KEY` set it's Bachs, run as a Connect marketplace: each shop gets a Bachs account that only receives money and is paid out to its bank every evening; the buyer pays Afia, and the checkout gives the shop its share at once (the payment less Afia's fee and a reserve for Bachs's fee, which comes out of Afia's part). With only `PAYSTACK_SECRET_KEY` (or `PAYMENT_PROVIDER=paystack`) it's Paystack. A shop's payout account works only with the provider it was made with, so after a switch each shop saves its bank again (the Payments page asks). In development without a key, a built-in test provider sends buyers to `/pay/test/:reference` to choose pay or fail (it goes through the same webhook code). In production without a key, online payments are off; the test provider never runs there. Seller ID checks go through Prembly (`PREMBLY_API_KEY`; see `.env.example`): NIN and BVN lookups, where Afia compares the names on the record with the owner's profile name, and CAC with the registration type (RC company, BN business name, IT trustees). A record found without names goes to Afia to check by hand. Without a key, or in production without `KYC_HASH_SECRET`, every request goes to Afia by hand. The owner must tick a consent box first (NDPA 2023); `ShopKyc.consentAt` records it. In dev without a key, test numbers pass: NIN or BVN `22222222222`, NIN `70123456789`, CAC `1261103`. A payment counts only after the provider confirms it (webhook, the buyer's return page or the worker, whichever comes first), once, for the exact amount. An online order nobody pays is cancelled after 30 minutes, and its stock, discount code use and offer are given back. Money paid for an order that already closed is refunded automatically, and so is online money when a seller cancels a paid order. Pay small small holds the item until the due date; the seller is told if it lapses. Refunds are sent by the worker and claimed first, so two servers never send one twice. Set the webhook to `https://<api host>/api/payments/webhook` (Bachs: in the Developer Portal, event source "all", with the events listed in `.env.example`). Refunds come out of Afia's balance at the provider. On Bachs, the shop's part of a refund is taken back from its account first; once the shop has been paid out that isn't possible, the refund isn't sent, and after a day it's marked failed for Afia to settle by hand. Bachs can't refund naira bank-transfer payments through its API, and refunds a naira card payment only once, so a refund policy with sellers is needed before going live.

**Marketing & growth** jobs run in the same minute worker, each on its own (one failing never stops the others), and each is claimed once per shop per period (`DigestRun`), so several servers never send twice: Daily Posts at the shop's chosen time, owner reports at `reportHour` (Africa/Lagos), birthday reminders at 9am, referral and agent qualifying every 15 minutes. A referral or an agent's shop counts only after real trading (10 paid sales on at least 3 different days, shop not suspended); referral rewards are stored as Pro months (credit for when plans exist), capped at 12 a year. Search demand is counted per day in 2 km map cells (`SearchAreaStat`), never per buyer. Price age comes from a database trigger, so any change to a price (or a confirmation) moves `priceUpdatedAt`, and other edits don't.

**AI product photos** use Claude through the official SDK (`@anthropic-ai/sdk`), model `claude-opus-5-5` by default (`AFIA_AI_MODEL` to change). With `ANTHROPIC_API_KEY` empty, development uses a test reader and production turns the feature off. Photos are resized to 1024px before sending and nothing is stored; limits are 100 a day per shop and 20 an hour per person.

**Languages:** English, Pidgin and Igbo (marked beta) for the seller app's main screens and the buyer's product page. The choice is saved on the phone. Pidgin and Igbo files must have every English key (the typecheck fails otherwise). The Igbo text is a first draft and needs a native speaker to review it before launch.

**Logging in:** an account can have a phone number (SMS code), an email with a password, and Google, in any mix, and always at least one (database CHECK). Passwords are hashed with scrypt (settings stored in each hash, upgraded at next login), checked against a short list of common passwords, and login is rate limited per email and per IP with the same answer for "wrong password" and "no such account". An email counts as confirmed only when Google says so or a code sent to it was entered. Signing up with email and password needs email set up: it only emails a code (the password waits, hashed, on that code), and the account is made when the code is entered; a right password on an unconfirmed email sends a code instead of logging in. If the unconfirmed email sits on an account opened by phone or Google, that account keeps its owner and loses the email, and the email's owner gets a new account. If someone proves they own an email (Google or a code) that an unconfirmed account uses, they get that account: its password is removed and its sessions end, so nobody can sign up with your email first and wait. Orders, reviews and problems are matched by the phone number on the account, so an account with no phone sees none until it adds one (`ownsOrder`). Account-safety emails (`securityEmail.js`) go to the account's confirmed email, always (not a preference): password changed or reset, email changed (to the old address, new one partly hidden), Google connected or removed, phone number added, an unconfirmed password removed, logged out everywhere. A failed send is logged and never blocks the change. Email sending (`MAIL_PROVIDER`): printed to the console in development, off in production until Resend is set up, and email codes and password reset by email switch on by themselves once it is. Google needs `GOOGLE_CLIENT_ID` (a Web client in Google Cloud, with the site's address as an authorised JavaScript origin).

**Deploying:** the API must live on a subdomain of the store domain (e.g. `api.afia.ng` with stores at `*.afia.ng`), so the sign-in cookie reaches it from every store link. In dev, store links on `name.localhost` can't see your sign-in (Chrome treats them as another site), so test saving, following and alerts on `localhost:3000/s/<slug>`.

Money is in kobo (integers). Stock goes out when a sale is paid or taken on credit (`credit: { firstPayment? }`). Every payment is a row in `InvoicePayment`; close of day reads cash from there, minus cash refunds, cash expenses and cash paid to suppliers. Sales carry a `clientRef` from the app, so a sale recorded offline and sent more than once is saved once (with `soldAt` up to 72 hours back). If a sale needs more than is in stock the API answers 409 with the shortages; resend with `force: true` to sell anyway (stock stops at 0).

## Roles and permissions

Every shop request goes through `getShopAccess` (`backend/src/modules/access`), which checks the caller's role for that shop on the server. No access answers 404 (the shop's existence isn't leaked); access without the permission answers 403.

| Role | Can |
| --- | --- |
| Owner | Everything, including editing the shop, staff and deleting, and online payment set-up (ID check, payout account, shop account number) |
| Manager | Products (incl. cost price), stock, all sales, cancel sales, approve staff requests, credit sales and discounts, confirm transfers and match money in the shop account, reports and profit, expenses, suppliers and purchases, activity, "Closed today", storefront orders and riders, promotions and offers, product questions, replying to reviews, buyers' problems (and refunding them) |
| Staff | View products, record and take payment on their own sales, customers, close of day and stock counts (blind), clock in/out, their own expenses, storefront orders and riders, answering product questions, replying to buyers' problems (not refunding). Discounts over the limit, sales below the lowest price, credit sales, cancels and stock changes go to the owner for approval. Never sees cost prices, lowest prices or other staff's sales |

On a shared shop phone, staff and shop settings are refused for everyone, whoever unlocked it.

Staff are invited by phone; the invite links itself the first time that number logs in. Every sale records who created, paid and cancelled it, and every change writes to `ActivityLog`, which a database trigger makes append-only.

## Store types and pricing

- `PHYSICAL` shops need a map pin and appear on the map; once the Afia team confirms the location (`status = VERIFIED`) they show "Visit in store". Moving the pin sends them back to the queue.
- `ONLINE` stores have no location, never appear on the map, and get a public store page only.
- Variants (size, colour…) each carry their own stock; the product's quantity is their sum. A variant with its own price ignores bulk tiers; otherwise the product price applies, lowered by the best bulk tier reached by the total quantity of that product on the invoice (`backend/src/utils/pricing.js`, mirrored in `frontend/src/lib/pricing.ts`).
- Each invoice line snapshots the cost price for profit reports.
- Everything is free at launch. `backend/src/config/plans.js` holds a dormant paid-plan switch: list a feature in `PAID_FEATURES` and guard its route with `requireFeature` when plans are introduced.

Shop locations are stored as `latitude`/`longitude`; the `location` geography column is generated from them in the database and used only by the raw SQL in `backend/src/modules/discovery`.

## Map

The map uses MapLibre with Afia's own style (`frontend/src/lib/mapStyle.ts`) on free OpenFreeMap vector tiles. Set `NEXT_PUBLIC_MAP_TILES` to point at another OpenMapTiles-schema source (self-hosted PMTiles, MapTiler) without touching the style. MapLibre's web worker is copied into `public/maplibre/` by `scripts/copy-maplibre-worker.mjs` (runs on install, dev and build); Next's bundler doesn't ship it, and without it the map stays blank.

# Afia — agreed feature list

Working backlog of features agreed before the next build phase. Nothing here is built yet
unless marked. Pro vs free is **undecided** — we pick that after the list is complete.

## 0. Rebrand

- Rename **afiaEnugu → Afia**. Check domain (afia.ng / afia.shop / getafia.com) and CAC/trademark first.
- Positioning: *"Afia — your store online and on the map."* Buyers: *"Know before you go."*

## 1. Store types: online + physical

- Every vendor gets the same core (products, stock, invoices, receipts, sales, customers — **built**).
- Store `type`: **online** or **physical**.
  - Online: store link, checkout, WhatsApp, delivery. Not on the map. Can be anywhere in Nigeria.
  - Physical: all of the above + pickup/walk-in, address, line/shop number, hours, **on the map**.
- **"Visit in store" badge** only after location is confirmed (pin + shop-front photo, ideally agent visit).
- **Verified seller** badge: BVN/NIN or CAC check before card payments are enabled.

## 2. Custom store link + storefront

- Subdomain per vendor: `mamaonyinye.afia.ng` (wildcard DNS + SSL; Next 16 `proxy.ts` maps host → storefront).
- Reserved subdomains: www, api, app, admin, etc. Local dev: `name.localhost:3000`.
- **Shop username = the store link** (agreed 2026-12-13). Picked when the shop is created (suggested from the shop name, checked as you type). Changed in Store settings at most once every 30 days. Changing it breaks the old link at once (buyers see "store not found"); the owner must tick that they understand. The old name stays blocked for other shops for 180 days so nobody can pose as the shop.
- Later: vendor's own domain (`mamaonyinye.com`), remove "Powered by Afia".

## 3. Checkout + orders

- Cart → choose delivery or pickup → one of:
  - **Pay now** (Paystack): invoice created, stock held briefly, webhook marks paid → stock deducted → receipt sent (WhatsApp/SMS).
  - **Order on WhatsApp**: opens WhatsApp with the cart pre-written; vendor converts to invoice in one tap and sends a pay link.
  - **Reserve / pay in store** (physical only): "hold it for me".
- Paystack **subaccounts + split payments**: money goes straight to the vendor; Afia's cut split off. Afia never holds funds.
- Orders appear in Sales → **Orders** tab: confirm, dispatched, delivered.
- Invoice gains: `source` (pos/storefront), `fulfillment`, delivery address + fee, payment reference, stock hold + expiry.
- Reviews only from real orders.
- Delivery zones + fees.

## 4. Store design (customizable stores)

- Themes, not free-form HTML/CSS.
- Brand: logo, cover, accent colour, font pair.
- Layout presets: Boutique, Grid, Catalog, Food menu.
- Toggle/reorder sections: announcement bar, featured, collections, about, reviews, delivery info,
  location (physical only), Instagram/TikTok links.
- Store → Design screen with live phone preview.

## 5. Daily Post (WhatsApp Status scheduler)

No official API posts to WhatsApp Status; unofficial automation gets numbers banned — **not doing that**.

- Vendor picks product(s), caption, time (e.g. 4pm daily, WAT).
- At that time: push notification → tap → post ready → "Share to WhatsApp" → My Status (~2 taps).
  Also works for Instagram stories, Facebook, WhatsApp groups.
- Extras (all agreed):
  - Auto-designed 9:16 status image: photo, name, price, store colours, store link.
  - **Rotate mode**: a different in-stock product each day; skips sold-out items.
  - Caption templates with `{name}`, `{price}`, `{link}` + ready-made ones.
  - Tracked links → "Your 4pm status brought 14 visits and 2 orders."
  - Post history / streak.
  - Caption auto-copied to clipboard (some phones drop the caption).
- Later: Instagram/Facebook fully automatic scheduled posts (official Graph API);
  WhatsApp Cloud API broadcasts to opted-in customers (paid per message by Meta).
- Limit: iPhone push needs Afia added to home screen (iOS 16.4+).

## 6. Staff accounts + live sales feed

- Owner invites staff by phone (same OTP login), chooses branch + role.
- Roles: **Owner** (all), **Manager** (sales, stock, approvals, branch reports), **Sales staff** (record sales,
  send invoices/receipts, view stock). Staff never see cost price, profit, reports, other branches, settings.
- Live feed to owner: push per sale + live dashboard feed, filter by branch/staff.
- Per-person limits:
  - Max discount (₦ or %); more needs owner approval.
  - Per-product minimum price (haggling floor).
  - Cancel/refund only via approval request.
  - Stock changes only via approval.
- Anti-theft:
  - **Close of day**: staff enter counted cash vs expected cash sales → shortage flagged to owner.
  - **Transfer confirmation**: owner ticks "received", unconfirmed stay flagged; better: per-shop
    **Paystack dedicated account number** auto-confirms transfers.
  - **Spot stock count**: owner requests a count, mismatches reported.
  - Undeletable activity history (who/what/when for every edit, cancel, price change, stock change).
  - Clock in/out with location check (optional).
  - Instant suspend of a staff member's access.
- Extras (all agreed):
  - Receipts show "Served by <name>".
  - Staff leaderboard (sales per person per day/week).
  - Shared shop phone with 4-digit PIN switching.
  - Owner notification settings: every sale / over ₦X / hourly / evening summary.
- Data: staff membership table, `createdBy` on sales and stock changes, approval requests, activity log,
  realtime updates + push.
- Limit: offline sales reach the owner when the phone reconnects; feed shows actual sale time.

## 7. Seller tools, insights and buyer extras

- Debtors book ("Who owes me") + one-tap WhatsApp reminders.
- Cost price, expenses, profit.
- Offline-first sales.
- Pidgin (then Igbo) language.
- In-market location: line/block/shop number, landmark, shop-front photo; later indoor market maps.
- Price "updated X days ago"; "Ask the market" requests.
- Search-demand insights for sellers ("40 people searched 'school sandals' near you").
- Shop analytics: views, direction taps, calls, WhatsApp taps.

## 8. Core gaps (must-have)

- **Product variants**: size/colour/style, each with its own stock and price.
- **Wholesale + retail pricing**: bulk price tiers ("₦4,000 each for 6+").
- **Afia admin panel**: verification queue, vendor reports, suspend stores, disputes, platform stats. Needed before checkout goes live.
- **Link previews** (Open Graph): product/store links on WhatsApp show photo, name, price.
- **Returns & disputes**: buyer reports a problem on a paid order; vendor responds; admin can step in.

## 9. Seller time-savers

- **Add product from a photo**: auto-fill name, category, description, suggested price range.
- **Bulk import**: spreadsheet, WhatsApp Business catalogue; Instagram later.
- **Barcode scanning** (phone camera) for adding products and fast selling.
- **Bluetooth thermal receipt printer** (58mm) support.
- **Suppliers & purchases**: record restock purchases and money owed to suppliers.
- **"Closed today" switch**: one tap, map updates instantly.
- **Owner report on WhatsApp**: daily/weekly summary.
- **Export to Excel / PDF**.

## 10. Selling more

- **Pay small small (layaway)**: part payments, collect when fully paid.
- **Discount codes, flash sales, bundles**.
- **Make an offer** on products marked negotiable.
- **Notify me when back in stock** (WhatsApp/push).
- **Follow a store**: new-arrivals feed for followers.
- **Customer loyalty**: points / every-Nth-purchase reward, birthday messages.
- **Product Q&A**: public questions and answers on product pages.

## 11. Buyer extras

- **Buyer accounts**: saved shops, wishlist, order history, receipts.
- **Delivery tracking link**: vendor assigns rider; buyer sees picked up → on the way → delivered.
- **Report a vendor** on every store.

## 12. Growth tools

- **Field agent app**: agents onboard shops on the spot, shops linked to agent, commission tracking, market coverage view.
- **Seller referrals**: e.g. invite a trader, get 1 month Pro free.

## 13. Logging in (agreed 2026-12-13)

- Log in with a **phone number** (SMS code), an **email and password**, or **Google**, in any mix. Sign up with any of them.
- **Email codes** (log in, confirm email, reset password by email) switch on when the Resend domain is verified; until then email works with a password.
- **Login & security** page: add or change phone (SMS code), email, password; connect or disconnect Google.
- Orders, reviews and problems follow the phone number, so an email or Google account adds its phone to see them.

## 14. Document numbers (agreed 2026-12-13)

- One block, no hyphens: `RK7QM26121314004` = **R** receipt (**I** invoice, **O** online order) + shop code `K7QM` + date and hour in Enugu `26121314` (YYMMDDHH) + that shop's count for the day `004` (4+ digits past 999).
- Shop code: 4 random characters with no look-alikes (no I, O, 0, 1), given when the shop is created, never changes (unlike the username).
- The database assigns numbers (trigger `Invoice_refs`, counters in `DocCounter`): no clashes between tills, can't be edited once given. A receipt gets its own number, dated when it's paid, and shows "For invoice …".
- Sales search takes the whole number or any part (e.g. `004`); a 0 or 1 typed as the first character of a full number is read as O or I.

## Pro plan

Not now. Everything is free at launch; decide a paid plan after real usage shows what vendors value.

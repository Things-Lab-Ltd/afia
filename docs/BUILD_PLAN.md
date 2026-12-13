# Afia — build plan

Features are in `FEATURES.md`. This file is the **order** they get built in.

**Approach:** build all phases first, then test feature by feature (checklist at the bottom).
During the build, every phase must still pass type-check, lint, production build and backend tests,
so testing at the end is about behaviour, not broken code.

Order is driven by dependencies: data-model changes that everything sits on come first.

---

## Phase 1 — Foundation (built)

Everything later builds on these.

1. Rename afiaEnugu → **Afia** (UI, metadata, PWA manifest, README).
2. **Paid-plan switch (dormant)**: all features free at launch. Each paid-candidate feature passes through one small check that currently always says yes, so a paid plan can be switched on later without touching every feature.
3. **Store types**: online / physical; location optional for online; "Visit in store" badge; online stores hidden from the map.
4. **In-market location**: line / block / shop number, landmark, shop-front photo.
5. **"Closed today" switch**.
6. **Product variants** (size/colour/style, own stock + price).
7. **Wholesale + retail price tiers**; **cost price** per product/variant.
8. **Staff memberships & roles** (owner / manager / sales staff), invite by phone, branch-scoped access.
9. `createdBy` on every sale and stock change; **activity log** (undeletable).
10. **Admin panel** (base): Afia team login, store list, verification queue, suspend store, platform stats.
11. **Language framework** (English now; Pidgin/Igbo strings in Phase 5).

## Phase 2 — Running the shop (built 2026-12-12, waiting for feature-by-feature testing)

12. **Staff limits & approvals**: max discount, minimum price, cancel/refund and stock-change requests.
13. **Realtime + push notifications** infrastructure.
14. **Live sales feed** for owners + notification settings (every sale / over ₦X / hourly / evening).
15. **Close of day** (counted vs expected cash).
16. **Transfer confirmation** (manual tick; auto-confirm comes in Phase 4).
17. **Spot stock count**; **clock in/out** with location; **instant suspend**.
18. **Shared shop phone** with 4-digit PIN switching; **"Served by"** on receipts; **staff leaderboard**.
19. **Debtors book** + one-tap WhatsApp reminders.
20. **Expenses & profit** reports.
21. **Suppliers & purchases** (what you owe suppliers).
22. **Barcode scanning**; **Bluetooth 58mm receipt printer**; **Excel/PDF export**.
23. **Offline sales** (queued, synced later). Done last in this phase so it wraps the final sales logic.

## Phase 3 — Online storefront (built 2026-12-12, waiting for feature-by-feature testing)

24. **Subdomain storefronts** (`name.afia.ng`, `name.localhost` in dev), reserved names.
25. **Store design**: themes, layouts, sections, live phone preview.
26. **Link previews** (Open Graph images) for stores and products.
27. **Cart**, **Order on WhatsApp**, **Reserve in store** (physical only).
28. **Orders tab**: confirm → dispatched → delivered; **delivery zones & fees**.
29. **Discount codes, flash sales, bundles**; **Make an offer**.
30. **Buyer accounts**: saved shops, wishlist, follow store, order history, receipts.
31. **Back-in-stock alerts**; **Product Q&A**.
32. **Event tracking** (views, taps, calls, searches). Starts collecting data now for Phase 5 insights.

## Phase 4 — Payments & trust (built 2026-12-12, waiting for feature-by-feature testing)

33. **Paystack checkout** (test mode until live keys): subaccounts + split payments, stock holds, webhook → paid → receipt.
34. **Dedicated account numbers** per shop: transfers auto-confirm.
35. **Pay small small (layaway)**.
36. **Verified seller** KYC (BVN/NIN or CAC) before card payments.
37. **Reviews** (only from real orders).
38. **Returns & disputes** + admin dispute handling; **Report a vendor**.
39. **Delivery tracking link** (rider assigned → picked up → on the way → delivered).

## Phase 5 — Marketing & growth (built 2026-12-12, waiting for feature-by-feature testing)

40. **Daily Post** (status scheduler + image generator, rotate mode, caption templates, tracked results, history/streak).
41. **Owner report on WhatsApp** (daily/weekly).
42. **Customer loyalty** + birthday messages.
43. **Add product from a photo** (AI); **bulk import** (spreadsheet, WhatsApp catalogue).
44. **Shop analytics**, **search-demand insights**, **price freshness**, **Ask the market**.
45. **Seller referrals**; **field agent app** (onboarding, commission, coverage).
46. **Pidgin + Igbo** translations.

## Later (needs outside approval or more scale)

- Instagram/Facebook auto-posting (Meta app review).
- WhatsApp Cloud API broadcasts (Meta business verification; paid per message).
- Vendor custom domains (`mamaonyinye.com`).
- Instagram import; indoor market maps.

---

## What the owner needs to start now (outside the code)

| Needed for | Action | Phase |
|---|---|---|
| Name | CAC / trademark search for "Afia" | 1 |
| Store links | Buy domain (afia.ng / afia.shop / …), DNS access | 3 |
| Checkout, payouts, dedicated accounts | Paystack business account + verification | 4 |
| KYC | Identity verification provider (e.g. via Paystack or Dojah/Prembly) | 4 |
| OTP + WhatsApp messages in production | SMS provider account (e.g. Termii) | 2 |
| Photo-to-product | AI API key | 5 |
| Broadcasts / auto-posting | Meta Business verification | Later |

Everything runs in test/dev mode without these, so building isn't blocked.

---

## Testing checklist (after build)

Tested one feature at a time on a real phone and desktop, in phase order. For each:
happy path → wrong input / edge cases → permissions (owner vs manager vs staff vs buyer) → phone + desktop → offline where relevant.

- [ ] Phase 1: items 1–11
- [ ] Phase 2: items 12–23
- [ ] Phase 3: items 24–32
- [ ] Phase 4: items 33–39
- [ ] Phase 5: items 40–46

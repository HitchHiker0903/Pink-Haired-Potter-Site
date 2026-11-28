# The Pink Haired Potter — Setup Guide

| Folder | What it is |
|---|---|
| `public/` | Website pages, styles, images, and the admin page (`public/admin/`) |
| `functions/` | Server code: cart, shipping, promo codes, checkout, Stripe webhook, admin API |
| `lib/` | Shared server code (`lib/orders.js` records paid orders; `lib/usps-data.js` has the USPS chart) |

Database tables and new columns are created automatically, so updates never need SQL.

## Installing an update
1. Unzip the package.
2. On GitHub, **Add file → Upload files**, and drag in the `functions`, `lib`, and `public` folders plus the `.md` files. Matching files are replaced.
3. Commit. Cloudflare redeploys in about a minute.

## Stripe webhook (sandbox and live)
The webhook lets Stripe tell the site the moment an order is paid. **Each Stripe sandbox and your live account have their own keys and their own webhooks.** The secret key and the webhook signing secret in Cloudflare must come from the *same* one.

1. In Stripe, make sure you're in the sandbox you test with (account switcher, top left).
2. **Developers → Webhooks** (or **Workbench → Event destinations**) → **Add destination / endpoint**.
   - Events: `checkout.session.completed` and `checkout.session.expired`
   - Destination type: **Webhook endpoint**; payload style **Snapshot** (not *Thin*)
   - URL: `https://thepinkhairedpotter.com/api/stripe-webhook` — use the exact address the site loads at. If the site redirects (for example to `www.`), Stripe’s delivery fails.
3. Open the new destination and copy its **Signing secret** (`whsec_…`).
4. In Cloudflare Pages → **Settings → Variables and Secrets**, set `STRIPE_WEBHOOK_SECRET` to that value. Check that `STRIPE_SECRET_KEY` is that sandbox’s **Secret key** (`sk_test_…`).
5. **Deployments → ⋯ → Retry deployment** so the new values load.
6. Make a test purchase. **Admin → Orders** should say **“Stripe webhook working.”** If it shows an error, the message says what’s wrong. In Stripe, the destination’s **Event deliveries** list shows each attempt and its response.

When you go live, repeat steps 2–5 in live mode (`sk_live_…` and the live `whsec_…`).

**Backup:** orders are also recorded when the customer reaches the thank-you page, when **Admin → Orders** opens (it checks Stripe directly), and in the background while people browse the shop. So nothing is lost while the webhook is being fixed, but the webhook makes updates instant.

## How holds work
- Pieces in a cart are **not** held; anyone can still buy them.
- When a shopper clicks **Checkout**, their pieces are held while they’re on Stripe’s payment page, for 30 minutes at most. Other shoppers see “In a checkout.”
- The hold is released right away if the shopper returns to the cart from Stripe or starts a new checkout. Otherwise Stripe closes the checkout at 30 minutes and the piece comes back.
- When payment completes, stock goes down, the piece leaves the shop (or its quantity drops), and the order appears in Admin.

## Original setup (reference)
1. **GitHub:** private repo with `functions/`, `lib/`, `public/` at the top level.
2. **Cloudflare:** D1 database (binding `DB`) and R2 bucket (binding `BUCKET`) on the Pages project.
3. **Domain:** Pages → Custom domains.
4. **Stripe:** see above.
5. **Cloudflare Access** application protecting `admin` and `api/admin`, allowing `thepinkhairedpotter@gmail.com`.
6. **Variables:** `SITE_URL`, `ADMIN_EMAILS`, `ACCESS_TEAM_DOMAIN`, `ACCESS_AUD` (secret), `STRIPE_SECRET_KEY` (secret), `STRIPE_WEBHOOK_SECRET` (secret). Optional: `RESEND_API_KEY` + `NOTIFY_EMAIL`, `STRIPE_AUTOMATIC_TAX=true`.

## Notes
- Promo codes create a one-time Stripe coupon for the exact discount at checkout (visible in Stripe → Coupons; that's normal).
- The USPS chart is the *Retail* Ground Advantage price list. Labels bought online usually cost less.
- Local testing: `npx wrangler pages dev public --d1 DB --r2 BUCKET` with `.dev.vars` containing `DEV_MODE=true` (skips admin login on your computer only; never set it in Cloudflare).

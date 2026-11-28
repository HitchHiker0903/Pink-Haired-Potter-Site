# The Pink Haired Potter — Setup Guide

Your site is already live, so this guide is a reference. Steps 1–7 were the original setup.

| Folder/file | What it is |
|---|---|
| `public/` | Website pages, styles, images, and the admin page (`public/admin/`) |
| `functions/` | Server code: cart pricing, shipping, promo codes, checkout, Stripe webhook, admin API |
| `lib/` | Shared server code. `lib/usps-data.js` has the starting USPS rate chart and zone chart |

Database tables and new columns are **created automatically**, so updates never need SQL.

## Installing an update
1. Unzip the package.
2. On GitHub, **Add file → Upload files**, and drag in the `functions`, `lib`, and `public` folders plus the `.md` files. Matching files are replaced; nothing else is touched.
3. Commit. Cloudflare redeploys in about a minute.

## Original setup (reference)
1. **GitHub:** private repo with `functions/`, `lib/`, `public/` at the top level.
2. **Cloudflare:** D1 database `pinkpotter-db`, R2 bucket `pinkpotter-photos`.
3. **Pages project** from the repo — framework None, build command blank, output `public`. Bindings: D1 → `DB`, R2 → `BUCKET`.
4. **Domain:** Pages → Custom domains.
5. **Stripe:** secret key, plus a webhook to `https://thepinkhairedpotter.com/api/stripe-webhook` with `checkout.session.completed` and `checkout.session.expired`.
6. **Cloudflare Access** application protecting `admin` and `api/admin` on every hostname, allowing `thepinkhairedpotter@gmail.com`.
7. **Variables:** `SITE_URL`, `ADMIN_EMAILS`, `ACCESS_TEAM_DOMAIN`, `ACCESS_AUD` (secret), `STRIPE_SECRET_KEY` (secret), `STRIPE_WEBHOOK_SECRET` (secret). Optional: `RESEND_API_KEY` + `NOTIFY_EMAIL`, `STRIPE_AUTOMATIC_TAX=true`.

## Testing (Stripe test mode)
Card `4242 4242 4242 4242`, any future date, any CVC. Check that the item disappears from the shop, the order (with its packing plan) appears in Admin → Orders, and a promo code's "Used" count goes up.

## Notes
- **Promo codes** create a one-time Stripe coupon for the exact discount at checkout. These coupons show up in Stripe → Product catalog → Coupons; that's normal.
- **USPS rates** in the site are the *Retail* Ground Advantage chart. Labels bought online (Click-N-Ship, Pirate Ship, Stripe/Shippo) usually cost less, so the site will tend to slightly overcharge rather than undercharge.
- **Local testing:** `npx wrangler pages dev public --d1 DB --r2 BUCKET` with a `.dev.vars` file containing `DEV_MODE=true` (skips admin login on your computer only; never set it in Cloudflare).

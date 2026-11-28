// Turning a paid Stripe checkout into an order. This runs from THREE places so an
// order is never missed, even if Stripe's webhook is not set up or is delayed:
//   1) the Stripe webhook           2) the customer's thank-you page
//   3) a background check of open checkouts (shop/cart visits + Admin)
// It is safe to run more than once for the same checkout – only the first run counts.

import { getItemsByIds, getShipConfig, shipPiece, getMeta, setMeta } from './db.js';
import { quoteShipment } from './shipping.js';
import { stripe } from './stripe.js';
import { uid } from './util.js';

export async function releaseSession(db, sessionId) {
  await db.batch([
    db.prepare('DELETE FROM reservations WHERE session_id = ?').bind(sessionId),
    db.prepare('DELETE FROM checkout_quotes WHERE session_id = ?').bind(sessionId),
  ]);
}

const shippingOf = (s) => s.shipping_details || s.collected_information?.shipping_details || s.shipping || null;

// s = Stripe Checkout Session object. Returns { created: true } if this call recorded the order.
export async function finalizeSession(env, s) {
  const db = env.DB;
  if (!s || !s.id) return { created: false };
  if (s.payment_status && s.payment_status !== 'paid' && s.payment_status !== 'no_payment_required') return { created: false, unpaid: true };

  // Custom-order deposit paid through a payment link created in Admin.
  if (s.payment_link) {
    await db.prepare(`UPDATE custom_requests SET deposit_paid = 1, status = CASE WHEN status IN ('new','quoted') THEN 'deposit paid' ELSE status END WHERE deposit_link_id = ?`)
      .bind(typeof s.payment_link === 'string' ? s.payment_link : s.payment_link.id)
      .run();
    return { created: false, deposit: true };
  }
  if (s.metadata?.order_type !== 'shop') return { created: false };

  const existing = await db.prepare('SELECT id FROM orders WHERE session_id = ?').bind(s.id).first();
  if (existing) {
    await releaseSession(db, s.id);
    return { created: false, duplicate: true };
  }

  // Which pieces were bought: from the checkout hold, or the backup copy in metadata.
  let lines = (await db.prepare('SELECT item_id, qty, title, price_cents FROM reservations WHERE session_id = ?').bind(s.id).all()).results;
  if (!lines.length && s.metadata?.cart) {
    const ids = s.metadata.cart.split(',').map((p) => p.split(':')[0]);
    const byId = new Map((await getItemsByIds(db, ids)).map((i) => [i.id, i]));
    lines = s.metadata.cart.split(',').map((p) => {
      const [item_id, qty] = p.split(':');
      const it = byId.get(item_id);
      return { item_id, qty: parseInt(qty, 10) || 1, title: it?.title || '', price_cents: it?.price_cents ?? null };
    });
  }

  const ship = shippingOf(s);
  const isShip = s.metadata?.fulfillment === 'ship';
  const estZip = s.metadata?.est_zip || '';
  const shipZip = (ship?.address?.postal_code || '').slice(0, 5);
  const zipMismatch = isShip && estZip && shipZip && estZip !== shipZip ? 1 : 0;
  const cd = s.customer_details || {};

  let shipPlan = null;
  const q = await db.prepare('SELECT data FROM checkout_quotes WHERE session_id = ?').bind(s.id).first();
  try { shipPlan = q ? JSON.parse(q.data) : null; } catch {}
  if (isShip && zipMismatch) {
    try {
      const byId = new Map((await getItemsByIds(db, lines.map((l) => l.item_id))).map((i) => [i.id, i]));
      const { settings, rates, zoneText } = await getShipConfig(db);
      const pieces = lines.filter((l) => byId.get(l.item_id)).map((l) => shipPiece(byId.get(l.item_id), l.qty));
      shipPlan = { ...(shipPlan || {}), actual: quoteShipment(pieces, shipZip, settings, rates, zoneText) };
    } catch (e) {
      console.error('Re-quote failed', e);
    }
  }
  const promo = s.metadata?.promo || '';

  // Step 1: record the order. The UNIQUE session_id means only one caller can win.
  const ins = await db
    .prepare(`INSERT OR IGNORE INTO orders (id, session_id, created_at, email, name, phone, fulfillment, shipping_address,
                items, subtotal_cents, shipping_cents, tax_cents, total_cents, est_zip, zip_mismatch, ship_plan, promo_code, discount_cents)
              VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`)
    .bind(
      uid(), s.id, (s.created ? s.created * 1000 : Date.now()), cd.email || '', ship?.name || cd.name || '', cd.phone || '',
      isShip ? 'ship' : 'pickup',
      ship ? JSON.stringify({ name: ship.name, ...ship.address }) : '',
      JSON.stringify(lines.map((l) => ({ id: l.item_id, title: l.title, qty: l.qty, price_cents: l.price_cents }))),
      s.amount_subtotal ?? null, s.total_details?.amount_shipping ?? null, s.total_details?.amount_tax ?? null,
      s.amount_total ?? null, estZip, zipMismatch,
      shipPlan ? JSON.stringify(shipPlan) : null, promo, s.total_details?.amount_discount ?? shipPlan?.discount_cents ?? 0
    )
    .run();
  if (!ins.meta?.changes) {
    await releaseSession(db, s.id);
    return { created: false, duplicate: true };
  }

  // Step 2: only the winner lowers stock, releases the hold, and counts the promo use.
  const stmts = lines.map((l) =>
    db.prepare(`UPDATE items SET stock = MAX(stock - ?, 0), updated_at = ? WHERE id = ?`).bind(l.qty, Date.now(), l.item_id)
  );
  stmts.push(db.prepare('DELETE FROM reservations WHERE session_id = ?').bind(s.id));
  stmts.push(db.prepare('DELETE FROM checkout_quotes WHERE session_id = ?').bind(s.id));
  if (promo) stmts.push(db.prepare('UPDATE promos SET uses = uses + 1 WHERE code = ?').bind(promo));
  await db.batch(stmts);
  return { created: true };
}

// Asks Stripe about every checkout that still has a hold, and records/releases it.
export async function syncOpenCheckouts(env, { limit = 15 } = {}) {
  const db = env.DB;
  const out = { checked: 0, recorded: 0, released: 0, errors: [] };
  // Leftover holds from checkouts that never reached Stripe.
  await db.prepare(`DELETE FROM reservations WHERE session_id LIKE 'pending_%' AND expires_at < ?`).bind(Date.now()).run();
  if (!env.STRIPE_SECRET_KEY) return out;
  const { results } = await db
    .prepare(`SELECT session_id, MIN(expires_at) AS exp FROM reservations WHERE session_id LIKE 'cs_%' GROUP BY session_id ORDER BY exp ASC LIMIT ?`)
    .bind(limit)
    .all();
  for (const r of results) {
    out.checked++;
    try {
      const s = await stripe(env, `checkout/sessions/${r.session_id}`, {}, 'GET');
      if (s.payment_status === 'paid' || s.payment_status === 'no_payment_required') {
        if ((await finalizeSession(env, s)).created) out.recorded++;
      } else if (s.status === 'expired') {
        await releaseSession(db, r.session_id);
        out.released++;
      } else if (r.exp < Date.now()) {
        // Our hold ran out but Stripe still shows it open: close it so it can't be paid later.
        try { await stripe(env, `checkout/sessions/${r.session_id}/expire`, {}); } catch {}
        await releaseSession(db, r.session_id);
        out.released++;
      }
    } catch (e) {
      if (e.status === 404) {
        // Stripe doesn't know this checkout (e.g. keys changed between sandbox and live).
        await releaseSession(db, r.session_id);
        out.released++;
      } else out.errors.push(String(e.message || e));
    }
  }
  await setMeta(db, 'last_sync', { at: Date.now(), ...out });
  return out;
}

// Background check, at most once a minute. Runs after the response is sent.
export async function maybeSync(context) {
  const { env } = context;
  try {
    const any = await env.DB.prepare(`SELECT 1 FROM reservations LIMIT 1`).first();
    if (!any) return;
    const last = await getMeta(env.DB, 'last_sync');
    if (last && Date.now() - last.at < 60_000) return;
    await setMeta(env.DB, 'last_sync', { at: Date.now() });
    const job = syncOpenCheckouts(env).catch((e) => console.error('sync failed', e));
    if (context.waitUntil) context.waitUntil(job);
    else await job;
  } catch (e) {
    console.error('maybeSync', e);
  }
}

// The shopper came back from Stripe without paying (or started over):
// close their Stripe checkout and release the hold right away.
export async function releaseCheckout(env, sessionId) {
  if (!/^cs_[A-Za-z0-9_]+$/.test(sessionId || '')) return { released: false };
  const held = await env.DB.prepare('SELECT 1 FROM reservations WHERE session_id = ? LIMIT 1').bind(sessionId).first();
  if (!held) return { released: false };
  try {
    const s = await stripe(env, `checkout/sessions/${sessionId}`, {}, 'GET');
    if (s.payment_status === 'paid' || s.payment_status === 'no_payment_required') {
      await finalizeSession(env, s); // they actually paid – record it instead
      return { released: false, paid: true };
    }
    if (s.status === 'open') await stripe(env, `checkout/sessions/${sessionId}/expire`, {});
  } catch (e) {
    if (e.status !== 404) console.error('release', e);
  }
  await releaseSession(env.DB, sessionId);
  return { released: true };
}


// Cart pricing used by BOTH the cart page and checkout, so the customer always
// sees the same numbers Stripe will charge. Prices, shipping, and discounts are
// always calculated here on the server – never in the browser.

import { getItemsByIds, getShipConfig, shipPiece } from './db.js';
import { quoteShipment } from './shipping.js';
import { findPromo, applyPromo, describePromo } from './promos.js';

export const MAX_CART_LINES = 20;

// Takes [{id, qty}] from the browser and returns trusted line items + totals.
// `ignoreSession` = this shopper's own earlier checkout, whose hold shouldn't block them.
// The returned `plan` (boxes, weights, zone) is for Admin only – never send it to customers.
export async function priceCart(db, rawItems, { zip = '', method = 'ship', promo = '', ignoreSession = '' } = {}) {
  const merged = new Map();
  for (const it of Array.isArray(rawItems) ? rawItems : []) {
    const id = String(it?.id || '').slice(0, 40);
    const qty = Math.max(1, Math.min(99, parseInt(it?.qty, 10) || 1));
    if (id) merged.set(id, (merged.get(id) || 0) + qty);
  }
  if (merged.size > MAX_CART_LINES) return { error: `Carts are limited to ${MAX_CART_LINES} different pieces.` };

  const items = await getItemsByIds(db, [...merged.keys()]);
  if (ignoreSession && /^cs_[A-Za-z0-9_]+$/.test(ignoreSession)) {
    const { results } = await db
      .prepare('SELECT item_id, qty FROM reservations WHERE session_id = ? AND expires_at > ?')
      .bind(ignoreSession, Date.now())
      .all();
    for (const r of results) {
      const it = items.find((i) => i.id === r.item_id);
      if (it) it.available = Math.min(it.stock, it.available + r.qty);
    }
  }
  const byId = new Map(items.map((i) => [i.id, i]));
  const lines = [];
  const problems = [];
  const pieces = [];
  let subtotal = 0;

  for (const [id, qty] of merged) {
    const item = byId.get(id);
    if (!item || item.status !== 'active' || item.stock <= 0) {
      problems.push({ id, message: `${item ? `“${item.title}”` : 'A piece in your cart'} has sold and was removed from your cart.`, remove: true });
      continue;
    }
    if (item.available <= 0) {
      problems.push({ id, message: `“${item.title}” is in another shopper’s checkout right now. If they don’t complete it, it comes back within 30 minutes.`, remove: false });
      continue;
    }
    let useQty = qty;
    if (qty > item.available) {
      useQty = item.available;
      problems.push({ id, message: `Only ${item.available} of “${item.title}” available – quantity updated.`, remove: false, qty: useQty });
    }
    lines.push({ id, title: item.title, qty: useQty, price_cents: item.price_cents, image: item.images[0] || '', max: item.available });
    pieces.push(shipPiece(item, useQty));
    subtotal += item.price_cents * useQty;
  }

  let discount = 0;
  let freeShip = false;
  let promoInfo = null;
  let promoError = '';
  if (promo && lines.length) {
    const r = applyPromo(await findPromo(db, promo), lines, subtotal);
    if (r.error) promoError = r.error;
    else {
      discount = r.discount_cents;
      freeShip = r.free_shipping;
      promoInfo = { code: r.promo.code, label: describePromo(r.promo), limited: r.limited, eligible_ids: r.eligible_ids };
    }
  }
  const afterDiscount = subtotal - discount;

  const { settings, rates, zoneText } = await getShipConfig(db);
  let shipping = 0;
  let shippingLabel = '';
  let plan = null;
  let needZip = false;
  if (method === 'pickup') {
    if (!settings.pickupEnabled) return { error: 'Local pickup is not available right now.' };
    shippingLabel = `Local pickup – ${settings.pickupCity || 'Olathe, KS'}`;
  } else if (lines.length) {
    if (!/^\d{5}$/.test(zip)) needZip = true;
    else {
      plan = quoteShipment(pieces, zip, settings, rates, zoneText);
      if (plan.error) return { error: plan.error };
      shipping = Math.round(plan.total * 100);
      shippingLabel = 'USPS Ground Advantage';
      const freeOver = Number(settings.freeShippingOver) || 0;
      if (freeShip || (freeOver > 0 && afterDiscount >= Math.round(freeOver * 100))) {
        shipping = 0;
        shippingLabel = 'USPS Ground Advantage – free shipping';
      }
    }
  }

  return {
    lines,
    problems,
    subtotal_cents: subtotal,
    discount_cents: discount,
    promo: promoInfo,
    promo_error: promoError,
    shipping_cents: shipping,
    shipping_label: shippingLabel,
    need_zip: needZip,
    total_cents: afterDiscount + shipping,
    pickup_enabled: !!settings.pickupEnabled,
    pickup_city: settings.pickupCity || '',
    plan,
  };
}

// Removes admin-only details before sending a cart quote to the browser.
export function publicCart(c) {
  const { plan, ...pub } = c;
  return pub;
}

// Promo codes (set up in Admin > Promo codes).
// kind: 'percent' (value = % off), 'amount' (value = $ off), 'free_shipping'
// item_ids: [] = every piece, or a list of piece ids the code applies to.
import { str, num, int } from './util.js';

export const normCode = (c) => String(c || '').trim().toUpperCase().replace(/\s+/g, '').slice(0, 30);

const expiresAt = (d) => (d ? Date.parse(`${d}T23:59:59-06:00`) : Infinity); // end of day, Central

export const promoItemIds = (p) => {
  try {
    const a = JSON.parse(p?.item_ids || '[]');
    return Array.isArray(a) ? a.map(String) : [];
  } catch {
    return [];
  }
};

export async function findPromo(db, code) {
  const c = normCode(code);
  if (!c) return null;
  return db.prepare('SELECT * FROM promos WHERE code = ?').bind(c).first();
}

// lines: [{id, qty, price_cents}]. Returns { promo, discount_cents, free_shipping, eligible_ids } or { error }.
export function applyPromo(p, lines, subtotalCents) {
  if (!p || !p.active) return { error: 'That promo code isn’t valid.' };
  if (Date.now() > expiresAt(p.expires)) return { error: 'That promo code has expired.' };
  if (p.max_uses > 0 && p.uses >= p.max_uses) return { error: 'That promo code has been fully used.' };
  if (subtotalCents < (p.min_subtotal_cents || 0)) {
    return { error: `That code needs an order of at least $${(p.min_subtotal_cents / 100).toFixed(2)}.` };
  }
  const ids = promoItemIds(p);
  const eligible = ids.length ? lines.filter((l) => ids.includes(l.id)) : lines;
  if (!eligible.length) return { error: 'That promo code doesn’t apply to the pieces in your cart.' };
  const eligibleSubtotal = eligible.reduce((n, l) => n + l.price_cents * l.qty, 0);

  let discount = 0;
  if (p.kind === 'percent') discount = Math.round((eligibleSubtotal * Math.min(100, Math.max(0, p.value))) / 100);
  else if (p.kind === 'amount') discount = Math.round(Math.max(0, p.value) * 100);
  discount = Math.min(discount, eligibleSubtotal);
  return { promo: p, discount_cents: discount, free_shipping: p.kind === 'free_shipping', eligible_ids: eligible.map((l) => l.id), limited: ids.length > 0 };
}

export function describePromo(p) {
  const base = p.kind === 'percent' ? `${p.value}% off` : p.kind === 'amount' ? `$${Number(p.value).toFixed(2)} off` : 'Free shipping';
  return base;
}

// Validates promo data from the admin form.
export function cleanPromo(b) {
  const code = normCode(b?.code);
  if (!/^[A-Z0-9_-]{3,30}$/.test(code)) return { error: 'Codes need 3–30 letters or numbers (no spaces).' };
  const kind = ['percent', 'amount', 'free_shipping'].includes(b.kind) ? b.kind : null;
  if (!kind) return { error: 'Choose a discount type.' };
  const value = num(b.value, 0);
  if (kind === 'percent' && !(value > 0 && value <= 100)) return { error: 'Percent off must be between 1 and 100.' };
  if (kind === 'amount' && !(value > 0)) return { error: 'Enter the dollar amount off.' };
  const expires = str(b.expires, 10);
  if (expires && !/^\d{4}-\d{2}-\d{2}$/.test(expires)) return { error: 'Invalid expiration date.' };
  const item_ids = b.applies === 'some' ? (Array.isArray(b.item_ids) ? b.item_ids : []).map((x) => str(x, 40)).filter(Boolean).slice(0, 200) : [];
  if (b.applies === 'some' && !item_ids.length) return { error: 'Choose at least one piece, or set “Applies to” to all pieces.' };
  return {
    code,
    kind,
    value: kind === 'free_shipping' ? 0 : value,
    min_subtotal_cents: Math.max(0, Math.round(num(b.min_subtotal, 0) * 100)),
    expires,
    max_uses: Math.max(0, int(b.max_uses, 0)),
    active: b.active === false ? 0 : 1,
    note: str(b.note, 200),
    item_ids: JSON.stringify(item_ids),
  };
}

import { str, num, int } from './util.js';

// Promo codes (set up in Admin > Promo codes).
// kind: 'percent' (value = % off items), 'amount' (value = $ off items), 'free_shipping'

export const normCode = (c) => String(c || '').trim().toUpperCase().replace(/\s+/g, '').slice(0, 30);

// End of the expiration day in Central time.
const expiresAt = (d) => (d ? Date.parse(`${d}T23:59:59-06:00`) : Infinity);

export async function findPromo(db, code) {
  const c = normCode(code);
  if (!c) return null;
  return db.prepare('SELECT * FROM promos WHERE code = ?').bind(c).first();
}

// Returns { promo, discount_cents, free_shipping } or { error }.
export function applyPromo(p, subtotalCents) {
  if (!p || !p.active) return { error: 'That promo code isn’t valid.' };
  if (Date.now() > expiresAt(p.expires)) return { error: 'That promo code has expired.' };
  if (p.max_uses > 0 && p.uses >= p.max_uses) return { error: 'That promo code has been fully used.' };
  if (subtotalCents < (p.min_subtotal_cents || 0)) {
    return { error: `That code needs an order of at least $${(p.min_subtotal_cents / 100).toFixed(2)}.` };
  }
  let discount = 0;
  if (p.kind === 'percent') discount = Math.round((subtotalCents * Math.min(100, Math.max(0, p.value))) / 100);
  else if (p.kind === 'amount') discount = Math.round(Math.max(0, p.value) * 100);
  discount = Math.min(discount, subtotalCents);
  return { promo: p, discount_cents: discount, free_shipping: p.kind === 'free_shipping' };
}

export function describePromo(p) {
  if (p.kind === 'percent') return `${p.value}% off`;
  if (p.kind === 'amount') return `$${Number(p.value).toFixed(2)} off`;
  return 'Free shipping';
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
  return {
    code,
    kind,
    value: kind === 'free_shipping' ? 0 : value,
    min_subtotal_cents: Math.max(0, Math.round(num(b.min_subtotal, 0) * 100)),
    expires,
    max_uses: Math.max(0, int(b.max_uses, 0)),
    active: b.active === false ? 0 : 1,
    note: str(b.note, 200),
  };
}


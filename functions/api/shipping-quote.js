// Cart page totals: items, promo code, shipping (customers only see the final cost).
import { priceCart, publicCart } from '../../lib/cart.js';
import { maybeSync } from '../../lib/orders.js';
import { json, bad, readJson } from '../../lib/util.js';

export async function onRequestPost(context) {
  const { request, env } = context;
  const body = await readJson(request);
  if (!body) return bad('Invalid request');
  await maybeSync(context);
  const method = body.method === 'pickup' ? 'pickup' : 'ship';
  const zip = String(body.zip || '').trim();
  if (method === 'ship' && zip && !/^\d{5}$/.test(zip)) return bad('Please enter a 5-digit US ZIP code.');
  const result = await priceCart(env.DB, body.items, { zip, method, promo: body.promo, ignoreSession: String(body.previous || '') });
  if (result.error) return bad(result.error);
  return json(publicCart(result));
}

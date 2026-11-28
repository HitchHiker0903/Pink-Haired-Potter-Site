import { syncOpenCheckouts } from '../../../../lib/orders.js';
import { json } from '../../../../lib/util.js';

// Checks open checkouts with Stripe first, so paid orders always show up here.
export async function onRequestGet({ env }) {
  let sync = null;
  try { sync = await syncOpenCheckouts(env, { limit: 15 }); } catch (e) { sync = { errors: [String(e.message || e)] }; }
  const { results } = await env.DB.prepare('SELECT * FROM orders ORDER BY created_at DESC LIMIT 500').all();
  return json({ orders: results, sync });
}

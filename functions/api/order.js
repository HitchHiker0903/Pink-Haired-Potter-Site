// Order confirmation for the thank-you page. If the webhook hasn't recorded the
// order yet, this checks with Stripe and records it right away.
import { getContent } from '../../lib/db.js';
import { finalizeSession } from '../../lib/orders.js';
import { stripe } from '../../lib/stripe.js';
import { json, bad } from '../../lib/util.js';

export async function onRequestGet({ request, env }) {
  const sessionId = new URL(request.url).searchParams.get('session_id') || '';
  if (!/^cs_[A-Za-z0-9_]+$/.test(sessionId)) return bad('Missing order reference');

  let order = await env.DB.prepare('SELECT * FROM orders WHERE session_id = ?').bind(sessionId).first();
  if (!order) {
    let s;
    try {
      s = await stripe(env, `checkout/sessions/${sessionId}`, {}, 'GET');
    } catch {
      return bad('Order not found', 404);
    }
    if (s.payment_status !== 'paid' && s.payment_status !== 'no_payment_required') return bad('Payment not completed', 402);
    await finalizeSession(env, s);
    order = await env.DB.prepare('SELECT * FROM orders WHERE session_id = ?').bind(sessionId).first();
    if (!order) return bad('Order not found', 404);
  }

  const out = {
    fulfillment: order.fulfillment,
    first_name: String(order.name || '').split(' ')[0],
    items: JSON.parse(order.items || '[]').map(({ title, qty }) => ({ title, qty })),
    total_cents: order.total_cents,
  };
  if (order.fulfillment === 'pickup') {
    const c = await getContent(env.DB, { includePrivate: true });
    out.pickup_address = c.private_pickup_address || '';
    out.pickup_instructions = c.private_pickup_instructions || '';
  }
  return json(out);
}

// Stripe calls this after a checkout finishes or expires.
// Events to send: checkout.session.completed, checkout.session.expired
// (Payload style: "Snapshot". Each Stripe sandbox/live account needs its own endpoint + signing secret.)
import { verifyStripeSignature } from '../../lib/stripe.js';
import { finalizeSession, releaseSession } from '../../lib/orders.js';
import { setMeta } from '../../lib/db.js';
import { json, bad } from '../../lib/util.js';

export async function onRequestPost({ request, env }) {
  const payload = await request.text();
  const db = env.DB;
  if (!env.STRIPE_WEBHOOK_SECRET) {
    await setMeta(db, 'webhook', { at: Date.now(), ok: false, error: 'STRIPE_WEBHOOK_SECRET is not set in Cloudflare.' });
    return bad('Webhook secret not configured', 500);
  }
  const ok = await verifyStripeSignature(payload, request.headers.get('Stripe-Signature'), env.STRIPE_WEBHOOK_SECRET);
  if (!ok) {
    await setMeta(db, 'webhook', { at: Date.now(), ok: false, error: 'Signature check failed – STRIPE_WEBHOOK_SECRET in Cloudflare does not match this Stripe webhook’s signing secret (sandbox and live each have their own).' });
    return bad('Invalid signature', 400);
  }

  let event;
  try { event = JSON.parse(payload); } catch { return bad('Bad payload'); }
  const s = event.data?.object;
  if (!s) {
    await setMeta(db, 'webhook', { at: Date.now(), ok: false, type: event.type, error: 'Event has no data – set the Stripe destination’s payload style to “Snapshot”, not “Thin”.' });
    return json({ received: true });
  }

  let note = 'ignored';
  try {
    if (event.type === 'checkout.session.expired') {
      await releaseSession(db, s.id);
      note = 'hold released';
    } else if (event.type === 'checkout.session.completed' || event.type === 'checkout.session.async_payment_succeeded') {
      const r = await finalizeSession(env, s);
      note = r.created ? 'order recorded' : r.duplicate ? 'already recorded' : r.deposit ? 'deposit recorded' : r.unpaid ? 'not paid yet' : 'not a shop order';
    }
    await setMeta(db, 'webhook', { at: Date.now(), ok: true, type: event.type, note, livemode: !!event.livemode });
  } catch (e) {
    await setMeta(db, 'webhook', { at: Date.now(), ok: false, type: event.type, error: String(e.message || e) });
    throw e;
  }
  return json({ received: true, note });
}

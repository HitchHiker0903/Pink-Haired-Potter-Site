// The shopper came back from Stripe without paying (or started over):
// close their Stripe checkout and release the hold right away.
import { releaseCheckout } from '../../lib/orders.js';
import { json, bad, readJson } from '../../lib/util.js';

export async function onRequestPost({ request, env }) {
  const b = await readJson(request);
  if (!b) return bad('Invalid request');
  return json(await releaseCheckout(env, String(b.session_id || '')));
}

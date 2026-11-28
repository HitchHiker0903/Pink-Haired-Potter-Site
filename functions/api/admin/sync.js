// Admin: check every open checkout with Stripe right now (records paid orders, releases holds).
import { syncOpenCheckouts } from '../../../lib/orders.js';
import { json } from '../../../lib/util.js';

export async function onRequestPost({ env }) {
  return json(await syncOpenCheckouts(env, { limit: 25 }));
}

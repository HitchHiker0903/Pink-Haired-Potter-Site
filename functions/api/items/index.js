import { listShopItems } from '../../../lib/db.js';
import { maybeSync } from '../../../lib/orders.js';
import { json } from '../../../lib/util.js';

const pub = ({ stock, weight_lbs, length_in, width_in, height_in, status, sort, updated_at, ...rest }) => rest;

export async function onRequestGet(context) {
  await maybeSync(context);
  const items = await listShopItems(context.env.DB);
  return json({ items: items.map(pub) });
}

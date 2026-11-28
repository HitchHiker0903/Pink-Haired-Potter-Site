import { getItem } from '../../../lib/db.js';
import { maybeSync } from '../../../lib/orders.js';
import { json, bad } from '../../../lib/util.js';

export async function onRequestGet(context) {
  await maybeSync(context);
  const item = await getItem(context.env.DB, String(context.params.id));
  if (!item || item.status !== 'active') return bad('Not found', 404);
  const { weight_lbs, length_in, width_in, height_in, status, sort, updated_at, ...pub } = item;
  pub.sold = item.stock <= 0;
  return json({ item: pub });
}

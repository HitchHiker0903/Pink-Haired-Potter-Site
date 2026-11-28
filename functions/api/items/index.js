import { listShopItems } from '../../../lib/db.js';
import { json } from '../../../lib/util.js';

const pub = ({ stock, weight_lbs, length_in, width_in, height_in, status, sort, updated_at, ...rest }) => rest;

export async function onRequestGet({ env }) {
  const items = await listShopItems(env.DB);
  return json({ items: items.map(pub) });
}

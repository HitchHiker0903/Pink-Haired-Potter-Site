import { listItems } from '../../../../lib/db.js';
import { json, bad, readJson, uid } from '../../../../lib/util.js';
import { cleanItem } from '../../../../lib/admin-items.js';

export async function onRequestGet({ env }) {
  const items = await listItems(env.DB);
  // Who is holding what right now (for the "In a checkout" tag).
  const { results } = await env.DB
    .prepare('SELECT item_id, SUM(qty) AS q, MAX(expires_at) AS until FROM reservations WHERE expires_at > ? GROUP BY item_id')
    .bind(Date.now())
    .all();
  const holds = Object.fromEntries(results.map((r) => [r.item_id, { qty: r.q, until: r.until }]));
  return json({ items: items.map((i) => ({ ...i, hold: holds[i.id] || null })) });
}

export async function onRequestPost({ request, env }) {
  const c = cleanItem(await readJson(request));
  if (c.error) return bad(c.error);
  const id = uid();
  const now = Date.now();
  const min = await env.DB.prepare('SELECT MIN(sort) AS m FROM items').first();
  await env.DB
    .prepare(`INSERT INTO items (id, title, description, price_cents, weight_lbs, length_in, width_in, height_in, stock, category, images, featured, status, sort, created_at, updated_at)
              VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`)
    .bind(id, c.title, c.description, c.price_cents, c.weight_lbs, c.length_in, c.width_in, c.height_in, c.stock, c.category, JSON.stringify(c.images), c.featured, c.status, (min?.m ?? 1) - 1, now, now)
    .run();
  return json({ id });
}

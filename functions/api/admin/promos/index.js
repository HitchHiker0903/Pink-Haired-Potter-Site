// Promo codes: list + create.
import { json, bad, readJson } from '../../../../lib/util.js';
import { cleanPromo } from '../../../../lib/promos.js';

export async function onRequestGet({ env }) {
  const { results } = await env.DB.prepare('SELECT * FROM promos ORDER BY created_at DESC').all();
  return json({ promos: results });
}

export async function onRequestPost({ request, env }) {
  const p = cleanPromo(await readJson(request));
  if (p.error) return bad(p.error);
  const exists = await env.DB.prepare('SELECT 1 FROM promos WHERE code=?').bind(p.code).first();
  if (exists) return bad('That code already exists.');
  await env.DB
    .prepare('INSERT INTO promos (code, kind, value, min_subtotal_cents, expires, max_uses, uses, active, note, item_ids, created_at) VALUES (?,?,?,?,?,?,0,?,?,?,?)')
    .bind(p.code, p.kind, p.value, p.min_subtotal_cents, p.expires, p.max_uses, p.active, p.note, p.item_ids, Date.now())
    .run();
  return json({ ok: true, code: p.code });
}

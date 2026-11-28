import { json, bad, readJson } from '../../../../lib/util.js';
import { cleanPromo } from '../../../../lib/promos.js';

export async function onRequestPut({ request, env, params }) {
  const b = await readJson(request);
  const p = cleanPromo({ ...b, code: params.code });
  if (p.error) return bad(p.error);
  const r = await env.DB
    .prepare('UPDATE promos SET kind=?, value=?, min_subtotal_cents=?, expires=?, max_uses=?, active=?, note=?, item_ids=? WHERE code=?')
    .bind(p.kind, p.value, p.min_subtotal_cents, p.expires, p.max_uses, p.active, p.note, p.item_ids, p.code)
    .run();
  if (!r.meta?.changes) return bad('Code not found', 404);
  return json({ ok: true });
}

export async function onRequestDelete({ env, params }) {
  await env.DB.prepare('DELETE FROM promos WHERE code=?').bind(String(params.code).toUpperCase()).run();
  return json({ ok: true });
}

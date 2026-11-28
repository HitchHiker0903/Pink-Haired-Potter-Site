import { getContent } from '../../../lib/db.js';
import { DEFAULT_CONTENT, PHOTO_KEYS } from '../../../lib/defaults.js';
import { parseZones } from '../../../lib/shipping.js';
import { json, bad, readJson, r2KeyFromUrl } from '../../../lib/util.js';

export async function onRequestGet({ env }) {
  return json(await getContent(env.DB, { includePrivate: true }));
}

// Body: { values: { key: value, ... } } – only known keys are saved.
export async function onRequestPut({ request, env }) {
  const b = await readJson(request);
  const values = b?.values;
  if (!values || typeof values !== 'object') return bad('Invalid request');
  const stmts = [];
  const replacedPhotos = [];
  for (const [k, v] of Object.entries(values)) {
    if (!(k in DEFAULT_CONTENT)) continue;
    let val = typeof v === 'string' ? v : JSON.stringify(v);
    if (k === 'private_shipping') {
      try { JSON.parse(val); } catch { return bad('Shipping settings are not valid.'); }
    }
    if (k === 'private_usps_rates') {
      let rows;
      try { rows = JSON.parse(val); } catch { return bad('Rate table is not valid.'); }
      if (!Array.isArray(rows) || !rows.length || rows.some((r) => !Array.isArray(r.p) || r.p.length !== 9 || r.p.some((x) => !(Number(x) >= 0)))) {
        return bad('Every rate row needs 9 zone prices.');
      }
    }
    if (k === 'private_usps_zones' && parseZones(val).length < 10) return bad('The zone chart looks incomplete – check the format.');
    if (PHOTO_KEYS.includes(k)) {
      if (!val) val = DEFAULT_CONTENT[k]; // blank = back to the original photo
      if (!val.startsWith('/api/img/') && !val.startsWith('/images/')) return bad('Invalid photo.');
      const old = await env.DB.prepare('SELECT value FROM content WHERE key=?').bind(k).first();
      if (old?.value && old.value !== val) replacedPhotos.push(old.value);
    }
    stmts.push(env.DB.prepare('INSERT OR REPLACE INTO content (key, value) VALUES (?, ?)').bind(k, val.slice(0, 60000)));
  }
  if (stmts.length) await env.DB.batch(stmts);

  // Delete replaced home-page photos from storage (only ones uploaded to the "site" folder).
  for (const url of replacedPhotos) {
    const key = r2KeyFromUrl(url);
    if (!key || !key.startsWith('site/') || !env.BUCKET) continue;
    const stillUsed = await env.DB.prepare('SELECT 1 FROM content WHERE value=?').bind(url).first();
    if (!stillUsed) await env.BUCKET.delete(key);
  }
  return json({ ok: true, saved: stmts.length });
}

// Admin shipping calculator. Body: { zip, pieces: [{id, qty} | {title, lbs, l, w, h, qty}], settings?, rates?, zones? }
// Optional settings/rates/zones let Admin preview unsaved changes.
import { getItemsByIds, getShipConfig, shipPiece } from '../../../lib/db.js';
import { quoteShipment } from '../../../lib/shipping.js';
import { json, bad, readJson, num } from '../../../lib/util.js';

export async function onRequestPost({ request, env }) {
  const b = await readJson(request);
  if (!b || !Array.isArray(b.pieces)) return bad('Invalid request');
  const cfg = await getShipConfig(env.DB);
  const settings = b.settings ? { ...cfg.settings, ...b.settings } : cfg.settings;
  const rates = Array.isArray(b.rates) ? b.rates : cfg.rates;
  const zones = typeof b.zones === 'string' ? b.zones : cfg.zoneText;

  const ids = b.pieces.filter((p) => p.id).map((p) => String(p.id));
  const byId = new Map((await getItemsByIds(env.DB, ids)).map((i) => [i.id, i]));
  const pieces = [];
  for (const p of b.pieces.slice(0, 50)) {
    const qty = Math.max(1, Math.min(50, parseInt(p.qty, 10) || 1));
    if (p.id) {
      const it = byId.get(String(p.id));
      if (it) pieces.push(shipPiece(it, qty));
    } else {
      pieces.push({ title: String(p.title || 'Piece').slice(0, 80), qty, lbs: num(p.lbs, 0), l: num(p.l, 0), w: num(p.w, 0), h: num(p.h, 0) });
    }
  }
  if (!pieces.length) return bad('Add at least one piece.');
  const zipList = Array.isArray(b.zips) ? b.zips : [b.zip];
  const out = zipList.slice(0, 10).map((z) => quoteShipment(pieces, String(z || '').trim(), settings, rates, zones));
  const err = out.find((q) => q.error);
  if (err) return bad(err.error);
  return json(Array.isArray(b.zips) ? { quotes: out } : out[0]);
}

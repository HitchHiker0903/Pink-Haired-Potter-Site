// Database setup + shared queries (Cloudflare D1).
// Tables and new columns are created automatically, so no console/SQL steps are needed.

import { DEFAULT_CONTENT, DEFAULT_GALLERY } from './defaults.js';
import { DEFAULT_SHIP_SETTINGS, DEFAULT_RATE_TABLE, DEFAULT_ZONE_TEXT } from './shipping.js';
import { uid, parseImages } from './util.js';

const SCHEMA = [
  `CREATE TABLE IF NOT EXISTS items (
     id TEXT PRIMARY KEY, title TEXT NOT NULL, description TEXT NOT NULL DEFAULT '',
     price_cents INTEGER NOT NULL, weight_lbs REAL NOT NULL DEFAULT 2, stock INTEGER NOT NULL DEFAULT 1,
     category TEXT NOT NULL DEFAULT '', images TEXT NOT NULL DEFAULT '[]', featured INTEGER NOT NULL DEFAULT 0,
     status TEXT NOT NULL DEFAULT 'active', sort INTEGER NOT NULL DEFAULT 0,
     created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS reservations (
     session_id TEXT NOT NULL, item_id TEXT NOT NULL, qty INTEGER NOT NULL,
     title TEXT, price_cents INTEGER, expires_at INTEGER NOT NULL)`,
  `CREATE INDEX IF NOT EXISTS idx_res_item ON reservations(item_id)`,
  `CREATE INDEX IF NOT EXISTS idx_res_session ON reservations(session_id)`,
  `CREATE TABLE IF NOT EXISTS gallery (
     id TEXT PRIMARY KEY, url TEXT NOT NULL, caption TEXT NOT NULL DEFAULT '',
     collection TEXT NOT NULL DEFAULT '', sort INTEGER NOT NULL DEFAULT 0, created_at INTEGER NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS content (key TEXT PRIMARY KEY, value TEXT NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS orders (
     id TEXT PRIMARY KEY, session_id TEXT UNIQUE NOT NULL, created_at INTEGER NOT NULL,
     email TEXT, name TEXT, phone TEXT, fulfillment TEXT NOT NULL, shipping_address TEXT,
     items TEXT NOT NULL, subtotal_cents INTEGER, shipping_cents INTEGER, tax_cents INTEGER, total_cents INTEGER,
     est_zip TEXT, zip_mismatch INTEGER NOT NULL DEFAULT 0,
     status TEXT NOT NULL DEFAULT 'new', notes TEXT NOT NULL DEFAULT '')`,
  `CREATE TABLE IF NOT EXISTS custom_requests (
     id TEXT PRIMARY KEY, created_at INTEGER NOT NULL, name TEXT, email TEXT, phone TEXT,
     piece_type TEXT, size TEXT, colors TEXT, quantity TEXT, deadline TEXT, budget TEXT, details TEXT,
     photo_key TEXT, status TEXT NOT NULL DEFAULT 'new', notes TEXT NOT NULL DEFAULT '',
     deposit_url TEXT, deposit_link_id TEXT, deposit_amount_cents INTEGER, deposit_paid INTEGER NOT NULL DEFAULT 0)`,
  `CREATE TABLE IF NOT EXISTS promos (
     code TEXT PRIMARY KEY, kind TEXT NOT NULL, value REAL NOT NULL DEFAULT 0,
     min_subtotal_cents INTEGER NOT NULL DEFAULT 0, expires TEXT NOT NULL DEFAULT '',
     max_uses INTEGER NOT NULL DEFAULT 0, uses INTEGER NOT NULL DEFAULT 0, active INTEGER NOT NULL DEFAULT 1,
     note TEXT NOT NULL DEFAULT '', created_at INTEGER NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS checkout_quotes (session_id TEXT PRIMARY KEY, created_at INTEGER NOT NULL, data TEXT NOT NULL)`,
];

// Columns added after the first version of the site.
const NEW_COLUMNS = {
  items: { length_in: 'REAL', width_in: 'REAL', height_in: 'REAL' },
  orders: { ship_plan: 'TEXT', promo_code: 'TEXT', discount_cents: 'INTEGER' },
  promos: { item_ids: "TEXT NOT NULL DEFAULT '[]'" },
};

let ready = false;

export async function ensureSchema(db) {
  if (ready) return;
  await db.batch(SCHEMA.map((s) => db.prepare(s.replace(/\s+/g, ' '))));

  for (const [table, cols] of Object.entries(NEW_COLUMNS)) {
    const { results } = await db.prepare(`PRAGMA table_info(${table})`).all();
    const have = new Set(results.map((r) => r.name));
    for (const [col, type] of Object.entries(cols)) {
      if (!have.has(col)) await db.prepare(`ALTER TABLE ${table} ADD COLUMN ${col} ${type}`).run();
    }
  }

  // One-time move of the very first weight-tier "shipping" setting.
  const old = await db.prepare(`SELECT value FROM content WHERE key='shipping'`).first();
  if (old) {
    let o = {};
    try { o = JSON.parse(old.value); } catch {}
    const s = { ...DEFAULT_SHIP_SETTINGS };
    if ('pickupEnabled' in o) s.pickupEnabled = !!o.pickupEnabled;
    if (o.pickupCity) s.pickupCity = o.pickupCity;
    if (o.freeShippingOver) s.freeShippingOver = Number(o.freeShippingOver) || 0;
    await db.batch([
      db.prepare('INSERT OR IGNORE INTO content (key, value) VALUES (?, ?)').bind('private_shipping', JSON.stringify(s)),
      db.prepare(`DELETE FROM content WHERE key='shipping'`),
    ]);
  }

  // Add any text/photo/setting keys that don't exist yet (never overwrites edits).
  await db.batch(
    Object.entries(DEFAULT_CONTENT).map(([k, v]) => db.prepare('INSERT OR IGNORE INTO content (key, value) VALUES (?, ?)').bind(k, v))
  );

  const seeded = await db.prepare(`SELECT value FROM content WHERE key='meta_seeded'`).first();
  if (!seeded) {
    const now = Date.now();
    const stmts = DEFAULT_GALLERY.map((g, i) =>
      db.prepare('INSERT INTO gallery (id, url, caption, collection, sort, created_at) VALUES (?,?,?,?,?,?)')
        .bind(uid(), g.url, g.caption, g.collection, i, now - i)
    );
    stmts.push(db.prepare(`INSERT OR REPLACE INTO content (key, value) VALUES ('meta_seeded', '1')`));
    await db.batch(stmts);
  }
  ready = true;
}

export async function getContent(db, { includePrivate = false } = {}) {
  const { results } = await db.prepare('SELECT key, value FROM content').all();
  const out = {};
  for (const r of results) {
    if (r.key.startsWith('meta_')) continue;
    if (!includePrivate && r.key.startsWith('private_')) continue;
    out[r.key] = r.value;
  }
  return out;
}

// Internal status values (never sent to customers).
export async function getMeta(db, key) {
  const r = await db.prepare('SELECT value FROM content WHERE key = ?').bind(`meta_${key}`).first();
  try { return r ? JSON.parse(r.value) : null; } catch { return null; }
}
export async function setMeta(db, key, value) {
  await db.prepare('INSERT OR REPLACE INTO content (key, value) VALUES (?, ?)').bind(`meta_${key}`, JSON.stringify(value)).run();
}

export async function getShipConfig(db) {
  const { results } = await db
    .prepare(`SELECT key, value FROM content WHERE key IN ('private_shipping','private_usps_rates','private_usps_zones')`)
    .all();
  const m = Object.fromEntries(results.map((r) => [r.key, r.value]));
  let settings = {};
  let rates = null;
  try { settings = JSON.parse(m.private_shipping || '{}'); } catch {}
  try { rates = JSON.parse(m.private_usps_rates || 'null'); } catch {}
  return {
    settings: { ...DEFAULT_SHIP_SETTINGS, ...settings, defaultDims: { ...DEFAULT_SHIP_SETTINGS.defaultDims, ...(settings.defaultDims || {}) } },
    rates: Array.isArray(rates) && rates.length ? rates : DEFAULT_RATE_TABLE,
    zoneText: m.private_usps_zones || DEFAULT_ZONE_TEXT,
  };
}

// Items + how many are still buyable (stock minus active checkout holds).
const ITEM_SELECT = `SELECT i.*, i.stock - COALESCE(
    (SELECT SUM(r.qty) FROM reservations r WHERE r.item_id = i.id AND r.expires_at > ?), 0) AS available
  FROM items i`;

export function shapeItem(row) {
  if (!row) return null;
  return {
    id: row.id,
    title: row.title,
    description: row.description,
    price_cents: row.price_cents,
    weight_lbs: row.weight_lbs,
    length_in: row.length_in ?? null,
    width_in: row.width_in ?? null,
    height_in: row.height_in ?? null,
    stock: row.stock,
    available: Math.max(0, row.available ?? row.stock),
    category: row.category,
    images: parseImages(row.images),
    featured: !!row.featured,
    status: row.status,
    sort: row.sort,
    created_at: row.created_at,
    updated_at: row.updated_at,
  };
}

export const shipPiece = (item, qty) => ({
  id: item.id,
  title: item.title,
  qty,
  lbs: Number(item.weight_lbs) || 0,
  l: Number(item.length_in) || 0,
  w: Number(item.width_in) || 0,
  h: Number(item.height_in) || 0,
});

export async function listItems(db, where = '') {
  const { results } = await db
    .prepare(`${ITEM_SELECT} ${where} ORDER BY i.sort ASC, i.created_at DESC`)
    .bind(Date.now())
    .all();
  return results.map(shapeItem);
}
export const listShopItems = (db) => listItems(db, `WHERE i.status = 'active' AND i.stock > 0`);

export async function getItemsByIds(db, ids) {
  if (!ids.length) return [];
  const { results } = await db
    .prepare(`${ITEM_SELECT} WHERE i.id IN (${ids.map(() => '?').join(',')})`)
    .bind(Date.now(), ...ids)
    .all();
  return results.map(shapeItem);
}

export async function getItem(db, id) {
  return shapeItem(await db.prepare(`${ITEM_SELECT} WHERE i.id = ?`).bind(Date.now(), id).first());
}

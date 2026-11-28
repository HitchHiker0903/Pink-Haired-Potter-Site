// Shipping calculator: wraps each piece, packs the pieces into the smallest
// standard box(es), and prices each box with the USPS Ground Advantage chart.
// All settings live in Admin > Shipping; customers only ever see the final price.

import { DEFAULT_RATES, DEFAULT_ZONES } from './usps-data.js';

export const DEFAULT_SHIP_SETTINGS = {
  wrapInches: 2, // bubble wrap thickness on every side of each piece
  wrapLbPerCuFt: 0.6, // weight of the bubble wrap layer (lb per cubic foot of wrap)
  extraLbPerBox: 0.25, // tape, paper fill, label
  defaultDims: { l: 5, w: 5, h: 5 }, // used if a piece has no dimensions entered
  handlingFee: 0, // $ added once per shipped order
  freeShippingOver: 0, // free shipping when the (discounted) subtotal reaches this $ (0 = off)
  dimDivisor: 166, // USPS dimensional weight divisor
  maxBoxLbs: 70, // USPS maximum
  allowSplit: true, // ship in more than one box when that is cheaper
  pickupEnabled: true,
  pickupCity: 'Olathe, KS',
  originZip: '66061',
  // Standard box sizes (inside dimensions, inches) and empty box weight (lbs).
  boxes: [
    [6, 6, 6], [8, 6, 4], [8, 8, 6], [8, 8, 8], [10, 8, 6], [10, 10, 6], [10, 10, 10],
    [12, 10, 8], [12, 12, 4], [12, 12, 6], [12, 12, 8], [12, 12, 12], [14, 10, 10], [14, 14, 6], [14, 14, 10],
    [14, 14, 14], [16, 12, 12], [16, 16, 6], [16, 16, 10], [16, 16, 16], [18, 14, 12], [18, 18, 12],
    [18, 18, 18], [20, 20, 12], [20, 20, 20], [24, 18, 18], [24, 24, 16], [24, 24, 24],
  ].map(([l, w, h]) => ({ l, w, h, lbs: boxWeightGuess(l, w, h), on: true })),
};

// Single-wall corrugated box ≈ 0.0012 lb per square inch of outside surface.
export function boxWeightGuess(l, w, h) {
  return Math.round(2 * (l * w + l * h + w * h) * 0.0012 * 100) / 100;
}

export const DEFAULT_RATE_TABLE = DEFAULT_RATES;
export const DEFAULT_ZONE_TEXT = DEFAULT_ZONES;

// ---------------- Zones ----------------
export function parseZones(text) {
  const out = [];
  for (const raw of String(text || '').split('\n')) {
    const line = raw.trim();
    if (!line) continue;
    const m = line.match(/^(\d{3,5})\s*(?:-+\s*(\d{3,5}))?\s*[:\s]\s*(\d)\+?$/);
    if (!m) continue;
    const lo = m[1];
    const hi = m[2] || m[1];
    out.push({ digits: lo.length, lo: Number(lo), hi: Number(hi), zone: Number(m[3]) });
  }
  return out;
}

export function zoneFor(zip, zones) {
  if (!/^\d{5}$/.test(zip)) return null;
  const five = Number(zip);
  const ex = zones.find((z) => z.digits === 5 && five >= z.lo && five <= z.hi);
  if (ex) return ex.zone;
  const p = Number(zip.slice(0, 3));
  const hit = zones.find((z) => z.digits === 3 && p >= z.lo && p <= z.hi);
  if (hit) return hit.zone;
  // Unlisted prefix: use the nearest listed prefix.
  let best = null;
  for (const z of zones) {
    if (z.digits !== 3) continue;
    const d = p < z.lo ? z.lo - p : p - z.hi;
    if (!best || d < best.d) best = { d, zone: z.zone };
  }
  return best ? best.zone : 8;
}

// ---------------- Rates ----------------
// Converts a "Weight not over" label (e.g. "4 oz", "15.999 oz", "12") to pounds.
function rowLbs(w) {
  const s = String(w).trim().toLowerCase();
  if (s === 'oversized') return null;
  const n = parseFloat(s);
  return s.includes('oz') ? n / 16 : n;
}

export function basePrice(rates, billableLbs, zone) {
  const col = Math.min(Math.max(zone, 1), 9) - 1;
  for (const r of rates) {
    const lbs = rowLbs(r.w);
    if (lbs !== null && billableLbs <= lbs + 1e-9) return { price: Number(r.p[col]), row: r.w };
  }
  return null; // over 70 lb
}

function oversizedPrice(rates, zone) {
  const r = rates.find((x) => String(x.w).toLowerCase() === 'oversized');
  return r ? Number(r.p[Math.min(Math.max(zone, 1), 9) - 1]) : null;
}

// ---------------- Packing ----------------
const perms = ({ l, w, h }) => {
  const set = new Map();
  for (const [a, b, c] of [[l, w, h], [l, h, w], [w, l, h], [w, h, l], [h, l, w], [h, w, l]]) set.set(`${a}x${b}x${c}`, { l: a, w: b, h: c });
  return [...set.values()];
};
const vol = (d) => d.l * d.w * d.h;

// Guillotine 3-D packing heuristic. Returns true if every piece fits in the box.
export function fits(box, pieces) {
  let spaces = [{ l: box.l, w: box.w, h: box.h }];
  const list = [...pieces].sort((a, b) => vol(b) - vol(a) || Math.max(b.l, b.w, b.h) - Math.max(a.l, a.w, a.h));
  for (const p of list) {
    let best = null;
    spaces.forEach((s, si) => {
      for (const o of perms(p)) {
        if (o.l <= s.l + 1e-9 && o.w <= s.w + 1e-9 && o.h <= s.h + 1e-9) {
          const waste = vol(s) - vol(o);
          if (!best || waste < best.waste) best = { si, o, waste };
        }
      }
    });
    if (!best) return false;
    const s = spaces[best.si];
    const o = best.o;
    spaces.splice(best.si, 1);
    const next = [
      { l: s.l - o.l, w: s.w, h: s.h },
      { l: o.l, w: s.w - o.w, h: s.h },
      { l: o.l, w: o.w, h: s.h - o.h },
    ].filter((x) => x.l > 0.01 && x.w > 0.01 && x.h > 0.01);
    spaces = spaces.concat(next).sort((a, b) => vol(a) - vol(b));
  }
  return true;
}

function wrapPiece(item, s) {
  const t = Number(s.wrapInches) || 0;
  const d = item.l > 0 && item.w > 0 && item.h > 0 ? item : { ...item, ...s.defaultDims, guessed: true };
  const wrapped = { l: d.l + 2 * t, w: d.w + 2 * t, h: d.h + 2 * t };
  const shellCuFt = (vol(wrapped) - vol(d)) / 1728;
  const wrapLbs = shellCuFt * (Number(s.wrapLbPerCuFt) || 0);
  return { ...wrapped, id: item.id, title: item.title, pieceLbs: Number(item.lbs) || 0, wrapLbs, guessed: !!d.guessed, raw: { l: d.l, w: d.w, h: d.h } };
}

const boxesOf = (s) =>
  (s.boxes || [])
    .filter((b) => b.on !== false && b.l > 0 && b.w > 0 && b.h > 0)
    .map((b) => ({ ...b, lbs: Number(b.lbs) || boxWeightGuess(b.l, b.w, b.h) }))
    .sort((a, b) => vol(a) - vol(b) || a.l + a.w + a.h - (b.l + b.w + b.h));

const groupLbs = (g, box, s) => g.reduce((n, p) => n + p.pieceLbs + p.wrapLbs, 0) + box.lbs + (Number(s.extraLbPerBox) || 0);

function smallestBox(group, boxes, s) {
  return boxes.find((b) => fits(b, group) && groupLbs(group, b, s) <= (s.maxBoxLbs || 70)) || null;
}

// Greedy fill: put as many pieces as fit into `cap` box, then shrink each group
// to the smallest box that holds it.
function greedy(pieces, cap, boxes, s) {
  let left = [...pieces].sort((a, b) => vol(b) - vol(a));
  const out = [];
  while (left.length) {
    const group = [];
    const rest = [];
    for (const p of left) {
      if (cap && fits(cap, [...group, p]) && groupLbs([...group, p], cap, s) <= (s.maxBoxLbs || 70)) group.push(p);
      else rest.push(p);
    }
    if (!group.length) {
      // No standard box fits this piece: use the smallest standard box that fits it alone,
      // or a custom box 1" bigger than the wrapped piece.
      const p = rest.shift();
      const solo = smallestBox([p], boxes, s);
      if (solo) out.push({ box: solo, pieces: [p] });
      else {
        const custom = { l: Math.ceil(p.l + 1), w: Math.ceil(p.w + 1), h: Math.ceil(p.h + 1), custom: true };
        custom.lbs = boxWeightGuess(custom.l, custom.w, custom.h);
        out.push({ box: custom, pieces: [p] });
      }
      left = rest;
      continue;
    }
    out.push({ box: smallestBox(group, boxes, s) || cap, pieces: group });
    left = rest;
  }
  return out;
}

// Builds a few packing plans and returns them all (pricing picks the cheapest).
export function packOptions(pieces, s) {
  const boxes = boxesOf(s);
  const plans = [];
  // 1) Everything in one box – each standard box that fits (smallest first).
  const singles = boxes.filter((b) => fits(b, pieces) && groupLbs(pieces, b, s) <= (s.maxBoxLbs || 70)).slice(0, 4);
  for (const b of singles) plans.push({ name: `One box (${b.l}×${b.w}×${b.h})`, groups: [{ box: b, pieces }] });
  if (s.allowSplit !== false || !singles.length) {
    // 2) Fill the biggest box, then the next…
    plans.push({ name: 'Fewest large boxes', groups: greedy(pieces, boxes[boxes.length - 1], boxes, s) });
    // 3) Fill boxes up to 1 cubic foot (avoids USPS dimensional weight)
    const cuFt = boxes.filter((b) => vol(b) <= 1728);
    if (cuFt.length) plans.push({ name: 'Boxes ≤ 1 cubic foot', groups: greedy(pieces, cuFt[cuFt.length - 1], boxes, s) });
    // 4) Each piece in its own box
    if (pieces.length > 1) plans.push({ name: 'One box per piece', groups: pieces.map((p) => ({ box: smallestBox([p], boxes, s) || greedy([p], null, boxes, s)[0].box, pieces: [p] })) });
  }
  return plans;
}

// Price one packed box.
function priceBox({ box, pieces }, zone, s, rates) {
  const dims = [box.l, box.w, box.h].map((x) => Math.ceil(x)).sort((a, b) => b - a);
  const [L, W, H] = dims;
  const cubic = L * W * H;
  const pieceLbs = pieces.reduce((n, p) => n + p.pieceLbs, 0);
  const wrapLbs = pieces.reduce((n, p) => n + p.wrapLbs, 0);
  const extra = Number(s.extraLbPerBox) || 0;
  const actual = pieceLbs + wrapLbs + box.lbs + extra;
  const dimLbs = cubic > 1728 ? Math.ceil(cubic / (Number(s.dimDivisor) || 166)) : 0;
  const billable = Math.max(actual, dimLbs);
  const girth = L + 2 * W + 2 * H;
  const notes = [];
  let price;
  let row;
  if (girth > 130) {
    notes.push('Over 130" length + girth – not mailable by USPS Ground Advantage; priced as oversized.');
  }
  if (girth > 108) {
    price = oversizedPrice(rates, zone);
    row = 'Oversized';
    notes.push(`Length + girth ${girth}" > 108" → oversized price`);
  } else {
    const bp = basePrice(rates, billable, zone);
    price = bp ? bp.price : oversizedPrice(rates, zone);
    row = bp ? bp.row : 'Over 70 lb';
  }
  const surcharges = [];
  if (L > 30) surcharges.push({ label: 'Length over 30"', amt: 10 });
  else if (L > 22) surcharges.push({ label: 'Length over 22"', amt: 4.5 });
  if (cubic > 3456) surcharges.push({ label: 'Over 2 cubic feet', amt: 21 });
  const total = price + surcharges.reduce((n, x) => n + x.amt, 0);
  return {
    box: { l: box.l, w: box.w, h: box.h, custom: !!box.custom },
    items: pieces.map((p) => ({ title: p.title, l: p.raw.l, w: p.raw.w, h: p.raw.h, wrapped: [p.l, p.w, p.h], pieceLbs: r2(p.pieceLbs), wrapLbs: r2(p.wrapLbs), guessed: p.guessed })),
    pieceLbs: r2(pieceLbs),
    wrapLbs: r2(wrapLbs),
    boxLbs: r2(box.lbs),
    extraLbs: r2(extra),
    actualLbs: r2(actual),
    dimLbs,
    billableLbs: r2(billable),
    rateRow: row,
    base: r2(price),
    surcharges,
    notes,
    cost: r2(total),
  };
}
const r2 = (n) => Math.round(n * 100) / 100;

// Main entry point. items: [{id, title, qty, lbs, l, w, h}]
export function quoteShipment(items, zip, s, rates, zoneText) {
  const zones = parseZones(zoneText);
  const zone = zoneFor(zip, zones);
  if (!zone) return { error: 'Please enter a 5-digit US ZIP code.' };
  const pieces = [];
  for (const it of items) for (let i = 0; i < (it.qty || 1); i++) pieces.push(wrapPiece(it, s));
  if (!pieces.length) return { zone, boxes: [], postage: 0, handling: 0, total: 0 };
  const priced = packOptions(pieces, s).map((plan) => {
    const boxes = plan.groups.map((g) => priceBox(g, zone, s, rates));
    return { name: plan.name, boxes, postage: r2(boxes.reduce((n, b) => n + b.cost, 0)) };
  });
  priced.sort((a, b) => a.postage - b.postage || a.boxes.length - b.boxes.length);
  const best = priced[0];
  const boxes = best.boxes;
  const postage = best.postage;
  const handling = r2(Number(s.handlingFee) || 0);
  const alternatives = priced.slice(1).map((p) => ({ name: p.name, boxes: p.boxes.length, postage: p.postage }));
  return { zip, zone, plan: best.name, boxes, postage, handling, total: r2(postage + handling), alternatives };
}

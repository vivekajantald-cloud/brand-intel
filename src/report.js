// Phase 4 data: compare two finalised lists, dashboard numbers, quick search index
import { supabase } from "./supabase.js";
import { labelOf } from "./edition.js";

const must = ({ data, error }) => { if (error) throw new Error(error.message); return data; };
async function selectAll(table, cols, filter = q => q) {
  const out = []; let from = 0;
  for (;;) {
    const rows = must(await filter(supabase.from(table).select(cols)).range(from, from + 999));
    out.push(...rows); if (rows.length < 1000) break; from += 1000;
  }
  return out;
}
const PCOLS = "product_id, sap, pack_name, brand, form, strength, pack, division, pts, ptr, mrp, gst";
const prodCache = new Map();
export async function editionProducts(date) {
  if (!prodCache.has(date)) prodCache.set(date, await selectAll("edition_products", PCOLS, q => q.eq("edition_date", date).order("product_id")));
  return prodCache.get(date);
}
export async function editionsList() {
  return must(await supabase.from("editions").select("edition_date, label, product_count, ingredient_count, open_issues, finalised_at").order("edition_date"));
}
// lists dated on the last day of a month (e.g. 30 Sep, 31 Oct)
export const isMonthEnd = iso => { const d = new Date(iso + "T00:00:00Z"); d.setUTCDate(d.getUTCDate() + 1); return d.getUTCDate() === 1; };
export const monthEnds = eds => eds.filter(e => isMonthEnd(e.edition_date));

const packLabel = p => [p.strength, p.pack].filter(Boolean).join(" · ") || p.pack_name;

export async function compareLists(fromDate, toDate) {
  const [A, B, ids] = await Promise.all([editionProducts(fromDate), editionProducts(toDate), selectAll("product_ids", "id, sap, brand, pack_name, status, replaced_by, replaces")]);
  const a = new Map(A.map(p => [p.product_id, p])), b = new Map(B.map(p => [p.product_id, p])), idRow = new Map(ids.map(r => [r.id, r]));
  const added = [], left = [], replaced = [], renamed = [], moves = [], prices = [], skuChanged = [];
  // follow replaced_by to the ID that is in the newer list
  const successor = id => { let c = id, g = 0; while (idRow.get(c)?.replaced_by && !b.has(c) && g++ < 20) c = idRow.get(c).replaced_by; return b.has(c) && c !== id ? c : null; };
  const replacedNew = new Set();
  for (const [id, o] of a) {
    if (b.has(id)) continue;
    const s = successor(id);
    if (s) { replaced.push({ old: o, now: b.get(s) }); replacedNew.add(s); } else left.push(o);
  }
  for (const [id, p] of b) if (!a.has(id) && !replacedNew.has(id)) added.push(p);
  const pairs = [...[...b].filter(([id]) => a.has(id)).map(([id, p]) => [a.get(id), p]), ...replaced.map(r => [r.old, r.now])];
  for (const [o, p] of pairs) {
    if (o.brand !== p.brand) renamed.push({ old: o, now: p });
    if ((o.division || "") !== (p.division || "")) moves.push({ o, p });
    const packChanged = (o.pack || "") !== (p.pack || "");
    if (packChanged || String(o.sap ?? "") !== String(p.sap ?? "")) skuChanged.push({ old: o, now: p });
    if (packChanged) continue;   // a different pack size is not a price change; old/new MRP are shown under "Pack / SAP changed"
    const ch = ["mrp", "ptr", "pts"].filter(f => o[f] != null && p[f] != null && Math.abs(Number(o[f]) - Number(p[f])) > 0.005)
      .map(f => ({ field: f.toUpperCase(), old: Number(o[f]), now: Number(p[f]), pct: Number(o[f]) ? (Number(p[f]) - Number(o[f])) / Number(o[f]) * 100 : null }));
    if (ch.length) prices.push({ id: p.product_id, brand: p.brand, pack: packLabel(p), division: p.division, changes: ch });
  }
  // division moves grouped per brand + from/to
  const g = new Map();
  for (const m of moves) { const k = `${m.p.brand}|${m.o.division}|${m.p.division}`; if (!g.has(k)) g.set(k, { brand: m.p.brand, from: m.o.division, to: m.p.division, packs: [] }); g.get(k).packs.push(m.p); }
  const brandMoves = [...g.values()].map(x => ({ ...x, type: B.some(p => p.brand === x.brand && p.division === x.from) ? "Partial move" : "Full move" }))
    .sort((x, y) => x.brand.localeCompare(y.brand));
  const byBrand = (x, y) => (x.brand || "").localeCompare(y.brand || "");
  return { from: fromDate, to: toDate, fromLabel: labelOf(fromDate), toLabel: labelOf(toDate), counts: { a: A.length, b: B.length },
    brandMoves, prices: prices.sort(byBrand), added: added.sort(byBrand), left: left.sort(byBrand), replaced: replaced.sort((x, y) => byBrand(x.now, y.now)), renamed, skuChanged: skuChanged.sort((x, y) => byBrand(x.now, y.now)) };
}

export function reportSheets(r) {
  const L = `${r.fromLabel} → ${r.toLabel}`;
  return [
    ["Summary", [
      { Item: "Compared", Value: L }, { Item: "SKUs then", Value: r.counts.a }, { Item: "SKUs now", Value: r.counts.b },
      { Item: "Brands that moved division", Value: r.brandMoves.length }, { Item: "SKUs with a price change", Value: r.prices.length },
      { Item: "New SKUs", Value: r.added.length }, { Item: "SKUs that left the list", Value: r.left.length }, { Item: "SKUs with a new Product ID", Value: r.replaced.length }, { Item: "Renamed", Value: r.renamed.length }, { Item: "Pack / SAP changed (same Product ID)", Value: r.skuChanged.length }]],
    ["Division moves", r.brandMoves.map(m => ({ Brand: m.brand, "From team": m.from, "To team": m.to, Type: m.type, SKUs: m.packs.map(packLabel).join("; "), "Product IDs": m.packs.map(p => p.product_id).join("; "), "SAP codes": m.packs.map(p => p.sap).join("; ") }))],
    ["Price changes", r.prices.flatMap(p => p.changes.map(c => ({ "Product ID": p.id, Brand: p.brand, SKU: p.pack, Division: p.division, Field: c.field, Old: c.old, New: c.now, "Change %": c.pct == null ? "" : +c.pct.toFixed(2) })))],
    ["New SKUs", r.added.map(p => ({ "Product ID": p.product_id, Brand: p.brand, Pack: packLabel(p), Division: p.division, SAP: p.sap, MRP: p.mrp, "SKU name": p.pack_name }))],
    ["Left the list", r.left.map(p => ({ "Product ID": p.product_id, Brand: p.brand, Pack: packLabel(p), Division: p.division, SAP: p.sap, "SKU name": p.pack_name }))],
    ["New Product IDs", r.replaced.map(x => ({ "Old ID": x.old.product_id, "New ID": x.now.product_id, Brand: x.now.brand, "Old SKU name": x.old.pack_name, "New SKU name": x.now.pack_name, SAP: x.now.sap }))],
    ["Pack - SAP changed", r.skuChanged.map(x => ({ "Product ID": x.now.product_id, Brand: x.now.brand, "Old pack": x.old.pack, "New pack": x.now.pack, "Old SAP": x.old.sap, "New SAP": x.now.sap, "Old MRP": x.old.mrp, "New MRP": x.now.mrp, Division: x.now.division }))],
    ["Renamed", r.renamed.map(x => ({ "Product ID": x.now.product_id, "Old brand": x.old.brand, "New brand": x.now.brand, SAP: x.now.sap }))],
  ];
}

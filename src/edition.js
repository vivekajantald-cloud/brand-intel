// Turns one uploaded list into an edition: split → fixes → Product IDs → compare with previous edition.
// Used by the Issues page (live view) and by Finalise (what gets saved).
import FL from "./engine.js";

const MONTHS = { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12 };
const MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

// "Active_product_List_15_Sept_2026.xlsx" → {date:"2026-09-15", label:"15 Sep 26"}
export function editionFromFileName(name) {
  const m = String(name).match(/(\d{1,2})[\s_\-.]*(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*[\s_\-.']*(\d{2,4})/i);
  if (!m) return null;
  const d = +m[1], mo = MONTHS[m[2].slice(0, 3).toLowerCase()]; let y = +m[3]; if (y < 100) y += 2000;
  if (d < 1 || d > 31) return null;
  return makeEdition(`${y}-${String(mo).padStart(2, "0")}-${String(d).padStart(2, "0")}`);
}
export function makeEdition(isoDate) {
  const [y, mo, d] = isoDate.split("-").map(Number);
  return { date: isoDate, label: `${d} ${MON[mo - 1]} ${String(y).slice(2)}` };
}
export const labelOf = iso => makeEdition(String(iso).slice(0, 10)).label;

// Reads the first sheet, finds the header row, checks the required columns
export function readSheet(XLSX, data) {
  const wb = XLSX.read(data, { type: "array" });
  const ws = wb.Sheets[wb.SheetNames[0]];
  const aoa = XLSX.utils.sheet_to_json(ws, { header: 1, defval: "", raw: true });
  const hi = aoa.findIndex(r => r.some(c => /composition/i.test(String(c))));
  if (hi < 0) throw new Error("This file has no Composition column on its first sheet.");
  const { idx, missing } = FL.mapHeaders(aoa[hi]);
  if (missing.length) throw new Error("This file is missing these columns: " + missing.join(", ") + ".");
  const rows = aoa.slice(hi + 1);
  return { rows, idx, rowCount: rows.filter(r => r.some(c => String(c).trim())).length };
}

// product_ids table rows ⇄ engine format
const toEngineIds = rows => Object.fromEntries((rows || []).map(r => [r.id, {
  key: r.key, sap: r.sap, brand: r.brand, form: r.form, strength: r.strength, pack: r.pack, packName: r.pack_name,
  status: r.status, created: r.created, replacedBy: r.replaced_by || undefined, replaces: r.replaces || undefined, timeline: r.timeline || [],
}]));
const toDbIds = (ids, isoDate) => Object.entries(ids).map(([id, r]) => ({
  id, key: r.key, sap: r.sap ?? null, brand: r.brand ?? null, form: r.form ?? null, strength: r.strength ?? null, pack: r.pack ?? null,
  pack_name: r.packName ?? null, status: r.status, created: /^\d{4}-/.test(String(r.created)) ? r.created : isoDate,
  replaced_by: r.replacedBy ?? null, replaces: r.replaces ?? null, timeline: r.timeline || [],
}));
const nextIdOf = rows => 1 + Math.max(0, ...(rows || []).map(r => +String(r.id).replace(/\D/g, "") || 0));

/**
 * settings: {forms, aliases, names}; fixes: {nameFixes:{packName:data}, compFixes:{key:items}, okMarks:{key:true}}
 * baseIds: product_ids rows as they were before this edition; prevProducts: edition_products rows of the previous edition (or null)
 */
export function buildEdition({ rows, idx, settings, fixes, baseIds, prevProducts, edition, fileName }) {
  const res = FL.processRows(rows, {
    idx, forms: settings.forms, aliases: settings.aliases, formNames: settings.names,
    nameFixes: fixes.nameFixes, compFixes: fixes.compFixes, okMarks: fixes.okMarks,
  });
  const prov = FL.applyHistory(res.products, { ids: toEngineIds(baseIds), nextId: nextIdOf(baseIds) }, edition.label);
  const prevSnap = prevProducts ? { products: prevProducts.map(p => ({ id: p.product_id, sap: p.sap, packName: p.pack_name, brand: p.brand, pack: p.pack, division: p.division, pts: num(p.pts), ptr: num(p.ptr), mrp: num(p.mrp), gst: num(p.gst) })) } : null;
  const cmp = FL.compareMonths(res.products, prevSnap);
  return { res, prov, cmp, edition, fileName };
}
const num = v => (v === null || v === undefined || v === "" ? null : Number(v));

const fmt2 = n => (n == null ? "" : Number(n).toFixed(2));
// What Finalise sends to the database
export function editionPayload(ed) {
  const { res, prov, cmp, edition, fileName } = ed;
  const ids = JSON.parse(JSON.stringify(prov.ids));
  for (const mv of cmp.moves) ids[mv.id]?.timeline.push({ month: edition.label, ev: `Moved ${mv.from} → ${mv.to}` });
  for (const pc of cmp.prices) ids[pc.id]?.timeline.push({ month: edition.label, ev: `${pc.field} ${fmt2(pc.old)} → ${fmt2(pc.now)}` });
  const products = res.products.map(p => ({
    product_id: p.id, row_no: p.row, sap: p.sap, pack_name: p.packName, brand: p.brand, form: p.form, form_code: p.formCode, release: p.release,
    strength: p.strength, pack: p.pack, pack_note: p.packNote, division: p.division, category: p.category, segment: p.segment, hsn: p.hsn,
    pack_config: p.packcfg, gst_rate: p.gstrate, gst: p.gst, pts: p.pts, ptr: p.ptr, mrp: p.mrp, composition: p.comp,
    merged_from: p.mergedFrom || null, review_status: p.issues.some(i => !i.ok) ? "Open issue" : p.edited ? "Edited" : "OK",
  }));
  const ingredients = res.products.flatMap(p => p.items.map((i, n) => ({
    product_id: p.id, n: n + 1, name: i.name, strength: i.strength, role: i.role, blend: i.blend || "", ingredient_key: i.key || "", source: i.source,
  })));
  const byRow = Object.fromEntries(res.products.map(p => [p.row, p.id]));
  const issues = res.issues.map(i => ({ product_id: byRow[i.row] || null, row_no: i.row, type: i.type, msg: i.msg, issue_key: i.key, ok: !!i.ok }))
    .concat((res.notes || []).map(n => ({ product_id: byRow[n.row] || null, row_no: n.row, type: "pack", msg: n.msg, issue_key: "pack|" + n.packName + "|" + n.msg, ok: false })));
  return {
    edition_date: edition.date, label: edition.label, file_name: fileName,
    products, ingredients, issues, ids: toDbIds(ids, edition.date),
    open_issues: res.issues.filter(i => !i.ok).length,
    summary: { changes: prov.changes, cmp: { brandMoves: cmp.brandMoves, moves: cmp.moves, prices: cmp.prices } },
  };
}

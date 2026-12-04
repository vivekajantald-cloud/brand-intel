// Phase 3 data: brands (from the latest finalised list), brand fields, values, molecule library
import { supabase } from "./supabase.js";

const must = ({ data, error }) => { if (error) throw new Error(error.message); return data; };
async function selectAll(table, cols, filter = q => q) {
  const out = []; let from = 0;
  for (;;) {
    const rows = must(await filter(supabase.from(table).select(cols)).range(from, from + 999));
    out.push(...rows); if (rows.length < 1000) break; from += 1000;
  }
  return out;
}

export const LEVELS = { brand: "Brand", molecule: "Molecule", pack: "SKU" };
export const TYPES = { text: "Short text", longtext: "Long text", dropdown: "Dropdown (one choice)", multi: "Multi-select", number: "Number", date: "Date", yesno: "Yes / No", link: "Link" };

// ---------- catalogue (cached; call invalidate() after edits) ----------
let cache = null;
export function invalidate(part) { if (!cache) return; if (part === "values") cache.valuesStale = true; else cache = null; }

export async function catalog() {
  if (cache && !cache.valuesStale) return cache;
  if (cache && cache.valuesStale) { cache.values = await loadValues(); cache.valuesStale = false; return cache; }
  const latest = must(await supabase.from("editions").select("edition_date, label").order("edition_date", { ascending: false }).limit(1))[0];
  if (!latest) return (cache = { empty: true, fields: await getFields(), values: new Map(), brands: [], molecules: new Map() });
  const d = latest.edition_date;
  const [products, ingredients, issues, mols, fields, values] = await Promise.all([
    selectAll("edition_products", "product_id, sap, pack_name, brand, form, strength, pack, pack_note, division, category, segment, pts, ptr, mrp, gst, gst_rate, composition, row_no", q => q.eq("edition_date", d).order("row_no")),
    selectAll("edition_ingredients", "product_id, n, name, strength, role, blend, ingredient_key", q => q.eq("edition_date", d).order("product_id").order("n")),
    selectAll("edition_issues", "product_id, type, ok", q => q.eq("edition_date", d)),
    selectAll("molecules", "key, name, merged_into"),
    getFields(), loadValues(),
  ]);
  const molRow = new Map(mols.map(m => [m.key, m]));
  const canon = k => { let c = k, g = 0; while (molRow.get(c)?.merged_into && g++ < 50) c = molRow.get(c).merged_into; return c; };
  const molName = k => molRow.get(k)?.name || k;

  const ingBy = new Map(); for (const i of ingredients) { if (!ingBy.has(i.product_id)) ingBy.set(i.product_id, []); ingBy.get(i.product_id).push({ ...i, mol: i.ingredient_key ? canon(i.ingredient_key) : "" }); }
  const issBy = new Map(); for (const i of issues) if (!i.ok && i.type !== "pack") issBy.set(i.product_id, (issBy.get(i.product_id) || 0) + 1);

  const byBrand = new Map(), molecules = new Map();
  for (const p of products) {
    const pk = { ...p, items: ingBy.get(p.product_id) || [], openIssues: issBy.get(p.product_id) || 0 };
    const name = p.brand || "(no brand)";
    if (!byBrand.has(name)) byBrand.set(name, { name, packs: [], divisions: new Set(), forms: new Set(), mols: new Map() });
    const b = byBrand.get(name); b.packs.push(pk); if (p.division) b.divisions.add(p.division); if (p.form) b.forms.add(p.form);
    for (const it of pk.items) {
      if (!it.mol) continue;
      if (!b.mols.has(it.mol)) b.mols.set(it.mol, { key: it.mol, name: molName(it.mol), strengths: new Set() });
      if (it.strength) b.mols.get(it.mol).strengths.add(it.strength);
      if (!molecules.has(it.mol)) molecules.set(it.mol, { key: it.mol, name: molName(it.mol), brands: new Set(), variants: new Set(), packs: 0 });
      const m = molecules.get(it.mol); m.brands.add(name); m.packs++; if (it.ingredient_key !== it.mol) m.variants.add(it.ingredient_key);
    }
  }
  // variants that are merged but not in this list still show under their molecule
  for (const r of mols) if (r.merged_into) { const c = canon(r.key); if (molecules.has(c)) molecules.get(c).variants.add(r.key); }
  const brands = [...byBrand.values()].map(b => ({ ...b, divisions: [...b.divisions], forms: [...b.forms], mols: [...b.mols.values()].map(m => ({ ...m, strengths: [...m.strengths] })),
    openIssues: b.packs.reduce((a, p) => a + p.openIssues, 0) })).sort((a, b) => a.name.localeCompare(b.name));
  cache = { edition: latest, fields, values, brands, molecules, molRow, canon };
  return cache;
}

// ---------- fields ----------
export async function getFields() { return must(await supabase.from("brand_fields").select("*").order("level").order("sort").order("label")); }
export const activeFields = (fields, level) => fields.filter(f => f.level === level && !f.archived);
export async function saveField(f) {
  const row = { label: f.label.trim(), level: f.level, type: f.type, options: f.options || [], required: !!f.required, help: f.help?.trim() || null, sort: f.sort ?? 0, archived: !!f.archived };
  if (f.id) must(await supabase.from("brand_fields").update(row).eq("id", f.id));
  else must(await supabase.from("brand_fields").insert(row));
  invalidate();
}
export async function setFieldSort(pairs) { for (const [id, sort] of pairs) must(await supabase.from("brand_fields").update({ sort }).eq("id", id)); invalidate(); }
export async function deleteField(id) { must(await supabase.from("brand_fields").delete().eq("id", id)); invalidate(); }
export async function fieldUseCount(id) { const { count, error } = await supabase.from("field_values").select("field_id", { count: "exact", head: true }).eq("field_id", id); if (error) throw new Error(error.message); return count || 0; }

// ---------- values ----------
async function loadValues() {
  const rows = await selectAll("field_values", "level, entity, field_id, value, updated_at, updated_by");
  return new Map(rows.map(r => [`${r.level}|${r.entity}|${r.field_id}`, r]));
}
export const getValue = (values, level, entity, fieldId) => values.get(`${level}|${entity}|${fieldId}`);
export const isFilled = v => v != null && v !== "" && !(Array.isArray(v) && !v.length);

// changes: [{level, entity, field_id, value}] — empty values are removed
export async function saveValues(changes) {
  const up = changes.filter(c => isFilled(c.value)), del = changes.filter(c => !isFilled(c.value));
  if (up.length) must(await supabase.from("field_values").upsert(up.map(({ level, entity, field_id, value }) => ({ level, entity, field_id, value }))));
  for (const c of del) must(await supabase.from("field_values").delete().match({ level: c.level, entity: c.entity, field_id: c.field_id }));
  invalidate("values");
}

export async function fieldHistory(pairs) {   // pairs: [{level, entity}]
  if (!pairs.length) return [];
  const ors = pairs.map(p => `and(level.eq.${p.level},entity.eq."${p.entity.replace(/"/g, '\\"')}")`).join(",");
  return must(await supabase.from("field_history").select("*").or(ors).order("changed_at", { ascending: false }).limit(300));
}

// completeness of one brand: brand fields + molecule fields for each molecule + pack fields for each pack
export function completeness(c, brand) {
  const slots = [];
  for (const f of activeFields(c.fields, "brand")) slots.push({ f, level: "brand", entity: brand.name, where: "Brand" });
  for (const m of brand.mols) for (const f of activeFields(c.fields, "molecule")) slots.push({ f, level: "molecule", entity: m.key, where: m.name });
  for (const p of brand.packs) for (const f of activeFields(c.fields, "pack")) slots.push({ f, level: "pack", entity: p.product_id, where: `${p.strength || ""} ${p.pack || ""}`.trim() || p.product_id });
  const filled = slots.filter(s => isFilled(getValue(c.values, s.level, s.entity, s.f.id)?.value));
  const missingReq = slots.filter(s => s.f.required && !isFilled(getValue(c.values, s.level, s.entity, s.f.id)?.value));
  return { total: slots.length, filled: filled.length, pct: slots.length ? Math.round(100 * filled.length / slots.length) : 100, missingReq };
}

// ---------- history of a brand across all finalised lists ----------
export async function brandEditions(name, ids) {
  const [eds, rows] = await Promise.all([
    supabase.from("editions").select("edition_date, label").order("edition_date").then(must),
    selectAll("edition_products", "edition_date, product_id, brand, division, pts, ptr, mrp, strength, pack", q => q.or(`brand.eq."${name.replace(/"/g, '\\"')}"${ids.length ? `,product_id.in.(${ids.join(",")})` : ""}`).order("edition_date")),
  ]);
  return { eds, rows };
}

// ---------- molecule library ----------
export async function renameMolecule(key, name) {
  must(await supabase.from("molecules").upsert({ key, name: name?.trim() || null }, { onConflict: "key" })); invalidate();
}
export async function mergeMolecule(from, to) { must(await supabase.rpc("merge_molecule", { p_from: from, p_to: to })); invalidate(); }
export async function unmergeMolecule(key) { must(await supabase.rpc("unmerge_molecule", { p_key: key })); invalidate(); }

// Suggest name variants that are probably the same molecule (salt / hydrate words, small typos)
const SALT = /^(hydrochloride|hcl|hydrobromide|phosphate|monohydrate|dihydrate|trihydrate|sesquihydrate|hemihydrate|hydrate|anhydrous|sodium|potassium|calcium|magnesium|maleate|besylate|besilate|mesylate|succinate|tartrate|fumarate|citrate|acetate|sulphate|sulfate|bromide|chloride|propionate|dipropionate|valerate|furoate|tromethamine|disodium|base|ip|bp|usp|ep|nf)$/i;
// first word always stays (so "Calcium Carbonate" ≠ "Magnesium Carbonate"); salt words after it are dropped
const core = k => { const w = k.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim().split(" "); return [w[0], ...w.slice(1).filter(x => !SALT.test(x))].join(" "); };
function lev(a, b) {
  if (Math.abs(a.length - b.length) > 2) return 9;
  const d = Array.from({ length: a.length + 1 }, (_, i) => [i]);
  for (let j = 1; j <= b.length; j++) d[0][j] = j;
  for (let i = 1; i <= a.length; i++) for (let j = 1; j <= b.length; j++) d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
  return d[a.length][b.length];
}
const METAL = /^(sodium|potassium|calcium|magnesium|zinc|iron|ferrous|ferric)$/;
function similar(a, b) {
  const ca = a.replace(/[^a-z0-9]/g, ""), cb = b.replace(/[^a-z0-9]/g, "");
  if (ca === cb) return "Same name, different spacing or hyphens";
  const ka = core(a), kb = core(b);
  if (ka === kb && !(ka.split(" ").length === 1 && METAL.test(ka))) return "Same molecule, different salt / hydrate words";
  // spelling: same number of words, exactly one word differs, by 1–2 letters, same first letter, word long enough
  const wa = ka.split(" "), wb = kb.split(" ");
  if (wa.length !== wb.length || /\d/.test(ka + kb)) return null;
  const diff = wa.map((w, i) => [w, wb[i]]).filter(([x, y]) => x !== y);
  if (diff.length !== 1) return null;
  const [x, y] = diff[0];
  if (x.length < 6 || y.length < 6 || x[0] !== y[0]) return null;
  return lev(x, y) <= (Math.min(x.length, y.length) >= 10 ? 2 : 1) ? "Looks like a spelling difference" : null;
}
export function mergeSuggestions(molecules, dismissed = new Set()) {
  const all = [...molecules.values()], out = [], seen = new Set();
  const correct = m => m.key.toLowerCase() === m.name.toLowerCase();   // the list already spells it the way it is shown
  const add = (keep, drop, why) => { const id = drop.key + " → " + keep.key, pair = [drop.key, keep.key].sort().join("|");
    if (seen.has(pair) || dismissed.has(id)) return; seen.add(pair); out.push({ id, keep, drop, why }); };
  // 1. two molecules now SHOWN with the same name (usually after a spelling correction) — definitely the same
  const byName = new Map(); for (const m of all) { const n = m.name.toLowerCase(); if (!byName.has(n)) byName.set(n, []); byName.get(n).push(m); }
  for (const grp of byName.values()) if (grp.length > 1) {
    const keep = grp.find(correct) || grp.slice().sort((a, b) => b.brands.size - a.brands.size)[0];
    for (const m of grp) if (m !== keep) add(keep, m, "Same name after a spelling correction");
  }
  // 2. names that look alike (spacing, salt words, small typos) — compared on the names you see
  const list = all.map(m => ({ m, n: m.name.toLowerCase() }));
  for (let i = 0; i < list.length; i++) for (let j = i + 1; j < list.length; j++) {
    const A = list[i], B = list[j]; if (A.n === B.n) continue;
    const why = similar(A.n, B.n); if (!why) continue;
    // keep the correctly spelled one, then the one used by more brands, then the shorter / cleaner name
    const bFirst = correct(B.m) !== correct(A.m) ? correct(B.m) : (B.m.brands.size > A.m.brands.size || (B.m.brands.size === A.m.brands.size && B.m.name.length < A.m.name.length));
    const [keep, drop] = bFirst ? [B.m, A.m] : [A.m, B.m];
    add(keep, drop, why);
  }
  return out.sort((a, b) => a.keep.name.localeCompare(b.keep.name));
}

// suggestions someone said are NOT the same molecule (kept in settings; Admin only)
export async function getDismissed() {
  const r = must(await supabase.from("app_settings").select("value").eq("key", "molecule_not_same"));
  return new Set(r[0]?.value || []);
}
export async function dismissSuggestion(id) {
  const cur = await getDismissed(); cur.add(id);
  must(await supabase.from("app_settings").upsert({ key: "molecule_not_same", value: [...cur] }));
}

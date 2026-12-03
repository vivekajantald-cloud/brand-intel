// "Fill with AI": download the missing brand / molecule info as Excel, upload it back filled, preview, approve
import * as XLSX from "xlsx";
import { activeFields, getValue, isFilled } from "./brands.js";

export const MOL_ID = "Molecule ID (do not edit)";
export const BRAND_ID = "Brand ID (do not edit)";
const SRC = "Source", CONF = "Confidence (High / Medium / Low)";

const plain = (f, v) => !isFilled(v) ? "" : f.type === "multi" ? v.join(", ") : f.type === "yesno" ? (v ? "Yes" : "No") : String(v);
const sortKey = n => n.replace(/^[^A-Za-z]+/, "") || n;

// rows that will go into the file
export function fillRows(c, { scope, division, onlyBlanks }) {
  const brands = c.brands.filter(b => !division || b.divisions.includes(division));
  const mf = activeFields(c.fields, "molecule"), bf = activeFields(c.fields, "brand");
  const molKeys = new Set(brands.flatMap(b => b.mols.map(m => m.key)));
  const mols = scope === "brands" ? [] : [...c.molecules.values()].filter(m => molKeys.has(m.key))
    .filter(m => !onlyBlanks || mf.some(f => !isFilled(getValue(c.values, "molecule", m.key, f.id)?.value)))
    .sort((a, b) => sortKey(a.name).localeCompare(sortKey(b.name), undefined, { sensitivity: "base" }));
  const brs = scope === "molecules" ? [] : brands
    .filter(b => !onlyBlanks || bf.some(f => !isFilled(getValue(c.values, "brand", b.name, f.id)?.value)))
    .sort((a, b) => a.name.localeCompare(b.name));
  return { mols, brs, mf, bf };
}

export function fillWorkbook(c, opts, part, per) {
  const { mols, brs, mf, bf } = fillRows(c, opts);
  const slice = a => per ? a.slice(part * per, part * per + per) : a;
  const molRows = slice(mols).map(m => {
    const r = { [MOL_ID]: m.key, "Molecule": m.name, "Also written as": [...m.variants].join(", "), "Example brands": [...m.brands].slice(0, 4).join(", ") };
    for (const f of mf) r[f.label] = plain(f, getValue(c.values, "molecule", m.key, f.id)?.value);
    r[SRC] = ""; r[CONF] = ""; return r;
  });
  const brandRows = slice(brs).map(b => {
    const r = { [BRAND_ID]: b.name, "Division": b.divisions.join(", "), "Formulation": b.forms.join(", "), "Molecules": b.mols.map(m => m.name).join(" + "),
      "Composition (as in the list)": [...new Set(b.packs.map(p => p.composition).filter(Boolean))].join(" | ").slice(0, 3000) };
    for (const f of bf) r[f.label] = plain(f, getValue(c.values, "brand", b.name, f.id)?.value);
    r[SRC] = ""; r[CONF] = ""; return r;
  });
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, instructionsSheet(mf, bf), "Instructions");
  if (opts.scope !== "brands") XLSX.utils.book_append_sheet(wb, sheet(molRows, [MOL_ID, "Molecule", "Also written as", "Example brands", ...mf.map(f => f.label), SRC, CONF]), "Molecules");
  if (opts.scope !== "molecules") XLSX.utils.book_append_sheet(wb, sheet(brandRows, [BRAND_ID, "Division", "Formulation", "Molecules", "Composition (as in the list)", ...bf.map(f => f.label), SRC, CONF]), "Brands");
  return { wb, counts: { mols: molRows.length, brands: brandRows.length, totalMols: mols.length, totalBrands: brs.length } };
}

function sheet(rows, header) {
  const ws = XLSX.utils.json_to_sheet(rows, { header });
  if (!rows.length) XLSX.utils.sheet_add_aoa(ws, [header]);
  ws["!cols"] = header.map(h => ({ wch: /ID|Molecule$|Brand/.test(h) ? 26 : /Composition|Mechanism|Indication|USP|notes|Dose|Source/i.test(h) ? 50 : 24 }));
  ws["!freeze"] = { xSplit: 2, ySplit: 1 };
  return ws;
}

export const PROMPT = `You are helping a pharmaceutical training team complete product information.
The attached Excel file has a "Molecules" sheet and/or a "Brands" sheet.

Rules:
1. Fill ONLY the empty cells. Do not change any cell that already has a value.
2. Never change the "ID (do not edit)" columns, the column headings or the sheet names.
3. Use standard pharmacology references (e.g. WHO ATC index, FDA labels / DailyMed, NLM RxClass, standard textbooks). For Indian brands, indication and dose should follow the Indian label wherever known.
4. For a dropdown column, use exactly one of the allowed values listed in the Instructions sheet. For a multi-select column, separate values with commas.
5. Keep answers short and factual: Class like "SGLT2 inhibitor"; Mechanism of action in one or two sentences.
6. For combination brands, describe the combination as a whole in the Brands sheet.
7. Write where the answer came from in the "Source" column and how sure you are in the "Confidence" column (High / Medium / Low).
8. If you are not sure, leave the cell empty and write "Not sure" in Source. Do not guess doses.
9. Return the same Excel file (same sheets, same rows, same columns) for download.`;

function instructionsSheet(mf, bf) {
  const typeHint = f => ({ dropdown: "Pick one allowed value", multi: "One or more allowed values, separated by commas", number: "A number", date: "A date (YYYY-MM-DD)", yesno: "Yes or No", link: "A web link", longtext: "Text (a sentence or two)", text: "Short text" })[f.type] || "Text";
  const aoa = [["Brand Intel · fill-in file"], [""], ["HOW TO USE"], ["1. Upload this file to your AI tool (ChatGPT, Claude, Gemini…) with the prompt below."], ["2. Download the filled file it returns."], ["3. In Brand Intel open Data › Fill with AI and upload it. You'll see a preview before anything is saved."], [""], ["PROMPT TO PASTE"], ...PROMPT.split("\n").map(l => [l]), [""], ["COLUMNS", "Level", "What to enter", "Allowed values"]];
  for (const f of mf) aoa.push([f.label, "Molecules sheet", typeHint(f) + (f.help ? ` — ${f.help}` : ""), (f.options || []).join(" | ")]);
  for (const f of bf) aoa.push([f.label, "Brands sheet", typeHint(f) + (f.help ? ` — ${f.help}` : ""), (f.options || []).join(" | ")]);
  const ws = XLSX.utils.aoa_to_sheet(aoa);
  ws["!cols"] = [{ wch: 90 }, { wch: 18 }, { wch: 60 }, { wch: 80 }];
  return ws;
}

// ---------- reading the filled file back ----------
const norm = s => String(s ?? "").trim();
function parseValue(f, raw) {
  let v = raw;
  if (v instanceof Date) v = v.toISOString().slice(0, 10);
  v = norm(v);
  if (!v) return { empty: true };
  switch (f.type) {
    case "dropdown": { const o = (f.options || []).find(x => x.toLowerCase() === v.toLowerCase()); return o ? { value: o } : { error: `“${v}” is not one of the allowed values (${(f.options || []).join(", ")})` }; }
    case "multi": { const parts = v.split(/[,;|]/).map(norm).filter(Boolean), out = [], bad = [];
      for (const p of parts) { const o = (f.options || []).find(x => x.toLowerCase() === p.toLowerCase()); if (o) out.push(o); else bad.push(p); }
      return bad.length ? { error: `Not allowed: ${bad.join(", ")}` } : { value: [...new Set(out)] }; }
    case "number": { const n = Number(v.replace(/,/g, "")); return isFinite(n) ? { value: n } : { error: `“${v}” is not a number` }; }
    case "date": { if (/^\d{5}$/.test(v)) { const d = XLSX.SSF.parse_date_code(+v); return { value: `${d.y}-${String(d.m).padStart(2, "0")}-${String(d.d).padStart(2, "0")}` }; }
      const m = v.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/) || v.match(/^(\d{1,2})[\/\-.](\d{1,2})[\/\-.](\d{4})$/);
      if (!m) return { error: `“${v}” is not a date (use YYYY-MM-DD)` };
      const [y, mo, d] = m[1].length === 4 ? [m[1], m[2], m[3]] : [m[3], m[2], m[1]];
      return { value: `${y}-${String(mo).padStart(2, "0")}-${String(d).padStart(2, "0")}` }; }
    case "yesno": return /^(y|yes|true|1)$/i.test(v) ? { value: true } : /^(n|no|false|0)$/i.test(v) ? { value: false } : { error: `“${v}” should be Yes or No` };
    case "link": return { value: /^https?:\/\//i.test(v) ? v : "https://" + v };
    default: return { value: v.slice(0, 4000) };
  }
}

// returns { rows: [{kind:'new'|'change'|'same'|'problem', level, entity, name, field, value, old, source, conf, msg}], summary }
export function readFilled(c, data) {
  const wb = XLSX.read(data, { type: "array", cellDates: true });
  const rows = [], seen = { mol: 0, brand: 0 }, sheetsFound = [];
  const handle = (sheetName, level, idCol, fields, find) => {
    const ws = wb.Sheets[sheetName] || wb.Sheets[Object.keys(wb.Sheets).find(n => n.toLowerCase() === sheetName.toLowerCase())];
    if (!ws) return;
    sheetsFound.push(sheetName);
    const aoa = XLSX.utils.sheet_to_json(ws, { header: 1, defval: "", raw: true });
    const head = (aoa[0] || []).map(norm), idIx = head.findIndex(h => h.toLowerCase() === idCol.toLowerCase());
    if (idIx < 0) { rows.push({ kind: "problem", level, entity: "", name: sheetName, field: "", msg: `The “${idCol}” column is missing — was it renamed?` }); return; }
    const srcIx = head.findIndex(h => h.toLowerCase() === "source"), confIx = head.findIndex(h => /^confidence/i.test(h));
    const cols = fields.map(f => ({ f, ix: head.findIndex(h => h.toLowerCase() === f.label.toLowerCase()) })).filter(x => x.ix >= 0);
    for (const r of aoa.slice(1)) {
      const id = norm(r[idIx]); if (!id) continue;
      seen[level === "molecule" ? "mol" : "brand"]++;
      const hit = find(id);
      if (!hit) { rows.push({ kind: "problem", level, entity: id, name: id, field: "", msg: `Not found in the app — the ID may have been changed` }); continue; }
      const source = srcIx >= 0 ? norm(r[srcIx]) : "", conf = confIx >= 0 ? norm(r[confIx]) : "";
      for (const { f, ix } of cols) {
        const p = parseValue(f, r[ix]); if (p.empty) continue;
        const old = getValue(c.values, level, hit.entity, f.id)?.value;
        const base = { level, entity: hit.entity, name: hit.name, field: f, source, conf };
        if (p.error) rows.push({ ...base, kind: "problem", msg: p.error, raw: norm(r[ix]) });
        else if (!isFilled(old)) rows.push({ ...base, kind: "new", value: p.value });
        else if (JSON.stringify(old) === JSON.stringify(p.value)) rows.push({ ...base, kind: "same", value: p.value, old });
        else rows.push({ ...base, kind: "change", value: p.value, old });
      }
    }
  };
  handle("Molecules", "molecule", MOL_ID, activeFields(c.fields, "molecule"), id => {
    const k = c.canon ? c.canon(id) : id, m = c.molecules.get(k) || [...c.molecules.values()].find(x => x.name.toLowerCase() === id.toLowerCase());
    return m ? { entity: m.key, name: m.name } : null;
  });
  handle("Brands", "brand", BRAND_ID, activeFields(c.fields, "brand"), id => {
    const b = c.brands.find(x => x.name === id) || c.brands.find(x => x.name.toLowerCase() === id.toLowerCase());
    return b ? { entity: b.name, name: b.name } : null;
  });
  const n = k => rows.filter(r => r.kind === k).length;
  return { rows, sheetsFound, summary: { new: n("new"), change: n("change"), same: n("same"), problem: n("problem"), molRows: seen.mol, brandRows: seen.brand } };
}

export const shown = (f, v) => plain(f, v);

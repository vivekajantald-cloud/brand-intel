// Excel downloads: Full table (formatted, ExcelJS) and finalised edition (Lists page)
import * as XLSX from "xlsx";

export const PACK_LABEL = "Pack size (highlight)";
const TYPES = { form: "Unknown formulation", format: "Name format", split: "Can't split cleanly", mismatch: "Strength mismatch", complex: "Complex / kit", missing: "Missing data" };
export { TYPES };

export function book(sheets) {
  const wb = XLSX.utils.book_new();
  for (const [name, rows] of sheets) XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(rows.length ? rows : [{ Note: "None" }]), name);
  return wb;
}
const priceCols = (p, on) => on ? { "GST Rate": p.gstrate ?? p.gst_rate, "GST": p.gst, "PTS (excl. GST)": p.pts, "PTR (excl. GST)": p.ptr, "MRP (incl. GST)": p.mrp } : {};

// rows for the Ingredients sheet / Full table from a live edition
// molName(key) → corrected / merged molecule name, or null to keep the text from the list
export function liveIngredientRows(products, prices, filter = () => true, molName = () => null) {
  const out = [];
  for (const p of products) p.items.forEach((i, n) => {
    if (!filter(i)) return;
    out.push({ "Product ID": p.id, "Brand": p.brand, "Formulation": p.form, "Release / type": p.release, "Strength": p.strength, "Pack Size": p.pack, "Pack note": p.packNote,
      "Division": p.division, "SAP Product Code": p.sap, "Category": p.category, "Segment": p.segment, "HSN Code": p.hsn, "Ingredient #": n + 1, "Ingredient": (i.key && molName(i.key)) || i.name, "Ingredient (as in list)": i.name,
      "Ingredient Strength": i.strength, "Role": i.role, "Blend group": i.blend || "", "Ingredient (standard name)": i.key, "Source text": i.source,
      "Original SKU name": p.packName, "Formulation word in SKU name": p.formCode, "Pack config": p.packcfg,
      "Review status": p.issues.some(x => !x.ok) ? "Open issue" : p.edited ? "Edited" : "OK", "Pack size check": (p.notes || []).map(n => n.msg).join("; "), ...priceCols(p, prices) });
  });
  return out;
}

function liveSheets(ed, prices, molName) {
  const { res, prov, cmp, edition } = ed, ps = res.products, ids = prov.ids;
  return ([
    ["Ingredients", liveIngredientRows(ps, prices, undefined, molName)],
    ["Products", ps.map(p => ({ "Product ID": p.id, "Brand": p.brand, "Formulation": p.form, "Formulation word in SKU name": p.formCode, "Release / type": p.release, "Strength": p.strength, "Pack Size": p.pack, "Pack note": p.packNote, "Division": p.division, "SAP Product Code": p.sap, "Category": p.category, "Segment": p.segment, "Ingredients": p.items.length, "Original SKU name": p.packName, "Composition": p.comp, "Merged duplicate rows": (p.mergedFrom || []).map(m => `row ${m.row} (MRP ${m.mrp})`).join("; "), ...priceCols(p, prices) }))],
    ["Issues", res.issues.map(i => ({ "Excel row": i.row, "Type": TYPES[i.type], "Status": i.ok ? "Marked OK" : "Open", "SKU name": i.packName, "SAP": i.sap, "Detail": i.msg }))
      .concat((res.notes || []).map(n => ({ "Excel row": n.row, "Type": PACK_LABEL, "Status": "Highlight", "SKU name": n.packName, "SAP": n.sap, "Detail": n.msg })))],
    ["Division moves", cmp.brandMoves.map(m => ({ "List": edition.label, "Brand": m.brand, "From team": m.from, "To team": m.to, "Type": m.type, "SKUs": m.packs.join("; "), "SAP codes": m.saps.join("; ") }))],
    ...(prices ? [["Price changes", cmp.prices.map(r => ({ "List": edition.label, "Product ID": r.id, "SKU": r.packName, "Field": r.field, "Old": r.old, "New": r.now, "Change %": r.pct == null ? "" : +r.pct.toFixed(2) }))]] : []),
    ["ID changes", [["created", "New ID"], ["updated", "Pack / SAP changed"], ["retired", "Retired"], ["inactive", "Not in list"], ["reactivated", "Back in list"]].flatMap(([k, l]) => (prov.changes[k] || []).map(id => ({ "List": edition.label, "Product ID": id, "Change": l, "SKU name": ids[id].packName, "SAP": ids[id].sap, "Replaced by": ids[id].replacedBy || "", "Replaces": ids[id].replaces || "" })))],
  ]);
}

export function finalisedWorkbook(fin, prices) {
  const byId = Object.fromEntries(fin.products.map(p => [p.product_id, p]));
  const c = fin.summary?.changes || {}, m = fin.summary?.cmp || {};
  return book([
    ["Ingredients", fin.ingredients.map(i => { const p = byId[i.product_id] || {}; return { "Product ID": i.product_id, "Brand": p.brand, "Formulation": p.form, "Release / type": p.release, "Strength": p.strength, "Pack Size": p.pack, "Pack note": p.pack_note, "Division": p.division, "SAP Product Code": p.sap, "Category": p.category, "Segment": p.segment, "HSN Code": p.hsn, "Ingredient #": i.n, "Ingredient": i.name, "Ingredient Strength": i.strength, "Role": i.role, "Blend group": i.blend, "Ingredient (standard name)": i.ingredient_key, "Source text": i.source, "Original SKU name": p.pack_name, "Formulation word in SKU name": p.form_code, "Pack config": p.pack_config, "Review status": p.review_status, ...priceCols(p, prices) }; })],
    ["Products", fin.products.map(p => ({ "Product ID": p.product_id, "Brand": p.brand, "Formulation": p.form, "Formulation word in SKU name": p.form_code, "Release / type": p.release, "Strength": p.strength, "Pack Size": p.pack, "Pack note": p.pack_note, "Division": p.division, "SAP Product Code": p.sap, "Category": p.category, "Segment": p.segment, "Original SKU name": p.pack_name, "Composition": p.composition, "Merged duplicate rows": (p.merged_from || []).map(x => `row ${x.row} (MRP ${x.mrp})`).join("; "), ...priceCols(p, prices) }))],
    ["Issues", fin.issues.map(i => ({ "Excel row": i.row_no, "Type": i.type === "pack" ? PACK_LABEL : TYPES[i.type] || i.type, "Status": i.type === "pack" ? "Highlight" : i.ok ? "Marked OK" : "Open", "Product ID": i.product_id, "SKU name": byId[i.product_id]?.pack_name || "", "Detail": i.msg }))],
    ["Division moves", (m.brandMoves || []).map(x => ({ "List": fin.label, "Brand": x.brand, "From team": x.from, "To team": x.to, "Type": x.type, "SKUs": x.packs.join("; "), "SAP codes": x.saps.join("; ") }))],
    ...(prices ? [["Price changes", (m.prices || []).map(r => ({ "List": fin.label, "Product ID": r.id, "SKU": r.packName, "Field": r.field, "Old": r.old, "New": r.now, "Change %": r.pct == null ? "" : +r.pct.toFixed(2) }))]] : []),
    ["ID changes", [["created", "New ID"], ["updated", "Pack / SAP changed"], ["retired", "Retired"], ["inactive", "Not in list"], ["reactivated", "Back in list"]].flatMap(([k, l]) => (c[k] || []).map(id => ({ "List": fin.label, "Product ID": id, "Change": l })))],
  ]);
}

export const saveBook = (wb, name) => XLSX.writeFile(wb, name);

// ---- Full table download: formatted Excel (ExcelJS) ----
// Columns that stay visible in the app but are left out of the downloaded Excel.
export const HIDE_IN_DOWNLOAD = new Set(["Pack note", "SAP Product Code", "HSN Code", "Blend group", "Source text", "Original SKU name",
  "Review status", "Pack size check", "GST Rate", "GST", "PTS (excl. GST)", "PTR (excl. GST)", "MRP (incl. GST)", "Pack config",
  "Ingredient (standard name)", "Ingredient (as in list)"]);

const C = { head: "FF5B21B6", headTxt: "FFFFFFFF", band: "FFF5F3FF", line: "FFE6E3F0", ink: "FF1E1B2E", mut: "FF6B6885",
  okBg: "FFDCFCE7", okTx: "FF15803D", badBg: "FFFFEDD5", badTx: "FFEA580C", amberBg: "FFFEF9C3", amberTx: "FF854D0E", idTx: "FF5B21B6" };
const MONEY = /^(PTS|PTR|MRP|GST|Old|New)\b/;
const WIDE = { "Composition": 60, "SKUs": 40, "SAP codes": 30, "Detail": 60, "Merged duplicate rows": 30, "Brands": 50, "Source": 40, "How to use": 110, "Spelling source": 40, "Also written as": 30 };
const STATUS = { "Open": [C.badBg, C.badTx], "Marked OK": [C.okBg, C.okTx], "Highlight": [C.amberBg, C.amberTx],
  "New ID": [C.okBg, C.okTx], "Pack / SAP changed": [C.amberBg, C.amberTx], "Retired": [C.badBg, C.badTx], "Not in list": [C.amberBg, C.amberTx], "Back in list": [C.okBg, C.okTx],
  "Correct": [C.okBg, C.okTx], "Kept as is": [C.okBg, C.okTx], "Accepted": [C.okBg, C.okTx], "Edited": [C.okBg, C.okTx], "Suggested": [C.amberBg, C.amberTx], "Not found": [C.badBg, C.badTx], "Not checked": [C.amberBg, C.amberTx] };

function addSheet(wb, name, rows, freezeCols = 0, hide = HIDE_IN_DOWNLOAD) {
  const ws = wb.addWorksheet(name, { views: [{ state: "frozen", xSplit: freezeCols, ySplit: 1, showGridLines: false }] });
  if (!rows.length) { ws.addRow(["No rows in this list"]).font = { italic: true, color: { argb: C.mut } }; ws.getColumn(1).width = 30; return; }
  const cols = Object.keys(rows[0]).filter(k => !hide.has(k));
  const thin = { style: "thin", color: { argb: C.line } }, border = { top: thin, left: thin, bottom: thin, right: thin };
  const head = ws.addRow(cols);
  head.height = 30;
  head.eachCell(c => { c.fill = { type: "pattern", pattern: "solid", fgColor: { argb: C.head } }; c.font = { bold: true, color: { argb: C.headTxt }, size: 11 };
    c.alignment = { vertical: "middle", horizontal: "center", wrapText: true }; c.border = border; });
  rows.forEach((r, i) => {
    const row = ws.addRow(cols.map(k => r[k] ?? ""));
    row.eachCell({ includeEmpty: true }, (c, n) => {
      const k = cols[n - 1];
      c.border = border; c.font = { color: { argb: C.ink }, size: 10 }; c.alignment = { vertical: "top", wrapText: !!WIDE[k] };
      if (i % 2) c.fill = { type: "pattern", pattern: "solid", fgColor: { argb: C.band } };
      if (typeof c.value === "number") { c.alignment.horizontal = "right"; if (MONEY.test(k)) c.numFmt = "#,##0.00"; else if (k === "Change %") c.numFmt = "0.00\"%\""; }
      if (k === "Product ID") c.font = { color: { argb: C.idTx }, bold: true, size: 10, name: "Consolas" };
      if ((k === "Status" || k === "Change" || k === "Spelling") && STATUS[c.value]) { const [bg, tx] = STATUS[c.value]; c.fill = { type: "pattern", pattern: "solid", fgColor: { argb: bg } }; c.font = { color: { argb: tx }, bold: true, size: 10 }; c.alignment.horizontal = "center"; }
    });
  });
  cols.forEach((k, n) => { // width = longest value, capped
    const longest = Math.max(k.length + 2, ...rows.slice(0, 2000).map(r => String(r[k] ?? "").length));
    ws.getColumn(n + 1).width = WIDE[k] || Math.min(Math.max(longest + 3, 10), 45);
  });
  ws.pageSetup = { orientation: "landscape", paperSize: 9, fitToPage: true, fitToWidth: 1, fitToHeight: 0, printTitlesRow: "1:1" };
  ws.autoFilter = { from: { row: 1, column: 1 }, to: { row: 1, column: cols.length } };
}

export async function liveStyledWorkbook(ed, prices, molName) {
  const ExcelJS = (await import("exceljs")).default;
  const wb = new ExcelJS.Workbook();
  wb.creator = "Brand Intel"; wb.created = new Date();
  for (const [name, rows] of liveSheets(ed, prices, molName)) addSheet(wb, name, rows, name === "Ingredients" || name === "Products" ? 2 : 0);
  return wb;
}

// any set of sheets → formatted workbook (no columns hidden); freeze: { sheetName: columnsToFreeze }
export async function styledWorkbook(sheets, freeze = {}) {
  const ExcelJS = (await import("exceljs")).default;
  const wb = new ExcelJS.Workbook(); wb.creator = "Brand Intel"; wb.created = new Date();
  for (const [name, rows] of sheets) addSheet(wb, name, rows, freeze[name] || 0, new Set());
  return wb;
}

export async function saveStyled(wb, name) {
  const buf = await wb.xlsx.writeBuffer();
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob([buf], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" }));
  a.download = name; document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 4000);
}

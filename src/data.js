// Data access for editions, fixes and settings (Supabase), plus the live "working" view of an edition.
import { supabase } from "./supabase.js";
import * as XLSX from "xlsx";
import FL from "./engine.js";
import { readSheet, buildEdition, editionPayload, labelOf } from "./edition.js";
import { logEvent } from "./log.js";

const must = ({ data, error }) => { if (error) throw new Error(error.message); return data; };
const fileCache = new Map();

export async function getSettings() {
  const rows = must(await supabase.from("app_settings").select("key, value").eq("key", "formulations"));
  const v = rows[0]?.value || { forms: [...FL.DEFAULT_FORMS], aliases: { ...FL.DEFAULT_ALIASES }, names: {} };
  return { forms: v.forms || [], aliases: v.aliases || {}, names: v.names || {} };
}
export async function saveSettings(v) { must(await supabase.from("app_settings").upsert({ key: "formulations", value: v })); }

export async function getFixes() {
  const [n, c, o] = await Promise.all([
    supabase.from("name_fixes").select("pack_name, data"),
    supabase.from("comp_fixes").select("comp_key, items"),
    supabase.from("ok_marks").select("issue_key"),
  ]);
  return {
    nameFixes: Object.fromEntries(must(n).map(r => [r.pack_name, r.data])),
    compFixes: Object.fromEntries(must(c).map(r => [r.comp_key, r.items])),
    okMarks: Object.fromEntries(must(o).map(r => [r.issue_key, true])),
  };
}
export const saveNameFix = async (packName, data) => must(await supabase.from("name_fixes").upsert({ pack_name: packName, data }));
export const saveCompFix = async (comp, items) => must(await supabase.from("comp_fixes").upsert({ comp_key: FL.normKey(comp), items }));
export const removeFixes = async (packName, comp) => {
  must(await supabase.from("name_fixes").delete().eq("pack_name", packName));
  must(await supabase.from("comp_fixes").delete().eq("comp_key", FL.normKey(comp)));
};
export const markOk = async key => must(await supabase.from("ok_marks").upsert({ issue_key: key }));
export const reopen = async key => must(await supabase.from("ok_marks").delete().eq("issue_key", key));

// uploads joined with edition status, newest first
export async function getLists() {
  const [u, e] = await Promise.all([
    supabase.from("uploads").select("edition_date, label, file_name, storage_path, row_count, uploaded_at").order("edition_date", { ascending: false }),
    supabase.from("editions").select("edition_date, finalised_at, product_count, ingredient_count, open_issues, summary").order("edition_date", { ascending: false }),
  ]);
  const eds = Object.fromEntries(must(e).map(r => [r.edition_date, r]));
  return must(u).map(r => ({ ...r, edition: eds[r.edition_date] || null }));
}

export async function uploadList(file, edition) {
  const buf = new Uint8Array(await file.arrayBuffer());
  const { rowCount } = readSheet(XLSX, buf);                 // validates columns before storing anything
  const path = `${edition.date}/${file.name.replace(/[^\w.\- ]+/g, "_")}`;
  must(await supabase.storage.from("uploads").upload(path, buf, { upsert: true, contentType: file.type || "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" }));
  must(await supabase.rpc("register_upload", { p_date: edition.date, p_label: edition.label, p_file_name: file.name, p_path: path, p_rows: rowCount }));
  fileCache.delete(edition.date);
  return rowCount;
}

export async function downloadOriginal(list) {
  const { data, error } = await supabase.storage.from("uploads").download(list.storage_path);
  if (error) throw new Error("Couldn't download the file: " + error.message);
  return new Uint8Array(await data.arrayBuffer());
}

async function fileRows(list) {
  if (!fileCache.has(list.edition_date)) fileCache.set(list.edition_date, readSheet(XLSX, await downloadOriginal(list)));
  return fileCache.get(list.edition_date);
}

// Product IDs as they were just before this edition, and the previous finalised edition's products
async function baseFor(list) {
  if (list.edition) {
    const r = must(await supabase.from("editions").select("ids_before").eq("edition_date", list.edition_date).single());
    var baseIds = r.ids_before || [];
  } else {
    baseIds = await selectAll("product_ids", "*", q => q.order("id"));
  }
  const prevEd = must(await supabase.from("editions").select("edition_date").lt("edition_date", list.edition_date).order("edition_date", { ascending: false }).limit(1));
  const prevProducts = prevEd.length ? await selectAll("edition_products", "product_id, sap, pack_name, brand, pack, division, pts, ptr, mrp, gst", q => q.eq("edition_date", prevEd[0].edition_date).order("product_id")) : null;
  return { baseIds, prevProducts, prevDate: prevEd[0]?.edition_date || null };
}

async function selectAll(table, cols, filter = q => q) {
  const out = []; let from = 0;
  for (;;) {
    const rows = must(await filter(supabase.from(table).select(cols)).range(from, from + 999));
    out.push(...rows); if (rows.length < 1000) break; from += 1000;
  }
  return out;
}

// Live view of an edition with current settings and fixes (what Issues and Full table show)
export async function workingEdition(list) {
  const [{ rows, idx }, settings, fixes, base] = await Promise.all([fileRows(list), getSettings(), getFixes(), baseFor(list)]);
  const ed = buildEdition({ rows, idx, settings, fixes, baseIds: base.baseIds, prevProducts: base.prevProducts, edition: { date: list.edition_date, label: list.label }, fileName: list.file_name });
  return { ...ed, settings, fixes, prevLabel: base.prevDate ? labelOf(base.prevDate) : null };
}

export async function finalise(list) {
  const ed = await workingEdition(list);
  const payload = editionPayload(ed);
  must(await supabase.rpc("finalise_edition", { p: payload }));
  return payload;
}

// Finalised data of an edition, read back from the database (for the official download)
export async function finalisedEdition(date) {
  const [products, ingredients, issues, ed] = await Promise.all([
    selectAll("edition_products", "*", q => q.eq("edition_date", date).order("row_no")),
    selectAll("edition_ingredients", "*", q => q.eq("edition_date", date).order("product_id").order("n")),
    selectAll("edition_issues", "*", q => q.eq("edition_date", date).order("row_no")),
    supabase.from("editions").select("label, summary").eq("edition_date", date).single().then(must),
  ]);
  return { products, ingredients, issues, label: ed.label, summary: ed.summary };
}

export { logEvent };

// Molecule spelling check.
// Reference = Indian Pharmacopoeia / INN spelling. The US NLM RxNorm service is used only to confirm that a
// name is a real medicine and to suggest spellings; US names and American spellings are converted back to the
// Indian way, and an Indian-only molecule that RxNorm doesn't know is marked "Not found" (never "wrong").
import * as XLSX from "xlsx";
import { supabase } from "./supabase.js";
import { renameMolecule, mergeMolecule, unmergeMolecule } from "./brands.js";

const must = ({ data, error }) => { if (error) throw new Error(error.message); return data; };
const RX = "https://rxnav.nlm.nih.gov/REST";

// US name in the list → the IP / INN name we suggest instead (only well-established differences)
export const US_TO_IP = { acetaminophen: "paracetamol", albuterol: "salbutamol", levalbuterol: "levosalbutamol", glyburide: "glibenclamide",
  rifampin: "rifampicin", epinephrine: "adrenaline", norepinephrine: "noradrenaline", isoproterenol: "isoprenaline", meperidine: "pethidine",
  metaproterenol: "orciprenaline", dicyclomine: "dicycloverine", chlorpheniramine: "chlorphenamine" };
// IP / INN name → the name RxNorm knows (used only for looking up; the Indian name is kept)
const IP_TO_US_LOOKUP = { ...Object.fromEntries(Object.entries(US_TO_IP).map(([us, ip]) => [ip, us])),
  mesalazine: "mesalamine", ciclosporin: "cyclosporine", aciclovir: "acyclovir", valaciclovir: "valacyclovir", cefalexin: "cephalexin",
  lignocaine: "lidocaine", frusemide: "furosemide", oestradiol: "estradiol", beclometasone: "beclomethasone", colecalciferol: "cholecalciferol",
  phytomenadione: "phytonadione", glycerine: "glycerin", amethocaine: "tetracaine", thyroxine: "levothyroxine" };
// British (IP) ↔ American spelling inside words, for looking up only
const toAmerican = w => w.replace(/sulph/g, "sulf").replace(/^aluminium$/, "aluminum").replace(/^caesium$/, "cesium");
const toBritish = w => w.replace(/sulf/g, "sulph").replace(/^aluminum$/, "aluminium").replace(/^cesium$/, "caesium");
const PHARMACOPOEIA = /^(ip|bp|usp|ep|nf|ph\.?\s*eur\.?)$/i;
const KEEP_UPPER = { hcl: "HCl", hbr: "HBr", ip: "IP", bp: "BP", usp: "USP", ep: "EP", nf: "NF", peg: "PEG", ppg: "PPG", dna: "DNA", rna: "RNA" };

const words = s => String(s || "").toLowerCase().replace(/[(),]/g, " ").replace(/\s+/g, " ").trim().split(" ").filter(Boolean);
export const titleCase = s => String(s).split(" ").map(w => w.split("-").map(p => KEEP_UPPER[p.toLowerCase()] || (p ? p[0].toUpperCase() + p.slice(1).toLowerCase() : p)).join("-")).join(" ");
const lookupForm = s => words(s).filter(w => !PHARMACOPOEIA.test(w)).map(w => toAmerican(IP_TO_US_LOOKUP[w] || w)).join(" ");
const indianForm = s => words(s).map(w => toBritish(US_TO_IP[w] || w)).join(" ");

export function lev(a, b) {
  const d = Array.from({ length: a.length + 1 }, (_, i) => [i]);
  for (let j = 1; j <= b.length; j++) d[0][j] = j;
  for (let i = 1; i <= a.length; i++) for (let j = 1; j <= b.length; j++) d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
  return d[a.length][b.length];
}
const maxDist = s => s.length <= 6 ? 1 : s.length <= 12 ? 2 : 3;

// Rule check that needs no internet: US name used where India uses another name
export function ruleCheck(name) {
  const w = words(name), hit = w.find(x => US_TO_IP[x]);
  if (!hit) return null;
  return { status: "suggested", suggestion: titleCase(indianForm(name)), source: `IP / INN name (“${titleCase(hit)}” is the US name)` };
}

// Picks the closest RxNorm suggestion that is plausibly the same word (same first letter, small difference)
export function pickSuggestion(query, list) {
  let best = null;
  for (const s of list || []) {
    const t = String(s).toLowerCase(); if (!t || t[0] !== query[0]) continue;
    const d = lev(query, t); if (d === 0) return { s: t, d };
    if (d <= maxDist(query) && (!best || d < best.d)) best = { s: t, d };
  }
  return best;
}

const sleep = ms => new Promise(r => setTimeout(r, ms));
async function rx(path) {
  for (let i = 0; i < 4; i++) {
    const r = await fetch(RX + path);
    if (r.status === 429 || r.status === 403) { await sleep(1500 * (i + 1)); continue; }
    if (!r.ok) throw new Error(`RxNorm ${r.status}`);
    return r.json();
  }
  throw new Error("RxNorm is busy — try again in a minute");
}

// Checks one molecule name → { status: 'correct'|'suggested'|'notfound', suggestion, source }
export async function checkName(name) {
  const rule = ruleCheck(name); if (rule) return rule;
  const q = lookupForm(name); if (!q || /\d/.test(q) && q.length < 4) return { status: "notfound", suggestion: null, source: "" };
  const id = await rx(`/rxcui.json?name=${encodeURIComponent(q)}&search=1`);
  if (id?.idGroup?.rxnormId?.length) return { status: "correct", suggestion: null, source: "RxNorm (US NLM)" };
  const sg = await rx(`/spellingsuggestions.json?name=${encodeURIComponent(q)}`);
  const pick = pickSuggestion(q, sg?.suggestionGroup?.suggestionList?.suggestion);
  if (pick && pick.d > 0) {
    const sugg = titleCase(indianForm(pick.s));
    if (sugg.toLowerCase() !== String(name).toLowerCase().trim()) return { status: "suggested", suggestion: sugg, source: "RxNorm (US NLM), written the Indian way" };
    return { status: "correct", suggestion: null, source: "RxNorm (US NLM)" };
  }
  return { status: "notfound", suggestion: null, source: "Not in RxNorm (may be Indian-only or a cosmetic ingredient)" };
}

// ---------- stored results ----------
export async function loadSpelling() {
  const rows = must(await supabase.from("molecule_spelling").select("*"));
  return new Map(rows.map(r => [r.key, r]));
}
const upsert = async rows => { for (let i = 0; i < rows.length; i += 200) must(await supabase.from("molecule_spelling").upsert(rows.slice(i, i + 200), { onConflict: "key" })); };

// molecules that still need checking (new, or renamed since the last automatic check)
export const needsCheck = (m, row) => !row || (["correct", "suggested", "notfound"].includes(row.status) && row.name_checked !== m.name);
export const effectiveStatus = (m, row) => needsCheck(m, row) ? "unchecked" : row.status;

export async function runCheck(mols, onProgress = () => {}, shouldStop = () => false) {
  const todo = mols.slice(); let done = 0, failed = 0; const out = [];
  const worker = async () => {
    while (todo.length && !shouldStop()) {
      const m = todo.shift();
      try { const r = await checkName(m.name); out.push({ key: m.key, name_checked: m.name, status: r.status, suggestion: r.suggestion, source: r.source, previous_name: null, checked_at: new Date().toISOString(), decided_at: null }); }
      catch { failed++; }
      done++; onProgress(done, mols.length);
      if (out.length >= 25) await upsert(out.splice(0));
      await sleep(150);
    }
  };
  await Promise.all([worker(), worker(), worker()]);
  if (out.length) await upsert(out);
  return { done, failed };
}

// ---------- decisions (Admin) ----------
const now = () => new Date().toISOString();
// another molecule already shown (or written in the list) with this spelling → merge into it instead of making a second copy
export const MERGED = " · merged into ";
export const findExisting = (molecules, name, selfKey) => { const n = String(name || "").trim().toLowerCase(); return n ? [...molecules.values()].find(x => x.key !== selfKey && (x.name.toLowerCase() === n || x.key.toLowerCase() === n)) : null; };
async function applyName(m, name, molecules) {
  const ex = molecules && findExisting(molecules, name, m.key);
  if (ex) { await mergeMolecule(m.key, ex.key); return MERGED + ex.name; }
  await renameMolecule(m.key, name === m.key ? "" : name); return "";
}
export async function acceptSuggestion(m, row, molecules) {
  const note = await applyName(m, row.suggestion, molecules);
  await upsert([{ key: m.key, name_checked: row.suggestion, status: "accepted", suggestion: row.suggestion, source: (row.source || "") + note, previous_name: m.name, decided_at: now() }]);
  return note;
}
export async function keepAsIs(m, row) {
  await upsert([{ key: m.key, name_checked: m.name, status: "kept", suggestion: row?.suggestion || null, source: row?.source || "Confirmed by Admin", previous_name: null, decided_at: now() }]);
}
export async function editSpelling(m, newName, row, molecules) {
  const n = newName.trim(); if (!n) throw new Error("Type the correct spelling.");
  const note = await applyName(m, n, molecules);
  await upsert([{ key: m.key, name_checked: n, status: "edited", suggestion: n, source: "Typed by Admin" + (row?.source ? ` (check said: ${row.source.split(MERGED)[0]})` : "") + note, previous_name: m.name, decided_at: now() }]);
  return note;
}
export async function undoDecision(m, row) {
  if (String(row.source || "").includes(MERGED)) await unmergeMolecule(m.key);
  if (row.previous_name) await renameMolecule(m.key, row.previous_name === m.key ? "" : row.previous_name);
  const back = row.previous_name || m.name;
  const wasSuggested = row.status === "accepted" || (row.status === "kept" && row.suggestion);
  await upsert([{ key: m.key, name_checked: back, status: wasSuggested ? "suggested" : "notfound", suggestion: wasSuggested ? row.suggestion : null, source: String(row.source || "").split(MERGED)[0], previous_name: null, decided_at: null }]);
}

// ---------- AI fill-in file for names the check can't confirm ----------
export const SP_ID = "Molecule ID (do not edit)", SP_COL = "Correct spelling (IP / INN)";
export const SP_PROMPT = `You are checking molecule / ingredient spellings for an Indian pharmaceutical company.
The attached Excel file has a "Spelling" sheet.

Rules:
1. Fill ONLY the "${SP_COL}" column (and Source / Confidence). Do not change any other cell, column heading or sheet name.
2. Write the spelling used by the Indian Pharmacopoeia (IP); if the molecule is not in IP, use the WHO INN name; for cosmetic ingredients use the INCI name (EU CosIng).
3. Use Indian / British spelling, not US names: Paracetamol (not Acetaminophen), Salbutamol (not Albuterol), Sulphate (not Sulfate), Aluminium (not Aluminum).
4. Keep the salt or form if it is in the name (e.g. "Metformin Hydrochloride"), in Title Case.
5. If the current spelling is already correct, write it again unchanged in "${SP_COL}".
6. Write where the answer came from in "Source" and how sure you are in "Confidence" (High / Medium / Low).
7. If you are not sure, leave "${SP_COL}" empty and write "Not sure" in Source. Do not guess.
8. Return the same Excel file (same sheet, same rows, same columns) for download.`;

// one sheet only: the sheet that is filled in and uploaded back (the AI prompt is copied to the clipboard instead)
export function spellingFillSheets(c, rows) {
  return [["Spelling", rows.map(m => ({ [SP_ID]: m.key, "Molecule (as in the app)": m.name, "Example brands": [...m.brands].slice(0, 4).join(", "), [SP_COL]: "", "Source": "", "Confidence (High / Medium / Low)": "" }))]];
}

// → [{ kind: 'same'|'change'|'empty'|'problem', key, name, value, source, conf, msg }]
export function readSpellingFile(c, data) {
  const wb = XLSX.read(data, { type: "array" });
  const names = Object.keys(wb.Sheets), sn = names.find(n => n.toLowerCase() === "spelling") || (names.length === 1 ? names[0] : null);
  if (!sn) throw new Error("This file has no “Spelling” sheet. Use the fill-in file downloaded from Spelling check.");
  const aoa = XLSX.utils.sheet_to_json(wb.Sheets[sn], { header: 1, defval: "", raw: false });
  const head = (aoa[0] || []).map(h => String(h).trim().toLowerCase());
  const ix = h => head.indexOf(h.toLowerCase()), idI = ix(SP_ID), vI = ix(SP_COL), sI = ix("source"), cI = head.findIndex(h => h.startsWith("confidence"));
  if (idI < 0 || vI < 0) throw new Error(`The “${idI < 0 ? SP_ID : SP_COL}” column is missing — was it renamed?`);
  const out = [];
  for (const r of aoa.slice(1)) {
    const id = String(r[idI] || "").trim(); if (!id) continue;
    const k = c.canon ? c.canon(id) : id, m = c.molecules.get(k);
    const value = String(r[vI] || "").replace(/\s+/g, " ").trim(), source = sI >= 0 ? String(r[sI] || "").trim() : "", conf = cI >= 0 ? String(r[cI] || "").trim() : "";
    if (!m) { out.push({ kind: "problem", key: id, name: id, value, source, conf, msg: "Not found in the app — the ID may have been changed" }); continue; }
    if (!value) { out.push({ kind: "empty", key: m.key, name: m.name, value, source, conf }); continue; }
    out.push({ kind: value.toLowerCase() === m.name.toLowerCase() ? "same" : "change", key: m.key, name: m.name, value, source, conf });
  }
  return out;
}

// confirmed spellings become "Correct"; different ones become "Suggested" for the Admin to accept (nothing is renamed here)
export async function applySpellingFile(rows) {
  const src = r => `AI file${r.source ? ": " + r.source : ""}${r.conf ? ` (${r.conf})` : ""}`;
  const up = rows.filter(r => r.kind === "same" || r.kind === "change").map(r => ({ key: r.key, name_checked: r.name, status: r.kind === "same" ? "correct" : "suggested",
    suggestion: r.kind === "same" ? null : r.value, source: src(r), previous_name: null, checked_at: now(), decided_at: null }));
  await upsert(up);
  return up.length;
}

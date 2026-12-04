// Full table: one row per ingredient for a chosen list (live view with current fixes)
import { $, $$, esc, toast } from "../ui.js";
import { getLists, workingEdition, logEvent } from "../data.js";
import { liveIngredientRows, liveStyledWorkbook, saveStyled } from "../exports.js";
import { catalog } from "../brands.js";

const uniq = a => [...new Set(a.filter(Boolean))].sort();
const NUM = new Set(["Ingredient #", "GST", "PTS (excl. GST)", "PTR (excl. GST)", "MRP (incl. GST)"]);
const fmt = n => n == null || n === "" ? "" : Number(n).toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

export async function renderTable(view, me, params) {
  view.innerHTML = `<div class="panel empty mut">Loading…</div>`;
  let lists; try { lists = await getLists(); } catch (e) { view.innerHTML = `<div class="panel empty bad">${esc(e.message)}</div>`; return; }
  if (!lists.length) { view.innerHTML = `<div class="panel empty"><h2>No lists yet</h2></div>`; return; }
  let list = lists.find(l => l.edition_date === params.get("d")) || lists[0];
  const S = { ed: null, f: { q: "", div: "", form: "", cat: "", seg: "", role: "", str: "" }, prices: true, limit: 300 };
  // corrected spelling (Molecules › rename / spelling check) or merged name for an ingredient; null = keep the list's text
  let molName = () => null;
  try { const c = await catalog(); molName = k => { const ck = c.canon(k), row = c.molRow.get(ck); return row?.name || (ck !== k ? ck : null); }; } catch {}
  const load = async () => { try { S.ed = await workingEdition(list); draw(); } catch (e) { view.innerHTML = `<div class="panel empty bad">${esc(e.message)}</div>`; } };
  const draw = () => {
    const ps = S.ed.res.products, f = S.f, q = f.q.trim().toLowerCase();
    const fp = ps.filter(p => (!f.div || p.division === f.div) && (!f.form || p.form === f.form) && (!f.cat || p.category === f.cat) && (!f.seg || p.segment === f.seg) && (!q || p.packName.toLowerCase().includes(q) || p.brand.toLowerCase().includes(q) || (p.id || "").toLowerCase().includes(q) || p.items.some(i => i.name.toLowerCase().includes(q) || (i.key && (molName(i.key) || "").toLowerCase().includes(q)))));
    const rows = liveIngredientRows(fp, S.prices, i => (!f.role || i.role === f.role) && (!f.str || (f.str === "has" ? !!i.strength : !i.strength)) && (!q || fp.length < ps.length || true), molName);
    const cols = ["Product ID", "Brand", "Formulation", "Release / type", "Strength", "Pack Size", "Pack note", "Pack config", "Division", "SAP Product Code", "HSN Code", "Original SKU name", "Ingredient #", "Ingredient", "Ingredient (as in list)", "Ingredient Strength", "Role", "Blend group", "Source text", "Review status", "Pack size check", ...(S.prices ? ["GST Rate", "GST", "PTS (excl. GST)", "PTR (excl. GST)", "MRP (incl. GST)"] : [])];
    const sel = (k, label, opts) => `<select data-f="${k}" aria-label="${label}"><option value="">${label}: all</option>${opts.map(o => `<option ${f[k] === o ? "selected" : ""}>${esc(o)}</option>`).join("")}</select>`;
    view.innerHTML = `<div class="pagehead"><div><h1>Full table</h1><p class="mut">One row per ingredient, with your team's fixes applied.</p></div>
      <div class="row-gap"><label class="tog">List <select id="ld">${lists.map(l => `<option value="${l.edition_date}" ${l.edition_date === list.edition_date ? "selected" : ""}>${esc(l.label)}${l.edition ? "" : " (not finalised)"}</option>`).join("")}</select></label><button class="btn" id="dl">Download .xlsx</button></div></div>
      <div class="filters"><input type="search" id="q" placeholder="Search brand, SKU, ingredient or FL-ID" value="${esc(f.q)}">${sel("div", "Division", uniq(ps.map(p => p.division)))}${sel("form", "Formulation", uniq(ps.map(p => p.form)))}${sel("cat", "Category", uniq(ps.map(p => p.category)))}${sel("seg", "Segment", uniq(ps.map(p => p.segment)))}
        <select data-f="role" aria-label="Role"><option value="">Role: all</option>${["Active", "Preservative", "Base", "Excipient", "Colour"].map(r => `<option ${f.role === r ? "selected" : ""}>${r}</option>`).join("")}</select>
        <select data-f="str" aria-label="Strength"><option value="">Strength: all</option><option value="has" ${f.str === "has" ? "selected" : ""}>Has strength</option><option value="blank" ${f.str === "blank" ? "selected" : ""}>Strength blank</option></select>
        <label class="tog"><input type="checkbox" id="pr" ${S.prices ? "checked" : ""}> Show prices</label><button class="btn sm ghost" id="clr">Clear</button></div>
      <div class="mut small">${rows.length.toLocaleString("en-IN")} ingredient rows · ${fp.length} products</div>
      <div class="panel scroll tall"><table><thead><tr>${cols.map(c => `<th class="${NUM.has(c) ? "n" : ""}">${c}</th>`).join("")}</tr></thead><tbody>${rows.slice(0, S.limit).map(r => `<tr>${cols.map(c => `<td class="${NUM.has(c) ? "n" : c === "Product ID" || c === "SAP Product Code" ? "mono nowrap" : ""}">${c === "Review status" ? `<span class="chip ${r[c] === "OK" ? "g" : r[c] === "Edited" ? "" : "c"}">${r[c]}</span>` : c === "Pack size check" ? (r[c] ? `<span class="chip a" title="${esc(r[c])}">Check pack size</span>` : "") : NUM.has(c) && c !== "Ingredient #" ? fmt(r[c]) : esc(r[c])}</td>`).join("")}</tr>`).join("")}</tbody></table></div>
      ${rows.length > S.limit ? `<div class="center"><button class="btn" id="more">Show ${Math.min(500, rows.length - S.limit)} more</button></div>` : ""}`;
    $("#ld").onchange = e => { list = lists.find(l => l.edition_date === e.target.value); history.replaceState(null, "", `#/table?d=${list.edition_date}`); view.innerHTML = `<div class="panel empty mut">Loading…</div>`; load(); };
    const qi = $("#q"); qi.oninput = () => { f.q = qi.value; clearTimeout(qi._t); qi._t = setTimeout(() => { draw(); const n = $("#q"); n.focus(); n.setSelectionRange(n.value.length, n.value.length); }, 250); };
    $$("[data-f]").forEach(s => s.onchange = () => { f[s.dataset.f] = s.value; S.limit = 300; draw(); });
    $("#pr").onchange = e => { S.prices = e.target.checked; draw(); };
    $("#clr").onclick = () => { S.f = { q: "", div: "", form: "", cat: "", seg: "", role: "", str: "" }; draw(); };
    const m = $("#more"); if (m) m.onclick = () => { S.limit += 500; draw(); };
    $("#dl").onclick = async e => {
      const b = e.currentTarget; b.disabled = true; b.textContent = "Preparing…";
      try { await saveStyled(await liveStyledWorkbook(S.ed, S.prices, molName), `Brand_Intel_${list.label.replace(/ /g, "")}${list.edition ? "" : "_draft"}.xlsx`); logEvent("table.download", "edition", list.label, { prices: S.prices }); toast("Downloaded"); }
      catch (err) { toast("Download failed: " + err.message); }
      finally { b.disabled = false; b.textContent = "Download .xlsx"; }
    };
  };
  await load();
}

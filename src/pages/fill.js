// Data › Fill with AI: download what's missing → fill it in an AI tool → upload → preview → approve
import { $, $$, esc, toast } from "../ui.js";
import { catalog, saveValues } from "../brands.js";
import { fillRows, fillWorkbook, readFilled, PROMPT, shown } from "../fill.js";
import * as XLSX from "xlsx";
import { logEvent } from "../log.js";

const S = { scope: "both", division: "", onlyBlanks: true, per: 100, part: 0, prev: null, file: "", tab: "new", page: 0, rows: 10, tick: new Set() };
const pageNums = (cur, n) => { if (n <= 7) return [...Array(n).keys()]; const s = new Set([0, n - 1, cur - 1, cur, cur + 1].filter(x => x >= 0 && x < n)); const a = [...s].sort((x, y) => x - y), out = []; a.forEach((x, k) => { if (k && x - a[k - 1] > 1) out.push("…"); out.push(x); }); return out; };

export async function renderFill(view, me) {
  view.innerHTML = `<div class="panel empty"><p class="mut">Loading…</p></div>`;
  let c; try { c = await catalog(); } catch (e) { view.innerHTML = `<div class="panel empty"><p class="bad">${esc(e.message)}</p></div>`; return; }
  if (c.empty) { view.innerHTML = `<div class="panel empty"><h2>No finalised list yet</h2></div>`; return; }
  const divs = [...new Set(c.brands.flatMap(b => b.divisions))].sort();

  const draw = () => S.prev ? preview() : steps();

  // ---------- the three steps ----------
  const steps = () => {
    const { mols, brs } = fillRows(c, S), maxN = Math.max(S.scope === "brands" ? 0 : mols.length, S.scope === "molecules" ? 0 : brs.length);
    const parts = S.per ? Math.max(1, Math.ceil(maxN / S.per)) : 1; S.part = Math.min(S.part, parts - 1);
    const inFile = n => S.per ? Math.max(0, Math.min(S.per, n - S.part * S.per)) : n;
    view.innerHTML = `<div class="fpage">
      <div class="pagehead"><div><h1>Fill with AI</h1><p class="mut">Download what's missing, let an AI tool fill it in, upload it back. Nothing is saved until you approve the preview.</p></div></div>
      <div class="fsteps">
        <section class="panel fstep"><div class="fs-n">1</div><h2>Download what's missing</h2>
          <label class="fld"><span>What to include</span><select id="scope"><option value="both">Molecules and brands</option><option value="molecules">Molecules only (class, MOA, innovator…)</option><option value="brands">Brands only (indication, dose, USP…)</option></select></label>
          <label class="fld"><span>Division</span><select id="div"><option value="">All divisions</option>${divs.map(d => `<option ${d === S.division ? "selected" : ""}>${esc(d)}</option>`).join("")}</select></label>
          <div class="grid2 even"><label class="fld"><span>Rows per file</span><select id="per"><option value="50">50 (most accurate)</option><option value="100">100</option><option value="200">200</option><option value="0">All in one file</option></select></label>
            <label class="fld"><span>Part</span><select id="part" ${parts < 2 ? "disabled" : ""}>${[...Array(parts).keys()].map(i => `<option value="${i}" ${i === S.part ? "selected" : ""}>Part ${i + 1} of ${parts}</option>`).join("")}</select></label></div>
          <label class="tog"><input type="checkbox" id="blanks" ${S.onlyBlanks ? "checked" : ""}> Only rows with something missing</label>
          <p class="fs-count">${S.scope !== "brands" ? `<b>${inFile(mols.length)}</b> molecules` : ""}${S.scope === "both" ? " · " : ""}${S.scope !== "molecules" ? `<b>${inFile(brs.length)}</b> brands` : ""} in this file <span class="mut">(${S.scope !== "brands" ? `${mols.length} molecules` : ""}${S.scope === "both" ? ", " : ""}${S.scope !== "molecules" ? `${brs.length} brands` : ""} ${S.onlyBlanks ? "with gaps" : "in total"})</span></p>
          <button class="btn pri wide" id="dl">⬇ Download Excel</button></section>
        <section class="panel fstep"><div class="fs-n">2</div><h2>Fill it in with an AI tool</h2>
          <ol class="fs-list"><li>Open ChatGPT, Claude or Gemini.</li><li>Upload the downloaded Excel file.</li><li>Paste the prompt below (it's also in the file's Instructions sheet).</li><li>Download the filled file it gives back.</li></ol>
          <div class="src fs-prompt">${esc(PROMPT)}</div>
          <button class="btn wide" id="copy">📋 Copy prompt</button>
          <p class="mut small">Check AI answers — especially doses — before approving. Ask it to leave a cell empty when unsure.</p></section>
        <section class="panel fstep"><div class="fs-n">3</div><h2>Upload the filled file</h2>
          <label class="drop" id="drop"><input type="file" id="file" accept=".xlsx,.xls" hidden><span class="drop-ic">⬆</span><b>Choose the filled Excel file</b><span class="mut small">or drop it here</span></label>
          <ul class="fs-list ok"><li>Only filled cells are read — empty cells never clear anything.</li><li>Values that differ from what's saved are shown separately and are <b>not</b> overwritten unless you tick them.</li><li>Every saved value goes into History and the Activity log.</li></ul></section>
      </div></div>`;
    $("#scope").value = S.scope; $("#per").value = String(S.per);
    $("#scope").onchange = e => { S.scope = e.target.value; S.part = 0; steps(); };
    $("#div").onchange = e => { S.division = e.target.value; S.part = 0; steps(); };
    $("#per").onchange = e => { S.per = +e.target.value; S.part = 0; steps(); };
    $("#part").onchange = e => { S.part = +e.target.value; steps(); };
    $("#blanks").onchange = e => { S.onlyBlanks = e.target.checked; S.part = 0; steps(); };
    $("#dl").onclick = () => {
      const { wb, counts } = fillWorkbook(c, S, S.part, S.per);
      if (!counts.mols && !counts.brands) { toast("Nothing missing for this choice", "bad"); return; }
      const name = `Brand_Intel_fill_${S.division ? S.division.replace(/\W+/g, "_") + "_" : ""}${S.scope}${S.per && parts > 1 ? `_part${S.part + 1}of${parts}` : ""}_${new Date().toISOString().slice(0, 10)}.xlsx`;
      XLSX.writeFile(wb, name);
      logEvent("fill.download", "file", name, { molecules: counts.mols, brands: counts.brands, division: S.division || "All" });
      toast(`Downloaded ${counts.mols} molecules, ${counts.brands} brands`);
    };
    $("#copy").onclick = async () => { try { await navigator.clipboard.writeText(PROMPT); toast("Prompt copied"); } catch { toast("Couldn't copy — select the text and copy it", "bad"); } };
    const take = async file => {
      if (!file) return;
      try { const buf = await file.arrayBuffer(); const res = readFilled(c, buf);
        if (!res.sheetsFound.length) { toast("No “Molecules” or “Brands” sheet in this file", "bad"); return; }
        S.prev = res; S.file = file.name; S.tick = new Set(res.rows.map((r, i) => r.kind === "new" ? i : -1).filter(i => i >= 0));
        S.tab = res.summary.new ? "new" : res.summary.change ? "change" : "problem"; S.page = 0; draw();
      } catch (e) { toast("Couldn't read this file: " + e.message, "bad"); }
    };
    $("#file").onchange = e => take(e.target.files[0]);
    const d = $("#drop");
    d.addEventListener("dragover", e => { e.preventDefault(); d.classList.add("over"); });
    d.addEventListener("dragleave", () => d.classList.remove("over"));
    d.addEventListener("drop", e => { e.preventDefault(); d.classList.remove("over"); take(e.dataTransfer.files[0]); });
  };

  // ---------- preview before saving ----------
  const preview = () => {
    const P = S.prev, all = P.rows.map((r, i) => ({ ...r, i }));
    const list = all.filter(r => r.kind === S.tab);
    const pages = Math.max(1, Math.ceil(list.length / S.rows)); S.page = Math.min(S.page, pages - 1);
    const slice = list.slice(S.page * S.rows, S.page * S.rows + S.rows);
    const ticked = [...S.tick].filter(i => P.rows[i] && (P.rows[i].kind === "new" || P.rows[i].kind === "change"));
    const tabs = [["new", "New values", P.summary.new, "g"], ["change", "Different from saved", P.summary.change, "y"], ["problem", "Problems", P.summary.problem, "c"], ["same", "Already the same", P.summary.same, "n"]];
    view.innerHTML = `<div class="fpage">
      <div class="pagehead"><div><h1>Check before saving</h1><p class="mut">${esc(S.file)} · ${P.summary.molRows} molecule rows, ${P.summary.brandRows} brand rows read</p></div>
        <div class="row-gap"><button class="btn" id="cancel">Cancel</button><button class="btn pri" id="save" ${ticked.length ? "" : "disabled"}>Approve &amp; save ${ticked.length} value${ticked.length === 1 ? "" : "s"}</button></div></div>
      <div class="kpis ik">${tabs.map(([k, l, n, cl]) => `<button class="kpi ${S.tab === k ? "sel" : ""} ${k === "problem" && n ? "bad" : k === "change" && n ? "warn" : ""}" data-tab="${k}"><small>${l}</small><div class="v">${n}</div></button>`).join("")}</div>
      <section class="panel fcard">
        <div class="dethead fhead"><div><h2>${tabs.find(t => t[0] === S.tab)[1]}</h2><span class="mut small">${S.tab === "new" ? "Empty fields that will be filled. Untick any you don't want." : S.tab === "change" ? "The file has a different value than what's saved. Tick only the ones that should replace the saved value." : S.tab === "problem" ? "These can't be saved. Fix them in the file and upload again, or ignore them." : "No change needed."}</span></div>
          ${S.tab === "new" || S.tab === "change" ? `<div class="row-gap"><button class="btn sm" id="all">Tick all</button><button class="btn sm ghost" id="none">Untick all</button></div>` : ""}</div>
        <div class="fit-wrap"><table class="ftable prev"><thead><tr>${S.tab === "new" || S.tab === "change" ? `<th class="ck"><span class="sr">Save</span></th>` : ""}<th>Name</th><th>Field</th>${S.tab === "change" ? "<th>Saved now</th>" : ""}<th>${S.tab === "problem" ? "Problem" : "Value from file"}</th><th>Source</th></tr></thead><tbody>
          ${slice.map(r => `<tr>${S.tab === "new" || S.tab === "change" ? `<td class="ck"><input type="checkbox" data-ck="${r.i}" ${S.tick.has(r.i) ? "checked" : ""} aria-label="Save this value"></td>` : ""}
            <td><span class="lvl ${r.level}">${r.level === "molecule" ? "Molecule" : "Brand"}</span> <b>${esc(r.name)}</b></td><td>${esc(r.field?.label || "—")}</td>
            ${S.tab === "change" ? `<td class="mut" title="${esc(shown(r.field, r.old))}">${esc(shown(r.field, r.old))}</td>` : ""}
            <td title="${esc(r.kind === "problem" ? r.msg : shown(r.field, r.value))}">${r.kind === "problem" ? `<span class="bad">${esc(r.msg)}</span>` : esc(shown(r.field, r.value))}</td>
            <td class="mut small" title="${esc(r.source || "")}">${esc(r.source || "—")}${r.conf ? ` · <span class="chip ${/high/i.test(r.conf) ? "g" : /low/i.test(r.conf) ? "c" : "y"}">${esc(r.conf)}</span>` : ""}</td></tr>`).join("")
            || `<tr><td colspan="6" class="mut">Nothing here.</td></tr>`}
        </tbody></table></div>
        <div class="pager"><span class="mut small">${list.length ? `${S.page * S.rows + 1}–${Math.min(list.length, S.page * S.rows + S.rows)} of ${list.length}` : ""}</span><span class="sp"></span>
          <button class="btn sm" data-pg="${S.page - 1}" ${S.page === 0 ? "disabled" : ""}>‹ Prev</button>
          ${pageNums(S.page, pages).map(x => x === "…" ? `<span class="mut">…</span>` : `<button class="btn sm ${x === S.page ? "on" : ""}" data-pg="${x}">${x + 1}</button>`).join("")}
          <button class="btn sm" data-pg="${S.page + 1}" ${S.page >= pages - 1 ? "disabled" : ""}>Next ›</button></div>
      </section></div>`;
    $$("[data-tab]").forEach(x => x.onclick = () => { S.tab = x.dataset.tab; S.page = 0; preview(); });
    $$("[data-pg]").forEach(x => x.onclick = () => { S.page = +x.dataset.pg; preview(); });
    $$("[data-ck]").forEach(x => x.onchange = () => { const i = +x.dataset.ck; x.checked ? S.tick.add(i) : S.tick.delete(i); refreshSave(); });
    $("#all") && ($("#all").onclick = () => { list.forEach(r => S.tick.add(r.i)); preview(); });
    $("#none") && ($("#none").onclick = () => { list.forEach(r => S.tick.delete(r.i)); preview(); });
    $("#cancel").onclick = () => { S.prev = null; draw(); };
    $("#save").onclick = save;
    fit();
  };
  const refreshSave = () => { const n = [...S.tick].filter(i => ["new", "change"].includes(S.prev.rows[i]?.kind)).length, b = $("#save"); b.disabled = !n; b.textContent = `Approve & save ${n} value${n === 1 ? "" : "s"}`; };
  const fit = () => {
    const wrap = $(".fit-wrap"), row = wrap?.querySelector("tbody tr"); if (!row) return;
    const per = Math.max(3, Math.floor((wrap.clientHeight - (wrap.querySelector("thead")?.offsetHeight || 40) - 2) / (row.offsetHeight || 52)));
    if (per !== S.rows) { const first = S.page * S.rows; S.rows = per; S.page = Math.floor(first / per); preview(); }
  };

  const save = async () => {
    const P = S.prev, chosen = [...S.tick].map(i => P.rows[i]).filter(r => r && (r.kind === "new" || r.kind === "change"));
    if (!chosen.length) return;
    const btn = $("#save"); btn.disabled = true; btn.textContent = "Saving…";
    try {
      for (let i = 0; i < chosen.length; i += 200) await saveValues(chosen.slice(i, i + 200).map(r => ({ level: r.level, entity: r.entity, field_id: r.field.id, value: r.value })));
      await logEvent("fill.import", "file", S.file, { saved: chosen.length, new: chosen.filter(r => r.kind === "new").length, replaced: chosen.filter(r => r.kind === "change").length,
        sources: chosen.slice(0, 800).map(r => ({ level: r.level, name: r.name, field: r.field.label, source: r.source || null, confidence: r.conf || null })) });
      c = await catalog();
      toast(`Saved ${chosen.length} value${chosen.length === 1 ? "" : "s"} from ${S.file}`);
      S.prev = null; draw();
    } catch (e) { toast(e.message, "bad"); btn.disabled = false; refreshSave(); }
  };

  let rt; const onResize = () => { if (!$(".fpage")) { removeEventListener("resize", onResize); return; } clearTimeout(rt); rt = setTimeout(() => S.prev && fit(), 150); };
  addEventListener("resize", onResize);
  draw();
}

// Molecule library (list, merge suggestions, merged variants) and the page for one molecule
import { $, $$, esc, toast, dialog } from "../ui.js";
import { catalog, activeFields, getValue, saveValues, isFilled, mergeSuggestions, mergeMolecule, unmergeMolecule, renameMolecule, getDismissed, dismissSuggestion, fieldHistory } from "../brands.js";
import { fieldInput, readInput, showValue, plainValue, ring } from "../fieldui.js";
import { fmtDateTime } from "../ui.js";
import { supabase } from "../supabase.js";
import { logEvent } from "../log.js";
import { styledWorkbook, saveStyled } from "../exports.js";
import { findExisting, loadSpelling, effectiveStatus, needsCheck, runCheck, acceptSuggestion, keepAsIs, editSpelling, undoDecision, spellingFillSheets, readSpellingFile, applySpellingFile, SP_PROMPT, riskOf, bulkApply, fileSource } from "../spelling.js";

const SP_LABEL = { correct: "Correct", kept: "Kept as is", accepted: "Accepted", edited: "Edited", suggested: "Suggested", notfound: "Not found", unchecked: "Not checked" };
const SP_CHIP = { correct: "g", kept: "g", accepted: "g", edited: "g", suggested: "a", notfound: "c", unchecked: "a" };

const S = { q: "", view: "all", page: 0, per: 10, sp: "review" };
const pageNums = (cur, n) => { if (n <= 7) return [...Array(n).keys()]; const s = new Set([0, n - 1, cur - 1, cur, cur + 1].filter(x => x >= 0 && x < n)); const a = [...s].sort((x, y) => x - y), out = []; a.forEach((x, k) => { if (k && x - a[k - 1] > 1) out.push("…"); out.push(x); }); return out; };
const sortKey = n => n.replace(/^[^A-Za-z]+/, "") || n;
const PEN = `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 20h4L19 9l-4-4L4 16v4z"/><path d="M13.5 6.5l4 4"/></svg>`;

export async function renderMolecules(view, me) {
  const isAdmin = me.role === "admin";
  view.innerHTML = `<div class="panel empty"><p class="mut">Loading molecules…</p></div>`;
  let c, dismissed, sp = new Map(), people = new Map(), checking = false;
  try { [c, dismissed, sp] = await Promise.all([catalog(), getDismissed(), loadSpelling().catch(() => new Map())]); } catch (e) { view.innerHTML = `<div class="panel empty"><p class="bad">${esc(e.message)}</p></div>`; return; }
  if (c.empty) { view.innerHTML = `<div class="panel empty"><h2>No finalised list yet</h2></div>`; return; }

  const mfs = () => activeFields(c.fields, "molecule");
  const molList = () => { const mf = mfs(); return [...c.molecules.values()].map(m => {
      const filled = mf.filter(f => isFilled(getValue(c.values, "molecule", m.key, f.id)?.value)).length;
      const reqMissing = mf.filter(f => f.required && !isFilled(getValue(c.values, "molecule", m.key, f.id)?.value)).length;
      return { ...m, filled, reqMissing, pct: mf.length ? Math.round(100 * filled / mf.length) : 100 };
    }).sort((a, b) => sortKey(a.name).localeCompare(sortKey(b.name), undefined, { sensitivity: "base" })); };

  const pager = (n) => { const pages = Math.max(1, Math.ceil(n / S.per)); S.page = Math.min(S.page, pages - 1);
    return `<div class="pager"><span class="mut small">${n ? `${S.page * S.per + 1}–${Math.min(n, S.page * S.per + S.per)} of ${n}` : ""}</span><span class="sp"></span>
      <button class="btn sm" data-pg="${S.page - 1}" ${S.page === 0 ? "disabled" : ""}>‹ Prev</button>
      ${pageNums(S.page, pages).map(x => x === "…" ? `<span class="mut">…</span>` : `<button class="btn sm ${x === S.page ? "on" : ""}" data-pg="${x}" aria-label="Page ${x + 1}">${x + 1}</button>`).join("")}
      <button class="btn sm" data-pg="${S.page + 1}" ${S.page >= pages - 1 ? "disabled" : ""}>Next ›</button></div>`; };
  const slice = arr => arr.slice(S.page * S.per, S.page * S.per + S.per);

  const draw = () => {
    const mols = molList(), sugg = mergeSuggestions(c.molecules, dismissed), merged = [...c.molRow.values()].filter(r => r.merged_into).sort((a, b) => sortKey(a.key).localeCompare(sortKey(b.key)));
    const mf = mfs(), cls = mf[0];
    view.innerHTML = `<div class="fpage">
      <div class="pagehead"><div><h1>Molecules</h1><p class="mut">${mols.length} active molecules in the ${esc(c.edition.label)} list. Fill a molecule once — it shows on every brand that contains it.</p></div>
        <div class="row-gap"><div class="seg" role="group" aria-label="View"><button class="btn" data-v="all">All molecules</button><button class="btn warnbtn" data-v="missing">Missing required · ${mols.filter(m => m.reqMissing).length}</button><button class="btn" data-v="merge">Name variants · ${sugg.length}</button><button class="btn" data-v="merged">Merged · ${merged.length}</button><button class="btn warnbtn" data-v="spell">Spelling check · ${spCount(mols).todo}</button><button class="btn" data-v="corrected">Corrected · ${spCount(mols).fixed}</button></div>
        <button class="btn" id="mdl" title="All molecules with brands, divisions and spelling status">Download .xlsx</button></div></div>
      <section class="panel fcard" id="body"></section></div>`;
    $$("[data-v]").forEach(x => { x.classList.toggle("on", x.dataset.v === S.view); x.onclick = () => { S.view = x.dataset.v; S.page = 0; draw(); }; });
    const body = $("#body");
    const bindPager = redraw => $$("[data-pg]", body).forEach(x => x.onclick = () => { S.page = +x.dataset.pg; redraw(); });
    const run = async (fn, okMsg) => { try { await fn(); toast(okMsg); c = await catalog(); dismissed = await getDismissed(); sp = await loadSpelling(); draw(); } catch (e) { toast(e.message, "bad"); } };
    $("#mdl").onclick = () => downloadAll(mols);
    if (S.view === "spell") { drawSpelling(body, mols, run, bindPager); return; }
    if (S.view === "corrected") { drawCorrected(body, mols, run, bindPager); return; }

    if (S.view === "merge") {
      const drawM = () => {
        const rows = slice(sugg);
        body.innerHTML = `<div class="dethead fhead"><div><h2>Name variants</h2><span class="mut small">These look like the same molecule written differently. Merging keeps one name and moves the details across.${isAdmin ? "" : " Only an Admin can merge."}</span></div></div>
          <div class="fit-wrap">${rows.map(s => `<div class="sugg frow"><div class="sg-names"><span class="sg-drop"><s>${esc(s.drop.name)}</s><small>${s.drop.name !== s.drop.key ? `in the list: ${esc(s.drop.key)} · ` : ""}${s.drop.brands.size} brand${s.drop.brands.size > 1 ? "s" : ""}</small></span><span class="arrow" aria-hidden="true">→</span><span class="sg-keep">${esc(s.keep.name)}<small>${s.keep.name !== s.keep.key ? `in the list: ${esc(s.keep.key)} · ` : ""}${s.keep.brands.size} brand${s.keep.brands.size > 1 ? "s" : ""} · kept</small></span></div>
            <span class="mut small">${esc(s.why)}</span>${isAdmin ? `<div class="rowact"><button class="btn sm pri" data-merge="${esc(s.id)}">Merge</button><button class="btn sm" data-swap="${esc(s.id)}">Keep the other name</button><button class="btn sm ghost" data-not="${esc(s.id)}">Not the same</button></div>` : ""}</div>`).join("")
            || `<div class="empty"><h2>No name variants found</h2><p class="mut">Every molecule name looks unique.</p></div>`}</div>${pager(sugg.length)}`;
        const find = id => sugg.find(s => s.id === id);
        $$("[data-merge]", body).forEach(x => x.onclick = () => { const s = find(x.dataset.merge); run(() => mergeMolecule(s.drop.key, s.keep.key), `Merged into ${s.keep.name}`); });
        $$("[data-swap]", body).forEach(x => x.onclick = () => { const s = find(x.dataset.swap); run(() => mergeMolecule(s.keep.key, s.drop.key), `Merged into ${s.drop.name}`); });
        $$("[data-not]", body).forEach(x => x.onclick = () => { const s = find(x.dataset.not); run(() => dismissSuggestion(s.id), "Won't suggest this pair again"); });
        bindPager(drawM); fit(drawM);
      };
      drawM(); return;
    }
    if (S.view === "merged") {
      const drawD = () => {
        body.innerHTML = `<div class="dethead fhead"><div><h2>Merged name variants</h2><span class="mut small">Each spelling on the left now shows as the name on the right.</span></div></div>
          <div class="fit-wrap"><table class="ftable"><thead><tr><th>Name variant</th><th>Shown as</th><th></th></tr></thead><tbody>
          ${slice(merged).map(r => `<tr><td>${esc(r.key)}</td><td><a href="#/molecule?k=${encodeURIComponent(c.canon(r.key))}">${esc(c.molRow.get(c.canon(r.key))?.name || c.canon(r.key))}</a></td><td class="rowact">${isAdmin ? `<button class="btn sm" data-un="${esc(r.key)}">Undo merge</button>` : ""}</td></tr>`).join("") || `<tr><td colspan="3" class="mut">Nothing merged yet.</td></tr>`}
          </tbody></table></div>${pager(merged.length)}`;
        $$("[data-un]", body).forEach(x => x.onclick = () => run(() => unmergeMolecule(x.dataset.un), "Merge undone"));
        bindPager(drawD); fit(drawD);
      };
      drawD(); return;
    }
    const drawL = () => {
      const q = S.q.trim().toLowerCase();
      const list = mols.filter(m => (!q || m.name.toLowerCase().includes(q) || [...m.variants].some(v => v.toLowerCase().includes(q))) && (S.view !== "missing" || m.reqMissing));
      body.innerHTML = `<div class="dethead fhead"><div><h2>${S.view === "missing" ? "Missing required info" : "All molecules"}</h2><span class="mut small">A–Z. Click ✏️ to edit a molecule, or a number to see its brands and SKUs.</span></div>
          <input type="search" id="q" placeholder="Search a molecule" value="${esc(S.q)}" aria-label="Search molecules"></div>
        <div class="fit-wrap"><table class="ftable"><thead><tr><th>Molecule</th>${cls ? `<th>${esc(cls.label)}</th>` : ""}<th class="n">Brands</th><th class="n">SKUs</th><th class="n">Info</th><th class="n"><span class="sr">Edit</span></th></tr></thead><tbody>
          ${slice(list).map(m => `<tr><td><a href="#/molecule?k=${encodeURIComponent(m.key)}"><b>${esc(m.name)}</b></a>${m.variants.size ? `<small>also written as ${esc([...m.variants].join(", "))}</small>` : ""}</td>
            ${cls ? `<td>${showValue(cls, getValue(c.values, "molecule", m.key, cls.id)?.value)}</td>` : ""}<td class="n"><button class="numlink" data-bp="${esc(m.key)}|brands" aria-label="See the ${m.brands.size} brands with ${esc(m.name)}">${m.brands.size}</button></td><td class="n"><button class="numlink" data-bp="${esc(m.key)}|packs" aria-label="See the ${m.packs} SKUs with ${esc(m.name)}">${m.packs}</button></td><td class="n">${ring(m.pct, 34)}</td>
            <td class="n"><button class="pen" data-ed="${esc(m.key)}" aria-label="Edit ${esc(m.name)}" title="Fill in details">${PEN}</button></td></tr>`).join("") || `<tr><td colspan="6" class="mut">No molecules match.</td></tr>`}
        </tbody></table></div>${pager(list.length)}`;
      const qi = $("#q"); qi.oninput = () => { S.q = qi.value; clearTimeout(qi._t); qi._t = setTimeout(() => { S.page = 0; drawL(); const n = $("#q"); n.focus(); n.setSelectionRange(n.value.length, n.value.length); }, 200); };
      $$("[data-ed]", body).forEach(x => x.onclick = () => editMolecule(x.dataset.ed));
      $$("[data-bp]", body).forEach(x => x.onclick = () => { const [k, t] = x.dataset.bp.split("|"); brandsDialog(k, t); });
      bindPager(drawL); fit(drawL);
    };
    drawL();
  };


  // ---------- spelling check ----------
  const spCount = mols => { let todo = 0, fixed = 0; for (const m of mols) { const st = effectiveStatus(m, sp.get(m.key)); if (st === "suggested" || st === "notfound" || st === "unchecked") todo++; if (st === "accepted" || st === "edited") fixed++; } const inList = new Set(mols.map(m => m.key)); for (const r of sp.values()) if (!inList.has(r.key) && ["accepted", "edited"].includes(r.status) && String(r.source || "").includes(" · merged into ")) fixed++; return { todo, fixed }; };
  const chip = st => `<span class="chip ${SP_CHIP[st]}">${SP_LABEL[st]}</span>`;
  const whoName = id => { const p = people.get(id); return p ? (p.full_name || p.user_code) : ""; };
  const loadPeople = async () => { if (people.size) return; const { data } = await supabase.from("profiles").select("id, full_name, user_code"); (data || []).forEach(p => people.set(p.id, p)); };

  const drawSpelling = (body, mols, run, bindPager) => {
    const withSt = mols.map(m => ({ m, row: sp.get(m.key), st: effectiveStatus(m, sp.get(m.key)) }));
    const n = k => withSt.filter(x => k.includes(x.st)).length;
    const FILTERS = [["review", "To review", ["suggested"]], ["notfound", "Not found", ["notfound"]], ["unchecked", "Not checked", ["unchecked"]], ["ok", "Correct", ["correct", "kept", "accepted", "edited"]], ["all", "All", Object.keys(SP_LABEL)]];
    const unchecked = withSt.filter(x => x.st === "unchecked").map(x => x.m);
    const drawP = () => {
      const f = FILTERS.find(x => x[0] === S.sp) || FILTERS[0], list = withSt.filter(x => f[2].includes(x.st));
      body.innerHTML = `<div class="dethead fhead"><div><h2>Spelling check</h2><span class="mut small">Checked against the Indian Pharmacopoeia / INN spelling. US names (e.g. Acetaminophen) are suggested in their Indian form; molecules the US drug list doesn't know (e.g. Indian-only or cosmetic ingredients) show as Not found — not wrong. Accepting a spelling changes the name on every brand; the original stays linked.</span></div>
          ${isAdmin ? `<div class="row-gap"><button class="btn sm pri" id="spRun" ${checking ? "disabled" : ""}>${checking ? "Checking…" : `Run check${unchecked.length ? ` · ${unchecked.length}` : ""}`}</button><button class="btn sm" id="spFill">Fill-in file ↓</button><button class="btn sm" id="spUp">Upload filled file ↑</button><input type="file" id="spFi" accept=".xlsx,.xls" class="hide"></div>` : ""}</div>
        <div class="row-gap" style="margin:0 0 8px;justify-content:space-between"><div class="seg" role="group" aria-label="Spelling filter">${FILTERS.map(([k, l, sts]) => `<button class="btn sm ${S.sp === k ? "on" : ""}" data-spf="${k}">${l} · ${n(sts)}</button>`).join("")}</div>${isAdmin && S.sp === "review" && n(["suggested"]) ? `<button class="btn sm pri" id="spAll">Accept all · ${n(["suggested"])}</button>` : ""}</div>
        <div class="fit-wrap"><table class="ftable sptable"><thead><tr><th class="c-mol">Molecule</th><th class="c-sug">Suggested spelling</th><th class="c-src">Checked by</th><th class="n c-br">Brands</th><th class="c-st">Status</th>${isAdmin ? `<th class="c-act"><span class="sr">Actions</span></th>` : ""}</tr></thead><tbody>
          ${slice(list).map(({ m, row, st }) => `<tr><td><a href="#/molecule?k=${encodeURIComponent(m.key)}"><b>${esc(m.name)}</b></a>${m.name !== m.key ? `<small>in the list: ${esc(m.key)}</small>` : ""}</td>
            <td>${st === "suggested" ? `<b>${esc(row.suggestion)}</b>${riskOf(m.name, row.suggestion) ? `<small class="bad">⚠ ${esc(riskOf(m.name, row.suggestion))}</small>` : findExisting(c.molecules, row.suggestion, m.key) ? `<small>will merge with the existing ${esc(row.suggestion)}</small>` : ""}` : st === "accepted" || st === "edited" ? `<span class="mut">was ${esc(row.previous_name || "")}</span>` : ""}</td>
            <td class="mut small c-src" title="${st === "unchecked" ? "" : esc(row?.source || "")}">${st === "unchecked" ? "" : esc(row?.source || "")}</td><td class="n">${m.brands.size}</td><td>${chip(st)}</td>
            ${isAdmin ? `<td class="c-act"><div class="rowact sp-act">${st === "suggested" ? `<button class="btn sm pri" data-acc="${esc(m.key)}">Accept</button><button class="btn sm" data-keep="${esc(m.key)}">Keep as is</button>` : st === "notfound" || st === "unchecked" ? `<button class="btn sm" data-keep="${esc(m.key)}">Mark correct</button>` : st === "kept" || st === "accepted" || st === "edited" ? `<button class="btn sm ghost" data-undo="${esc(m.key)}">Undo</button>` : ""}<button class="btn sm ghost" data-spe="${esc(m.key)}">Edit</button></div></td>` : ""}</tr>`).join("")
          || `<tr><td colspan="6" class="mut">${S.sp === "unchecked" ? "Every molecule has been checked." : S.sp === "review" ? (unchecked.length ? "Nothing to review yet — click Run check." : "Nothing to review.") : "No molecules here."}</td></tr>`}
        </tbody></table></div>${pager(list.length)}`;
      $$("[data-spf]", body).forEach(x => x.onclick = () => { S.sp = x.dataset.spf; S.page = 0; drawP(); });
      const get = k => withSt.find(x => x.m.key === k);
      $$("[data-acc]", body).forEach(x => x.onclick = () => { const { m, row } = get(x.dataset.acc); run(async () => { const note = await acceptSuggestion(m, row, c.molecules); logEvent("molecule.spelling.accept", "molecule", m.key, { from: m.name, to: row.suggestion, merged: !!note }); }, findExisting(c.molecules, row.suggestion, m.key) ? `Merged into ${row.suggestion}` : `Now shown as ${row.suggestion}`); });
      $$("[data-keep]", body).forEach(x => x.onclick = () => { const { m, row } = get(x.dataset.keep); run(async () => { await keepAsIs(m, row); logEvent("molecule.spelling.keep", "molecule", m.key, { name: m.name }); }, `${m.name} kept as is`); });
      $$("[data-undo]", body).forEach(x => x.onclick = () => { const { m, row } = get(x.dataset.undo); run(async () => { await undoDecision(m, row); logEvent("molecule.spelling.undo", "molecule", m.key, { name: m.name }); }, "Undone"); });
      $$("[data-spe]", body).forEach(x => x.onclick = () => { const { m, row } = get(x.dataset.spe);
        dialog({ title: "Correct spelling", body: `In the list: <b>${esc(m.key)}</b>${row?.suggestion ? `<br>Suggested: <b>${esc(row.suggestion)}</b>` : ""}`, fields: [{ name: "n", label: "Show as", value: row?.status === "suggested" ? row.suggestion : m.name, help: "Use the Indian Pharmacopoeia / INN spelling. Shown on every brand; the original stays linked. If another molecule already has this name, the two are merged." }], ok: "Save",
          onOk: async v => { const note = await editSpelling(m, v.n, row, c.molecules); logEvent("molecule.spelling.edit", "molecule", m.key, { from: m.name, to: v.n.trim(), merged: !!note }); toast(note ? `Merged into ${v.n.trim()}` : `Now shown as ${v.n.trim()}`); c = await catalog(); sp = await loadSpelling(); draw(); } }); });
      if (isAdmin) {
        $("#spRun").onclick = async () => {
          if (!unchecked.length) { toast("Every molecule has been checked."); return; }
          checking = true; const btn = $("#spRun"); btn.disabled = true;
          const r = await runCheck(unchecked, (d, t) => { const b = $("#spRun"); if (b) b.textContent = `Checking ${d} of ${t}…`; }, () => !$("#spRun"));
          checking = false; sp = await loadSpelling(); logEvent("molecule.spelling.check", null, null, { checked: r.done, failed: r.failed });
          toast(r.failed ? `Checked ${r.done - r.failed}; ${r.failed} couldn't be reached — run again` : `Checked ${r.done} molecules`, r.failed ? "bad" : ""); draw();
        };
        $("#spFill").onclick = () => dialog({ title: "Spelling fill-in file", body: "One sheet, <b>Spelling</b>. Fill only <b>Correct spelling (IP / INN)</b>, Source and Confidence, then upload the same file back. The AI prompt is copied to your clipboard when you download — paste it into your AI tool with the file.",
          fields: [{ name: "w", label: "Molecules to include", type: "select", value: "nf", options: [{ value: "nf", label: `Not found · ${n(["notfound"])}` }, { value: "nfu", label: `Not found + not checked · ${n(["notfound", "unchecked"])}` }, { value: "all", label: `All molecules · ${withSt.length}` }] }], ok: "Download",
          onOk: async v => { const pick = withSt.filter(x => v.w === "all" || (v.w === "nfu" ? ["notfound", "unchecked"] : ["notfound"]).includes(x.st)).map(x => x.m);
            if (!pick.length) throw new Error("No molecules in that group.");
            try { await navigator.clipboard.writeText(SP_PROMPT); } catch {}
            await saveStyled(await styledWorkbook(spellingFillSheets(c, pick), { Spelling: 2 }), `Brand_Intel_spelling_fill_${c.edition.label.replace(/ /g, "")}.xlsx`); logEvent("molecule.spelling.fill", null, null, { rows: pick.length });
            toast(`Downloaded ${pick.length} molecules · AI prompt copied`); } });
        $("#spUp").onclick = () => $("#spFi").click();
        $("#spFi").onchange = async e => {
          const f = e.target.files[0]; e.target.value = ""; if (!f) return;
          let rows; try { rows = readSpellingFile(c, new Uint8Array(await f.arrayBuffer())); } catch (ex) { toast(ex.message, "bad"); return; }
          const k = t => rows.filter(r => r.kind === t), ch = k("change");
          const seenTo = new Set(), info = ch.map(r => { const lk = r.value.toLowerCase(), merge = !!findExisting(c.molecules, r.value, r.key) || seenTo.has(lk); seenTo.add(lk); return { r, risk: riskOf(r.name, r.value), merge }; });
          const safe = info.filter(x => !x.risk), risky = info.filter(x => x.risk);
          const line = x => `<span style="display:block;padding:2px 0">${esc(x.r.name)} → <b>${esc(x.r.value)}</b>${x.merge ? ` <span class="chip n">merge</span>` : ""}${x.risk ? ` <span class="chip c">⚠ ${esc(x.risk)}</span>` : ""}</span>`;
          dialog({ title: "Spelling file — preview", ok: "Apply",
            body: `<b>${k("same").length}</b> confirmed correct · <b>${ch.length}</b> different spellings · ${k("empty").length} left blank${k("problem").length ? ` · <b class="bad">${k("problem").length} not found in the app</b>` : ""}${risky.length ? `<br><b class="bad">${risky.length}</b> flagged ⚠ — these always go to To review, never applied automatically.` : ""}${ch.length ? `<span style="display:block;max-height:240px;overflow:auto;margin-top:8px;border:1px solid var(--line);border-radius:10px;padding:6px 10px">${[...risky, ...safe].map(line).join("")}</span>` : ""}`,
            fields: ch.length ? [{ name: "mode", label: "What to do with the different spellings", type: "select", value: "apply", options: [{ value: "apply", label: `Apply the ${safe.length} safe corrections now${risky.length ? ` (${risky.length} flagged go to To review)` : ""}` }, { value: "review", label: `Send all ${ch.length} to To review (accept one by one)` }] }] : [],
            onOk: async v => {
              const nn = await applySpellingFile(rows);
              let res = { renamed: 0, merged: 0 };
              if (v.mode === "apply" && safe.length) res = await bulkApply(safe.map(x => ({ m: c.molecules.get(x.r.key), to: x.r.value, source: fileSource(x.r) })).filter(x => x.m), c.molecules, (d, t) => { const b = $(".dlg button[type=submit]"); if (b) b.textContent = `Applying ${d} of ${t}…`; });
              logEvent("molecule.spelling.import", null, null, { rows: nn, changes: ch.length, applied: res.renamed + res.merged, merged: res.merged, mode: v.mode || "review" });
              toast(v.mode === "apply" ? `Applied ${res.renamed + res.merged} corrections (${res.merged} merged)${risky.length ? ` · ${risky.length} to review` : ""}` : `${nn} results saved · ${ch.length} to review`);
              c = await catalog(); sp = await loadSpelling(); S.sp = "review"; draw(); } });
        };
        const allBtn = $("#spAll");
        if (allBtn) allBtn.onclick = () => {
          const items = withSt.filter(x => x.st === "suggested").map(x => ({ ...x, risk: riskOf(x.m.name, x.row.suggestion) }));
          const safe = items.filter(x => !x.risk), risky = items.filter(x => x.risk);
          dialog({ title: `Accept ${safe.length} suggestions`, ok: `Accept ${safe.length}`,
            body: `Each name is changed on every brand; if the new name already exists the two molecules are merged. Every change is listed under Corrected and can be undone.${risky.length ? `<br><b class="bad">${risky.length}</b> flagged ⚠ stay in To review for you to decide.` : ""}<span style="display:block;max-height:240px;overflow:auto;margin-top:8px;border:1px solid var(--line);border-radius:10px;padding:6px 10px">${safe.map(x => `<span style="display:block;padding:2px 0">${esc(x.m.name)} → <b>${esc(x.row.suggestion)}</b></span>`).join("")}</span>`,
            onOk: async () => {
              if (!safe.length) throw new Error("Nothing safe to accept — check the flagged ones one by one.");
              const res = await bulkApply(safe.map(x => ({ m: x.m, to: x.row.suggestion, source: x.row.source })), c.molecules, (d, t) => { const b = $(".dlg button[type=submit]"); if (b) b.textContent = `Accepting ${d} of ${t}…`; });
              logEvent("molecule.spelling.accept_all", null, null, { accepted: res.renamed + res.merged, merged: res.merged, skipped: risky.length });
              toast(`Accepted ${res.renamed + res.merged} (${res.merged} merged)${risky.length ? ` · ${risky.length} left to review` : ""}`);
              c = await catalog(); sp = await loadSpelling(); draw(); } });
        };
      }
      bindPager(drawP); fit(drawP);
    };
    drawP();
  };

  // accepted / typed / kept spellings; a correction that was merged into another molecule is listed under its own original key
  const correctedRows = mols => {
    const inList = new Set(mols.map(m => m.key)), out = mols.map(m => ({ m, row: sp.get(m.key) })).filter(x => x.row && ["accepted", "edited", "kept"].includes(x.row.status) && !needsCheck(x.m, x.row));
    for (const row of sp.values()) if (!inList.has(row.key) && ["accepted", "edited"].includes(row.status) && String(row.source || "").includes(" · merged into ")) out.push({ m: { key: row.key, name: row.suggestion, brands: new Set() }, row });
    return out;
  };
  const drawCorrected = async (body, mols, run, bindPager) => {
    await loadPeople();
    const list = correctedRows(mols).sort((a, b) => String(b.row.decided_at).localeCompare(String(a.row.decided_at)));
    const drawK = () => {
      body.innerHTML = `<div class="dethead fhead"><div><h2>Spelling corrections</h2><span class="mut small">Every spelling that was accepted, typed or confirmed, with who did it and when. Undo puts the old name back.</span></div></div>
        <div class="fit-wrap"><table class="ftable sptable"><thead><tr><th class="c-mol">Original spelling</th><th class="c-sug">Shown as now</th><th class="c-st">How</th><th class="c-src">Source</th><th class="c-by">By</th><th class="c-when">When</th>${isAdmin ? `<th class="c-undo"><span class="sr">Undo</span></th>` : ""}</tr></thead><tbody>
        ${slice(list).map(({ m, row }) => `<tr><td>${esc(row.previous_name || m.key)}</td><td><a href="#/molecule?k=${encodeURIComponent(m.key)}"><b>${esc(m.name)}</b></a></td><td>${chip(row.status)}</td><td class="mut small c-src" title="${esc(row.source || "")}">${esc(row.source || "")}</td><td>${esc(whoName(row.updated_by))}</td><td class="nowrap">${row.decided_at ? fmtDateTime(row.decided_at) : ""}</td>${isAdmin ? `<td class="c-undo"><div class="rowact sp-act"><button class="btn sm ghost" data-undo="${esc(m.key)}">Undo</button></div></td>` : ""}</tr>`).join("")
          || `<tr><td colspan="7" class="mut">No spelling corrections yet.</td></tr>`}
        </tbody></table></div>${pager(list.length)}`;
      $$("[data-undo]", body).forEach(x => x.onclick = () => { const { m, row } = list.find(y => y.m.key === x.dataset.undo); run(async () => { await undoDecision(m, row); logEvent("molecule.spelling.undo", "molecule", m.key, { name: m.name }); }, "Undone"); });
      bindPager(drawK); fit(drawK);
    };
    drawK();
  };

  const downloadAll = async mols => {
    try {
      await loadPeople();
      const divs = new Map(); for (const b of c.brands) for (const mm of b.mols) { if (!divs.has(mm.key)) divs.set(mm.key, new Set()); b.divisions.forEach(d => divs.get(mm.key).add(d)); }
      const rowsM = mols.map(m => { const row = sp.get(m.key), st = effectiveStatus(m, row); return { "Molecule": m.name, "As written in the list": m.key, "Also written as": [...m.variants].join(", "),
        "Brand count": m.brands.size, "Brands": [...m.brands].sort().join(", "), "Divisions": [...(divs.get(m.key) || [])].sort().join(", "), "SKUs": m.packs,
        "Spelling": SP_LABEL[st], "Suggested spelling": st === "suggested" ? row.suggestion : "", "Spelling source": st === "unchecked" ? "" : row?.source || "", "Checked on": row && st !== "unchecked" ? fmtDateTime(row.checked_at) : "" }; });
      const rowsC = correctedRows(mols)
        .map(({ m, row }) => ({ "Original spelling": row.previous_name || m.key, "Shown as now": m.name, "How": SP_LABEL[row.status], "Source": row.source || "", "By": whoName(row.updated_by), "When": row.decided_at ? fmtDateTime(row.decided_at) : "" }));
      await saveStyled(await styledWorkbook([["Molecules", rowsM], ["Spelling corrections", rowsC]], { Molecules: 1 }), `Brand_Intel_molecules_${c.edition.label.replace(/ /g, "")}.xlsx`);
      logEvent("molecule.download", null, null, { rows: rowsM.length }); toast("Downloaded");
    } catch (e) { toast("Download failed: " + e.message, "bad"); }
  };

  // as many rows as fit, so the page itself never scrolls
  let redrawFn = null;
  const fit = redraw => {
    redrawFn = redraw;
    const wrap = $(".fit-wrap"); if (!wrap) return;
    const rowEl = wrap.querySelector("tbody tr, .frow"); if (!rowEl) return;
    const head = wrap.querySelector("thead")?.offsetHeight || 0, row = rowEl.offsetHeight || 52;
    const per = Math.max(3, Math.floor((wrap.clientHeight - head - 2) / row));
    if (per !== S.per) { const first = S.page * S.per; S.per = per; S.page = Math.floor(first / per); redraw(); }
  };
  let rt; const onResize = () => { if (!$(".fpage")) { removeEventListener("resize", onResize); return; } clearTimeout(rt); rt = setTimeout(() => redrawFn && fit(redrawFn), 150); };
  addEventListener("resize", onResize);

  // click the Brands / Packs number: the brands and packs open right here
  const brandsDialog = (key, tab) => {
    const m = c.molecules.get(key), brands = c.brands.filter(b => b.mols.some(x => x.key === key));
    const packs = brands.flatMap(b => b.packs.filter(p => p.items.some(it => it.mol === key)).map(p => ({ b, p, it: p.items.find(it => it.mol === key) })));
    const money = v => v == null ? "—" : "₹" + Number(v).toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    const root = document.createElement("div"); root.className = "ov";
    const drawB = () => {
      root.innerHTML = `<div class="panel dlg wide bpdlg" role="dialog" aria-label="${esc(m.name)}: brands and SKUs"><div class="dethead"><div><span class="lvl molecule">Molecule</span><h2 style="margin-top:6px">${esc(m.name)}</h2></div><button class="btn ghost" data-x aria-label="Close">✕</button></div>
        <div class="seg" role="tablist"><button class="btn ${tab === "brands" ? "on" : ""}" data-t="brands">Brands · ${brands.length}</button><button class="btn ${tab === "packs" ? "on" : ""}" data-t="packs">SKUs · ${packs.length}</button></div>
        <div class="bpbody">${tab === "brands"
          ? `<table class="ftable"><thead><tr><th>Brand</th><th>Division</th><th>Combined with</th><th class="n">SKUs</th></tr></thead><tbody>${brands.map(b => `<tr><td><a href="#/brand?b=${encodeURIComponent(b.name)}"><b>${esc(b.name)}</b></a><small>${esc(b.forms.join(", "))}</small></td><td>${esc(b.divisions.join(" · "))}</td><td title="${esc(b.mols.filter(x => x.key !== key).map(x => x.name).join(", "))}">${esc(b.mols.filter(x => x.key !== key).map(x => x.name).join(", ") || "— single molecule")}</td><td class="n">${b.packs.length}</td></tr>`).join("")}</tbody></table>`
          : `<table class="ftable"><thead><tr><th>Brand · SKU</th><th>Strength of ${esc(m.name)}</th><th>Product ID</th><th>SAP</th><th class="n">MRP</th></tr></thead><tbody>${packs.map(({ b, p, it }) => `<tr><td><a href="#/brand?b=${encodeURIComponent(b.name)}&t=packs"><b>${esc(b.name)}</b></a><small>${esc([p.strength, p.pack].filter(Boolean).join(" · ") || p.pack_name)}</small></td><td>${esc(it.strength || "—")}</td><td class="mono">${esc(p.product_id)}</td><td class="mono">${esc(p.sap)}</td><td class="n">${money(p.mrp)}</td></tr>`).join("")}</tbody></table>`}</div></div>`;
      $("[data-x]", root).onclick = close; $$("[data-t]", root).forEach(b => b.onclick = () => { tab = b.dataset.t; drawB(); });
      $$("a", root).forEach(a => a.addEventListener("click", close)); $("[data-x]", root).focus();
    };
    const close = () => root.remove();
    root.addEventListener("keydown", e => { if (e.key === "Escape") close(); }); root.addEventListener("mousedown", e => { if (e.target === root) close(); });
    document.body.appendChild(root); drawB();
  };

  // pencil: edit a molecule (name + details) without leaving the list
  const editMolecule = key => {
    const m = c.molecules.get(key), mf = mfs(), vals = mf.map(f => getValue(c.values, "molecule", key, f.id));
    const root = document.createElement("div"); root.className = "ov";
    root.innerHTML = `<form class="panel dlg wide" role="dialog" aria-label="Edit ${esc(m.name)}"><div class="dethead"><div><span class="lvl molecule">Molecule</span><h2 style="margin-top:6px">${esc(m.name)}</h2><span class="mut small">In ${m.brands.size} brand${m.brands.size > 1 ? "s" : ""}${m.variants.size ? " · also written as " + esc([...m.variants].join(", ")) : ""}</span></div><button type="button" class="btn ghost" data-x aria-label="Close">✕</button></div>
      <div class="mgrid"><label class="fld wide"><span>Molecule name ${isAdmin ? "" : `<em class="req" style="color:var(--mut)">only an Admin can rename</em>`}</span><input id="mname" value="${esc(m.name)}" ${isAdmin ? "" : "disabled"} maxlength="120"><small class="mut">The name shown on every brand.${m.name !== key ? ` Original spelling in the file: ${esc(key)}.` : ""} To combine two spellings of the same molecule, use Name variants.</small></label>${mf.map((f, i) => `<label class="fld ${f.type === "longtext" || f.type === "multi" ? "wide" : ""}"><span>${esc(f.label)}${f.required ? ` <em class="req">required</em>` : ""}</span>${fieldInput(f, vals[i]?.value, `f_${i}`)}${f.help ? `<small class="mut">${esc(f.help)}</small>` : ""}</label>`).join("") || `<p class="mut">No molecule fields yet. An Admin can add them in Admin › Brand fields.</p>`}</div>
      <p class="note">Changes show on all ${m.brands.size} brand${m.brands.size > 1 ? "s" : ""} containing ${esc(m.name)}.</p><div class="err" role="alert"></div>
      <div class="actions"><a class="btn ghost" href="#/molecule?k=${encodeURIComponent(key)}">Open full page</a><span class="sp"></span><button type="button" class="btn" data-x>Cancel</button><button class="btn pri">Save</button></div></form>`;
    document.body.appendChild(root);
    const close = () => root.remove(), form = $("form", root);
    $$("[data-x]", root).forEach(b => b.onclick = close); root.addEventListener("keydown", e => { if (e.key === "Escape") close(); });
    root.addEventListener("mousedown", e => { if (e.target === root) close(); }); $("a", root).addEventListener("click", close);
    form.querySelector("input,select,textarea")?.focus();
    form.onsubmit = async e => {
      e.preventDefault(); const changes = [];
      mf.forEach((f, i) => { const nv = readInput(form, f, `f_${i}`); if (JSON.stringify(nv ?? null) !== JSON.stringify(vals[i]?.value ?? null)) changes.push({ level: "molecule", entity: key, field_id: f.id, value: nv }); });
      const newName = isAdmin ? $("#mname", form).value.trim() : m.name, renamed = isAdmin && newName && newName !== m.name;
      if (!changes.length && !renamed) { close(); return; }
      const btn = $("button.pri", form); btn.disabled = true; btn.textContent = "Saving…";
      try { if (changes.length) await saveValues(changes); if (renamed) await renameMolecule(key, newName === key ? "" : newName); c = await catalog(); close(); toast(`Saved ${newName || m.name}`); draw(); }
      catch (ex) { $(".err", form).textContent = ex.message; btn.disabled = false; btn.textContent = "Save"; }
    };
  };
  draw();
}

export async function renderMolecule(view, me, params) {
  const key = params.get("k") || "", isAdmin = me.role === "admin";
  view.innerHTML = `<div class="panel empty"><p class="mut">Loading…</p></div>`;
  let c; try { c = await catalog(); } catch (e) { view.innerHTML = `<div class="panel empty"><p class="bad">${esc(e.message)}</p></div>`; return; }
  const k = c.canon ? c.canon(key) : key; let m = c.molecules.get(k);
  if (!m) { view.innerHTML = `<div class="panel empty"><h2>${esc(key)} isn't in the latest list</h2><a class="btn pri" href="#/molecules">All molecules</a></div>`; return; }
  let editing = false;
  const draw = async () => {
    const mf = activeFields(c.fields, "molecule"), vals = mf.map(f => getValue(c.values, "molecule", k, f.id));
    const filled = vals.filter(v => isFilled(v?.value)).length, brands = c.brands.filter(b => m.brands.has(b.name));
    view.innerHTML = `<p class="crumb"><a href="#/molecules">Molecules</a> › ${esc(m.name)}</p>
      <section class="bhero"><div class="bh-main"><div class="chips"><span>Molecule</span><span class="y">${m.brands.size} brand${m.brands.size > 1 ? "s" : ""}</span></div>
        <h1>${esc(m.name)}</h1><p>${m.variants.size ? "Also written as " + esc([...m.variants].join(", ")) : "One spelling across all brands"}</p></div>
        <div class="bh-side">${ring(mf.length ? Math.round(100 * filled / mf.length) : 100, 92, `${filled}/${mf.length}`)}<span>Details filled</span></div></section>
      <div class="grid2 even">
        <section class="panel pad"><div class="dethead"><h2>Details</h2><div class="row-gap">${isAdmin ? `<button class="btn sm ghost" id="ren">Rename</button>` : ""}${editing ? "" : `<button class="btn sm" id="ed">Edit</button>`}</div></div>
          ${editing ? `<form id="mf">${mf.map((f, i) => `<label class="fld"><span>${esc(f.label)}${f.required ? ` <em class="req">required</em>` : ""}</span>${fieldInput(f, vals[i]?.value, `f_${i}`)}${f.help ? `<small class="mut">${esc(f.help)}</small>` : ""}</label>`).join("")}
            <p class="note">Changes show on all ${m.brands.size} brand${m.brands.size > 1 ? "s" : ""} containing ${esc(m.name)}.</p><div class="err" role="alert"></div>
            <div class="actions"><span class="sp"></span><button type="button" class="btn" id="cx">Cancel</button><button class="btn pri">Save</button></div></form>`
          : mf.map((f, i) => `<div class="kv ${f.required && !isFilled(vals[i]?.value) ? "need" : ""}"><small>${esc(f.label)}${f.required ? " *" : ""}</small><div>${showValue(f, vals[i]?.value)}</div></div>`).join("") || `<p class="mut">No molecule fields yet.</p>`}
        </section>
        <section class="panel pad"><h2>Brands with ${esc(m.name)}</h2>
          ${brands.map(b => `<a class="packrow link" href="#/brand?b=${encodeURIComponent(b.name)}"><div><b>${esc(b.name)}</b><small>${esc([b.divisions.join(" · "), b.mols.find(x => x.key === k)?.strengths.join(" · ")].filter(Boolean).join(" · "))}</small></div><span class="mut small with" title="${esc(b.mols.filter(x => x.key !== k).map(x => x.name).join(", "))}">${(() => { const o = b.mols.filter(x => x.key !== k); return o.length ? "with " + esc(o.slice(0, 3).map(x => x.name).join(", ")) + (o.length > 3 ? ` +${o.length - 3} more` : "") : "single molecule"; })()}</span></a>`).join("")}
        </section>
      </div>
      <section class="panel pad" style="margin-top:18px"><h2>Changes</h2><ol class="tl" id="mh"><li class="mut">Loading…</li></ol></section>`;
    $("#ed") && ($("#ed").onclick = () => { editing = true; draw(); });
    $("#cx") && ($("#cx").onclick = () => { editing = false; draw(); });
    $("#ren") && ($("#ren").onclick = () => dialog({ title: "Rename molecule", body: "The name shown on every brand. The original spellings stay linked.", fields: [{ name: "n", label: "Show as", value: m.name }], ok: "Rename",
      onOk: async v => { await renameMolecule(k, v.n === k ? "" : v.n); c = await catalog(); m = c.molecules.get(k) || m; toast("Renamed"); draw(); } }));
    $("#mf") && ($("#mf").onsubmit = async e => {
      e.preventDefault(); const form = e.target, changes = [];
      mf.forEach((f, i) => { const nv = readInput(form, f, `f_${i}`); if (JSON.stringify(nv ?? null) !== JSON.stringify(vals[i]?.value ?? null)) changes.push({ level: "molecule", entity: k, field_id: f.id, value: nv }); });
      try { if (changes.length) { await saveValues(changes); c = await catalog(); toast("Saved"); } editing = false; draw(); } catch (ex) { $(".err", form).textContent = ex.message; }
    });
    try {
      const h = await fieldHistory([{ level: "molecule", entity: k }]);
      const el = $("#mh"); if (!el) return;
      el.innerHTML = h.map(r => { const f = c.fields.find(x => x.id === r.field_id) || { type: "text" }; return `<li class="edit"><div class="tl-h"><b>${esc(fmtDateTime(r.changed_at))}</b><span class="chip n">${esc(r.user_code)}</span></div><div><b>${esc(r.field_label)}</b>: ${esc(plainValue(f, r.old_value))} → <b>${esc(plainValue(f, r.new_value))}</b></div></li>`; }).join("") || `<li class="mut">No changes yet.</li>`;
    } catch (ex) { const el = $("#mh"); if (el) el.innerHTML = `<li class="bad">${esc(ex.message)}</li>`; }
  };
  draw();
}

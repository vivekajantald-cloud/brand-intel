// Molecule library (list, merge suggestions, merged variants) and the page for one molecule
import { $, $$, esc, toast, dialog } from "../ui.js";
import { catalog, activeFields, getValue, saveValues, isFilled, mergeSuggestions, mergeMolecule, unmergeMolecule, renameMolecule, getDismissed, dismissSuggestion, fieldHistory } from "../brands.js";
import { fieldInput, readInput, showValue, plainValue, ring } from "../fieldui.js";
import { fmtDateTime } from "../ui.js";

const S = { q: "", view: "all", page: 0, per: 10 };
const pageNums = (cur, n) => { if (n <= 7) return [...Array(n).keys()]; const s = new Set([0, n - 1, cur - 1, cur, cur + 1].filter(x => x >= 0 && x < n)); const a = [...s].sort((x, y) => x - y), out = []; a.forEach((x, k) => { if (k && x - a[k - 1] > 1) out.push("…"); out.push(x); }); return out; };
const sortKey = n => n.replace(/^[^A-Za-z]+/, "") || n;
const PEN = `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 20h4L19 9l-4-4L4 16v4z"/><path d="M13.5 6.5l4 4"/></svg>`;

export async function renderMolecules(view, me) {
  const isAdmin = me.role === "admin";
  view.innerHTML = `<div class="panel empty"><p class="mut">Loading molecules…</p></div>`;
  let c, dismissed;
  try { [c, dismissed] = await Promise.all([catalog(), getDismissed()]); } catch (e) { view.innerHTML = `<div class="panel empty"><p class="bad">${esc(e.message)}</p></div>`; return; }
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
        <div class="seg" role="group" aria-label="View"><button class="btn" data-v="all">All molecules</button><button class="btn warnbtn" data-v="missing">Missing required · ${mols.filter(m => m.reqMissing).length}</button><button class="btn" data-v="merge">Name variants · ${sugg.length}</button><button class="btn" data-v="merged">Merged · ${merged.length}</button></div></div>
      <section class="panel fcard" id="body"></section></div>`;
    $$("[data-v]").forEach(x => { x.classList.toggle("on", x.dataset.v === S.view); x.onclick = () => { S.view = x.dataset.v; S.page = 0; draw(); }; });
    const body = $("#body");
    const bindPager = redraw => $$("[data-pg]", body).forEach(x => x.onclick = () => { S.page = +x.dataset.pg; redraw(); });
    const run = async (fn, okMsg) => { try { await fn(); toast(okMsg); c = await catalog(); dismissed = await getDismissed(); draw(); } catch (e) { toast(e.message, "bad"); } };

    if (S.view === "merge") {
      const drawM = () => {
        const rows = slice(sugg);
        body.innerHTML = `<div class="dethead fhead"><div><h2>Name variants</h2><span class="mut small">These look like the same molecule written differently. Merging keeps one name and moves the details across.${isAdmin ? "" : " Only an Admin can merge."}</span></div></div>
          <div class="fit-wrap">${rows.map(s => `<div class="sugg frow"><div class="sg-names"><span class="drop"><s>${esc(s.drop.key)}</s><small>${s.drop.brands.size} brand${s.drop.brands.size > 1 ? "s" : ""}</small></span><span class="arrow" aria-hidden="true">→</span><span class="keep">${esc(s.keep.key)}<small>${s.keep.brands.size} brand${s.keep.brands.size > 1 ? "s" : ""} · kept</small></span></div>
            <span class="mut small">${esc(s.why)}</span>${isAdmin ? `<div class="rowact"><button class="btn sm pri" data-merge="${esc(s.id)}">Merge</button><button class="btn sm" data-swap="${esc(s.id)}">Keep the other name</button><button class="btn sm ghost" data-not="${esc(s.id)}">Not the same</button></div>` : ""}</div>`).join("")
            || `<div class="empty"><h2>No name variants found</h2><p class="mut">Every molecule name looks unique.</p></div>`}</div>${pager(sugg.length)}`;
        const find = id => sugg.find(s => s.id === id);
        $$("[data-merge]", body).forEach(x => x.onclick = () => { const s = find(x.dataset.merge); run(() => mergeMolecule(s.drop.key, s.keep.key), `Merged into ${s.keep.key}`); });
        $$("[data-swap]", body).forEach(x => x.onclick = () => { const s = find(x.dataset.swap); run(() => mergeMolecule(s.keep.key, s.drop.key), `Merged into ${s.drop.key}`); });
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

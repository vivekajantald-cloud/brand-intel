// Brands: divisions as tiles (with brand counts) → brands of a division (paged) → pencil to edit brand info
import { $, $$, esc, toast } from "../ui.js";
import { catalog, completeness, activeFields, getValue, saveValues, isFilled } from "../brands.js";
import { ring, fieldInput, readInput, showValue } from "../fieldui.js";

// the same page groups brands either by division (Brands) or by formulation (Formulations)
const STATES = { division: { q: "", div: "", form: "", show: "all", sort: "name", page: 0, per: 10 }, form: { q: "", div: "", form: "", show: "all", sort: "name", page: 0, per: 10 } };
const CARD = `<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="5" width="18" height="14" rx="3"/><circle cx="8.5" cy="11" r="2"/><path d="M5.5 16c.6-1.6 1.7-2.4 3-2.4s2.4.8 3 2.4M14 9.5h4M14 13h4"/></svg>`;
const INFO = `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 3h7l5 5v12a1 1 0 01-1 1H7a1 1 0 01-1-1V4a1 1 0 011-1z"/><path d="M14 3v5h5M9 12h6M9 15.5h6M9 9h2"/></svg>`;
const money = v => v == null || v === "" ? "—" : "₹" + Number(v).toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const PEN = `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 20h4L19 9l-4-4L4 16v4z"/><path d="M13.5 6.5l4 4"/></svg>`;
const pageNums = (cur, n) => { if (n <= 7) return [...Array(n).keys()]; const s = new Set([0, n - 1, cur - 1, cur, cur + 1].filter(x => x >= 0 && x < n)); const a = [...s].sort((x, y) => x - y), out = []; a.forEach((x, k) => { if (k && x - a[k - 1] > 1) out.push("…"); out.push(x); }); return out; };
const packLabel = p => [p.strength, p.pack].filter(Boolean).join(" · ") || p.pack_name;

export const renderFormulationsView = (view, me, params) => renderBrands(view, me, params, "form");

export async function renderBrands(view, me, params, mode = "division") {
  const S = STATES[mode], byForm = mode === "form", base = byForm ? "#/forms" : "#/brands", P = byForm ? "form" : "div";
  const groupsOf = b => byForm ? b.forms : b.divisions, skuIn = (p, g) => byForm ? p.form === g : p.division === g;
  view.innerHTML = `<div class="panel empty"><p class="mut">Loading brands…</p></div>`;
  let c; try { c = await catalog(); } catch (e) { view.innerHTML = `<div class="panel empty"><h2>Couldn't load brands</h2><p class="bad">${esc(e.message)}</p></div>`; return; }
  if (c.empty) { view.innerHTML = `<div class="panel empty"><h2>No finalised list yet</h2><p class="mut">Brand pages are built from the latest finalised list. Finalise a list first.</p><a class="btn pri" href="#/lists">Go to Lists</a></div>`; return; }
  if (params.get("q")) S.q = params.get("q");
  if (params.has(P)) S.div = params.get(P);

  let rows = [];
  const build = () => { rows = c.brands.map(b => ({ b, comp: completeness(c, b) })); };
  build();
  const divs = [...new Set(c.brands.flatMap(b => groupsOf(b)))].sort(), forms = [...new Set(c.brands.flatMap(b => byForm ? b.divisions : b.forms))].sort();
  const G = byForm ? { one: "formulation", many: "Formulations", other: "divisions", otherAll: "All divisions" } : { one: "division", many: "Divisions", other: "formulations", otherAll: "All formulations" };
  const pass = r => (!S.form || (byForm ? r.b.divisions : r.b.forms).includes(S.form)) && (S.show !== "missing" || r.comp.missingReq.length) && (S.show !== "issues" || r.b.openIssues);
  const matchQ = r => { const q = S.q.trim().toLowerCase(); return !q || r.b.name.toLowerCase().includes(q) || r.b.mols.some(m => m.name.toLowerCase().includes(q)) || r.b.packs.some(p => String(p.sap).includes(q) || p.product_id.toLowerCase().includes(q)); };

  const draw = () => {
    const missingN = rows.filter(r => r.comp.missingReq.length).length, issuesN = rows.filter(r => r.b.openIssues).length, issuesSum = rows.reduce((a, r) => a + (r.b.openIssues || 0), 0);
    view.innerHTML = `<div class="fpage">
      <div class="bhead">
        <div class="bt"><h1>${byForm ? "Formulations" : "Brands"}</h1><p class="mut">${c.brands.length} brands · ${rows.reduce((a, r) => a + r.b.packs.length, 0)} SKUs · ${divs.length} ${G.many.toLowerCase()} · ${esc(c.edition.label)} list</p></div>
        <div class="bfilters">
          <input type="search" id="q" placeholder="Search brand, molecule, SAP or FL-ID" value="${esc(S.q)}" aria-label="Search brands">
          <select id="form" aria-label="${byForm ? "Division" : "Formulation"}"><option value="">${G.otherAll}</option>${forms.map(d => `<option ${d === S.form ? "selected" : ""}>${esc(d)}</option>`).join("")}</select>
          <select id="sort" aria-label="Sort"><option value="name">A–Z</option><option value="least">Least filled first</option><option value="SKUs">Most SKUs</option></select>
          <div class="seg" role="group" aria-label="Show"><button class="btn sm" data-show="all">All</button><button class="btn sm warnbtn" data-show="missing">Missing info · ${missingN}</button><button class="btn sm" data-show="issues" title="Open issues across all SKUs, and how many brands they are in">Open issues · ${issuesSum}${issuesSum ? ` in ${issuesN} brand${issuesN === 1 ? "" : "s"}` : ""}</button></div>
        </div>
      </div>
      <section class="panel fcard" id="body"></section></div>`;
    $("#sort").value = S.sort;
    $$("[data-show]").forEach(x => { x.classList.toggle("on", x.dataset.show === S.show); x.onclick = () => { S.show = S.show === x.dataset.show ? "all" : x.dataset.show; S.page = 0; draw(); }; });
    $("#form").onchange = e => { S.form = e.target.value; S.page = 0; body(); };
    $("#sort").onchange = e => { S.sort = e.target.value; S.page = 0; body(); };
    const qi = $("#q"); qi.oninput = () => { S.q = qi.value; clearTimeout(qi._t); qi._t = setTimeout(() => { S.page = 0; body(); }, 200); };
    body();
  };

  const body = () => (S.q.trim() || S.div) ? brandList() : divisionTiles();

  // ---- divisions as tiles
  const divisionTiles = () => {
    const el = $("#body");
    const stats = divs.map(d => { const rs = rows.filter(r => groupsOf(r.b).includes(d) && pass(r)); const all = rows.filter(r => groupsOf(r.b).includes(d));
      const tot = all.reduce((a, r) => a + r.comp.total, 0), fil = all.reduce((a, r) => a + r.comp.filled, 0);
      return { d, n: rs.length, packs: rs.reduce((a, r) => a + r.b.packs.filter(p => skuIn(p, d)).length, 0), pct: tot ? Math.round(100 * fil / tot) : 0, issues: all.reduce((a, r) => a + (r.b.openIssues || 0), 0), missing: all.filter(r => r.comp.missingReq.length).length };
    }).filter(x => x.n);
    const cols = stats.length > 20 ? 6 : stats.length > 12 ? 5 : 4;
    el.innerHTML = `<div class="dethead fhead"><div><h2>${G.many}</h2><span class="mut small">${S.show === "missing" ? `Brands still missing required info, by ${G.one}.` : S.show === "issues" ? `Brands with open issues, by ${G.one}.` : `Click a ${G.one} to see its brands.`}</span></div></div>
      <div class="dtiles ${Math.ceil(stats.length / cols) >= 5 ? "compact" : ""}" style="--cols:${cols};--rows:${Math.ceil(stats.length / cols) || 1}">${stats.map(s => `<button class="dtile" data-div="${esc(s.d)}">
          <span class="dt-name">${esc(s.d)}</span>
          <span class="dt-n"><b>${s.n}</b> brand${s.n === 1 ? "" : "s"} <em>· ${s.packs} SKU${s.packs === 1 ? "" : "s"}</em></span>
          <span class="dt-foot"><span class="bar"><i style="width:${s.pct}%"></i></span><small>${s.pct}% info</small>${s.issues ? `<span class="chip c">${s.issues} issue${s.issues > 1 ? "s" : ""}</span>` : ""}</span>
        </button>`).join("") || `<div class="empty" style="grid-column:1/-1"><h2>Nothing here</h2><p class="mut">No brand matches these filters.</p></div>`}</div>`;
    $$("[data-div]", el).forEach(x => x.onclick = () => { S.div = x.dataset.div; S.page = 0; history.replaceState(null, "", `${base}?${P}=${encodeURIComponent(S.div)}`); body(); });
  };

  // ---- brands of a division (or search results), paged
  const brandList = () => {
    const el = $("#body");
    let list = rows.filter(r => (!S.div || groupsOf(r.b).includes(S.div)) && pass(r) && matchQ(r));
    if (S.sort === "least") list.sort((a, b) => a.comp.pct - b.comp.pct || a.b.name.localeCompare(b.b.name));
    else if (S.sort === "packs") list.sort((a, b) => b.b.packs.length - a.b.packs.length || a.b.name.localeCompare(b.b.name));
    else list.sort((a, b) => a.b.name.localeCompare(b.b.name));
    const pages = Math.max(1, Math.ceil(list.length / S.per)); S.page = Math.min(S.page, pages - 1);
    const slice = list.slice(S.page * S.per, S.page * S.per + S.per);
    el.innerHTML = `<div class="dethead fhead"><div><h2>${S.div ? esc(S.div) : "Search results"} <span class="mut" style="font-weight:600">· ${list.length} brand${list.length === 1 ? "" : "s"}</span></h2><span class="mut small">${S.div && S.q.trim() ? `Matching “${esc(S.q.trim())}”. ` : ""}Brand card · complete information · ✏️ edit — or click a brand name for its page.</span></div>
        <div class="row-gap">${S.div ? `<select id="divsel" aria-label="${byForm ? "Formulation" : "Division"}">${divs.map(d => `<option ${d === S.div ? "selected" : ""}>${esc(d)}</option>`).join("")}</select>` : ""}<button class="btn sm" id="back">‹ All ${G.many.toLowerCase()}</button></div></div>
      <div class="fit-wrap"><table class="ftable btable"><thead><tr><th>Brand</th>${S.div && !byForm ? "" : "<th>Division</th>"}${S.div && byForm ? "" : "<th>Formulation</th>"}<th class="n">SKUs</th><th>Status</th><th class="n">Info</th><th class="n actcol"><span class="sr">Actions</span></th></tr></thead><tbody>
        ${slice.map(({ b, comp }) => `<tr><td><a href="#/brand?b=${encodeURIComponent(b.name)}"><b>${esc(b.name)}</b></a><small title="${esc(b.mols.map(m => m.name).join(" + "))}">${esc(b.mols.map(m => m.name).join(" + ") || "No actives listed")}</small></td>
          ${S.div && !byForm ? "" : `<td>${esc(b.divisions.join(" · "))}</td>`}${S.div && byForm ? "" : `<td>${esc(b.forms.join(", "))}</td>`}<td class="n">${b.packs.length}</td>
          <td>${b.openIssues ? `<span class="chip c">${b.openIssues} issue${b.openIssues > 1 ? "s" : ""}</span> ` : ""}${comp.missingReq.length ? `<span class="chip y">${comp.missingReq.length} required missing</span>` : `<span class="chip g">Complete</span>`}</td>
          <td class="n">${ring(comp.pct, 34)}</td><td class="n actcol"><div class="acts"><button class="pen act" data-card="${esc(b.name)}" aria-label="Brand card for ${esc(b.name)}" title="Brand card">${CARD}</button><button class="pen act" data-full="${esc(b.name)}" aria-label="Complete information for ${esc(b.name)}" title="Complete information">${INFO}</button><button class="pen" data-ed="${esc(b.name)}" aria-label="Edit ${esc(b.name)}" title="Fill in brand info">${PEN}</button></div></td></tr>`).join("")
          || `<tr><td colspan="7" class="mut">No brands match.</td></tr>`}
      </tbody></table></div>
      <div class="pager"><span class="mut small">${list.length ? `${S.page * S.per + 1}–${Math.min(list.length, S.page * S.per + S.per)} of ${list.length}` : ""}</span><span class="sp"></span>
        <button class="btn sm" data-pg="${S.page - 1}" ${S.page === 0 ? "disabled" : ""}>‹ Prev</button>
        ${pageNums(S.page, pages).map(x => x === "…" ? `<span class="mut">…</span>` : `<button class="btn sm ${x === S.page ? "on" : ""}" data-pg="${x}" aria-label="Page ${x + 1}">${x + 1}</button>`).join("")}
        <button class="btn sm" data-pg="${S.page + 1}" ${S.page >= pages - 1 ? "disabled" : ""}>Next ›</button></div>`;
    $("#back").onclick = () => { S.div = ""; S.q = ""; S.page = 0; history.replaceState(null, "", base); draw(); };
    $("#divsel") && ($("#divsel").onchange = e => { S.div = e.target.value; S.page = 0; history.replaceState(null, "", `${base}?${P}=${encodeURIComponent(S.div)}`); brandList(); });
    $$("[data-pg]", el).forEach(x => x.onclick = () => { S.page = +x.dataset.pg; brandList(); });
    $$("[data-ed]", el).forEach(x => x.onclick = () => editBrand(x.dataset.ed));
    $$("[data-card]", el).forEach(x => x.onclick = () => brandCard(x.dataset.card));
    $$("[data-full]", el).forEach(x => x.onclick = () => fullInfo(x.dataset.full));
    fit();
  };

  const fit = () => {
    const wrap = $(".fit-wrap"); if (!wrap) return;
    const row = wrap.querySelector("tbody tr"); if (!row) return;
    const head = wrap.querySelector("thead")?.offsetHeight || 40;
    const per = Math.max(3, Math.floor((wrap.clientHeight - head - 2) / (row.offsetHeight || 52)));
    if (per !== S.per) { const first = S.page * S.per; S.per = per; S.page = Math.floor(first / per); brandList(); }
  };
  let rt; const onResize = () => { if (!$(".bhead")) { removeEventListener("resize", onResize); return; } clearTimeout(rt); rt = setTimeout(() => $(".fit-wrap") && fit(), 150); };
  addEventListener("resize", onResize);

  // ---- small pop-up helper
  const popup = (html, cls = "") => {
    const root = document.createElement("div"); root.className = "ov";
    root.innerHTML = `<div class="panel dlg wide ${cls}" role="dialog">${html}</div>`;
    const close = () => root.remove();
    root.addEventListener("keydown", e => { if (e.key === "Escape") close(); });
    root.addEventListener("mousedown", e => { if (e.target === root) close(); });
    document.body.appendChild(root);
    $$("[data-x]", root).forEach(x => x.onclick = close); $$("a", root).forEach(a => a.addEventListener("click", close));
    $$("[data-goedit]", root).forEach(x => x.onclick = () => { close(); editBrand(x.dataset.goedit); });
    $("[data-x]", root)?.focus();
    return root;
  };
  const fieldVal = (level, entity, rx) => { const f = activeFields(c.fields, level).find(f => rx.test(f.label)); return f ? { f, v: getValue(c.values, level, entity, f.id)?.value } : null; };
  const head = b => `<div class="dethead"><div><div class="row-gap"><span class="chip n">${esc(b.divisions.join(" · "))}</span>${b.forms.map(f => `<span class="chip">${esc(f)}</span>`).join("")}</div><h2 class="pc-title">${esc(b.name)}</h2><span class="mut small">${esc(b.mols.map(m => m.name).join(" + ") || "No actives listed")}</span></div><button class="btn ghost" data-x aria-label="Close">✕</button></div>`;

  // ---- brand card: the essentials at a glance
  const brandCard = name => {
    const b = c.brands.find(x => x.name === name); if (!b) return;
    const ind = fieldVal("brand", b.name, /indication/i);
    const comps = [...new Set(b.packs.map(p => p.composition).filter(Boolean))];
    popup(`${head(b)}
      <div class="bc-grid">
        <div class="bc-box"><div class="lab">Composition</div>${comps.map(cp => `<div class="src">${esc(cp)}</div>`).join("") || `<span class="mut">—</span>`}</div>
        <div class="bc-box"><div class="lab">Indication</div><div class="bc-ind">${ind ? showValue(ind.f, ind.v) : `<span class="mut">No Indication field yet</span>`}</div></div>
      </div>
      <div class="lab">SKUs</div>
      <div class="scroll"><table class="ftable bc-skus"><thead><tr><th>Formulation</th><th>Strength</th><th>Pack size</th><th>Product ID</th><th class="n">MRP</th></tr></thead><tbody>
        ${b.packs.map(p => `<tr><td>${esc(p.form || "—")}</td><td><b>${esc(p.strength || "—")}</b></td><td>${esc(p.pack || "—")}</td><td class="mono">${esc(p.product_id)}</td><td class="n"><b>${money(p.mrp)}</b></td></tr>`).join("")}
      </tbody></table></div>
      <div class="actions"><a class="btn ghost" href="#/brand?b=${encodeURIComponent(b.name)}">Open brand page</a><span class="sp"></span><button class="btn" data-goedit="${esc(b.name)}">✏️ Edit info</button><button class="btn pri" data-x>Close</button></div>`, "bcard");
  };

  // ---- complete information: every field, brand + molecules + SKUs
  const fullInfo = name => {
    const b = c.brands.find(x => x.name === name); if (!b) return;
    const kv = (level, entity) => activeFields(c.fields, level).map(f => `<div class="kv ${f.required && !isFilled(getValue(c.values, level, entity, f.id)?.value) ? "need" : ""}"><small>${esc(f.label)}</small><div>${showValue(f, getValue(c.values, level, entity, f.id)?.value)}</div></div>`).join("") || `<p class="mut small">No fields at this level yet.</p>`;
    const comp = completeness(c, b);
    popup(`${head(b)}
      <div class="fi-sum"><span>${ring(comp.pct, 46)}</span><span><b>${comp.filled} of ${comp.total}</b> details filled${comp.missingReq.length ? ` · <span class="bad">${comp.missingReq.length} required missing</span>` : ""}</span></div>
      <div class="fi-body">
        <section class="fi-sec"><div class="fi-h"><span class="lvl brand">Brand</span><b>${esc(b.name)}</b></div>${kv("brand", b.name)}</section>
        ${b.mols.map(m => `<section class="fi-sec"><div class="fi-h"><span class="lvl molecule">Molecule</span><b>${esc(m.name)}</b><span class="mut small">${esc(m.strengths.join(" · "))}</span></div>${kv("molecule", m.key)}</section>`).join("")}
        ${activeFields(c.fields, "pack").length ? b.packs.map(p => `<section class="fi-sec"><div class="fi-h"><span class="lvl pack">SKU</span><b>${esc(packLabel(p))}</b><span class="mut small">${esc(p.product_id)} · MRP ${money(p.mrp)}</span></div>${kv("pack", p.product_id)}</section>`).join("") : ""}
      </div>
      <div class="actions"><a class="btn ghost" href="#/brand?b=${encodeURIComponent(b.name)}">Open brand page</a><span class="sp"></span><button class="btn" data-goedit="${esc(b.name)}">✏️ Edit info</button><button class="btn pri" data-x>Close</button></div>`, "fullinfo");
  };

  // ---- pencil: brand info (brand, its molecules, its packs) in one form
  const editBrand = name => {
    const b = c.brands.find(x => x.name === name); if (!b) return;
    const secs = [{ key: "brand", title: "Brand", sub: b.name, level: "brand", entity: b.name, fields: activeFields(c.fields, "brand") },
      ...b.mols.map(m => ({ key: "m:" + m.key, title: m.name, sub: `Molecule · shared by ${c.molecules.get(m.key)?.brands.size || 1} brand(s)`, level: "molecule", entity: m.key, fields: activeFields(c.fields, "molecule") })),
      ...b.packs.map(p => ({ key: "p:" + p.product_id, title: packLabel(p), sub: `SKU · ${p.product_id}`, level: "pack", entity: p.product_id, fields: activeFields(c.fields, "pack") }))].filter(s => s.fields.length);
    let tab = secs[0]?.key;
    const root = document.createElement("div"); root.className = "ov";
    const pending = new Map();   // edits kept while switching sections
    const collect = () => { const form = $("form", root); if (!form) return; const s = secs.find(x => x.key === tab);
      s.fields.forEach((f, i) => { const v = readInput(form, f, `f_${i}`); if (v !== undefined) pending.set(`${s.level}|${s.entity}|${f.id}`, { level: s.level, entity: s.entity, field_id: f.id, value: v }); }); };
    const valOf = (s, f) => pending.has(`${s.level}|${s.entity}|${f.id}`) ? pending.get(`${s.level}|${s.entity}|${f.id}`).value : getValue(c.values, s.level, s.entity, f.id)?.value;
    const drawE = () => {
      const s = secs.find(x => x.key === tab);
      root.innerHTML = `<form class="panel dlg wide bedit" role="dialog" aria-label="Edit ${esc(b.name)}">
        <div class="dethead"><div><span class="chip n">${esc(b.divisions.join(" · "))}</span><h2 style="margin-top:6px">${esc(b.name)}</h2><span class="mut small">${esc(b.mols.map(m => m.name).join(" + "))}</span></div><button type="button" class="btn ghost" data-x aria-label="Close">✕</button></div>
        <div class="etabs" role="tablist">${secs.map(x => { const done = x.fields.filter(f => isFilled(valOf(x, f))).length; return `<button type="button" role="tab" class="${x.key === tab ? "on" : ""}" data-s="${esc(x.key)}"><span class="lvl ${x.level}">${x.level === "pack" ? "SKU" : x.level}</span>${esc(x.title)}<small>${done}/${x.fields.length}</small></button>`; }).join("")}</div>
        <div class="ebody">${s ? `<p class="mut small" style="margin:0 0 6px">${esc(s.sub)}</p><div class="mgrid">${s.fields.map((f, i) => `<label class="fld ${f.type === "longtext" || f.type === "multi" ? "wide" : ""}"><span>${esc(f.label)}${f.required ? ` <em class="req">required</em>` : ""}</span>${fieldInput(f, valOf(s, f), `f_${i}`)}${f.help ? `<small class="mut">${esc(f.help)}</small>` : ""}</label>`).join("")}</div>
          ${s.level === "molecule" ? `<p class="note">Molecule details show on every brand containing ${esc(s.title)}.</p>` : ""}` : `<p class="mut">No brand fields yet. An Admin can add them in Admin › Brand fields.</p>`}</div>
        <div class="err" role="alert"></div>
        <div class="actions"><a class="btn ghost" href="#/brand?b=${encodeURIComponent(b.name)}">Open brand page</a><span class="sp"></span><button type="button" class="btn" data-x>Cancel</button><button class="btn pri">Save all</button></div></form>`;
      $$("[data-x]", root).forEach(x => x.onclick = close);
      $("a", root).addEventListener("click", close);
      $$("[data-s]", root).forEach(x => x.onclick = () => { collect(); tab = x.dataset.s; drawE(); });
      $("form", root).onsubmit = save;
      $("form", root).querySelector(".ebody input, .ebody select, .ebody textarea")?.focus();
    };
    const close = () => root.remove();
    const save = async e => {
      e.preventDefault(); collect();
      const changes = [...pending.values()].filter(ch => JSON.stringify(ch.value ?? null) !== JSON.stringify(getValue(c.values, ch.level, ch.entity, ch.field_id)?.value ?? null));
      if (!changes.length) { close(); return; }
      const btn = $("button.pri", root); btn.disabled = true; btn.textContent = "Saving…";
      try { await saveValues(changes); c = await catalog(); build(); close(); toast(`Saved ${changes.length} change${changes.length > 1 ? "s" : ""} for ${b.name}`); draw(); }
      catch (ex) { $(".err", root).textContent = ex.message; btn.disabled = false; btn.textContent = "Save all"; }
    };
    root.addEventListener("keydown", e => { if (e.key === "Escape") close(); });
    root.addEventListener("mousedown", e => { if (e.target === root) close(); });
    document.body.appendChild(root); drawE();
  };

  draw();
}

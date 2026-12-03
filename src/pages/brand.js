// One brand: Overview · Composition · Packs & prices · Brand info · History
import { $, $$, esc, toast, fmtDateTime } from "../ui.js";
import { catalog, completeness, activeFields, getValue, saveValues, isFilled, brandEditions, fieldHistory } from "../brands.js";
import { fieldInput, readInput, showValue, plainValue, ring } from "../fieldui.js";
import { labelOf } from "../edition.js";

const TABS = [["overview", "Overview"], ["composition", "Composition"], ["packs", "SKUs & prices"], ["info", "Brand info"], ["history", "History"]];
const money = v => v == null || v === "" ? "—" : "₹" + Number(v).toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const packLabel = p => [p.strength, p.pack].filter(Boolean).join(" · ") || p.pack_name;

export async function renderBrand(view, me, params) {
  const name = params.get("b") || "";
  let tab = TABS.some(t => t[0] === params.get("t")) ? params.get("t") : "overview";
  view.innerHTML = `<div class="panel empty"><p class="mut">Loading ${esc(name)}…</p></div>`;
  let c; try { c = await catalog(); } catch (e) { view.innerHTML = `<div class="panel empty"><p class="bad">${esc(e.message)}</p></div>`; return; }
  const b = c.brands.find(x => x.name === name);
  if (!b) { view.innerHTML = `<div class="panel empty"><h2>${esc(name)} isn't in the ${esc(c.edition?.label || "latest")} list</h2><p class="mut">It may have been renamed or retired.</p><a class="btn pri" href="#/brands">All brands</a></div>`; return; }
  let editing = null;   // key of the section being edited

  const draw = () => {
    const comp = completeness(c, b);
    view.innerHTML = `<p class="crumb"><a href="#/brands">Brands</a> › ${esc(b.name)}</p>
    <section class="bhero">
      <div class="bh-main">
        <div class="chips">${b.divisions.map(d => `<span>${esc(d)}</span>`).join("")}${b.forms.map(f => `<span>${esc(f)}</span>`).join("")}${b.openIssues ? `<span class="o">${b.openIssues} open issue${b.openIssues > 1 ? "s" : ""}</span>` : `<span class="y">All clear</span>`}</div>
        <h1>${esc(b.name)}</h1>
        <p>${b.mols.length ? esc(b.mols.map(m => m.name).join(" + ")) : "No active molecules listed"}</p>
      </div>
      <div class="bh-side">${ring(comp.pct, 92, `${comp.filled}/${comp.total}`)}<span>Brand info filled</span></div>
      <div class="blister bh-pack" style="--cols:${Math.min(4, Math.max(2, b.packs.length))}" aria-hidden="true">${b.packs.slice(0, 8).map((p, i) => `<i class="${i % 2 ? "" : "y"}"></i>`).join("")}</div>
    </section>
    <nav class="tabs" role="tablist" aria-label="Brand sections">${TABS.map(([k, l]) => `<button role="tab" aria-selected="${k === tab}" class="${k === tab ? "on" : ""}" data-t="${k}">${l}${k === "info" && comp.missingReq.length ? ` <span class="dot" aria-label="${comp.missingReq.length} required missing"></span>` : ""}</button>`).join("")}</nav>
    <div id="tab"></div>`;
    $$("[data-t]").forEach(x => x.onclick = () => { tab = x.dataset.t; editing = null; history.replaceState(null, "", `#/brand?b=${encodeURIComponent(b.name)}&t=${tab}`); draw(); });
    const el = $("#tab");
    if (tab === "overview") overview(el, comp);
    else if (tab === "composition") composition(el);
    else if (tab === "packs") packs(el);
    else if (tab === "info") info(el);
    else historyTab(el);
  };

  // ---------- Overview ----------
  function overview(el, comp) {
    const mf = activeFields(c.fields, "molecule").slice(0, 2), bf = activeFields(c.fields, "brand");
    el.innerHTML = `<div class="ov3">
      <section class="panel pad"><h2>What's inside</h2>
        ${b.mols.map((m, i) => `<a class="molcard ${i % 2 ? "v" : "y"}" href="#/molecule?k=${encodeURIComponent(m.key)}">
          <div class="mc-top"><b>${esc(m.name)}</b><span>${esc(m.strengths.join(" · "))}</span></div>
          ${mf.map(f => `<div class="mc-f"><small>${esc(f.label)}</small>${showValue(f, getValue(c.values, "molecule", m.key, f.id)?.value)}</div>`).join("")}</a>`).join("") || `<p class="mut">No active molecules in this brand's composition.</p>`}
        ${b.mols.length ? `<p class="mut small">Molecule details are filled once and show on every brand that contains it.</p>` : ""}
      </section>
      <section class="panel pad"><h2>SKUs</h2>
        ${b.packs.map(p => `<div class="packrow"><div><b>${esc(packLabel(p))}</b><small>${esc(p.product_id)} · SAP ${esc(p.sap)}</small></div><div class="pr">${money(p.mrp)}<small>MRP</small></div></div>`).join("")}
        <div class="mini2"><span>In the list since<b id="since">…</b></span><span>Open issues<b>${b.openIssues || "None"}</b></span></div>
      </section>
      <section class="panel pad infocard"><div class="ic-head">${ring(comp.pct, 64)}<div><h2>Brand info</h2><span class="mut small">${comp.filled} of ${comp.total} filled</span></div></div>
        ${bf.slice(0, 4).map(f => `<div class="kv"><small>${esc(f.label)}</small><div>${showValue(f, getValue(c.values, "brand", b.name, f.id)?.value)}</div></div>`).join("")}
        ${comp.missingReq.length ? `<div class="msg a">${comp.missingReq.length} required field${comp.missingReq.length > 1 ? "s" : ""} still empty</div>` : ""}
        <button class="btn pri wide" id="goInfo">${comp.missingReq.length ? "Fill missing info" : "Open brand info"}</button>
      </section></div>`;
    $("#goInfo").onclick = () => { tab = "info"; history.replaceState(null, "", `#/brand?b=${encodeURIComponent(b.name)}&t=info`); draw(); };
    brandEditions(b.name, b.packs.map(p => p.product_id)).then(({ rows }) => { const s = $("#since"); if (s) s.textContent = rows.length ? labelOf(rows[0].edition_date) : "—"; }).catch(() => {});
  }

  // ---------- Composition ----------
  function composition(el) {
    el.innerHTML = b.packs.map(p => `<section class="panel pad compbox">
      <div class="dethead"><div><h2>${esc(packLabel(p))}</h2><span class="mut small">${esc(p.product_id)} · ${esc(p.pack_name)}${p.form ? " · " + esc(p.form) : ""}</span></div>${p.openIssues ? `<a class="chip c" href="#/issues">${p.openIssues} open issue${p.openIssues > 1 ? "s" : ""}</a>` : ""}</div>
      <div class="scroll"><table class="stack"><thead><tr><th>#</th><th>Ingredient as written</th><th>Molecule</th><th>Strength</th><th>Role</th></tr></thead><tbody>
      ${p.items.map(it => `<tr><td class="mut">${it.n}</td><td>${esc(it.name)}${it.blend ? ` <span class="chip n">${esc(it.blend)}</span>` : ""}</td>
        <td>${it.mol ? `<a href="#/molecule?k=${encodeURIComponent(it.mol)}">${esc(c.molRow.get(it.mol)?.name || it.mol)}</a>` : `<span class="mut">—</span>`}</td>
        <td class="nowrap">${esc(it.strength || "")}</td><td><span class="chip ${it.role === "Active" ? "" : "n"}">${esc(it.role)}</span></td></tr>`).join("") || `<tr><td colspan="5" class="mut">No ingredients.</td></tr>`}
      </tbody></table></div>
      <details class="orig"><summary>Composition as in the file</summary><div class="src">${esc(p.composition)}</div></details></section>`).join("");
  }

  // ---------- Packs & prices ----------
  function packs(el) {
    el.innerHTML = `<section class="panel"><div class="scroll"><table class="stack"><thead><tr><th>Product ID</th><th>SAP</th><th>Strength</th><th>SKU</th><th>Division</th><th>Category</th><th class="n">PTS</th><th class="n">PTR</th><th class="n">MRP</th><th class="n">GST</th></tr></thead><tbody>
      ${b.packs.map(p => `<tr><td class="mono">${esc(p.product_id)}${p.openIssues ? ` <span class="chip c">${p.openIssues}</span>` : ""}</td><td class="mono">${esc(p.sap)}</td><td>${esc(p.strength || "—")}</td><td>${esc(p.pack || "—")}${p.pack_note ? `<br><span class="chip y">${esc(p.pack_note)}</span>` : ""}</td>
        <td>${esc(p.division || "")}</td><td>${esc([p.category, p.segment].filter(Boolean).join(" · "))}</td><td class="n">${money(p.pts)}</td><td class="n">${money(p.ptr)}</td><td class="n"><b>${money(p.mrp)}</b></td><td class="n">${p.gst_rate != null ? esc(p.gst_rate) + "%" : "—"}</td></tr>`).join("")}
      </tbody></table></div></section>
      <p class="mut small">Prices are from the ${esc(c.edition.label)} list. Price changes over time are on the History tab.</p>`;
  }

  // ---------- Brand info (edit in place) ----------
  function sectionsList() {
    const out = [];
    out.push({ key: "brand", title: "Brand", sub: "Applies to " + b.name, level: "brand", entity: b.name, fields: activeFields(c.fields, "brand") });
    for (const m of b.mols) out.push({ key: "m:" + m.key, title: m.name, sub: `Molecule · shared by ${c.molecules.get(m.key)?.brands.size || 1} brand${(c.molecules.get(m.key)?.brands.size || 1) > 1 ? "s" : ""}`, level: "molecule", entity: m.key, fields: activeFields(c.fields, "molecule"), link: `#/molecule?k=${encodeURIComponent(m.key)}` });
    for (const p of b.packs) out.push({ key: "p:" + p.product_id, title: packLabel(p), sub: `SKU · ${p.product_id}`, level: "pack", entity: p.product_id, fields: activeFields(c.fields, "pack") });
    return out.filter(s => s.fields.length);
  }
  function info(el) {
    const secs = sectionsList();
    if (!secs.length) { el.innerHTML = `<div class="panel empty"><h2>No brand fields yet</h2><p class="mut">An Admin can add them in Admin › Brand fields.</p></div>`; return; }
    el.innerHTML = `<div class="infogrid">${secs.map(s => {
      const vals = s.fields.map(f => getValue(c.values, s.level, s.entity, f.id)), done = vals.filter(v => isFilled(v?.value)).length, ed = editing === s.key;
      return `<section class="panel pad isec ${ed ? "editing" : ""}" data-sec="${esc(s.key)}">
        <div class="dethead"><div><span class="lvl ${s.level}">${s.level === "brand" ? "Brand" : s.level === "molecule" ? "Molecule" : "SKU"}</span><h2>${s.link ? `<a href="${s.link}">${esc(s.title)}</a>` : esc(s.title)}</h2><span class="mut small">${esc(s.sub)} · ${done}/${s.fields.length} filled</span></div>
          ${ed ? "" : `<button class="btn sm" data-edit="${esc(s.key)}">Edit</button>`}</div>
        ${ed ? `<form class="iform" data-form="${esc(s.key)}">${s.fields.map((f, i) => `<label class="fld"><span>${esc(f.label)}${f.required ? ` <em class="req">required</em>` : ""}</span>${fieldInput(f, vals[i]?.value, `f_${i}`)}${f.help ? `<small class="mut">${esc(f.help)}</small>` : ""}</label>`).join("")}
            ${s.level === "molecule" ? `<p class="note">Changes here show on every brand containing ${esc(s.title)}.</p>` : ""}
            <div class="err" role="alert"></div><div class="actions"><span class="sp"></span><button type="button" class="btn" data-cancel>Cancel</button><button class="btn pri" type="submit">Save</button></div></form>`
          : s.fields.map((f, i) => `<div class="kv ${f.required && !isFilled(vals[i]?.value) ? "need" : ""}"><small>${esc(f.label)}${f.required ? " *" : ""}</small><div>${showValue(f, vals[i]?.value)}</div>${vals[i] ? `<span class="when" title="Last changed">${esc(fmtDateTime(vals[i].updated_at))}</span>` : ""}</div>`).join("")}
      </section>`; }).join("")}</div>
      <p class="mut small">* required. Every change is saved with your name in the History tab and the Activity log.</p>`;
    $$("[data-edit]").forEach(x => x.onclick = () => { editing = x.dataset.edit; draw(); const f = $(`[data-form] input, [data-form] select, [data-form] textarea`); f?.focus(); });
    $$("[data-cancel]").forEach(x => x.onclick = () => { editing = null; draw(); });
    $$("[data-form]").forEach(form => form.onsubmit = async e => {
      e.preventDefault();
      const s = secs.find(x => x.key === form.dataset.form), err = $(".err", form), btn = $("button[type=submit]", form);
      const changes = [];
      s.fields.forEach((f, i) => {
        const nv = readInput(form, f, `f_${i}`), ov = getValue(c.values, s.level, s.entity, f.id)?.value;
        if (JSON.stringify(nv ?? null) !== JSON.stringify(ov ?? null)) changes.push({ level: s.level, entity: s.entity, field_id: f.id, value: nv });
      });
      if (!changes.length) { editing = null; draw(); return; }
      btn.disabled = true; btn.textContent = "Saving…";
      try { await saveValues(changes); c = await catalog(); editing = null; toast(`Saved ${changes.length} change${changes.length > 1 ? "s" : ""}`); draw(); }
      catch (ex) { err.textContent = ex.message; btn.disabled = false; btn.textContent = "Save"; }
    });
  }

  // ---------- History ----------
  async function historyTab(el) {
    el.innerHTML = `<div class="panel empty"><p class="mut">Loading history…</p></div>`;
    try {
      const ids = b.packs.map(p => p.product_id);
      const [{ eds, rows }, fh] = await Promise.all([brandEditions(b.name, ids),
        fieldHistory([{ level: "brand", entity: b.name }, ...b.mols.map(m => ({ level: "molecule", entity: m.key })), ...ids.map(id => ({ level: "pack", entity: id }))])]);
      const ev = [];
      const byEd = new Map(); for (const r of rows) { if (!byEd.has(r.edition_date)) byEd.set(r.edition_date, new Map()); byEd.get(r.edition_date).set(r.product_id, r); }
      let prev = null;
      for (const e of eds) {
        const cur = byEd.get(e.edition_date); if (!cur && !prev) continue;
        const items = [];
        if (!prev && cur) items.push(`First seen with ${cur.size} SKU${cur.size > 1 ? "s" : ""}`);
        else if (prev && cur) {
          for (const [id, r] of cur) {
            const o = prev.get(id);
            if (!o) { items.push(`New SKU <b>${esc(packLabel(r))}</b> (${esc(id)})`); continue; }
            if (o.division !== r.division) items.push(`<b>${esc(packLabel(r))}</b> moved from <b>${esc(o.division)}</b> to <b>${esc(r.division)}</b>`);
            const pc = ["mrp", "ptr", "pts"].filter(k => Number(o[k]) !== Number(r[k])).map(k => `${k.toUpperCase()} ${money(o[k])} → ${money(r[k])}`);
            if (pc.length) items.push(`<b>${esc(packLabel(r))}</b> price change: ${pc.join(", ")}`);
            if (o.brand !== r.brand) items.push(`${esc(id)} renamed from <b>${esc(o.brand)}</b>`);
          }
          for (const [id, o] of prev) if (!cur.has(id)) items.push(`SKU <b>${esc(packLabel(o))}</b> (${esc(id)}) left the list`);
        } else if (prev && !cur) items.push("Not in this list");
        if (items.length) ev.push({ at: e.edition_date, kind: "list", title: `${labelOf(e.edition_date)} list`, items });
        prev = cur || null;
      }
      for (const h of fh) {
        const f = c.fields.find(x => x.id === h.field_id) || { type: "text", label: h.field_label };
        const where = h.level === "brand" ? "" : h.level === "molecule" ? ` (${esc(c.molRow.get(h.entity)?.name || h.entity)})` : ` (${esc(b.packs.find(p => p.product_id === h.entity) ? packLabel(b.packs.find(p => p.product_id === h.entity)) : h.entity)})`;
        ev.push({ at: h.changed_at, kind: "edit", title: fmtDateTime(h.changed_at), who: h.user_code,
          items: [`<b>${esc(h.field_label || f.label)}</b>${where}: ${esc(plainValue(f, h.old_value))} → <b>${esc(plainValue(f, h.new_value))}</b>`] });
      }
      ev.sort((x, y) => String(y.at).localeCompare(String(x.at)));
      el.innerHTML = ev.length ? `<div class="panel pad"><ol class="tl">${ev.map(e => `<li class="${e.kind}"><div class="tl-h"><b>${esc(e.title)}</b>${e.who ? `<span class="chip n">${esc(e.who)}</span>` : `<span class="chip">List</span>`}</div>${e.items.map(i => `<div>${i}</div>`).join("")}</li>`).join("")}</ol></div>`
        : `<div class="panel empty"><p class="mut">No history yet.</p></div>`;
    } catch (ex) { el.innerHTML = `<div class="panel empty"><p class="bad">${esc(ex.message)}</p></div>`; }
  }

  draw();
}

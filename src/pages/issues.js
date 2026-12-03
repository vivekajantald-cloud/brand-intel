// Issues inbox: everything the rules couldn't read cleanly, for one list. Trainers and Admins fix here.
import { $, $$, esc, toast, dialog } from "../ui.js";
import { getLists, workingEdition, saveNameFix, saveCompFix, removeFixes, markOk, reopen, getSettings, saveSettings } from "../data.js";
import { TYPES, PACK_LABEL } from "../exports.js";
import FL from "../engine.js";

const ROLES = ["Active", "Preservative", "Base", "Excipient", "Colour"];
const uniq = a => [...new Set(a.filter(Boolean))].sort();
const pageNums = (cur, n) => { if (n <= 7) return [...Array(n).keys()]; const s = new Set([0, n - 1, cur - 1, cur, cur + 1].filter(x => x >= 0 && x < n)); const a = [...s].sort((x, y) => x - y), out = []; a.forEach((x, k) => { if (k && x - a[k - 1] > 1) out.push("…"); out.push(x); }); return out; };

export async function renderIssues(view, me, params) {
  const admin = me.role === "admin";
  view.innerHTML = `<div class="panel empty mut">Loading…</div>`;
  let lists; try { lists = await getLists(); } catch (e) { view.innerHTML = `<div class="panel empty bad">${esc(e.message)}</div>`; return; }
  if (!lists.length) { view.innerHTML = `<div class="panel empty"><h2>No lists yet</h2><p class="mut">Upload a list on the Lists page first.</p></div>`; return; }
  let list = lists.find(l => l.edition_date === params.get("d")) || lists[0];
  const S = { ed: null, f: { q: "", div: "", form: "", type: "" }, iv: "open", page: 0, per: 10, fitted: false };
  let detRoot = null;
  const closeDet = () => { detRoot?.remove(); detRoot = null; };

  const load = async () => {
    try { S.ed = await workingEdition(list); } catch (e) { view.innerHTML = `<div class="panel empty bad">${esc(e.message)}</div>`; return; }
    draw();
  };

  const draw = () => {
    const { res } = S.ed, ps = res.products, all = res.issues;
    const q = S.f.q.trim().toLowerCase();
    const okP = new Set(ps.filter(p => (!S.f.div || p.division === S.f.div) && (!S.f.form || p.form === S.f.form) && (!q || p.packName.toLowerCase().includes(q) || p.brand.toLowerCase().includes(q) || (p.id || "").toLowerCase().includes(q))).map(p => p.row));
    const order = Object.keys(TYPES);
    const notes = (res.notes || []).map(n => ({ ...n, type: "pack", key: "pack|" + n.packName + "|" + n.msg }));
    const pool = S.iv === "pack" ? notes : all;
    const shown = pool.filter(i => (S.iv === "all" || S.iv === "pack" || (S.iv === "ok" ? i.ok : !i.ok)) && okP.has(i.row) && (S.iv === "pack" || !S.f.type || i.type === S.f.type))
      .sort((a, b) => (prodOf(a)?.brand || "").localeCompare(prodOf(b)?.brand || "") || a.row - b.row);
    const openN = all.filter(i => !i.ok).length, pages = Math.max(1, Math.ceil(shown.length / S.per));
    S.page = Math.min(S.page, pages - 1);
    const slice = shown.slice(S.page * S.per, S.page * S.per + S.per);
    const sel = (k, label, opts) => `<select data-f="${k}" aria-label="${label}"><option value="">${label}: all</option>${opts.map(o => `<option ${S.f[k] === o ? "selected" : ""}>${esc(o)}</option>`).join("")}</select>`;
    const tiles = [["open", "Open issues", openN, openN ? "bad" : ""], ["ok", "Marked OK", all.filter(i => i.ok).length, ""], ["all", "All issues", all.length, ""], ["pack", "Pack size highlights", notes.length, notes.length ? "warn" : ""]];
    view.innerHTML = `<div class="ipage">
      <div class="pagehead"><div><h1>Issues</h1><p class="mut">Rows the rules couldn't read cleanly. Fixes are saved and re-applied to every future list.</p></div>
        <label class="tog">List <select id="ld">${lists.map(l => `<option value="${l.edition_date}" ${l.edition_date === list.edition_date ? "selected" : ""}>${esc(l.label)}${l.edition ? "" : " (not finalised)"}</option>`).join("")}</select></label></div>
      <div class="kpis ik">${tiles.map(([k, l, v, c]) => `<button class="kpi ${c} ${S.iv === k ? "sel" : ""}" data-iv="${k}" aria-pressed="${S.iv === k}"><small>${l}</small><div class="v">${v}</div></button>`).join("")}</div>
      ${list.edition ? `<div class="note inote">This list is finalised. Fixes made now apply to future lists${admin ? "; to update this list too, finalise it again from Lists (latest list only)" : ""}.</div>` : ""}
      <div class="filters"><input type="search" id="q" placeholder="Search brand, SKU or FL-ID" value="${esc(S.f.q)}">${sel("div", "Division", uniq(ps.map(p => p.division)))}${sel("form", "Formulation", uniq(ps.map(p => p.form)))}
        ${S.iv === "pack" ? "" : `<select data-f="type" aria-label="Issue type"><option value="">Type: all</option>${order.map(t => `<option value="${t}" ${S.f.type === t ? "selected" : ""}>${TYPES[t]}</option>`).join("")}</select>`}</div>
      <section class="panel itbl">
        ${shown.length ? `<div class="itbl-wrap"><table class="itable"><thead><tr><th>Brand / SKU</th><th>Division</th><th>Issue</th><th>What to check</th><th class="n">Row</th><th class="n"><span class="sr">Edit</span></th></tr></thead><tbody>
          ${slice.map(i => { const p = prodOf(i) || {}; return `<tr><td><b>${esc(p.brand || "(no brand)")}</b><small>${esc(i.packName || p.packName || "")}</small></td><td>${esc(p.division || "")}</td>
            <td><span class="chip ${i.type === "pack" ? "a" : i.ok ? "g" : "c"}">${i.type === "pack" ? "Pack size" : i.ok ? "Marked OK" : esc(TYPES[i.type])}</span></td>
            <td class="msgc" title="${esc(i.msg)}">${esc(i.msg)}</td><td class="n mono">${i.row}</td>
            <td class="n"><button class="pen" data-open="${esc(i.key)}" data-row="${i.row}" aria-label="Fix ${esc(p.brand || i.packName)}" title="Open and fix"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 20h4L19 9l-4-4L4 16v4z"/><path d="M13.5 6.5l4 4"/></svg></button></td></tr>`; }).join("")}
          </tbody></table></div>
          <div class="pager"><span class="mut small">${S.page * S.per + 1}–${Math.min(shown.length, S.page * S.per + S.per)} of ${shown.length}</span><span class="sp"></span>
            <button class="btn sm" data-pg="${S.page - 1}" ${S.page === 0 ? "disabled" : ""} aria-label="Previous page">‹ Prev</button>
            ${pageNums(S.page, pages).map(n => n === "…" ? `<span class="mut">…</span>` : `<button class="btn sm ${n === S.page ? "on" : ""}" data-pg="${n}" aria-label="Page ${n + 1}">${n + 1}</button>`).join("")}
            <button class="btn sm" data-pg="${S.page + 1}" ${S.page >= pages - 1 ? "disabled" : ""} aria-label="Next page">Next ›</button></div>`
        : `<div class="empty">${S.iv === "pack" ? `<h2>No pack size highlights</h2>` : S.iv === "open" ? `<h2 style="color:var(--ok)">No open issues${okP.size < ps.length || S.f.type ? " for these filters" : ""}</h2><p class="mut">This list is clean.</p>` : "<p class='mut'>Nothing here.</p>"}</div>`}
      </section></div>`;
    $("#ld").onchange = e => { list = lists.find(l => l.edition_date === e.target.value); history.replaceState(null, "", `#/issues?d=${list.edition_date}`); S.page = 0; view.innerHTML = `<div class="panel empty mut">Loading…</div>`; load(); };
    const qi = $("#q"); qi.oninput = () => { S.f.q = qi.value; clearTimeout(qi._t); qi._t = setTimeout(() => { S.page = 0; draw(); const n = $("#q"); n.focus(); n.setSelectionRange(n.value.length, n.value.length); }, 250); };
    $$("[data-f]").forEach(x => x.onchange = () => { S.f[x.dataset.f] = x.value; S.page = 0; draw(); });
    $$("[data-iv]").forEach(x => x.onclick = () => { S.iv = x.dataset.iv; S.page = 0; draw(); });
    $$("[data-pg]").forEach(x => x.onclick = () => { S.page = +x.dataset.pg; draw(); });
    $$("[data-open]").forEach(x => x.onclick = () => { const it = shown.find(i => i.key === x.dataset.open && String(i.row) === x.dataset.row); if (it) openDet(it); });
    fit();
  };

  // as many rows as fit on screen, so the page never scrolls
  const fit = () => {
    const wrap = $(".itbl-wrap"); if (!wrap) return;
    const head = wrap.querySelector("thead")?.offsetHeight || 44, row = wrap.querySelector("tbody tr")?.offsetHeight || 56;
    const per = Math.max(4, Math.floor((wrap.clientHeight - head) / row));
    if (per !== S.per) { const first = S.page * S.per; S.per = per; S.page = Math.floor(first / per); draw(); }
  };
  let rt; const onResize = () => { if (!document.body.contains(view) || !$(".ipage")) { removeEventListener("resize", onResize); return; } clearTimeout(rt); rt = setTimeout(fit, 150); };
  addEventListener("resize", onResize);

  const openDet = i => {
    closeDet();
    detRoot = document.createElement("div"); detRoot.className = "ov";
    detRoot.innerHTML = `<div class="panel dlg wide det" role="dialog" aria-label="Fix issue"><div class="detx"><button class="btn ghost" data-x aria-label="Close">✕</button></div>${i.type === "pack" ? packDetail(i) : detail(i)}</div>`;
    document.body.appendChild(detRoot);
    $("[data-x]", detRoot).onclick = closeDet;
    detRoot.addEventListener("mousedown", e => { if (e.target === detRoot) closeDet(); });
    detRoot.addEventListener("keydown", e => { if (e.key === "Escape") closeDet(); });
    if (i.type === "pack") { const b = $("#edit", detRoot); if (b) b.onclick = () => { closeDet(); editor(prodOf(i)); }; } else bind(i);
    $("button", detRoot)?.focus();
  };
  const packDetail = n => { const p = prodOf(n);
    return `<div class="dethead"><div><h2>${esc(p.packName)}</h2><span class="mut small">Excel row ${p.row} · ${esc(p.division)} · SAP <span class="mono">${esc(p.sap)}</span> · <span class="mono">${esc(p.id || "")}</span></span></div><span class="chip a">Pack size</span></div>
      <div class="msg a">${esc(n.msg)} — highlighted for your attention, not counted as an issue.</div>
      <div class="lab">Original SKU name</div><div class="src">${esc(p.packName)}</div>
      <div class="fields">${[["Brand", p.brand], ["Formulation", p.form], ["Strength", p.strength], ["Pack size (as read)", p.pack], ["Pack note", p.packNote]].map(([l, v]) => `<div><small>${l}</small>${v ? esc(v) : `<span class="mut">—</span>`}</div>`).join("")}</div>
      <p class="mut small">If the pack size was read wrongly, correct it with Edit — the fix is re-applied to future lists.</p>
      <div class="actions"><button class="btn" id="edit">Edit this product</button></div>`; };

  const prodOf = i => S.ed.res.products.find(p => p.row === i.row);
  const fullNames = () => uniq(S.ed.settings.forms.map(f => FL.fullName(f, S.ed.settings.names)));
  const hl = (text, token) => { const t = esc(text); if (!token) return t; const m = new RegExp("(^|[^A-Za-z0-9])(" + esc(token).replace(/[.*+?^${}()|[\]\\]/g, "\\$&") + ")(?![A-Za-z0-9])", "i").exec(t); if (!m) return t; const k = m.index + m[1].length; return t.slice(0, k) + "<mark>" + t.slice(k, k + m[2].length) + "</mark>" + t.slice(k + m[2].length); };
  const itemsTable = items => `<div class="scroll"><table><thead><tr><th>#</th><th>Ingredient</th><th class="n">Strength</th><th>Role</th><th>Blend</th><th>From text</th></tr></thead><tbody>${items.map((i, n) => `<tr><td class="n">${n + 1}</td><td>${esc(i.name)}${i.flags?.length ? ` <span class="chip c">${esc(i.flags[0])}</span>` : ""}</td><td class="n">${esc(i.strength) || `<span class="mut">blank</span>`}</td><td>${esc(i.role)}</td><td class="mut">${esc(i.blend || "")}</td><td class="mut small">${esc(i.source)}</td></tr>`).join("")}</tbody></table></div>`;

  const detail = i => {
    const p = prodOf(i), opts = fullNames().map(f => `<option>${esc(f)}</option>`).join("");
    return `<div class="dethead"><div><h2>${esc(p.packName)}</h2><span class="mut small">Excel row ${p.row} · ${esc(p.division)} · SAP <span class="mono">${esc(p.sap)}</span> · <span class="mono">${esc(p.id || "")}</span></span></div><span class="chip ${i.ok ? "g" : "c"}">${i.ok ? "Marked OK" : TYPES[i.type]}</span></div>
      <div class="msg ${i.guess ? "a" : ""}">${esc(i.msg)}${i.guess ? " — best reading shown below; confirm or edit it." : ""}</div>
      <div class="lab">Original SKU name</div><div class="src">${hl(p.packName, i.token)}</div>
      <div class="fields">${[["Brand", p.brand], ["Formulation", p.form ? p.form + (p.formCode && p.formCode !== "(set by you)" ? ` · from “${p.formCode}”` : p.formCode ? " · set by you" : "") : ""], ["Strength", p.strength], ["Pack size", p.pack], ["Release / type", p.release], ["Pack note", p.packNote]].map(([l, v]) => `<div><small>${l}</small>${v ? esc(v) : ["Brand", "Formulation", "Pack size"].includes(l) ? `<span class="bad">not found</span>` : `<span class="mut">—</span>`}</div>`).join("")}</div>
      ${i.type === "form" ? `<div class="fixbox"><b>Option 1 — set the formulation for this product only</b>
        <div class="row-gap"><select id="setForm" aria-label="Formulation">${opts}</select><button class="btn pri" id="setFormBtn">Save for this product</button></div>
        <small class="mut">Use this when the SKU name has no formulation word (like “PROCLAIR MOM 200GM”).</small>
        ${admin ? `<b style="display:block;margin-top:14px">Option 2 — teach a word that appears in SKU names (all products)</b>
        <div class="row-gap"><span>Read the word</span><input id="newForm" value="${esc(i.token || "")}" style="width:140px"><span>as</span><select id="aliasTo">${opts}<option value="__new">a new formulation</option></select><button class="btn" id="addAlias">Save for all products</button></div><div class="err" id="formErr"></div>` : `<small class="mut" style="display:block;margin-top:8px">To teach the app a new formulation word for all products, ask your Admin.</small>`}</div>` : ""}
      <div class="lab">Original composition</div><div class="src">${esc(p.comp)}</div>
      <div class="lab">How it was split (${p.items.length} rows)${p.edited ? ` <span class="chip">Edited</span>` : ""}</div>${itemsTable(p.items)}
      <div class="actions"><button class="btn pri" id="edit">Edit this product</button>${i.ok ? `<button class="btn" id="unok">Reopen</button>` : `<button class="btn" id="okb">Mark OK</button>`}${p.edited ? `<button class="btn" id="undo">Undo edits</button>` : ""}</div>`;
  };

  const run = async (fn, msg) => { try { await fn(); closeDet(); toast(msg); await load(); } catch (e) { toast(e.message, "bad"); } };
  const bind = i => {
    const p = prodOf(i), on = (id, fn) => { const el = $("#" + id); if (el) el.onclick = fn; };
    on("okb", () => run(() => markOk(i.key), "Marked OK"));
    on("unok", () => run(() => reopen(i.key), "Reopened"));
    on("undo", () => run(() => removeFixes(p.packName, p.comp), "Edits removed"));
    on("setFormBtn", () => run(() => saveNameFix(p.packName, { brand: p.brand, form: $("#setForm").value, strength: p.strength, pack: p.pack, packNote: p.packNote }), "Formulation saved"));
    on("addAlias", async () => {
      const v = $("#newForm").value.trim().toUpperCase(), to = $("#aliasTo").value, err = $("#formErr");
      const left = p.packName.toUpperCase().replace(/,.*$/, "").split(/\s+/).slice(1).join(" ");
      if (!v) { err.textContent = "Type the word as it appears in the SKU name."; return; }
      if (!new RegExp("(^|\\s)" + v.replace(/[.*+?^${}()|[\]\\]/g, "\\$&") + "(\\s|$)").test(left)) { err.textContent = `“${v}” isn't a word in this SKU name, so it won't change anything. Use Option 1.`; return; }
      run(async () => { const s = await getSettings();
        if (to === "__new") { if (!s.forms.includes(v)) s.forms.push(v); }
        else { const code = s.forms.find(f => FL.fullName(f, s.names) === to) || to.toUpperCase(); s.aliases[v] = code; }
        await saveSettings(s); }, to === "__new" ? `${v} added as a formulation` : `${v} will be read as ${to}`);
    });
    on("edit", () => { closeDet(); editor(p); });
  };

  const editor = p => {
    const items = p.items.map(i => ({ name: i.name, strength: i.strength, role: i.role, blend: i.blend || "" }));
    const root = document.createElement("div"); root.className = "ov"; document.body.appendChild(root);
    const close = () => root.remove();
    const drawEd = () => {
      root.innerHTML = `<div class="panel dlg wide" role="dialog" aria-label="Edit product"><div class="dethead"><h2>Edit ${esc(p.packName)}</h2><button class="btn ghost" data-x aria-label="Close">✕</button></div>
        <p class="mut small">Saved and re-applied automatically whenever this exact text appears in a list. The original stays visible.</p>
        <div class="fields">${[["brand", "Brand", p.brand], ["form", "Formulation", p.form], ["strength", "Strength", p.strength], ["pack", "Pack size", p.pack], ["packNote", "Pack note", p.packNote]].map(([k, l, v]) => `<label><small>${l}</small><input data-nm="${k}" value="${esc(v)}" ${k === "form" ? 'list="fl"' : ""}></label>`).join("")}</div>
        <datalist id="fl">${fullNames().map(f => `<option value="${esc(f)}">`).join("")}</datalist>
        <div class="lab">Original composition</div><div class="src">${esc(p.comp)}</div>
        <div class="lab">Ingredient rows</div><div class="scroll"><table class="ed"><thead><tr><th>#</th><th style="width:48%">Ingredient</th><th>Strength</th><th>Role</th><th>Blend</th><th></th></tr></thead><tbody>
        ${items.map((it, n) => `<tr><td class="n">${n + 1}</td><td><input data-i="${n}" data-k="name" value="${esc(it.name)}"></td><td><input data-i="${n}" data-k="strength" value="${esc(it.strength)}"></td><td><select data-i="${n}" data-k="role">${ROLES.map(r => `<option ${r === it.role ? "selected" : ""}>${r}</option>`).join("")}</select></td><td><input data-i="${n}" data-k="blend" value="${esc(it.blend)}" placeholder="—"></td><td><button class="btn sm ghost" data-del="${n}" aria-label="Remove row">✕</button></td></tr>`).join("")}
        </tbody></table></div>
        <div class="actions"><button class="btn" id="addRow">+ Add ingredient row</button><span class="sp"></span><button class="btn" data-x>Cancel</button><button class="btn pri" id="save">Save edit</button></div></div>`;
      $$("[data-i]", root).forEach(el => el.oninput = el.onchange = () => { items[+el.dataset.i][el.dataset.k] = el.value; });
      $$("[data-del]", root).forEach(b => b.onclick = () => { items.splice(+b.dataset.del, 1); drawEd(); });
      $("#addRow", root).onclick = () => { items.push({ name: "", strength: "", role: "Active", blend: "" }); drawEd(); };
      $$("[data-x]", root).forEach(b => b.onclick = close);
      $("#save", root).onclick = async () => {
        const nm = {}; $$("[data-nm]", root).forEach(el => nm[el.dataset.nm] = el.value.trim());
        ["strength", "pack"].forEach(k => nm[k] = nm[k].toUpperCase());
        const rows = items.filter(x => x.name.trim()).map(x => ({ name: x.name.trim(), strength: x.strength.trim(), role: x.role, blend: x.blend.trim(), source: "(edited)" }));
        close(); run(async () => { await saveNameFix(p.packName, nm); await saveCompFix(p.comp, rows); }, "Edit saved");
      };
    };
    drawEd(); root.addEventListener("keydown", e => { if (e.key === "Escape") close(); });
  };

  await load();
}

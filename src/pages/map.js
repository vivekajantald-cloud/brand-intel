// Molecule map: which molecules sit in which teams (paged, fits one screen), plus a combination finder
import { $, $$, esc } from "../ui.js";
import { catalog } from "../brands.js";

const S = { pick: [], q: "", page: 0, per: 10 };
const pageNums = (cur, n) => { if (n <= 7) return [...Array(n).keys()]; const s = new Set([0, n - 1, cur - 1, cur, cur + 1].filter(x => x >= 0 && x < n)); const a = [...s].sort((x, y) => x - y), out = []; a.forEach((x, k) => { if (k && x - a[k - 1] > 1) out.push("…"); out.push(x); }); return out; };

export async function renderMap(view, me, params) {
  view.innerHTML = `<div class="panel empty"><p class="mut">Loading…</p></div>`;
  let c; try { c = await catalog(); } catch (e) { view.innerHTML = `<div class="panel empty"><p class="bad">${esc(e.message)}</p></div>`; return; }
  if (c.empty) { view.innerHTML = `<div class="panel empty"><h2>No finalised list yet</h2></div>`; return; }
  if (params.get("m")) S.pick = [params.get("m")];
  const name = k => c.molecules.get(k)?.name || k;
  const divs = [...new Set(c.brands.flatMap(b => b.divisions))].sort();
  // A–Z by the first letter of the name, so "2-Phenoxyethanol" sits under P
  const sortKey = n => n.replace(/^[^A-Za-z]+/, "") || n;
  const allMols = [...c.molecules.values()].sort((a, b) => sortKey(a.name).localeCompare(sortKey(b.name), undefined, { sensitivity: "base" }));
  const brandsOf = (k, d) => c.brands.filter(b => (!d || b.divisions.includes(d)) && b.mols.some(m => m.key === k));

  const draw = () => {
    view.innerHTML = `<div class="mpage">
      <div class="pagehead mhead"><div><h1>Molecule - Team Roster</h1><p class="mut">Which teams carry each molecule, from the ${esc(c.edition.label)} list.</p></div>
        <div class="combo-box"><label class="lab" for="add">Combination finder</label>
          <div class="combo-in">${S.pick.map(k => `<span class="pickchip">${esc(name(k))}<button aria-label="Remove ${esc(name(k))}" data-rm="${esc(k)}">×</button></span>`).join("")}
            ${S.pick.length < 4 ? `<input list="mlist" id="add" placeholder="${S.pick.length ? "Add another…" : "Type a molecule, e.g. Sitagliptin"}" autocomplete="off">` : ""}
            ${S.pick.length ? `<button class="btn sm ghost" id="clr">Clear</button>` : ""}</div>
          <datalist id="mlist">${allMols.map(m => `<option value="${esc(m.name)}">`).join("")}</datalist></div></div>
      <section class="panel mcard" id="mcard"></section></div>`;
    S.pick.length ? drawCombo() : drawGrid();
    const add = $("#add");
    if (add) add.onchange = () => { const v = add.value.trim().toLowerCase(), m = allMols.find(x => x.name.toLowerCase() === v || x.key.toLowerCase() === v); if (m && !S.pick.includes(m.key)) { S.pick.push(m.key); draw(); $("#add")?.focus(); } };
    $$("[data-rm]").forEach(x => x.onclick = () => { S.pick = S.pick.filter(k => k !== x.dataset.rm); draw(); });
    $("#clr") && ($("#clr").onclick = () => { S.pick = []; draw(); });
  };

  // ---- molecules × teams, paged so the page never scrolls
  const drawGrid = () => {
    const q = S.q.trim().toLowerCase(), rows = allMols.filter(m => !q || m.name.toLowerCase().includes(q) || [...m.variants].some(v => v.toLowerCase().includes(q)));
    const pages = Math.max(1, Math.ceil(rows.length / S.per)); S.page = Math.min(S.page, pages - 1);
    const slice = rows.slice(S.page * S.per, S.page * S.per + S.per);
    const grid = slice.map(m => ({ m, cells: divs.map(d => brandsOf(m.key, d).length) }));
    const max = Math.max(1, ...grid.flatMap(r => r.cells));
    $("#mcard").innerHTML = `<div class="dethead"><div><h2>Molecules by team</h2><span class="mut small">Number of brands in each division. Click a number to see the brands.</span></div>
        <input type="search" id="q" placeholder="Filter molecules" value="${esc(S.q)}" aria-label="Filter molecules"></div>
      <div class="heat-wrap fit"><table class="heat"><thead><tr><th>Molecule</th>${divs.map(d => `<th class="n">${esc(d)}</th>`).join("")}<th class="n">Total</th></tr></thead><tbody>
        ${grid.map(({ m, cells }) => `<tr><th scope="row"><a href="#/molecule?k=${encodeURIComponent(m.key)}">${esc(m.name)}</a></th>${cells.map((n, i) => n ? `<td class="n"><button class="hcell" style="--a:${(0.2 + 0.8 * n / max).toFixed(2)}" data-cell="${esc(m.key)}|${esc(divs[i])}" aria-label="${n} brands with ${esc(m.name)} in ${esc(divs[i])}">${n}</button></td>` : `<td class="n mut">·</td>`).join("")}<td class="n"><b>${m.brands.size}</b></td></tr>`).join("")
          || `<tr><td colspan="${divs.length + 2}" class="mut">No molecules match.</td></tr>`}
      </tbody></table></div>
      <div class="pager"><span class="mut small">${rows.length ? `${S.page * S.per + 1}–${Math.min(rows.length, S.page * S.per + S.per)} of ${rows.length} molecules · A–Z` : ""}</span><span class="sp"></span>
        <button class="btn sm" data-pg="${S.page - 1}" ${S.page === 0 ? "disabled" : ""}>‹ Prev</button>
        ${pageNums(S.page, pages).map(n => n === "…" ? `<span class="mut">…</span>` : `<button class="btn sm ${n === S.page ? "on" : ""}" data-pg="${n}" aria-label="Page ${n + 1}">${n + 1}</button>`).join("")}
        <button class="btn sm" data-pg="${S.page + 1}" ${S.page >= pages - 1 ? "disabled" : ""}>Next ›</button></div>`;
    const qi = $("#q"); qi.oninput = () => { S.q = qi.value; clearTimeout(qi._t); qi._t = setTimeout(() => { S.page = 0; drawGrid(); const n = $("#q"); n.focus(); n.setSelectionRange(n.value.length, n.value.length); }, 200); };
    $$("[data-pg]").forEach(x => x.onclick = () => { S.page = +x.dataset.pg; drawGrid(); });
    $$("[data-cell]").forEach(x => x.onclick = () => { const [k, d] = x.dataset.cell.split("|"); cellDialog(k, d); });
    fit();
  };
  const fit = () => {
    const wrap = $(".heat-wrap.fit"); if (!wrap) return;
    const head = wrap.querySelector("thead")?.offsetHeight || 40, row = wrap.querySelector("tbody tr")?.offsetHeight || 46, sb = wrap.offsetHeight - wrap.clientHeight;
    const per = Math.max(4, Math.floor((wrap.clientHeight - head - 2) / row));
    if (per !== S.per && wrap.querySelector("tbody tr th")) { const first = S.page * S.per; S.per = per; S.page = Math.floor(first / per); drawGrid(); }
    void sb;
  };
  let rt; const onResize = () => { if (!$(".mpage")) { removeEventListener("resize", onResize); return; } clearTimeout(rt); rt = setTimeout(() => !S.pick.length && fit(), 150); };
  addEventListener("resize", onResize);

  const cellDialog = (k, d) => {
    const list = brandsOf(k, d), root = document.createElement("div"); root.className = "ov";
    root.innerHTML = `<div class="panel dlg wide" role="dialog" aria-label="Brands"><div class="dethead"><div><h2>${esc(name(k))} in ${esc(d)}</h2><span class="mut small">${list.length} brand${list.length === 1 ? "" : "s"}</span></div><button class="btn ghost" data-x aria-label="Close">✕</button></div>
      <div class="blist">${list.map(b => `<a class="bpill" href="#/brand?b=${encodeURIComponent(b.name)}"><b>${esc(b.name)}</b><small>${esc(b.mols.map(m => m.name).join(" + "))}</small></a>`).join("")}</div></div>`;
    document.body.appendChild(root);
    const close = () => root.remove();
    $("[data-x]", root).onclick = close; root.addEventListener("mousedown", e => { if (e.target === root) close(); });
    root.addEventListener("keydown", e => { if (e.key === "Escape") close(); }); $$("a", root).forEach(a => a.addEventListener("click", close));
    $("[data-x]", root).focus();
  };

  // ---- combination results replace the grid while molecules are picked
  const drawCombo = () => {
    const hit = c.brands.filter(b => S.pick.every(k => b.mols.some(m => m.key === k)));
    const co = new Map(); for (const b of hit) for (const m of b.mols) if (!S.pick.includes(m.key)) co.set(m.key, (co.get(m.key) || 0) + 1);
    const coList = [...co].sort((a, b) => b[1] - a[1]).slice(0, 16);
    $("#mcard").innerHTML = `<div class="dethead"><div><h2>${hit.length} brand${hit.length === 1 ? "" : "s"} with ${S.pick.map(k => esc(name(k))).join(" + ")}</h2><span class="mut small">Clear the finder to go back to Molecules by team.</span></div><button class="btn sm" id="back">‹ Back to Molecules by team</button></div>
      <div class="combo-out fitc">
        <div class="blist scrolly">${hit.map(b => `<a class="bpill" href="#/brand?b=${encodeURIComponent(b.name)}"><b>${esc(b.name)}</b><small>${esc(b.divisions.join(" · "))} · ${esc(b.mols.map(m => m.name).join(" + "))}</small></a>`).join("") || `<p class="mut">No brand has all of these together.</p>`}</div>
        ${coList.length ? `<div class="scrolly"><div class="lab">Often combined with</div><div class="cochips">${coList.map(([k, n]) => `<button class="mchip" data-add="${esc(k)}"><span>${esc(name(k))}</span><em>${n}</em></button>`).join("")}</div></div>` : ""}</div>`;
    $("#back").onclick = () => { S.pick = []; draw(); };
    $$("[data-add]").forEach(x => x.onclick = () => { S.pick.push(x.dataset.add); draw(); });
  };

  draw();
}

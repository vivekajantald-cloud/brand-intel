// Quick search (Ctrl K or /): brands, packs (FL-ID / SAP), molecules and pages
import { $, esc } from "./ui.js";
import { catalog } from "./brands.js";

const PAGES = [["Home", "#/home"], ["Lists", "#/lists"], ["Issues", "#/issues"], ["Full table", "#/table"], ["Brands", "#/brands"], ["Molecules", "#/molecules"], ["Formulations", "#/forms"], ["Molecule - Team Roster", "#/map"], ["Monthly report", "#/report"]];
let open = false;

// brands, molecules, packs (FL-ID / SAP) and pages matching q
export function findItems(c, raw) {
  const q = String(raw || "").trim().toLowerCase();
  if (!q) return PAGES.map(([l, h]) => ({ kind: "Page", title: l, href: h }));
  const brands = [], packs = [], mols = [];
  for (const b of c?.brands || []) {
    const n = b.name.toLowerCase();
    const viaMol = !n.includes(q) && q.length >= 3 && b.mols.some(m => m.name.toLowerCase().includes(q));
    if (n.includes(q) || viaMol) brands.push({ kind: "Brand", title: b.name, sub: `${b.divisions.join(" · ")} · ${b.mols.map(m => m.name).join(" + ")}`, href: `#/brand?b=${encodeURIComponent(b.name)}`, score: n.startsWith(q) ? 0 : viaMol ? 2 : 1 });
    if (q.length >= 3) for (const p of b.packs) if (p.product_id.toLowerCase().includes(q) || String(p.sap).includes(q)) packs.push({ kind: "SKU", title: `${b.name} · ${[p.strength, p.pack].filter(Boolean).join(" · ")}`, sub: `${p.product_id} · SAP ${p.sap}`, href: `#/brand?b=${encodeURIComponent(b.name)}&t=packs`, score: 0 });
  }
  for (const m of c?.molecules.values() || []) { const n = m.name.toLowerCase(); if (n.includes(q) || [...m.variants].some(v => v.toLowerCase().includes(q))) mols.push({ kind: "Molecule", title: m.name, sub: `In ${m.brands.size} brand${m.brands.size === 1 ? "" : "s"}`, href: `#/molecule?k=${encodeURIComponent(m.key)}`, score: n.startsWith(q) ? 0 : 1 }); }
  const srt = a => a.sort((x, y) => x.score - y.score || x.title.localeCompare(y.title));
  return [...srt(mols).slice(0, 5), ...srt(brands).slice(0, 10), ...packs.slice(0, 6)].sort((x, y) => (x.kind === "Brand" && x.score < 2 ? 0 : x.kind === "Molecule" ? 1 : x.kind === "Brand" ? 2 : 3) - (y.kind === "Brand" && y.score < 2 ? 0 : y.kind === "Molecule" ? 1 : y.kind === "Brand" ? 2 : 3));
}

export function itemsHtml(items, sel, q) {
  let last = "";
  return items.map((it, i) => { const g = it.kind === "Brand" && it.score === 2 ? "Brands containing it" : it.kind === "Page" ? "Pages" : it.kind + "s";
    const h = g !== last ? `<div class="qs-g">${g}</div>` : ""; last = g;
    return h + `<a class="qs-it ${i === sel ? "on" : ""}" href="${it.href}" role="option" aria-selected="${i === sel}" data-i="${i}"><b>${esc(it.title)}</b>${it.sub ? `<small>${esc(it.sub)}</small>` : ""}</a>`; }).join("")
    || `<p class="mut pad">No brand, molecule or SKU matches “${esc(q)}”.</p>`;
}

// search box that shows results right under it (used on Home)
export function attachInlineSearch(input, panel) {
  let c = null, items = [], sel = 0;
  catalog().then(x => { c = x; }).catch(() => {});
  const hide = () => { panel.classList.add("hide"); input.setAttribute("aria-expanded", "false"); };
  const draw = () => {
    const q = input.value.trim();
    if (!q) { hide(); return; }
    items = findItems(c, q); sel = Math.min(sel, Math.max(0, items.length - 1));
    panel.innerHTML = c ? itemsHtml(items, sel, q) : `<p class="mut pad">Loading…</p>`;
    panel.classList.remove("hide"); input.setAttribute("aria-expanded", "true");
    panel.querySelector(".qs-it.on")?.scrollIntoView({ block: "nearest" });
  };
  input.addEventListener("input", () => { sel = 0; draw(); });
  input.addEventListener("focus", draw);
  input.addEventListener("keydown", e => {
    if (e.key === "Escape") { input.value = ""; hide(); }
    else if (e.key === "ArrowDown") { e.preventDefault(); sel = Math.min(items.length - 1, sel + 1); draw(); }
    else if (e.key === "ArrowUp") { e.preventDefault(); sel = Math.max(0, sel - 1); draw(); }
    else if (e.key === "Enter" && items[sel]) { e.preventDefault(); location.hash = items[sel].href; }
  });
  document.addEventListener("mousedown", e => { if (!panel.contains(e.target) && e.target !== input) hide(); });
}

export function initSearch() {
  document.addEventListener("keydown", e => {
    if (!document.querySelector(".rail")) return;   // only once signed in
    const typing = /^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement?.tagName);
    if ((e.key === "k" && (e.ctrlKey || e.metaKey)) || (e.key === "/" && !typing)) { e.preventDefault(); openSearch(); }
  });
}

export async function openSearch(initial = "") {
  if (open) return; open = true;
  const root = document.createElement("div"); root.className = "ov qs-ov";
  root.innerHTML = `<div class="panel qs" role="dialog" aria-label="Quick search">
    <div class="qs-in"><svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="11" cy="11" r="7"/><path d="M20 20l-3.5-3.5"/></svg><input id="qsq" placeholder="Brand, molecule, FL-ID or SAP code…" autocomplete="off" aria-label="Search" value="${esc(initial)}"><kbd>Esc</kbd></div>
    <div class="qs-res" id="qsr" role="listbox"><p class="mut small pad">Loading…</p></div>
    <div class="qs-foot"><span>↑↓ move</span><span>Enter open</span><span>Ctrl K anywhere</span></div></div>`;
  document.body.appendChild(root);
  const close = () => { root.remove(); open = false; };
  root.addEventListener("mousedown", e => { if (e.target === root) close(); });
  const inp = $("#qsq", root), out = $("#qsr", root); inp.focus();
  let c; try { c = await catalog(); } catch (e) { out.innerHTML = `<p class="bad pad">${esc(e.message)}</p>`; }
  let items = [], sel = 0;
  const go = it => { close(); location.hash = it.href; };
  const draw = () => {
    items = findItems(c, inp.value);
    sel = Math.min(sel, Math.max(0, items.length - 1));
    out.innerHTML = itemsHtml(items, sel, inp.value);
    out.querySelectorAll("[data-i]").forEach(a => a.onclick = e => { e.preventDefault(); go(items[+a.dataset.i]); });
    out.querySelector(".qs-it.on")?.scrollIntoView({ block: "nearest" });
  };
  inp.oninput = () => { sel = 0; draw(); };
  inp.onkeydown = e => {
    if (e.key === "Escape") close();
    else if (e.key === "ArrowDown") { e.preventDefault(); sel = Math.min(items.length - 1, sel + 1); draw(); }
    else if (e.key === "ArrowUp") { e.preventDefault(); sel = Math.max(0, sel - 1); draw(); }
    else if (e.key === "Enter" && items[sel]) { e.preventDefault(); go(items[sel]); }
  };
  draw();
}

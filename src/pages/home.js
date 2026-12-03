// Home dashboard
import { esc, fmtDateTime } from "../ui.js";
import { catalog, completeness } from "../brands.js";
import { editionsList, monthEnds, isMonthEnd, compareLists } from "../report.js";
import { getLists } from "../data.js";
import { attachInlineSearch } from "../search.js";
import { supabase } from "../supabase.js";

// a blister strip: first `taken` pills yellow, last one popped out
export function blister(n, taken) {
  return [...Array(n)].map((_, i) => `<i class="${i === n - 1 ? "out" : i < taken ? "y" : i === taken ? "half" : ""}"></i>`).join("");
}
const plain = v => v == null ? "cleared" : Array.isArray(v) ? v.join(", ") : v === true ? "Yes" : v === false ? "No" : String(v);


export async function renderHome(view, me) {
  const hr = new Date().getHours(), hello = hr < 12 ? "Good morning" : hr < 17 ? "Good afternoon" : "Good evening";
  const first = esc((me.full_name || me.user_code).split(" ")[0]), isAdmin = me.role === "admin";
  view.innerHTML = `<div class="home">
    <section class="hero hcomp"><div><div class="chips"><span>${isAdmin ? "Admin" : "Trainer"}</span><span class="y" id="hLatest">Loading…</span></div>
      <h1>${hello}, ${first}.</h1>
      <div class="hsearch"><svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="11" cy="11" r="7"/><path d="M20 20l-3.5-3.5"/></svg>
        <input id="hs" type="search" placeholder="Search a brand or molecule — e.g. Sitamax, Sitagliptin" autocomplete="off" aria-label="Search brands and molecules" aria-controls="hsr" aria-expanded="false">
        <div class="qs-res hres hide" id="hsr" role="listbox"></div></div></div>
      <div class="blister hb" aria-hidden="true">${blister(10, 5)}</div></section>
    <div id="dash" class="hdash"><div class="panel empty"><p class="mut">Loading your dashboard…</p></div></div></div>`;
  attachInlineSearch(view.querySelector("#hs"), view.querySelector("#hsr"));

  let c, eds, lists;
  try { [c, eds, lists] = await Promise.all([catalog(), editionsList(), isAdmin ? getLists() : Promise.resolve([])]); }
  catch (e) { view.querySelector("#dash").innerHTML = `<div class="panel empty"><p class="bad">${esc(e.message)}</p></div>`; return; }
  const latest = eds.at(-1), dash = view.querySelector("#dash");
  if (!dash) return;
  view.querySelector("#hLatest").textContent = latest ? `Latest list · ${latest.label}` : "No finalised list yet";
  const pending = lists.filter(l => !l.edition);
  if (!latest) {
    dash.innerHTML = `<div class="panel empty"><h2>Let's get the first list in</h2><p class="mut">Upload and finalise an Active Product List to see brands, molecules and reports here.</p>${isAdmin ? `<a class="btn pri" href="#/lists">Go to Lists</a>` : ""}</div>`;
    return;
  }

  const comps = c.brands.map(b => completeness(c, b));
  const tot = comps.reduce((a, k) => a + k.total, 0), fil = comps.reduce((a, k) => a + k.filled, 0), pct = tot ? Math.round(100 * fil / tot) : 0;
  // brands and SKUs per team
  const byDiv = new Map();
  for (const b of c.brands) for (const p of b.packs) { const d = p.division || "—"; if (!byDiv.has(d)) byDiv.set(d, { skus: 0, brands: new Set() }); const x = byDiv.get(d); x.skus++; x.brands.add(b.name); }
  const divs = [...byDiv].map(([d, x]) => ({ d, skus: x.skus, brands: x.brands.size })).sort((a, b) => b.skus - a.skus || a.d.localeCompare(b.d));
  const smax = Math.max(1, ...divs.map(x => x.skus));

  dash.innerHTML = `<div class="kpis dk">
      <a class="kpi kb" href="#/brands"><small><i class="kdot"></i>Brands</small><div class="v">${c.brands.length}</div></a>
      <a class="kpi ks" href="#/table"><small><i class="kdot"></i>SKUs</small><div class="v">${latest.product_count}</div></a>
      <a class="kpi" href="#/molecules"><small>Molecules</small><div class="v">${c.molecules.size}</div></a>
      ${isAdmin ? `<a class="kpi ${latest.open_issues ? "bad" : ""}" href="#/issues"><small>Open issues · ${esc(latest.label)}</small><div class="v">${latest.open_issues}</div></a>` : ""}
      <a class="kpi" href="#/brands"><small>Brand info filled</small><div class="v">${pct}%</div><span class="bar"><i style="width:${pct}%"></i></span></a>
    </div>
    ${isAdmin && pending.length ? `<div class="msg a hpend">${pending.length} uploaded list${pending.length > 1 ? "s are" : " is"} waiting to be finalised (${pending.map(l => esc(l.label)).join(", ")}). <a href="#/lists">Open Lists</a></div>` : ""}
    <div class="hrow">
      <section class="panel hcard" id="chg"><h2>Changes</h2><p class="mut small">Loading…</p></section>
      <section class="panel hcard"><div class="dethead"><div><h2>Brands &amp; SKUs by team</h2><span class="mut small">${divs.length} teams · most SKUs first · click a team to open it</span></div>
          <div class="legend"><span class="lg b"><i></i>Brands</span><span class="lg s"><i></i>SKUs</span></div></div>
        <div class="tgrid">${[0, 1, 2].map(col => `<div class="tcol">${divs.filter((_, i) => i % 3 === col).map(x => `<a class="trow" href="#/brands?div=${encodeURIComponent(x.d)}" title="${esc(x.d)}: ${x.brands} brands, ${x.skus} SKUs">
            <span class="tn">${esc(x.d)}</span><span class="cap b">${x.brands}</span>
            <span class="twin"><i class="b" style="width:${(100 * x.brands / smax).toFixed(1)}%"></i><i class="s" style="width:${(100 * x.skus / smax).toFixed(1)}%"></i></span>
            <span class="cap s">${x.skus}</span></a>`).join("")}</div>`).join("")}</div></section>
    </div>`;

  // changes since the last month-end before the latest list (or the previous list)
  const base = monthEnds(eds).filter(e => e.edition_date < latest.edition_date).at(-1) || eds.at(-2), pair = base ? [base, latest] : null;
  const chg = dash.querySelector("#chg");
  if (!pair) chg.innerHTML = `<h2>Changes</h2><p class="mut">Changes appear once two lists are finalised.</p>`;
  else compareLists(pair[0].edition_date, pair[1].edition_date).then(r => {
    const t = [["Team moves", r.brandMoves.length], ["Price changes", r.prices.length], ["New SKUs", r.added.length], ["Left the list", r.left.length], ["Pack / SAP changed", r.skuChanged.length], ...(r.replaced.length ? [["New Product IDs", r.replaced.length]] : [])];
    chg.innerHTML = `<div class="dethead"><div><h2>${isMonthEnd(pair[0].edition_date) ? "Since last month-end" : "Since the previous list"}</h2><span class="mut small">${esc(r.fromLabel)} → ${esc(r.toLabel)}</span></div><a class="small" href="#/report">Report →</a></div>
      <div class="clist">${t.map(([l, n]) => `<a href="#/report" class="${n ? "" : "zero"}"><i class="dot" aria-hidden="true"></i><span>${l}</span><b>${n}</b></a>`).join("")}</div>`;
  }).catch(e => { chg.innerHTML = `<h2>Changes</h2><p class="bad">${esc(e.message)}</p>`; });


}

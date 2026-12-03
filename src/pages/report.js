// Monthly report: what changed between two finalised lists
import { $, $$, esc, toast } from "../ui.js";
import { editionsList, monthEnds, compareLists, reportSheets } from "../report.js";
import { book, saveBook } from "../exports.js";
import { logEvent } from "../log.js";

const money = v => v == null ? "—" : "₹" + Number(v).toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const packLabel = p => [p.strength, p.pack].filter(Boolean).join(" · ") || p.pack_name;
const brandLink = b => `<a href="#/brand?b=${encodeURIComponent(b)}">${esc(b)}</a>`;
const S = { mode: "month", from: null, to: null, sec: "moves" };

export async function renderReport(view, me, params) {
  view.innerHTML = `<div class="panel empty"><p class="mut">Loading…</p></div>`;
  let eds; try { eds = await editionsList(); } catch (e) { view.innerHTML = `<div class="panel empty"><p class="bad">${esc(e.message)}</p></div>`; return; }
  if (eds.length < 2) { view.innerHTML = `<div class="panel empty"><h2>Not enough lists yet</h2><p class="mut">The report compares two finalised lists. Finalise at least two on the Lists page.</p><a class="btn pri" href="#/lists">Go to Lists</a></div>`; return; }
  const me_ = monthEnds(eds);

  const pick = () => {
    if (S.mode === "month" && me_.length >= 2) { S.to = me_.at(-1).edition_date; S.from = me_.at(-2).edition_date; }
    else if (S.mode === "latest") { S.to = eds.at(-1).edition_date; S.from = eds.at(-2).edition_date; }
    else { S.to ||= eds.at(-1).edition_date; S.from ||= eds.at(-2).edition_date; }
    if (S.mode === "month" && me_.length < 2) S.mode = "latest", pick();
  };
  pick();

  const shell = () => {
    view.innerHTML = `<div class="pagehead"><div><h1>Monthly report</h1><p class="mut">What changed between two finalised lists: team moves, prices, new and retired SKUs.</p></div>
        <button class="btn pri" id="dl">Download Excel</button></div>
      <div class="filters">
        <div class="seg" role="group" aria-label="Compare"><button class="btn" data-m="month" ${me_.length < 2 ? "disabled title=\"Needs two month-end lists\"" : ""}>Month-end vs previous month-end</button><button class="btn" data-m="latest">Latest vs previous list</button><button class="btn" data-m="custom">Choose lists</button></div>
        <span class="row-gap ${S.mode === "custom" ? "" : "hide"}" id="cust"><select id="from" aria-label="From list">${eds.map(e => `<option value="${e.edition_date}" ${e.edition_date === S.from ? "selected" : ""}>${esc(e.label)}</option>`).join("")}</select><span class="mut">→</span>
          <select id="to" aria-label="To list">${eds.map(e => `<option value="${e.edition_date}" ${e.edition_date === S.to ? "selected" : ""}>${esc(e.label)}</option>`).join("")}</select></span>
      </div>
      <div id="rep"><div class="panel empty"><p class="mut">Comparing…</p></div></div>`;
    $$("[data-m]").forEach(x => { x.classList.toggle("on", x.dataset.m === S.mode); x.onclick = () => { S.mode = x.dataset.m; pick(); shell(); run(); }; });
    $("#from").onchange = e => { S.from = e.target.value; run(); };
    $("#to").onchange = e => { S.to = e.target.value; run(); };
    $("#dl").onclick = () => {
      if (!R) return;
      saveBook(book(reportSheets(R)), `Brand_Intel_Report_${R.fromLabel.replace(/ /g, "")}_to_${R.toLabel.replace(/ /g, "")}.xlsx`);
      logEvent("report.download", "report", `${R.fromLabel} → ${R.toLabel}`); toast("Downloaded");
    };
  };

  let R = null;
  const run = async () => {
    const rep = $("#rep");
    if (S.from >= S.to) { rep.innerHTML = `<div class="panel empty"><p class="bad">Pick an older list on the left and a newer one on the right.</p></div>`; R = null; return; }
    rep.innerHTML = `<div class="panel empty"><p class="mut">Comparing…</p></div>`;
    try { R = await compareLists(S.from, S.to); } catch (e) { rep.innerHTML = `<div class="panel empty"><p class="bad">${esc(e.message)}</p></div>`; return; }
    draw();
  };

  const SECS = [["moves", "Team moves", r => r.brandMoves.length], ["prices", "Price changes", r => r.prices.length], ["added", "New SKUs", r => r.added.length], ["left", "Left the list", r => r.left.length], ["replaced", "New Product IDs", r => r.replaced.length], ["renamed", "Renamed", r => r.renamed.length], ["skuchg", "Pack / SAP changed", r => r.skuChanged.length]];
  const draw = () => {
    const r = R, rep = $("#rep");
    rep.innerHTML = `<section class="rhero"><div><span class="mut small">Comparing</span><h2>${esc(r.fromLabel)} <span class="arrow">→</span> ${esc(r.toLabel)}</h2><span class="mut small">${r.counts.a} SKUs then · ${r.counts.b} now (${r.counts.b - r.counts.a >= 0 ? "+" : ""}${r.counts.b - r.counts.a})</span></div></section>
      <div class="kpis rk">${SECS.map(([k, l, n]) => `<button class="kpi ${S.sec === k ? "sel" : ""} ${n(r) && (k === "moves" || k === "left") ? "warn" : ""}" data-sec="${k}"><small>${l}</small><div class="v">${n(r)}</div></button>`).join("")}</div>
      <div id="sec"></div>`;
    $$("[data-sec]").forEach(x => x.onclick = () => { S.sec = x.dataset.sec; draw(); });
    const el = $("#sec"), table = (head, rows, empty) => `<section class="panel"><div class="scroll"><table class="stack"><thead><tr>${head.map(h => `<th class="${h.startsWith("#") ? "n" : ""}">${esc(h.replace(/^#/, ""))}</th>`).join("")}</tr></thead><tbody>${rows.join("") || `<tr><td colspan="${head.length}" class="mut">${empty}</td></tr>`}</tbody></table></div></section>`;
    if (S.sec === "moves") el.innerHTML = r.brandMoves.length ? `<div class="moves">${r.brandMoves.map(m => `<div class="panel move"><div class="mv-b">${brandLink(m.brand)}<span class="chip ${m.type === "Full move" ? "" : "y"}">${m.type}</span></div>
        <div class="mv-path"><span class="team">${esc(m.from || "—")}</span><span class="arrow" aria-label="moved to">→</span><span class="team to">${esc(m.to || "—")}</span></div>
        <div class="mut small">${m.packs.map(p => esc(packLabel(p)) + " · " + esc(p.product_id)).join("<br>")}</div></div>`).join("")}</div>`
      : `<div class="panel empty"><h2>No team moves</h2><p class="mut">Every brand stayed in the same division between ${esc(r.fromLabel)} and ${esc(r.toLabel)}.</p></div>`;
    else if (S.sec === "prices") el.innerHTML = table(["Brand", "SKU", "Product ID", "Division", "Change"], r.prices.map(p => `<tr><td>${brandLink(p.brand)}</td><td>${esc(p.pack)}</td><td class="mono">${esc(p.id)}</td><td>${esc(p.division || "")}</td>
        <td>${p.changes.map(c => `<div class="pc"><b>${c.field}</b> ${money(c.old)} → <b>${money(c.now)}</b> ${c.pct == null ? "" : `<span class="chip ${c.pct > 0 ? "c" : "g"}">${c.pct > 0 ? "▲" : "▼"} ${Math.abs(c.pct).toFixed(1)}%</span>`}</div>`).join("")}</td></tr>`), "No price changes.");
    else if (S.sec === "added") el.innerHTML = table(["Brand", "SKU", "Product ID", "Division", "SAP", "#MRP"], r.added.map(p => `<tr><td>${brandLink(p.brand)}</td><td>${esc(packLabel(p))}</td><td class="mono">${esc(p.product_id)}</td><td>${esc(p.division || "")}</td><td class="mono">${esc(p.sap)}</td><td class="n">${money(p.mrp)}</td></tr>`), "No new SKUs.");
    else if (S.sec === "left") el.innerHTML = table(["Brand", "SKU", "Product ID", "Division", "SAP"], r.left.map(p => `<tr><td><b>${esc(p.brand)}</b></td><td>${esc(packLabel(p))}</td><td class="mono">${esc(p.product_id)}</td><td>${esc(p.division || "")}</td><td class="mono">${esc(p.sap)}</td></tr>`), "No SKUs left the list.");
    else if (S.sec === "replaced") el.innerHTML = `<p class="note">The composition changed (or the SKU could not be matched), so it got a new permanent Product ID. The old ID is kept as retired.</p>` + table(["Brand", "Old ID", "New ID", "Old SKU name", "New SKU name"], r.replaced.map(x => `<tr><td>${brandLink(x.now.brand)}</td><td class="mono">${esc(x.old.product_id)}</td><td class="mono"><b>${esc(x.now.product_id)}</b></td><td class="mut">${esc(x.old.pack_name)}</td><td>${esc(x.now.pack_name)}</td></tr>`), "No new Product IDs.");
    else if (S.sec === "skuchg") el.innerHTML = `<p class="note">Same brand, formulation, strength and composition, so the SKU kept its Product ID; only the pack size and/or SAP code changed.</p>` + table(["Brand", "Product ID", "Pack", "SAP", "#MRP"], r.skuChanged.map(x => `<tr><td>${brandLink(x.now.brand)}</td><td class="mono">${esc(x.now.product_id)}</td><td>${(x.old.pack || "") !== (x.now.pack || "") ? `<span class="mut">${esc(x.old.pack || "—")}</span> → <b>${esc(x.now.pack || "—")}</b>` : esc(x.now.pack || "")}</td><td class="mono">${String(x.old.sap ?? "") !== String(x.now.sap ?? "") ? `<span class="mut">${esc(x.old.sap || "—")}</span> → <b>${esc(x.now.sap || "—")}</b>` : esc(x.now.sap || "")}</td><td class="n">${(x.old.pack || "") !== (x.now.pack || "") ? `<span class="mut">${money(x.old.mrp)}</span> → ${money(x.now.mrp)}` : money(x.now.mrp)}</td></tr>`), "No pack size or SAP code changes.");
    else el.innerHTML = table(["Product ID", "Old brand name", "New brand name", "SAP"], r.renamed.map(x => `<tr><td class="mono">${esc(x.now.product_id)}</td><td class="mut">${esc(x.old.brand)}</td><td>${brandLink(x.now.brand)}</td><td class="mono">${esc(x.now.sap)}</td></tr>`), "No brands renamed.");
  };

  shell();
  run();
}

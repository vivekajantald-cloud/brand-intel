import { supabase } from "../supabase.js";
import { $, esc, toast, fmtDateTime } from "../ui.js";
import { actionLabel, logEvent, ACTION_LABELS } from "../log.js";
import * as XLSX from "xlsx";

const PAGE = 200;

function detailText(r) {
  const d = r.details || {}; const parts = [];
  for (const [k, v] of Object.entries(d)) parts.push(Array.isArray(v) && v.length === 2 ? `${k}: ${v[0]} → ${v[1]}` : `${k}: ${typeof v === "object" ? JSON.stringify(v) : v}`);
  return parts.join(" · ");
}

export async function renderActivity(view) {
  const today = new Date().toISOString().slice(0, 10), weekAgo = new Date(Date.now() - 6 * 864e5).toISOString().slice(0, 10);
  view.innerHTML = `<div class="pagehead"><div><h1>Activity log</h1><p class="mut">Every sign-in and change, recorded by the database. Entries can't be edited or deleted.</p></div><button class="btn" id="exp">Export to Excel</button></div>
    <div class="filters"><select id="fu"><option value="">Everyone</option></select><select id="fa"><option value="">All actions</option>${Object.entries(ACTION_LABELS).map(([k, l]) => `<option value="${k}">${esc(l)}</option>`).join("")}</select>
    <label class="tog">From <input type="date" id="d1" value="${weekAgo}"></label><label class="tog">To <input type="date" id="d2" value="${today}"></label></div>
    <div class="mut small" id="count"></div>
    <div class="panel scroll"><table class="stack"><thead><tr><th>When</th><th>Who</th><th>Action</th><th>On</th><th>Details</th></tr></thead><tbody id="rows"></tbody></table></div>
    <div class="center"><button class="btn hide" id="more">Show more</button></div>`;
  const { data: people } = await supabase.from("profiles").select("id, user_code, full_name").order("user_code");
  const names = Object.fromEntries((people || []).map(p => [p.id, p.full_name || p.user_code]));
  $("#fu").innerHTML += (people || []).map(p => `<option value="${p.id}">${esc(p.full_name || p.user_code)} (${esc(p.user_code)})</option>`).join("");
  let rows = [], from = 0;

  const query = (rangeFrom, rangeTo) => {
    let q = supabase.from("activity_log").select("id, at, user_id, user_code, action, entity, entity_id, details", { count: "exact" }).order("at", { ascending: false });
    const u = $("#fu").value, a = $("#fa").value, d1 = $("#d1").value, d2 = $("#d2").value;
    if (u) q = q.eq("user_id", u); if (a) q = q.eq("action", a);
    if (d1) q = q.gte("at", new Date(d1 + "T00:00:00").toISOString());
    if (d2) q = q.lt("at", new Date(new Date(d2 + "T00:00:00").getTime() + 864e5).toISOString());
    return q.range(rangeFrom, rangeTo);
  };
  const load = async (append = false) => {
    if (!append) { from = 0; rows = []; }
    const { data, error, count } = await query(from, from + PAGE - 1);
    if (error) { $("#rows").innerHTML = `<tr><td colspan="5" class="bad">${esc(error.message)}</td></tr>`; return; }
    rows = rows.concat(data); from += data.length;
    $("#count").textContent = `${count ?? rows.length} entr${count === 1 ? "y" : "ies"}`;
    $("#rows").innerHTML = rows.map(r => `<tr><td class="mono nowrap">${fmtDateTime(r.at)}</td><td><b>${esc(names[r.user_id] || r.user_code || "system")}</b></td><td>${esc(actionLabel(r.action))}</td><td class="mono">${esc(r.entity_id || "")}</td><td class="mut">${esc(detailText(r))}</td></tr>`).join("") || `<tr><td colspan="5" class="mut">Nothing in this period.</td></tr>`;
    $("#more").classList.toggle("hide", !(count && from < count));
  };
  ["fu", "fa", "d1", "d2"].forEach(id => $("#" + id).onchange = () => load());
  $("#more").onclick = () => load(true);
  $("#exp").onclick = async () => {
    const all = []; let f = 0;
    for (;;) { const { data, error } = await query(f, f + 999); if (error) { toast(error.message, "bad"); return; } all.push(...data); if (data.length < 1000) break; f += 1000; }
    const ws = XLSX.utils.json_to_sheet(all.map(r => ({ When: new Date(r.at).toLocaleString("en-IN"), Who: names[r.user_id] || r.user_code || "system", "User ID": r.user_code || "", Action: actionLabel(r.action), On: r.entity_id || "", Details: detailText(r) })));
    const wb = XLSX.utils.book_new(); XLSX.utils.book_append_sheet(wb, ws, "Activity");
    XLSX.writeFile(wb, `Brand_Intel_Activity_${$("#d1").value}_to_${$("#d2").value}.xlsx`);
    logEvent("log.export", "log", null, { rows: all.length });
  };
  await load();
}

// Brand Intel — app shell: sign-in, top menu, pages
import { supabase, configured } from "./supabase.js";
import { $, $$, esc, toast, dialog, logo } from "./ui.js";
import { loadProfile, changePassword, signOut } from "./auth.js";
import { logEvent } from "./log.js";
import { renderLogin } from "./pages/login.js";
import { renderHome } from "./pages/home.js";
import { renderUsers } from "./pages/users.js";
import { renderActivity } from "./pages/activity.js";
import { renderLists } from "./pages/lists.js";
import { renderIssues } from "./pages/issues.js";
import { renderTable } from "./pages/table.js";
import { renderFormulations } from "./pages/formulations.js";
import { renderBrands, renderFormulationsView } from "./pages/brands.js";
import { renderBrand } from "./pages/brand.js";
import { renderMolecules, renderMolecule } from "./pages/molecules.js";
import { renderFields } from "./pages/fields.js";
import { renderReport } from "./pages/report.js";
import { renderMap } from "./pages/map.js";
import { renderFill } from "./pages/fill.js";
import { initSearch } from "./search.js";

const app = $("#app");
let me = null;

// light / dark
const theme = localStorage.getItem("bi.theme"); if (theme) document.documentElement.dataset.theme = theme;

// icons: simple 24px line drawings
const I = {
  home: '<path d="M3 11l9-7 9 7v9h-6v-6H9v6H3z"/>',
  lists: '<rect x="4" y="3" width="16" height="18" rx="3"/><path d="M8 8h8M8 12h8M8 16h5"/>',
  issues: '<path d="M12 3l9.5 17h-19z"/><path d="M12 10v4.5M12 17.5v.01"/>',
  table: '<rect x="3" y="4" width="18" height="16" rx="3"/><path d="M3 10h18M9 4v16"/>',
  brands: '<rect x="3" y="8" width="18" height="8" rx="4"/><path d="M12 8v8"/>',
  molecules: '<circle cx="6" cy="7" r="2.6"/><circle cx="18" cy="7" r="2.6"/><circle cx="12" cy="18" r="2.6"/><path d="M8.3 8.6l2.4 7M15.7 8.6l-2.4 7M8.6 7h6.8"/>',
  report: '<path d="M4 20V10M10 20V4M16 20v-7M22 20H2"/>',
  forms: '<rect x="7" y="2.5" width="10" height="4" rx="1.2"/><path d="M8 6.5h8v3.5l1.5 2V20a1.5 1.5 0 01-1.5 1.5H8A1.5 1.5 0 016.5 20v-8L8 10z"/><path d="M6.5 14.5h11"/>',
  map: '<rect x="3" y="3" width="5" height="5" rx="1.5"/><rect x="10" y="3" width="5" height="5" rx="1.5"/><rect x="17" y="3" width="4" height="5" rx="1.5"/><rect x="3" y="10" width="5" height="5" rx="1.5"/><rect x="10" y="10" width="5" height="5" rx="1.5"/><rect x="3" y="17" width="5" height="4" rx="1.5"/>',
  data: '<ellipse cx="12" cy="5.5" rx="8" ry="3"/><path d="M4 5.5v6c0 1.7 3.6 3 8 3s8-1.3 8-3v-6M4 11.5v6c0 1.7 3.6 3 8 3s8-1.3 8-3v-6"/>',
  admin: '<circle cx="12" cy="12" r="3"/><path d="M12 2.5v3M12 18.5v3M4.2 6.2l2.1 2.1M17.7 15.7l2.1 2.1M2.5 12h3M18.5 12h3M4.2 17.8l2.1-2.1M17.7 8.3l2.1-2.1"/>',
  fill: '<path d="M12 3v12M7.5 10.5L12 15l4.5-4.5"/><path d="M4 17v2.5A1.5 1.5 0 005.5 21h13a1.5 1.5 0 001.5-1.5V17"/>',
  search: '<circle cx="11" cy="11" r="7"/><path d="M20 20l-3.5-3.5"/>',
  "admin/users": '<circle cx="9" cy="8" r="3.5"/><path d="M2.5 20c.8-3.6 3.4-5.5 6.5-5.5s5.7 1.9 6.5 5.5"/><path d="M16 4.5a3.5 3.5 0 010 7M18.5 14.8c1.6.8 2.6 2.5 3 5.2"/>',
  "admin/fields": '<rect x="4" y="3" width="16" height="18" rx="3"/><path d="M8 8h3M8 12h3M8 16h3M14 8h2M14 12h2M14 16h2"/>',
  "admin/formulations": '<path d="M9 3h6M10 3v6L4.5 19a1.5 1.5 0 001.3 2h12.4a1.5 1.5 0 001.3-2L14 9V3"/><path d="M7 15h10"/>',
  "admin/activity": '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
};
const icon = id => `<svg viewBox="0 0 24 24" aria-hidden="true">${I[id] || ""}</svg>`;
// always visible
const NAV = [
  { id: "home", label: "Home" },
  { id: "brands", label: "Brands" },
  { id: "molecules", label: "Molecules" },
  { id: "forms", label: "Formulations" },
  { id: "map", label: "Molecule - Team Roster" },
];
// tucked into fly-out groups
const GROUPS = [
  { id: "data", label: "Data", items: [
    { id: "table", label: "Full table", desc: "Every SKU, one row per ingredient" },
    { id: "issues", label: "Issues", desc: "Fix what couldn't be split cleanly" },
    { id: "report", label: "Report", desc: "Team moves, price changes, new and retired SKUs" },
    { id: "lists", label: "Lists", desc: "Upload and finalise the product lists" },
    { id: "fill", label: "Fill with AI", desc: "Download missing info, fill it with an AI tool, upload it back" }] },
  { id: "admin", label: "Admin", admin: true, items: [
    { id: "admin/users", label: "Users", desc: "Logins and roles" },
    { id: "admin/fields", label: "Brand fields", desc: "What trainers fill in for brands" },
    { id: "admin/formulations", label: "Form words", desc: "Words that identify a formulation, and their full names" },
    { id: "admin/activity", label: "Activity", desc: "Who did what, and when" }] },
];

function route() { const h = location.hash.replace(/^#\/?/, "") || "home"; const [r, q] = h.split("?"); return { r, params: new URLSearchParams(q || "") }; }

async function boot() {
  if (!configured) { app.innerHTML = `<div class="center-screen"><div class="panel pad"><h1>Brand Intel</h1><p class="bad">Supabase keys are missing in .env.local.</p></div></div>`; return; }
  const { data: { session } } = await supabase.auth.getSession();
  if (!session) { renderLogin(app, boot); return; }
  try { me = await loadProfile(); } catch (e) { toast(e.message, "bad"); }
  if (!me || !me.active) { await signOut(); renderLogin(app, boot); if (me && !me.active) toast("This login has been deactivated. Please contact your Admin.", "bad"); return; }
  if (!sessionStorage.getItem("bi.logged")) { sessionStorage.setItem("bi.logged", "1"); logEvent("session.open"); }
  shell(); render();
}

function shell() {
  const isAdmin = me.role === "admin", nm = me.full_name || me.user_code;
  const item = n => `<a class="ri ${n.soon ? "soon" : ""}" href="#/${n.id}" data-r="${n.id}" title="${n.soon ? `${n.label} — arrives in ${n.soon}` : n.label}">${icon(n.id)}<span>${n.label}</span>${n.soon ? `<span class="ph">${n.soon}</span>` : ""}</a>`;
  app.innerHTML = `<div class="app">
    <nav class="rail" aria-label="Main">
      <a class="home-logo" href="#/home" aria-label="Brand Intel home">${logo(48)}</a>
      ${NAV.map(item).join("")}
      <span class="sep"></span>
      ${GROUPS.filter(g => !g.admin || isAdmin).map(g => `<div class="dd grp" data-g="${g.id}"><button class="ri ddb" data-grp="${g.id}" aria-haspopup="true" aria-expanded="false" title="${g.label}">${icon(g.id)}<span>${g.label}</span><i class="caret" aria-hidden="true"></i></button>
        <div class="ddm fly" role="menu" aria-label="${g.label}"><div class="ddh"><b class="nm">${g.label}</b></div>${g.items.map(n => `<a class="fi" role="menuitem" href="#/${n.id}" data-r="${n.id}">${icon(n.id)}<span><b>${n.label}</b><small>${n.desc}</small></span></a>`).join("")}</div></div>`).join("")}
      <div class="foot dd up"><button class="av ddb" aria-haspopup="true" aria-label="Your account">${esc(nm.slice(0, 1).toUpperCase())}</button>
        <div class="ddm"><div class="ddh"><b class="nm">${esc(nm)}</b>Signed in as <b class="mono">${esc(me.user_code)}</b> · <span class="chip ${isAdmin ? "" : "n"}">${isAdmin ? "Admin" : "Trainer"}</span></div><a href="#" id="mPw">Change password</a><a href="#" id="mTheme">Switch light / dark</a><a href="#" id="mOut">Log out</a></div></div>
    </nav>
    <main class="content"><div class="wrap" id="view"></div></main></div>`;
  const closeAll = () => $$(".dd").forEach(x => { x.classList.remove("open"); $(".ddb", x)?.setAttribute("aria-expanded", "false"); });
  $$(".dd").forEach(d => { const b = $(".ddb", d); b.onclick = e => {
    e.stopPropagation(); const o = d.classList.contains("open"); closeAll(); if (o) return;
    d.classList.add("open"); b.setAttribute("aria-expanded", "true");
    if (d.classList.contains("grp")) {          // place the fly-out next to its button
      const m = $(".ddm", d), r = b.getBoundingClientRect(), narrow = matchMedia("(max-width:760px)").matches;
      if (narrow) { m.style.left = Math.max(10, Math.min(r.left, innerWidth - m.offsetWidth - 10)) + "px"; m.style.top = (r.bottom + 8) + "px"; }
      else { m.style.left = (r.right + 14) + "px"; m.style.top = Math.max(10, Math.min(r.top - 8, innerHeight - m.offsetHeight - 10)) + "px"; }
    }
  }; });
  document.onclick = closeAll;
  document.addEventListener("keydown", e => { if (e.key === "Escape") closeAll(); });
  $("#mPw").onclick = e => { e.preventDefault(); dialog({ title: "Change your password", ok: "Change password",
    fields: [{ name: "p1", label: "New password", type: "password", placeholder: "at least 6 characters" }, { name: "p2", label: "Type it again", type: "password" }],
    onOk: async v => { if (v.p1 !== v.p2) throw new Error("The two passwords don't match."); await changePassword(v.p1); await logEvent("password.change", "user", me.user_code); toast("Password changed"); } }); };
  $("#mTheme").onclick = e => { e.preventDefault(); const cur = document.documentElement.dataset.theme || (matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light"); const n = cur === "dark" ? "light" : "dark"; document.documentElement.dataset.theme = n; localStorage.setItem("bi.theme", n); };
  $("#mOut").onclick = async e => { e.preventDefault(); await logEvent("logout"); sessionStorage.removeItem("bi.logged"); await signOut(); location.hash = ""; boot(); };
}

function render() {
  const { r, params } = route(), view = $("#view"); if (!view) return;
  const navR = r === "brand" ? "brands" : r === "molecule" ? "molecules" : r;
  $$("[data-r]").forEach(a => { const on = a.dataset.r === navR; a.classList.toggle("on", on); if (on) a.setAttribute("aria-current", "page"); else a.removeAttribute("aria-current"); });
  $$("[data-grp]").forEach(b => b.classList.toggle("on", GROUPS.find(g => g.id === b.dataset.grp).items.some(n => n.id === navR)));
  if (r.startsWith("admin/") && me.role !== "admin") { location.hash = "#/home"; return; }
  if (r === "admin/users") return renderUsers(view, me);
  if (r === "admin/activity") return renderActivity(view);
  if (r === "admin/formulations") return renderFormulations(view);
  if (r === "admin/fields") return renderFields(view);
  if (r === "brands") return renderBrands(view, me, params);
  if (r === "forms") return renderFormulationsView(view, me, params);
  if (r === "brand") return renderBrand(view, me, params);
  if (r === "molecules") return renderMolecules(view, me);
  if (r === "molecule") return renderMolecule(view, me, params);
  if (r === "report") return renderReport(view, me, params);
  if (r === "map") return renderMap(view, me, params);
  if (r === "fill") return renderFill(view, me);
  if (r === "lists") return renderLists(view, me);
  if (r === "issues") return renderIssues(view, me, params);
  if (r === "table") return renderTable(view, me, params);
  const soon = NAV.find(n => n.id === r && n.soon);
  if (soon) { view.innerHTML = `<div class="panel empty"><h2>${soon.label}</h2><p class="mut">This part arrives in ${soon.soon}.</p></div>`; return; }
  renderHome(view, me);
}

initSearch();
window.addEventListener("hashchange", () => { if (me) render(); });
supabase?.auth.onAuthStateChange(ev => { if (ev === "SIGNED_OUT" && me) { me = null; renderLogin(app, boot); } });
boot();

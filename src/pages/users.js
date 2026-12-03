import { supabase } from "../supabase.js";
import { $, $$, esc, toast, dialog, fmtDateTime } from "../ui.js";

async function call(action, payload) {
  const { data, error } = await supabase.functions.invoke("admin-users", { body: { action, ...payload } });
  if (error) {
    let msg = error.message;
    try { const b = await error.context?.json?.(); if (b?.error) msg = b.error; } catch (e) {}
    if (/Failed to send|not found|404/i.test(msg)) msg = "The admin-users function isn't set up yet in Supabase (see the setup steps).";
    throw new Error(msg);
  }
  if (data?.error) throw new Error(data.error);
  return data;
}

export async function renderUsers(view, me) {
  view.innerHTML = `<div class="pagehead"><div><h1>Users</h1><p class="mut">Create logins for your team, reset passwords and choose who is Admin.</p></div><button class="btn pri" id="add">+ Add user</button></div>
    <div class="filters"><input type="search" id="q" placeholder="Search name or User ID"><select id="fr"><option value="">All roles</option><option value="admin">Admin</option><option value="trainer">Trainer</option></select><select id="fa"><option value="">Active and inactive</option><option value="1" selected>Active only</option><option value="0">Inactive only</option></select></div>
    <div class="panel scroll"><table class="stack"><thead><tr><th>Name</th><th>User ID</th><th>Role</th><th>Status</th><th>Created</th><th></th></tr></thead><tbody id="rows"><tr><td colspan="6" class="mut">Loading…</td></tr></tbody></table></div>`;
  let users = [];
  const load = async () => {
    const { data, error } = await supabase.from("profiles").select("id, user_code, full_name, role, active, created_at").order("created_at");
    if (error) { $("#rows").innerHTML = `<tr><td colspan="6" class="bad">${esc(error.message)}</td></tr>`; return; }
    users = data; draw();
  };
  const draw = () => {
    const q = $("#q").value.trim().toLowerCase(), fr = $("#fr").value, fa = $("#fa").value;
    const list = users.filter(u => (!q || u.user_code.includes(q) || u.full_name.toLowerCase().includes(q)) && (!fr || u.role === fr) && (fa === "" || String(+u.active) === fa));
    $("#rows").innerHTML = list.map(u => `<tr>
      <td><b>${esc(u.full_name || "—")}</b>${u.id === me.id ? ` <span class="chip n">you</span>` : ""}</td>
      <td class="mono">${esc(u.user_code)}</td>
      <td><span class="chip ${u.role === "admin" ? "" : "n"}">${u.role === "admin" ? "Admin" : "Trainer"}</span></td>
      <td><span class="chip ${u.active ? "g" : "c"}">${u.active ? "Active" : "Inactive"}</span></td>
      <td class="mut">${fmtDateTime(u.created_at)}</td>
      <td><div class="rowact">${u.id === me.id ? "" : `<button class="btn sm" data-a="pw" data-id="${u.id}">Reset password</button><button class="btn sm" data-a="edit" data-id="${u.id}">Edit</button><button class="btn sm ${u.active ? "danger-ghost" : ""}" data-a="active" data-id="${u.id}">${u.active ? "Deactivate" : "Activate"}</button>`}</div></td></tr>`).join("") || `<tr><td colspan="6" class="mut">No users match.</td></tr>`;
    $$("[data-a]", view).forEach(b => b.onclick = () => act(b.dataset.a, users.find(u => u.id === b.dataset.id)));
  };
  const act = (a, u) => {
    if (a === "pw") dialog({ title: `Reset password · ${u.full_name || u.user_code}`, body: "They can change it later from their own menu.", ok: "Reset",
      fields: [{ name: "pw", label: "New password", value: "", placeholder: "at least 6 characters" }],
      onOk: async v => { await call("reset_password", { id: u.id, password: v.pw }); toast("Password reset"); } });
    if (a === "edit") dialog({ title: `Edit ${u.user_code}`, ok: "Save",
      fields: [{ name: "full_name", label: "Full name", value: u.full_name }, { name: "role", label: "Role", type: "select", value: u.role, options: [{ value: "trainer", label: "Trainer" }, { value: "admin", label: "Admin" }] }],
      onOk: async v => { if (v.full_name.trim() !== u.full_name) await call("set_name", { id: u.id, full_name: v.full_name }); if (v.role !== u.role) await call("set_role", { id: u.id, role: v.role }); toast("Saved"); await load(); } });
    if (a === "active") dialog({ title: `${u.active ? "Deactivate" : "Activate"} ${u.full_name || u.user_code}?`, ok: u.active ? "Deactivate" : "Activate", danger: u.active,
      body: u.active ? "They won't be able to sign in. Their past activity stays in the log." : "They'll be able to sign in again with their existing password.",
      onOk: async () => { await call("set_active", { id: u.id, active: !u.active }); toast(u.active ? "Deactivated" : "Activated"); await load(); } });
  };
  $("#add").onclick = () => dialog({ title: "Add user", ok: "Create login",
    fields: [
      { name: "full_name", label: "Full name", placeholder: "Ravi Kumar" },
      { name: "user_code", label: "User ID (used to sign in)", placeholder: "ravi", help: "Letters, numbers, dot, dash or underscore. No spaces." },
      { name: "password", label: "Starting password", placeholder: "at least 6 characters" },
      { name: "role", label: "Role", type: "select", value: "trainer", options: [{ value: "trainer", label: "Trainer" }, { value: "admin", label: "Admin" }] }],
    onOk: async v => { if (!v.full_name.trim()) throw new Error("Enter the person's name."); await call("create", v); toast(`Login created for ${v.user_code.trim().toLowerCase()}`); await load(); } });
  ["q", "fr", "fa"].forEach(id => $("#" + id).oninput = draw);
  await load();
}

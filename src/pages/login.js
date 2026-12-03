import { $, esc, logo } from "../ui.js";
import { signIn } from "../auth.js";
import { supabase } from "../supabase.js";
import { logEvent } from "../log.js";
import { blister } from "./home.js";

export function renderLogin(app, onDone) {
  app.innerHTML = `<div class="login">
    <section class="login-art" aria-hidden="true">
      <div class="login-brand">${logo(44)}<b>Brand Intel</b></div>
      <div class="blister" style="--cols:4">${blister(12, 5)}</div>
      <p>Every product, separated into its ingredients — with every doubt flagged, never guessed.</p>
    </section>
    <section class="login-form">
      <form class="panel" id="lf" novalidate>
        <h1>Sign in</h1>
        <p class="mut">Use the User ID and password your Admin gave you.</p>
        <label class="fld"><span>User ID</span><input name="uid" autocomplete="username" autocapitalize="off" spellcheck="false" required></label>
        <label class="fld"><span>Password</span><input name="pw" type="password" autocomplete="current-password" required></label>
        <div class="err" role="alert"></div>
        <button class="btn pri wide" type="submit">Sign in</button>
        <p class="mut small">Forgot your password? Ask your Admin to reset it.</p>
      </form>
    </section></div>`;
  supabase.rpc("needs_setup").then(({ data }) => { if (data === true) renderSetup(onDone); });
  const f = $("#lf"), err = $(".err", f);
  $("input[name=uid]", f).focus();
  f.onsubmit = async e => {
    e.preventDefault(); err.textContent = "";
    const uid = f.uid.value.trim(), pw = f.pw.value;
    if (!uid || !pw) { err.textContent = "Enter your User ID and password."; return; }
    const b = $("button", f); b.disabled = true; b.textContent = "Signing in…";
    try { await signIn(uid, pw); await logEvent("login"); sessionStorage.setItem("bi.logged", "1"); onDone(); }
    catch (ex) { err.textContent = ex.message; b.disabled = false; b.textContent = "Sign in"; }
  };
}

// One-time screen: shown only while no login exists. Creates the first Admin.
function renderSetup(onDone) {
  const box = $(".login-form");
  box.innerHTML = `<form class="panel" id="sf" novalidate>
    <span class="chip">First-time setup</span>
    <h1 style="margin-top:10px">Create the first Admin</h1>
    <p class="mut">This screen appears only once. After this, everyone signs in with their User ID and password.</p>
    <label class="fld"><span>Your name</span><input name="name" autocomplete="name" required></label>
    <label class="fld"><span>User ID (you'll sign in with this)</span><input name="uid" autocapitalize="off" spellcheck="false" placeholder="vivek" required><small class="mut">Letters, numbers, dot, dash or underscore. No spaces.</small></label>
    <label class="fld"><span>Password</span><input name="pw" type="password" autocomplete="new-password" required></label>
    <label class="fld"><span>Type the password again</span><input name="pw2" type="password" autocomplete="new-password" required></label>
    <div class="err" role="alert"></div>
    <button class="btn pri wide" type="submit">Create Admin and sign in</button></form>`;
  const f = $("#sf"), err = $(".err", f); f.name.focus();
  f.onsubmit = async e => {
    e.preventDefault(); err.textContent = "";
    const name = f.name.value.trim(), uid = f.uid.value.trim().toLowerCase(), pw = f.pw.value;
    if (!name || !uid || !pw) { err.textContent = "Fill in all fields."; return; }
    if (pw !== f.pw2.value) { err.textContent = "The two passwords don't match."; return; }
    const b = $("button", f); b.disabled = true; b.textContent = "Creating…";
    try {
      const { data, error } = await supabase.functions.invoke("admin-users", { body: { action: "bootstrap", full_name: name, user_code: uid, password: pw } });
      let msg = data?.error; if (error) { msg = error.message; try { const j = await error.context?.json?.(); if (j?.error) msg = j.error; } catch (x) {} }
      if (msg) throw new Error(msg);
      await signIn(uid, pw); await logEvent("login"); sessionStorage.setItem("bi.logged", "1"); onDone();
    } catch (ex) { err.textContent = ex.message; b.disabled = false; b.textContent = "Create Admin and sign in"; }
  };
}

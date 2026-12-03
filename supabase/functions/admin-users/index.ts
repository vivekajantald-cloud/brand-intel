// Brand Intel · Edge Function "admin-users"
// Lets an Admin create logins, reset passwords, change roles and (de)activate users.
// The secret key never leaves Supabase: it is read from the function's environment.
import { createClient } from "npm:@supabase/supabase-js@2";

const DOMAIN = "brandintel.app"; // User ID "ravi" signs in as ravi@brandintel.app behind the scenes
const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, "Content-Type": "application/json" } });

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  try {
    const url = Deno.env.get("SUPABASE_URL")!;
    const secret = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? Deno.env.get("SUPABASE_SECRET_KEY");
    const anon = Deno.env.get("SUPABASE_ANON_KEY") ?? Deno.env.get("SUPABASE_PUBLISHABLE_KEY");
    if (!secret || !anon) return json({ error: "Server keys are not available to the function." }, 500);

    const adminClient = createClient(url, secret, { auth: { persistSession: false } });
    const body = await req.json();
    const action = String(body.action ?? "");
    const checkNew = (code: string, password: string) => {
      if (!/^[a-z0-9._-]{3,40}$/.test(code)) return "User ID: 3–40 letters, numbers, dot, dash or underscore, no spaces.";
      if (password.length < 6) return "Password must be at least 6 characters.";
      return "";
    };

    // One-time setup: creates the first Admin, only while no login exists at all
    if (action === "bootstrap") {
      const { count } = await adminClient.from("profiles").select("id", { count: "exact", head: true });
      if ((count ?? 0) > 0) return json({ error: "Setup is already done. Please sign in." }, 400);
      const code = String(body.user_code ?? "").trim().toLowerCase(), password = String(body.password ?? "");
      const bad = checkNew(code, password); if (bad) return json({ error: bad }, 400);
      const { error } = await adminClient.auth.admin.createUser({
        email: `${code}@${DOMAIN}`, password, email_confirm: true,
        user_metadata: { user_code: code, full_name: String(body.full_name ?? "").trim(), role: "admin" },
      });
      if (error) return json({ error: error.message }, 400);
      return json({ ok: true });
    }

    const token = (req.headers.get("Authorization") ?? "").replace(/^Bearer\s+/i, "");
    if (!token) return json({ error: "Please sign in again." }, 401);
    // acts as the signed-in person, so the database logs them as the one making the change
    const asCaller = createClient(url, anon, { global: { headers: { Authorization: `Bearer ${token}` } }, auth: { persistSession: false } });

    const { data: who, error: whoErr } = await adminClient.auth.getUser(token);
    if (whoErr || !who?.user) return json({ error: "Please sign in again." }, 401);
    const { data: me } = await adminClient.from("profiles").select("id, role, active").eq("id", who.user.id).single();
    if (!me || me.role !== "admin" || !me.active) return json({ error: "Only an Admin can manage users." }, 403);

    const log = (a: string, code: string, details: Record<string, unknown> = {}) =>
      asCaller.rpc("log_event", { p_action: a, p_entity: "user", p_entity_id: code, p_details: details });
    const target = async (id: string) => {
      const { data } = await adminClient.from("profiles").select("id, user_code, role, active").eq("id", id).single();
      if (!data) throw new Error("User not found.");
      return data;
    };

    if (action === "create") {
      const code = String(body.user_code ?? "").trim().toLowerCase();
      const password = String(body.password ?? "");
      const role = body.role === "admin" ? "admin" : "trainer";
      const bad = checkNew(code, password); if (bad) return json({ error: bad }, 400);
      const { data: exists } = await adminClient.from("profiles").select("id").eq("user_code", code).maybeSingle();
      if (exists) return json({ error: `User ID "${code}" is already taken.` }, 400);
      const { data, error } = await adminClient.auth.admin.createUser({
        email: `${code}@${DOMAIN}`, password, email_confirm: true,
        user_metadata: { user_code: code, full_name: String(body.full_name ?? "").trim(), role, created_by: me.id },
      });
      if (error) return json({ error: error.message }, 400);
      return json({ ok: true, id: data.user?.id });
    }

    if (action === "reset_password") {
      const t = await target(String(body.id));
      const password = String(body.password ?? "");
      if (password.length < 6) return json({ error: "Password must be at least 6 characters." }, 400);
      const { error } = await adminClient.auth.admin.updateUserById(t.id, { password });
      if (error) return json({ error: error.message }, 400);
      await log("user.password_reset", t.user_code);
      return json({ ok: true });
    }

    if (action === "set_active") {
      const t = await target(String(body.id));
      if (t.id === me.id) return json({ error: "You can't deactivate your own login." }, 400);
      const active = Boolean(body.active);
      const { error } = await asCaller.from("profiles").update({ active }).eq("id", t.id);
      if (error) return json({ error: error.message }, 400);
      await adminClient.auth.admin.updateUserById(t.id, { ban_duration: active ? "none" : "876000h" });
      return json({ ok: true });
    }

    if (action === "set_role") {
      const t = await target(String(body.id));
      if (t.id === me.id) return json({ error: "You can't change your own role." }, 400);
      const role = body.role === "admin" ? "admin" : "trainer";
      const { error } = await asCaller.from("profiles").update({ role }).eq("id", t.id);
      if (error) return json({ error: error.message }, 400);
      return json({ ok: true });
    }

    if (action === "set_name") {
      const t = await target(String(body.id));
      const { error } = await asCaller.from("profiles").update({ full_name: String(body.full_name ?? "").trim() }).eq("id", t.id);
      if (error) return json({ error: error.message }, 400);
      return json({ ok: true });
    }

    return json({ error: "Unknown action." }, 400);
  } catch (e) {
    return json({ error: e instanceof Error ? e.message : String(e) }, 500);
  }
});

import { supabase } from "./supabase.js";

export const DOMAIN = "brandintel.app"; // must match the Edge Function
export const idToEmail = id => `${String(id).trim().toLowerCase()}@${DOMAIN}`;

export async function signIn(userId, password) {
  const { data, error } = await supabase.auth.signInWithPassword({ email: idToEmail(userId), password });
  if (error) throw new Error(/invalid|credentials/i.test(error.message) ? "User ID or password is wrong." : /banned/i.test(error.message) ? "This login has been deactivated. Please contact your Admin." : error.message);
  return data.session;
}

export async function loadProfile() {
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return null;
  const { data, error } = await supabase.from("profiles").select("id, user_code, full_name, role, active").eq("id", user.id).single();
  if (error) throw new Error("Couldn't load your profile: " + error.message);
  return data;
}

export async function changePassword(newPassword) {
  if (newPassword.length < 6) throw new Error("Password must be at least 6 characters.");
  const { error } = await supabase.auth.updateUser({ password: newPassword });
  if (error) throw new Error(error.message);
}

export async function signOut() { await supabase.auth.signOut(); }

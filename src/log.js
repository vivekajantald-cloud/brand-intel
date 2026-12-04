import { supabase } from "./supabase.js";

// Adds one entry to the activity log as the signed-in user. Never blocks the app if it fails.
export async function logEvent(action, entity = null, entityId = null, details = {}) {
  try { await supabase.rpc("log_event", { p_action: action, p_entity: entity, p_entity_id: entityId, p_details: details }); }
  catch (e) { console.warn("log failed", e); }
}

export const ACTION_LABELS = {
  "login": "Logged in", "session.open": "Opened the app", "logout": "Logged out",
  "password.change": "Changed own password", "user.create": "Created a login", "user.update": "Changed a login",
  "user.password_reset": "Reset a password", "log.export": "Exported the activity log",
  "upload": "Uploaded a list", "edition.finalise": "Finalised a list", "edition.download": "Downloaded a finalised list", "table.download": "Downloaded the full table",
  "fix.name.save": "Fixed an SKU name", "fix.name.remove": "Removed an SKU name fix", "fix.comp.save": "Fixed an ingredient split", "fix.comp.remove": "Removed an ingredient split fix",
  "issue.ok": "Marked an issue OK", "issue.reopen": "Reopened an issue", "settings.change": "Changed formulation settings",
  "report.download": "Downloaded a monthly report", "fill.download": "Downloaded a fill-in file", "fill.import": "Imported filled-in info", "brandinfo.save": "Saved brand info", "brandinfo.clear": "Cleared brand info",
  "field.add": "Added a brand field", "field.edit": "Changed a brand field", "field.archive": "Archived a brand field", "field.restore": "Restored a brand field", "field.delete": "Deleted a brand field",
  "molecule.merge": "Merged molecule names", "molecule.unmerge": "Undid a molecule merge", "molecule.rename": "Renamed a molecule", "molecule.reset": "Reset a molecule",
  "molecule.download": "Downloaded the molecule list", "molecule.spelling.check": "Ran the spelling check", "molecule.spelling.accept": "Accepted a spelling correction",
  "molecule.spelling.keep": "Kept a molecule spelling", "molecule.spelling.edit": "Typed a molecule spelling", "molecule.spelling.undo": "Undid a spelling decision",
  "molecule.spelling.fill": "Downloaded the spelling fill-in file", "molecule.spelling.import": "Imported the spelling fill-in file", "molecule.spelling.accept_all": "Accepted all safe spelling suggestions",
};
export const actionLabel = a => ACTION_LABELS[a] || a;

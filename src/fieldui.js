// Inputs and display for brand fields of every type
import { esc, fmtDateTime } from "./ui.js";
import { isFilled } from "./brands.js";

const opts = f => Array.isArray(f.options) ? f.options : [];

export function fieldInput(f, value, id) {
  const n = `name="${id}" id="${id}"`, v = value ?? "";
  switch (f.type) {
    case "longtext": return `<textarea ${n} rows="3">${esc(v)}</textarea>`;
    case "dropdown": return `<select ${n}><option value="">—</option>${opts(f).map(o => `<option ${o === v ? "selected" : ""}>${esc(o)}</option>`).join("")}${v && !opts(f).includes(v) ? `<option selected>${esc(v)}</option>` : ""}</select>`;
    case "multi": { const cur = Array.isArray(v) ? v : []; return `<div class="multi" id="${id}">${[...new Set([...opts(f), ...cur])].map(o => `<label class="mchip"><input type="checkbox" name="${id}" value="${esc(o)}" ${cur.includes(o) ? "checked" : ""}><span>${esc(o)}</span></label>`).join("") || `<span class="mut small">No choices set up yet — ask an Admin to add them in Brand fields.</span>`}</div>`; }
    case "number": return `<input ${n} type="number" step="any" value="${esc(v)}">`;
    case "date": return `<input ${n} type="date" value="${esc(v)}">`;
    case "yesno": return `<select ${n}><option value="">—</option><option value="yes" ${v === true ? "selected" : ""}>Yes</option><option value="no" ${v === false ? "selected" : ""}>No</option></select>`;
    case "link": return `<input ${n} type="url" placeholder="https://…" value="${esc(v)}">`;
    default: return `<input ${n} type="text" value="${esc(v)}" autocomplete="off">`;
  }
}

export function readInput(root, f, id) {
  if (f.type === "multi") return [...root.querySelectorAll(`input[name="${CSS.escape(id)}"]:checked`)].map(i => i.value);
  const el = root.querySelector(`#${CSS.escape(id)}`); if (!el) return undefined;
  const v = el.value.trim();
  if (f.type === "number") return v === "" ? null : Number(v);
  if (f.type === "yesno") return v === "" ? null : v === "yes";
  if (f.type === "link" && v && !/^https?:\/\//i.test(v)) return "https://" + v;
  return v === "" ? null : v;
}

export function showValue(f, v) {
  if (!isFilled(v)) return `<span class="todo">To be filled</span>`;
  if (f.type === "multi") return v.map(x => `<span class="chip">${esc(x)}</span>`).join(" ");
  if (f.type === "yesno") return v ? "Yes" : "No";
  if (f.type === "link") return `<a href="${esc(v)}" target="_blank" rel="noopener">${esc(v.replace(/^https?:\/\//, ""))}</a>`;
  if (f.type === "date") return esc(new Date(v).toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "numeric" }));
  if (f.type === "longtext") return `<span class="pre">${esc(v)}</span>`;
  return esc(v);
}

export const plainValue = (f, v) => !isFilled(v) ? "—" : f.type === "multi" ? v.join(", ") : f.type === "yesno" ? (v ? "Yes" : "No") : String(v);
export const stamp = r => r ? `${fmtDateTime(r.updated_at)}` : "";

// a small completion ring
export const ring = (pct, size = 64, label) => `<span class="ring" style="--p:${pct};width:${size}px;height:${size}px;font-size:${Math.max(9, Math.round(size * .2))}px" role="img" aria-label="${pct}% filled"><b>${label ?? pct + "%"}</b></span>`;

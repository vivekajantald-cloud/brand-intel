// Small UI helpers shared by all pages
export const $ = (s, el = document) => el.querySelector(s);
export const $$ = (s, el = document) => [...el.querySelectorAll(s)];
export const esc = v => String(v ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
export const fmtDateTime = d => new Date(d).toLocaleString("en-IN", { day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" });

export function toast(text, kind = "") {
  $$(".toast").forEach(t => t.remove());
  const d = document.createElement("div");
  d.className = "toast " + kind; d.textContent = text;
  document.body.appendChild(d); setTimeout(() => d.remove(), 3500);
}

// In-page dialog. fields: [{name,label,type,value,options,placeholder,help}]
export function dialog({ title, body = "", fields = [], ok = "Save", danger = false, onOk }) {
  const root = document.createElement("div");
  root.className = "ov";
  root.innerHTML = `<form class="panel dlg" role="dialog" aria-label="${esc(title)}">
    <h2>${esc(title)}</h2>${body ? `<p class="mut">${body}</p>` : ""}
    ${fields.map(f => `<label class="fld"><span>${esc(f.label)}</span>${f.type === "select"
      ? `<select name="${f.name}">${f.options.map(o => `<option value="${esc(o.value)}" ${o.value === f.value ? "selected" : ""}>${esc(o.label)}</option>`).join("")}</select>`
      : `<input name="${f.name}" type="${f.type || "text"}" value="${esc(f.value || "")}" placeholder="${esc(f.placeholder || "")}" autocomplete="off">`}
      ${f.help ? `<small class="mut">${esc(f.help)}</small>` : ""}</label>`).join("")}
    <div class="err" role="alert"></div>
    <div class="actions"><span class="sp"></span><button type="button" class="btn" data-x>Cancel</button><button type="submit" class="btn ${danger ? "danger" : "pri"}">${esc(ok)}</button></div>
  </form>`;
  document.body.appendChild(root);
  const form = $("form", root), err = $(".err", root), close = () => root.remove();
  $("[data-x]", root).onclick = close;
  root.addEventListener("keydown", e => { if (e.key === "Escape") close(); });
  const first = $("input,select", form); if (first) first.focus();
  form.onsubmit = async e => {
    e.preventDefault(); err.textContent = "";
    const values = Object.fromEntries(new FormData(form));
    const btn = $("button[type=submit]", form); btn.disabled = true;
    try { const r = await onOk(values); if (r === false) { btn.disabled = false; return; } close(); }
    catch (ex) { err.textContent = ex.message || String(ex); btn.disabled = false; }
  };
  return { close, setError: t => err.textContent = t };
}

// Pill logo (Blister Pack look)
export const logo = (size = 34) => `<span class="pill-logo" style="width:${size}px;height:${size}px"><svg width="${Math.round(size*.58)}" height="${Math.round(size*.58)}" viewBox="0 0 26 26" aria-hidden="true"><rect x="2" y="8.5" width="22" height="9" rx="4.5" fill="#fde047"/><rect x="13" y="8.5" width="11" height="9" rx="4.5" fill="#fff"/></svg></span>`;

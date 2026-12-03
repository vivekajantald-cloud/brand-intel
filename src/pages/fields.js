// Admin › Brand fields: what extra information is kept for brands, packs and molecules
import { $, $$, esc, toast } from "../ui.js";
import { getFields, saveField, setFieldSort, deleteField, fieldUseCount, LEVELS, TYPES, invalidate } from "../brands.js";

const LEVEL_HELP = {
  brand: "One value per brand — e.g. Therapeutic area, Route, USP.",
  molecule: "Filled once per molecule and shown on every brand that contains it — e.g. Pharmacological class (SGLT2 inhibitor, DPP-4 inhibitor).",
  pack: "One value per SKU / Product ID — e.g. launch SKU, sample SKU.",
};

export async function renderFields(view) {
  let fields = [], showArchived = false;
  const load = async () => { fields = await getFields(); draw(); };

  const draw = () => {
    view.innerHTML = `<div class="pagehead"><div><h1>Brand fields</h1><p class="mut">Choose what extra information trainers fill in. Changes here are logged.</p></div>
        <div class="row-gap"><label class="tog"><input type="checkbox" id="arch" ${showArchived ? "checked" : ""}> Show archived</label><button class="btn pri" id="add">Add field</button></div></div>
      <div class="fcols">${Object.entries(LEVELS).map(([lv, name]) => {
        const list = fields.filter(f => f.level === lv && (showArchived || !f.archived)).sort((a, b) => a.sort - b.sort || a.label.localeCompare(b.label));
        return `<section class="panel pad"><div class="dethead"><div><span class="lvl ${lv}">${name} level</span><p class="mut small" style="margin:6px 0 0">${esc(LEVEL_HELP[lv])}</p></div></div>
          <ul class="flist">${list.map((f, i) => `<li class="${f.archived ? "arch" : ""}">
            <div class="fl-main"><b>${esc(f.label)}</b>${f.required ? ` <span class="chip y">Required</span>` : ""}${f.archived ? ` <span class="chip n">Archived</span>` : ""}
              <span class="mut small">${esc(TYPES[f.type])}${(f.type === "dropdown" || f.type === "multi") ? ` · ${f.options.length} choice${f.options.length === 1 ? "" : "s"}` : ""}${f.help ? " · " + esc(f.help) : ""}</span></div>
            <div class="rowact">
              <button class="btn sm ghost" data-up="${f.id}" ${i === 0 ? "disabled" : ""} aria-label="Move ${esc(f.label)} up">↑</button><button class="btn sm ghost" data-dn="${f.id}" ${i === list.length - 1 ? "disabled" : ""} aria-label="Move ${esc(f.label)} down">↓</button>
              <button class="btn sm" data-ed="${f.id}">Edit</button>
              ${f.archived ? `<button class="btn sm" data-res="${f.id}">Restore</button><button class="btn sm danger-ghost" data-del="${f.id}">Delete</button>` : `<button class="btn sm ghost" data-arc="${f.id}">Archive</button>`}
            </div></li>`).join("") || `<li class="mut">No ${name === "SKU" ? name : name.toLowerCase()} fields yet.</li>`}</ul></section>`; }).join("")}</div>
      <p class="mut small">Archiving hides a field everywhere but keeps what was filled in, so it can be restored. Delete removes the field and its values for good.</p>`;
    $("#arch").onchange = e => { showArchived = e.target.checked; draw(); };
    $("#add").onclick = () => editor({ level: "brand", type: "text", options: [], required: false });
    $$("[data-ed]").forEach(x => x.onclick = () => editor(fields.find(f => f.id === x.dataset.ed)));
    $$("[data-arc]").forEach(x => x.onclick = () => act(() => saveField({ ...fields.find(f => f.id === x.dataset.arc), archived: true }), "Archived"));
    $$("[data-res]").forEach(x => x.onclick = () => act(() => saveField({ ...fields.find(f => f.id === x.dataset.res), archived: false }), "Restored"));
    $$("[data-del]").forEach(x => x.onclick = async () => {
      const f = fields.find(y => y.id === x.dataset.del), n = await fieldUseCount(f.id);
      confirmBox(`Delete “${f.label}”?`, n ? `This also deletes the ${n} value${n > 1 ? "s" : ""} filled in for it. This can't be undone (the history still shows past changes).` : "Nothing has been filled in for this field yet.", "Delete for good", () => act(() => deleteField(f.id), "Deleted"));
    });
    const move = (id, dir) => {
      const f = fields.find(y => y.id === id), list = fields.filter(y => y.level === f.level && (showArchived || !y.archived)).sort((a, b) => a.sort - b.sort || a.label.localeCompare(b.label));
      const i = list.indexOf(f), j = i + dir; if (j < 0 || j >= list.length) return;
      [list[i], list[j]] = [list[j], list[i]];
      act(() => setFieldSort(list.map((y, k) => [y.id, (k + 1) * 10])), "Order saved");
    };
    $$("[data-up]").forEach(x => x.onclick = () => move(x.dataset.up, -1));
    $$("[data-dn]").forEach(x => x.onclick = () => move(x.dataset.dn, 1));
  };

  const act = async (fn, msg) => { try { await fn(); toast(msg); await load(); } catch (e) { toast(e.message, "bad"); } };

  function editor(f) {
    const root = document.createElement("div"); root.className = "ov";
    root.innerHTML = `<form class="panel dlg" role="dialog" aria-label="${f.id ? "Edit field" : "Add field"}">
      <h2>${f.id ? "Edit field" : "Add field"}</h2>
      <label class="fld"><span>Field name</span><input name="label" value="${esc(f.label || "")}" maxlength="80" required placeholder="e.g. Pharmacological class"></label>
      <label class="fld"><span>Level</span><select name="level">${Object.entries(LEVELS).map(([k, v]) => `<option value="${k}" ${k === f.level ? "selected" : ""}>${v}</option>`).join("")}</select><small class="mut" id="lvh"></small></label>
      <label class="fld"><span>Type</span><select name="type">${Object.entries(TYPES).map(([k, v]) => `<option value="${k}" ${k === f.type ? "selected" : ""}>${v}</option>`).join("")}</select></label>
      <label class="fld" id="optbox"><span>Choices (one per line)</span><textarea name="options" rows="5">${esc((f.options || []).join("\n"))}</textarea></label>
      <label class="fld"><span>Help text (optional)</span><input name="help" value="${esc(f.help || "")}" placeholder="Shown under the box when filling it in"></label>
      <label class="tog"><input type="checkbox" name="required" ${f.required ? "checked" : ""}> Required — counts as missing until filled</label>
      ${f.id ? `<p class="mut small">Changing the type doesn't change values already filled in.</p>` : ""}
      <div class="err" role="alert"></div>
      <div class="actions"><span class="sp"></span><button type="button" class="btn" data-x>Cancel</button><button class="btn pri">${f.id ? "Save" : "Add field"}</button></div></form>`;
    document.body.appendChild(root);
    const form = $("form", root), close = () => root.remove();
    const sync = () => { $("#optbox", root).classList.toggle("hide", !["dropdown", "multi"].includes(form.type.value)); $("#lvh", root).textContent = LEVEL_HELP[form.level.value]; };
    form.type.onchange = sync; form.level.onchange = sync; sync();
    $("[data-x]", root).onclick = close; root.addEventListener("keydown", e => { if (e.key === "Escape") close(); });
    form.label.focus();
    form.onsubmit = async e => {
      e.preventDefault(); const err = $(".err", root);
      const label = form.label.value.trim(); if (!label) { err.textContent = "Give the field a name."; return; }
      if (fields.some(x => x.id !== f.id && x.level === form.level.value && x.label.toLowerCase() === label.toLowerCase())) { err.textContent = "There's already a field with this name at this level."; return; }
      const options = [...new Set(form.options.value.split("\n").map(s => s.trim()).filter(Boolean))];
      if (["dropdown", "multi"].includes(form.type.value) && !options.length) { err.textContent = "Add at least one choice."; return; }
      const sort = f.id && f.level === form.level.value ? f.sort : (Math.max(0, ...fields.filter(x => x.level === form.level.value).map(x => x.sort)) + 10);
      try { await saveField({ ...f, label, level: form.level.value, type: form.type.value, options, help: form.help.value, required: form.required.checked, sort }); close(); toast(f.id ? "Field saved" : "Field added"); await load(); }
      catch (ex) { err.textContent = ex.message; }
    };
  }

  function confirmBox(title, body, ok, onOk) {
    const root = document.createElement("div"); root.className = "ov";
    root.innerHTML = `<div class="panel dlg" role="alertdialog" aria-label="${esc(title)}"><h2>${esc(title)}</h2><p class="mut">${esc(body)}</p><div class="actions"><span class="sp"></span><button class="btn" data-x>Cancel</button><button class="btn danger" data-ok>${esc(ok)}</button></div></div>`;
    document.body.appendChild(root);
    $("[data-x]", root).onclick = () => root.remove(); $("[data-ok]", root).onclick = () => { root.remove(); onOk(); };
    $("[data-x]", root).focus();
  }

  invalidate();
  view.innerHTML = `<div class="panel empty"><p class="mut">Loading…</p></div>`;
  try { await load(); } catch (e) { view.innerHTML = `<div class="panel empty"><p class="bad">${esc(e.message)}</p></div>`; }
}

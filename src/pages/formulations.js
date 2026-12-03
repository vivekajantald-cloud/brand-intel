// Admin → Formulations: words matched in pack names, the full name shown, and read-as rules
import { $, $$, esc, toast } from "../ui.js";
import { getSettings, saveSettings } from "../data.js";
import FL from "../engine.js";

export async function renderFormulations(view) {
  view.innerHTML = `<div class="panel empty mut">Loading…</div>`;
  let s; try { s = await getSettings(); } catch (e) { view.innerHTML = `<div class="panel empty bad">${esc(e.message)}</div>`; return; }
  const save = async msg => { try { await saveSettings(s); toast(msg); draw(); } catch (e) { toast(e.message, "bad"); } };
  const draw = () => {
    view.innerHTML = `<div class="pagehead"><div><h1>Formulations</h1><p class="mut">The app finds the formulation by matching these words in the SKU name, and shows the full name. Words with the same full name count as one formulation (INJ and INJECTION → Injection).</p></div></div>
    <div class="grid2 even"><div class="panel pad"><h2>Words in SKU names</h2>
      <div class="scroll tall"><table><thead><tr><th>Word</th><th>Shown as</th><th></th></tr></thead><tbody>${[...s.forms].sort().map(f => `<tr><td class="mono">${esc(f)}</td><td><input data-fn="${esc(f)}" value="${esc(FL.fullName(f, s.names))}" style="width:100%"></td><td><button class="btn sm ghost" data-rm="${esc(f)}" aria-label="Remove ${esc(f)}">✕</button></td></tr>`).join("")}</tbody></table></div>
      <div class="row-gap" style="margin-top:12px"><input id="nw" placeholder="New word, e.g. SACHET"><input id="nn" placeholder="Shown as, e.g. Sachet"><button class="btn pri" id="add">Add</button></div></div>
    <div class="panel pad"><h2>Read-as rules</h2><p class="mut small">A word that should be read as another formulation, e.g. CAPS → Capsule.</p>
      ${Object.entries(s.aliases).map(([a, b]) => `<div class="row-gap"><span class="mono">${esc(a)}</span> → <b>${esc(FL.fullName(b, s.names))}</b><button class="btn sm ghost" data-ra="${esc(a)}">Remove</button></div>`).join("") || `<p class="mut">None yet.</p>`}
      <div class="row-gap" style="margin-top:12px"><input id="aw" placeholder="Word, e.g. TABS"><select id="at">${[...s.forms].sort().map(f => `<option value="${esc(f)}">${esc(FL.fullName(f, s.names))}</option>`).join("")}</select><button class="btn" id="aadd">Add rule</button></div></div></div>`;
    $$("[data-fn]").forEach(i => i.onchange = () => { s.names[i.dataset.fn] = i.value.trim(); save("Full name saved"); });
    $$("[data-rm]").forEach(b => b.onclick = () => { s.forms = s.forms.filter(f => f !== b.dataset.rm); save(`${b.dataset.rm} removed`); });
    $$("[data-ra]").forEach(b => b.onclick = () => { delete s.aliases[b.dataset.ra]; save("Rule removed"); });
    $("#add").onclick = () => { const w = $("#nw").value.trim().toUpperCase(), n = $("#nn").value.trim(); if (!w) return; if (!s.forms.includes(w)) s.forms.push(w); if (n) s.names[w] = n; save(`${w} added`); };
    $("#aadd").onclick = () => { const w = $("#aw").value.trim().toUpperCase(); if (!w) return; s.aliases[w] = $("#at").value; save(`${w} → ${FL.fullName($("#at").value, s.names)}`); };
  };
  draw();
}

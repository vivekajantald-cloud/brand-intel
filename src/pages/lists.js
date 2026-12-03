// Lists: every uploaded Active Product List (edition). Admin uploads and finalises here.
import { $, $$, esc, toast, dialog, fmtDateTime } from "../ui.js";
import { getLists, uploadList, finalise, finalisedEdition, downloadOriginal, workingEdition, logEvent } from "../data.js";
import { editionFromFileName, makeEdition } from "../edition.js";
import { finalisedWorkbook, saveBook } from "../exports.js";

export async function renderLists(view, me) {
  const admin = me.role === "admin";
  view.innerHTML = `<div class="pagehead"><div><h1>Lists</h1><p class="mut">Each uploaded Active Product List is one edition (e.g. 15 Aug 26, 31 Aug 26). Finalise them in date order.</p></div>
    ${admin ? `<div class="row-gap"><button class="btn" id="finAll">Finalise pending in date order</button><button class="btn pri" id="up">Upload list(s)</button><input type="file" id="fi" accept=".xlsx,.xls" multiple class="hide"></div>` : ""}</div>
    <div id="body"><div class="panel empty mut">Loading…</div></div>`;
  let lists = [];
  const load = async () => {
    try { lists = await getLists(); } catch (e) { $("#body").innerHTML = `<div class="panel empty bad">${esc(e.message)}</div>`; return; }
    draw();
  };
  const latestFinal = () => lists.find(l => l.edition)?.edition_date || null;
  const draw = () => {
    if (!lists.length) { $("#body").innerHTML = `<div class="panel empty"><h2>No lists yet</h2><p class="mut">${admin ? "Upload your Active Product List files. You can select several at once — they're sorted by the date in the file name." : "Your Admin hasn't uploaded a list yet."}</p></div>`; return; }
    const lf = latestFinal();
    $("#body").innerHTML = `<div class="panel scroll"><table class="stack"><thead><tr><th>List</th><th>File</th><th class="n">Rows</th><th>Status</th><th class="n">Products</th><th class="n">Ingredient rows</th><th class="n">Open issues</th><th></th></tr></thead><tbody>
      ${lists.map(l => { const e = l.edition, latest = l.edition_date === lf, pending = !e && (!lf || l.edition_date > lf);
        return `<tr><td><b>${esc(l.label)}</b></td><td class="mut small">${esc(l.file_name)}<br>uploaded ${fmtDateTime(l.uploaded_at)}</td><td class="n">${l.row_count ?? ""}</td>
        <td>${e ? `<span class="chip g">Finalised</span><div class="mut small">${fmtDateTime(e.finalised_at)}</div>` : pending ? `<span class="chip a">Not finalised</span>` : `<span class="chip c">Skipped</span>`}</td>
        <td class="n">${e ? e.product_count : ""}</td><td class="n">${e ? e.ingredient_count.toLocaleString("en-IN") : ""}</td><td class="n">${e ? e.open_issues : ""}</td>
        <td><div class="rowact"><a class="btn sm" href="#/issues?d=${l.edition_date}">Issues</a>
          ${admin && (pending || latest) ? `<button class="btn sm ${pending ? "pri" : ""}" data-fin="${l.edition_date}">${e ? "Finalise again" : "Finalise"}</button>` : ""}
          ${e ? `<button class="btn sm" data-dl="${l.edition_date}">Download</button>` : ""}
          ${admin ? `<button class="btn sm ghost" data-orig="${l.edition_date}" title="Original file">Original</button>` : ""}</div></td></tr>`; }).join("")}
      </tbody></table></div>
      <p class="mut small">“Finalise again” is only possible for the latest finalised list. A list older than the latest finalised one can't be added (shown as Skipped).</p>`;
    $$("[data-fin]").forEach(b => b.onclick = () => finDialog(lists.find(l => l.edition_date === b.dataset.fin)));
    $$("[data-dl]").forEach(b => b.onclick = () => dlDialog(lists.find(l => l.edition_date === b.dataset.dl)));
    $$("[data-orig]").forEach(b => b.onclick = async () => { const l = lists.find(x => x.edition_date === b.dataset.orig); try { const d = await downloadOriginal(l); const a = document.createElement("a"); a.href = URL.createObjectURL(new Blob([d])); a.download = l.file_name; a.click(); } catch (e) { toast(e.message, "bad"); } });
  };

  const finDialog = async l => {
    const t = toast("Preparing…");
    let ed; try { ed = await workingEdition(l); } catch (e) { toast(e.message, "bad"); return; }
    const open = ed.res.issues.filter(i => !i.ok).length, ch = ed.prov.changes;
    dialog({ title: `Finalise ${l.label}?`, ok: "Finalise",
      body: `${ed.res.products.length} products · ${ed.res.products.reduce((a, p) => a + p.items.length, 0).toLocaleString("en-IN")} ingredient rows<br>
        ${open ? `<b class="bad">${open} open issue${open > 1 ? "s" : ""}</b> — saved as “Open issue”. You can fix them later and finalise again (latest list only).` : `<b style="color:var(--ok)">No open issues.</b>`}<br>
        Product IDs: ${ch.created.length} new · ${ch.retired.length} retired · ${ch.inactive.length} not in list${ed.prevLabel ? ` · compared with ${esc(ed.prevLabel)}` : " · first list (baseline)"}`,
      onOk: async () => { await finalise(l); toast(`${l.label} finalised`); await load(); } });
  };

  const dlDialog = l => dialog({ title: `Download ${l.label}`, ok: "Download", body: "The finalised version: Ingredients, Products, Issues, Division moves, Price changes, ID changes.",
    fields: [{ name: "pr", label: "Prices", type: "select", value: "1", options: [{ value: "1", label: "Include prices (PTS, PTR, MRP, GST)" }, { value: "0", label: "Without prices" }] }],
    onOk: async v => { const fin = await finalisedEdition(l.edition_date); saveBook(finalisedWorkbook(fin, v.pr === "1"), `Brand_Intel_${l.label.replace(/ /g, "")}.xlsx`); logEvent("edition.download", "edition", l.label, { prices: v.pr === "1" }); } });

  if (admin) {
    $("#up").onclick = () => $("#fi").click();
    $("#fi").onchange = async e => {
      const files = [...e.target.files]; e.target.value = ""; if (!files.length) return;
      const items = files.map(f => ({ f, ed: editionFromFileName(f.name) })).sort((a, b) => (a.ed?.date || "").localeCompare(b.ed?.date || ""));
      const unknown = items.filter(i => !i.ed);
      const proceed = async () => {
        for (const it of items) {
          try { const n = await uploadList(it.f, it.ed); toast(`Uploaded ${it.ed.label} (${n} rows)`); }
          catch (ex) { toast(`${it.f.name}: ${ex.message}`, "bad"); await load(); return; }
        }
        await load();
      };
      if (items.length === 1) {
        const it = items[0];
        dialog({ title: "Upload list", ok: "Upload", body: `<b>${esc(it.f.name)}</b>`,
          fields: [{ name: "d", label: "List date (from the file name — change if wrong)", type: "date", value: it.ed?.date || "" }],
          onOk: async v => { if (!v.d) throw new Error("Choose the list date."); it.ed = makeEdition(v.d); await proceed(); } });
      } else if (unknown.length) toast(`Couldn't read the date in: ${unknown.map(u => u.f.name).join(", ")}. Upload those one at a time.`, "bad");
      else dialog({ title: `Upload ${items.length} lists?`, ok: "Upload all", body: items.map(i => `${esc(i.ed.label)} — ${esc(i.f.name)}`).join("<br>"), onOk: proceed });
    };
    $("#finAll").onclick = () => {
      const lf = latestFinal(); const pend = lists.filter(l => !l.edition && (!lf || l.edition_date > lf)).sort((a, b) => a.edition_date.localeCompare(b.edition_date));
      if (!pend.length) { toast("Nothing waiting to be finalised."); return; }
      dialog({ title: `Finalise ${pend.length} list${pend.length > 1 ? "s" : ""} in date order?`, ok: "Finalise all", body: pend.map(l => esc(l.label)).join(" → ") + "<br><br>Open issues are saved as “Open issue”; you can fix them later.",
        onOk: async () => { for (const l of pend) { toast(`Finalising ${l.label}…`); await finalise(l); } toast(`${pend.length} list(s) finalised`); await load(); } });
    };
  }
  await load();
}

// Brand Intel parsing engine (shared by page and tests)
const FL = (() => {
  const DEFAULT_FORMS = ["EYE DROPS","EYE OINTMENT","EYE GEL","MOUTH WASH","MOUTHWASH","GEL TOOTH PASTE","TOOTH PASTE","PWDR FOR ORL SUSP","SUSP","LOZENGES","BAR","FACE WASH GEL","FACE WASH","GEL CREAM","CLEANSER GEL","HAIR SERUM","TAB","CAP","INJ","INJECTION","CREAM","GEL","LOTION","OINTMENT","SERUM","POWDER","SHAMPOO","SOAP","SOLUTION","SYRUP","LIQUID","BOLUS","KIT","CT"];
  const DEFAULT_ALIASES = { CAPS: "CAP" };
  const FULL = { "TAB": "Tablet", "CAP": "Capsule", "INJ": "Injection", "INJECTION": "Injection", "CT": "Chewable tablet", "SUSP": "Suspension", "PWDR FOR ORL SUSP": "Powder for oral suspension", "LOZENGES": "Lozenge", "BAR": "Soap", "SOAP": "Soap", "EYE DROPS": "Eye drops", "EYE OINTMENT": "Eye ointment", "EYE GEL": "Eye gel", "EAR DROPS": "Ear drops", "NASAL SPRAY": "Nasal spray", "MOUTH WASH": "Mouthwash", "MOUTHWASH": "Mouthwash", "GEL TOOTH PASTE": "Toothpaste", "TOOTH PASTE": "Toothpaste", "FACE WASH GEL": "Face wash", "FACE WASH": "Face wash", "GEL CREAM": "Gel cream", "CLEANSER GEL": "Cleanser gel", "HAIR SERUM": "Hair serum", "CREAM": "Cream", "GEL": "Gel", "LOTION": "Lotion", "OINTMENT": "Ointment", "SERUM": "Serum", "DROPS": "Drops", "POWDER": "Powder", "SHAMPOO": "Shampoo", "SOLUTION": "Solution", "SYRUP": "Syrup", "LIQUID": "Oral liquid", "BOLUS": "Bolus", "KIT": "Kit", "PASTE": "Paste", "SPRAY": "Spray" };
  const RELEASE = { SR: "Sustained release", ER: "Extended release", XR: "Extended release", OD: "Once daily", PF: "Preservative-free", LIQUIGEL: "Gel-type drops" };
  const fullName = (f, names) => { if (!f) return ""; const u = f.toUpperCase(); return (names && names[u]) || FULL[u] || f.charAt(0).toUpperCase() + f.slice(1).toLowerCase(); };
  const releaseOf = brand => brand.toUpperCase().split(/\s+/).slice(1).filter(w => RELEASE[w]).map(w => `${w} – ${RELEASE[w]}`).join("; ");
  const REQUIRED = { division: ["division"], pack: ["pack"], comp: ["composition"], sap: ["sap product code","sap code"] };
  const OPTIONAL = { packcfg: ["pack size"], hsn: ["hsn code"], gstrate: ["gst rate"], category: ["category"], segment: ["segment"], gst: ["gst"], pts: ["pts (excl. gst)","pts"], ptr: ["ptr (excl. gst)","ptr"], mrp: ["mrp (incl. gst)","mrp"] };

  const STR_RE = /(?:\d+(?:\.\d*)?|\.\d+)\s*(?:%\s*(?:w\s*\/\s*w|w\s*\/\s*v|v\s*\/\s*v|w\.v)?|mcg\b|µg\b|mg\b|mg(?=[^a-z])|gm\b|g\b|i\.\s?u\.?|iu\b|units?\b|ml\b)(?:\s*\/\s*(?:\d+(?:\.\d+)?)?\s*(?:ml|g|gm)\b)?/gi;
  const FORM_WORDS = /\b(tablets?|(?<!water )(?<!water for )injection|suspension|ophthalmic solution|syrup|bolus|mouth ?wash|tooth ?paste|topical gel)\b/i;
  const TRAIL_FORM = /^(?:\s*(?:\([^)]*\))?\s*(?:tablets?|tab|injection|powder|bolus|syrup|mouth ?wash|tooth ?paste|cream|gel|topical gel(?: bp)?|lotion|ointment))+\s*$/i;
  const KIT_MARK = /(^|\bcontains?\s*:?|\d\s*(?:mg|mcg|iu|ml|g|gm|%|w\/v|w\/w|v\/v)|\b(?:ip|bp|usp)|\bq\.?\s?s\.?)\s*[A-D]\s*$/i;
  // "Diluent (Microcrystalline Cellulose)": the ingredient is inside the brackets
  const FUNC_LABEL = /^(diluents?|disintegrants?|binders?|stabi?li[sz]ers?|stablizers?|coating agents?|glidants?|lubricants?|anti-?sticking agents?|fillers?|antioxidants?|emulsifiers?|thickeners?|sweeteners?|flavou?ring agents?|vehicles?|solubili[sz]ers?|suspending agents?|buffers?|humectants?|surfactants?)\s*\(([^()]+)\)[\s.]*$/i;
  // text that describes a product rather than naming an ingredient
  const DESCRIPTIVE = /\b(flavou?red?|lozenges?|supplement|suppliment|nutraceutical|moisturi[sz]ing|gel base|disintegrant|glidant|diluent|vehicle|content per)\b/i;
  const GENERIC = /^(multi\s*)?(vitamins?|minerals?)$|^(natural )?extracts?$|^amino acids$|^multimineral.*$|^multivitamins?$/i;
  const PHARMA = /\b(I\.?P\.?|B\.?P\.?|U\.?S\.?P\.?(\/?NF)?|UPS|NF|JP|IH|USPNF|Ph\.?\s?Eur\.?)(?=\s|$|[,;()])/g;

  const clean = s => String(s ?? "").replace(/­/g, "").replace(/[   ]/g, " ").replace(/[‘’]/g, "'").replace(/[–—]/g, "-").replace(/…/g, " ").replace(/\.{2,}/g, " ").replace(/\s+/g, " ").trim();
  const normKey = s => clean(s).toLowerCase().replace(/\s+/g, " ");

  function mapHeaders(headerRow) {
    const idx = {}; const h = headerRow.map(x => clean(x).toLowerCase());
    for (const [k, names] of Object.entries({ ...REQUIRED, ...OPTIONAL })) {
      const i = h.findIndex(x => names.includes(x)); if (i >= 0) idx[k] = i;
    }
    const missing = Object.entries(REQUIRED).filter(([k]) => idx[k] === undefined).map(([, n]) => n[0]);
    return { idx, missing };
  }

  // ---------- product name ----------
  function normPack(p) {
    let s = clean(p).toUpperCase().replace(/\s+/g, "");
    s = s.replace(/^(\d+(?:\.\d+)?)'?S$/, "$1'S");
    return s;
  }
  const PACK_OK = /^\d+(\.\d+)?(ML|GM|G|KG|L|MG|'S)$/;
  const DOSE_OK = /^(\d+(\.\d+)?|\.\d+)(\s*(MG|MCG|GM|G|%|IU|ML|UNITS?))?(\s*\/\s*(\d+(\.\d+)?|\.\d+)(\s*(MG|MCG|GM|G|%|IU|ML|UNITS?))?)*$/i;

  function parseName(raw, forms, aliases) {
    const issues = [], notes = []; const orig = String(raw ?? "");
    const s = clean(orig);
    if (!s) return { brand: "", form: "", strength: "", pack: "", packNote: "", issues: [{ type: "missing", msg: "Pack name is blank" }] };
    let parts = s.split(",").map(x => x.trim()).filter(Boolean);
    let left = parts[0], pack = "";
    if (parts.length === 1) {
      const m = left.match(/^(.*?)\s+(\d+(?:\.\d+)?\s*(?:ML|GM|G|KG|L|'S|S))$/i);
      if (m) { left = m[1]; pack = m[2]; issues.push({ type: "format", msg: "No comma before pack size", guess: true }); }
      else issues.push({ type: "format", msg: "No pack size found" });
    } else {
      pack = parts[1];
      if (parts.length > 2) { const extra = parts.slice(2).join(", "); if (/\d/.test(extra)) issues.push({ type: "format", msg: `Extra text after pack size: "${extra}"` }); else notes.push(extra); }
    }
    const pm = pack.match(/^(.*?)\s*\((.*)\)$/);
    if (pm) { notes.push(pm[2]); pack = pm[1]; }
    let packN = normPack(pack);
    if (pack && !PACK_OK.test(packN)) issues.push({ type: "format", msg: `Pack size "${pack}" not in a known format` });

    const words = left.split(" ");
    const all = [...forms].map(f => f.toUpperCase());
    const aliasMap = Object.fromEntries(Object.entries(aliases || {}).map(([a, b]) => [a.toUpperCase(), b.toUpperCase()]));
    const cands = [...all, ...Object.keys(aliasMap)];
    let best = null;
    for (const f of cands) {
      const fw = f.split(" ");
      for (let i = 1; i + fw.length <= words.length; i++) {
        if (words.slice(i, i + fw.length).join(" ").toUpperCase() === f) {
          const end = i + fw.length;
          if (!best || end > best.end || (end === best.end && fw.length > best.len)) best = { i, end, len: fw.length, f };
        }
      }
    }
    if (!best) return { brand: left, form: "", strength: "", pack: packN, packNote: notes.join("; "), issues: [...issues, { type: "form", msg: "Formulation not in list", token: guessFormToken(left) }] };
    const brand = words.slice(0, best.i).join(" ");
    const form = aliasMap[best.f] || best.f;
    let strength = words.slice(best.end).join(" ").toUpperCase();
    if (strength && !DOSE_OK.test(strength)) { if (/^\d/.test(strength)) issues.push({ type: "format", msg: `Text after formulation is not a strength: "${strength}"` }); else { notes.unshift(strength); strength = ""; } }
    if (/\d\s*(%|MG|MCG)\b/i.test(brand)) issues.push({ type: "format", msg: `Strength written inside brand: "${brand}"` });
    return { brand, form, strength, pack: packN, packNote: notes.join("; "), issues };
  }
  function guessFormToken(left) {
    const w = left.split(" "); const i = w.findIndex((x, j) => j > 0 && /^\d/.test(x));
    return (i > 1 ? w[i - 1] : w[w.length - 1] || "").toUpperCase();
  }

  // ---------- composition ----------
  function stripPrefix(s) {
    let prev;
    do {
      prev = s;
      s = s.replace(/^\s*(composition|compostion|molecule|ingredients?|contains?)\s*[:;,\-]?\s*/i, "");
      s = s.replace(/^\s*ea[cs]h\b.{0,90}?\bc\w{0,2}ntains?\b\s*[:;,\-]*\s*/i, "");
      s = s.replace(/^\s*[-:;,]\s*/, "");
    } while (s !== prev);
    return s;
  }
  function splitTop(s) {
    const out = []; let depth = 0, cur = "";
    for (let i = 0; i < s.length; i++) {
      const c = s[i];
      if (c === "(" || c === "[") depth++;
      if ((c === ")" || c === "]") && depth > 0) depth--;
      // a comma between two digits is part of a name or number ("1,2-Hexanediol", "1,000 IU"), not a separator
      if (c === "," && /\d/.test(s[i - 1] || "") && /\d/.test(s[i + 1] || "")) { cur += c; continue; }
      if (depth === 0 && (c === "," || c === ";" || c === "+")) { out.push(cur); cur = ""; continue; }
      // kit parts: "A. Menotropin … 75IU B. Sodium Chloride …" → a new ingredient starts at each part letter
      if (depth === 0 && (c === "." || c === ":") && /^\s/.test(s.slice(i + 1)) && KIT_MARK.test(cur)) { out.push(cur.replace(/\s*[A-D]\s*$/, "")); cur = ""; continue; }
      if (depth === 0 && c === "." && /^\s*[A-Z]/.test(s.slice(i + 1))) { const lw = (cur.match(/([A-Za-z%)\/]+)$/) || [""])[0]; const unit = /^(mg|mcg|iu|ml|w\/v|w\/w|v\/v|%|\))$/i.test(lw); const sp = /^\s+/.test(s.slice(i + 1)); if (unit || (sp && lw.length >= 4 && !/^(eqv|equiv|linn|subsp|ssp|spp|var|std|ext|approx)$/i.test(lw))) { out.push(cur); cur = ""; continue; } }
      cur += c;
    }
    out.push(cur);
    return out.map(x => x.trim()).filter(x => x && /[a-z0-9]/i.test(x));
  }
  // split one segment on "(and)" (blend), " and " and "&" at bracket depth 0
  function splitAnd(seg) {
    const parts = []; let depth = 0, cur = "", sep = null;
    const push = (nextSep) => { parts.push({ t: cur.trim(), sep }); cur = ""; sep = nextSep; };
    for (let i = 0; i < seg.length; i++) {
      const c = seg[i];
      if (depth === 0 && c === "(" && seg.slice(i, i + 5).toLowerCase() === "(and)") { push("blend"); i += 4; continue; }
      if (c === "(" || c === "[") depth++;
      if ((c === ")" || c === "]") && depth > 0) depth--;
      if (depth === 0 && c === "&") { push("and"); continue; }
      if (depth === 0 && /\s/.test(c)) { const m = seg.slice(i).match(/^\s+and\s+/i); if (m && cur.trim()) { push("and"); i += m[0].length - 1; continue; } }
      cur += c;
    }
    push(null);
    return parts.filter(p => p.t && /[a-z0-9]/i.test(p.t));
  }
  const hasStrength = t => { STR_RE.lastIndex = 0; return STR_RE.test(t); };
  const EQ_START = /^(eq\.?|eqv\.?|equivalent|equalent|equivalant|equiv\.?)\b/i;
  const IMPLICIT_STOP = /^(Tablets?|Topical|Mouth|Tooth|Equivalent|Eq|Eqv|Std|In|As|SR|ER|CR|IR|Tab|Cream|Gel|Powder|Syrup|Bolus|Injection|Ointment|Lotion|Shampoo)\b/;

  function implicitSplit(fr) {
    const res = []; let rest = fr; let guard = 0;
    while (guard++ < 10) {
      STR_RE.lastIndex = 0; let m, cut = -1;
      while ((m = STR_RE.exec(rest))) {
        let end = m.index + m[0].length;
        const tail = rest.slice(end);
        const pm = tail.match(/^\s*\([^)]*\)/); const after = pm ? tail.slice(pm[0].length) : tail;
        const w = after.match(/^\s+([A-Z][a-z]{2,}[A-Za-z-]*)/);
        if (w && !IMPLICIT_STOP.test(w[1])) { cut = end + (pm ? pm[0].length : 0); break; }
      }
      if (cut < 0) break;
      res.push(rest.slice(0, cut).trim()); rest = rest.slice(cut).trim();
    }
    res.push(rest);
    return res.filter(Boolean);
  }

  function roleOf(t) {
    if (/^colou?rs?\s*[:\-(]/i.test(t)) return "Colour";
    if (/\bq\.?\s?s\b\.?|\bqs\b|q\/s/i.test(t)) return "Base";
    if (/excipient|permitted additives|overages/i.test(t)) return "Excipient";
    if (/p(re|er)serv/i.test(t)) return "Preservative";
    return "Active";
  }

  function ingredientKey(name) {
    let k = name.replace(/^\s*[A-D]\s*[.:)]\s+/, "");                                   // kit part letter
    { const ci = k.search(/\bc\w{0,2}ntains?\b(?![\s\S]*\bc\w{0,2}ntains?\b)/i); if (ci >= 0) { const after = k.slice(ci).replace(/^\w+\s*[:;,\-]*\s*/, ""); if (/[a-z]{3}/i.test(after)) k = after; } }   // "Each vial contains X" → X
    const eq = k.match(/\b(?:equivalent|equalent|equivalant|equiv|eqv|eq)(?![a-z])\.?\s*(?:to\b)?\s*(.+)$/i);
    if (eq && eq[1].trim().length > 2) k = eq[1];
    k = k.replace(/\s\d+(?:\.\d+)?\s*(?:%|mg|mcg|g|iu|ml|u|w\/v|w\/w|v\/v|percent|mmol|(?:billion|million|lakh|crore)\s*(?:cfu|spores)?|cfu)(?![a-z]).*$/i, " ");   // a strength left in the name
    k = k.replace(/\s+(?:cream|gel|ointment|lotion)\s+\d.*$/i, " ");                     // "Ketamine Cream 40/20MG"
    k = k.replace(/\bas\s+(?:prolonged|extended|sustained|modified|controlled|delayed)\s+release(?:\s+form)?\b/ig, " ");
    k = k.replace(/^\s*activity\s+of\s+/i, "");
    k = k.replace(/^\s*\d+\s+(?=[A-Za-z]{4})/, "");                                         // count before a name ("1 Mifepristone")
    k = k.replace(/\([^)]*\)/g, " ").replace(PHARMA, " ").replace(/\b(base|anhydrous|micronized|tablets?|capsules?)\b/gi, " ");
    k = k.replace(/(\d),(?=\d)/g, "$1\u0000").replace(/[^A-Za-z0-9\-\s\/'\u0000]/g, " ").replace(/\u0000/g, ",").replace(/\s+/g, " ").trim();
    if (!/water\s+for\s+injections?/i.test(k)) k = k.replace(/\s+(?:for\s+)?injections?\s*$/i, " ");     // "Semaglutide Injection" → Semaglutide
    k = k.replace(/\s*\/\s*/g, "/").replace(/(\w)\s*-\s*(?=\d)/g, "$1-").replace(/(\d)\s*-\s*(?=[A-Za-z])/g, "$1-").replace(/([A-Za-z]{2,})-\s+(?=[A-Za-z])/g, "$1-").replace(/^[\s\-\/]+|[\s\-\/]+$/g, "").trim();   // tidy hyphens
    return k.toLowerCase().replace(/(^|[\s\-\/])([a-z])/g, (a, b, c) => b + c.toUpperCase());
  }

  function parseComp(raw) {
    const issues = []; const src = clean(raw);
    if (!src) return { items: [], issues: [{ type: "missing", msg: "Composition is blank" }] };
    let s = stripPrefix(src).replace(/\s*,?\s*with permitted additives\)?/i, ", Permitted additives").replace(/\s+(?=colou?r\s*:)/i, ", ").replace(/\s+(?=appropriate overages)/i, ", ");
    if (/\bcontains?\b/i.test(s) || /combi\s?pack/i.test(src)) issues.push({ type: "complex", msg: "Complex composition (kit / several 'contains')" });
    let frags = splitTop(s);
    // merge equivalence + bracket continuations
    const merged = [];
    for (const f of frags) {
      if (merged.length && (EQ_START.test(f) || /^\(/.test(f)) ) merged[merged.length - 1] += " " + f;
      else merged.push(f);
    }
    const items = []; let implicitUsed = false, blendNo = 0;
    for (const m of merged) {
      const aparts = splitAnd(m); const segItems = [];
      let curBlend = null;
      aparts.forEach((ap, k) => { ap.blend = null; if (aparts[k + 1]?.sep === "blend" || ap.sep === "blend") { if (ap.sep !== "blend") curBlend = "Blend " + (++blendNo); ap.blend = curBlend; } });
      for (const ap of aparts) {
      const pieces = implicitSplit(ap.t); if (pieces.length > 1) implicitUsed = true;
      for (let p of pieces) {
        p = p.replace(/^(preserv\w*|colou?r)\s*[:\-]\s*/i, (x) => /colou?r/i.test(x) ? x : "");
        { STR_RE.lastIndex = 0; let last = null, mm; while ((mm = STR_RE.exec(p))) last = mm; if (last) { const tail = p.slice(last.index + last[0].length); if (tail.trim() && TRAIL_FORM.test(tail) && !/\(/.test(tail.replace(/\([^)]*\)\s*$/, ""))) p = (p.slice(0, last.index + last[0].length) + " " + (tail.match(/\([^)]*\)/) || [""])[0]).trim(); } }
        let forcedRole = null;
        { const fl = p.match(FUNC_LABEL); if (fl && /[a-z]{3}/i.test(fl[2]) && !/^\s*ins\s*\d/i.test(fl[2])) { p = fl[2].trim(); forcedRole = "Excipient"; } else if (fl) forcedRole = "Excipient"; }
        const role = forcedRole || roleOf(p);
        STR_RE.lastIndex = 0; const strs = p.match(STR_RE) || [];
        let name = p;
        for (const st of strs) name = name.replace(st, " ");
        name = name.replace(/\(\s*as\s+p(?:re|er)serv\w*\s*\)/ig, " ").replace(/\(\s*\)/g, " ").replace(/\s*-\s*$/,"").replace(/^[\s\-:;,.]+|[\s\-:;,.]+$/g, "").replace(/\s+/g, " ").trim();
        if (role === "Active") name = name.replace(/\s+\b(tablets?)\b\s*$/i, "").trim();
        const strength = strs.length ? clean(strs[strs.length - 1]).replace(/\s+/g, " ") : "";
        const it = { name, strength, allStrengths: strs.map(x => clean(x)), role, source: p, key: role === "Active" ? ingredientKey(name) : "" , flags: [] };
        if (!/[a-z]{2}/i.test(name)) it.flags.push("Strength without ingredient name");
        else if (role === "Active") {
          if (GENERIC.test(name.trim())) it.flags.push("Generic name, not a specific ingredient");
          if (!strength && /\bwith\b/i.test(name.replace(/\([^)]*\)/g, ""))) it.flags.push("May contain more than one ingredient");
          if (FORM_WORDS.test(name.replace(/\([^)]*\)/g, " "))) it.flags.push("Product/dosage-form words inside ingredient text");
          if (name.length < 3) it.flags.push("Too short to be an ingredient");
          if (DESCRIPTIVE.test(name) || it.key.split(" ").length >= 6) it.flags.push("Looks like a description, not a single ingredient name");
        }
        it.blend = ap.blend || ""; it.andSplit = aparts.length > 1;
        items.push(it); segItems.push(it);
      }
      }
      if (segItems.length > 1 && segItems[segItems.length - 1].strength) segItems.slice(0, -1).filter(x => !x.strength && x.role === "Active" && /[a-z]{2}/i.test(x.name)).forEach(x => x.flags.push("Strength written once after several ingredients — check which it belongs to"));
    }
    if (implicitUsed) issues.push({ type: "split", msg: "Missing separator — split after a strength", guess: true });
    const flagged = items.filter(i => i.flags.length);
    if (flagged.length) issues.push({ type: "split", msg: flagged.map(i => `"${i.source}": ${i.flags.join("; ")}`).join(" | ") });
    return { items, issues };
  }

  // ---------- strength cross-check ----------
  const toMg = (v, u) => { u = (u || "").toLowerCase().replace(/\s|\./g, ""); v = parseFloat(v); if (u === "mcg" || u === "µg") return v / 1000; if (u === "g" || u === "gm") return v * 1000; return v; };
  function checkStrength(nameStrength, items) {
    if (!nameStrength || /%|ML/i.test(nameStrength)) return null;
    const parts = nameStrength.split("/").map(x => x.trim());
    const tailUnit = (nameStrength.match(/(MCG|MG|GM|G|IU)\s*$/i) || [])[1];
    if (!tailUnit || /IU/i.test(tailUnit)) return null;
    const want = parts.map(p => { const m = p.match(/^(\d+(?:\.\d+)?|\.\d+)\s*(MCG|MG|GM|G)?$/i); return m ? { v: toMg(m[1], m[2] || tailUnit), txt: p } : null; });
    if (want.some(w => !w)) return null;
    const have = [];
    for (const it of items) for (const st of it.allStrengths) { const m = st.match(/^(\d+(?:\.\d+)?|\.\d+)\s*(mcg|µg|mg|gm|g)\b/i); if (m) have.push(toMg(m[1], m[2])); }
    if (!have.length) return null;
    const miss = want.filter(w => !have.some(h => Math.abs(h - w.v) < 1e-6));
    return miss.length ? `Name says ${nameStrength} but ${miss.map(m => m.txt).join(", ")} not found in composition` : null;
  }

  // ---------- whole file ----------
  function processRows(rows, ctx) {
    const { idx } = ctx; const forms = ctx.forms || DEFAULT_FORMS; const aliases = ctx.aliases || DEFAULT_ALIASES;
    const nameFixes = ctx.nameFixes || {}, compFixes = ctx.compFixes || {}, okMarks = ctx.okMarks || {};
    const products = []; const issues = []; const notes = [];
    rows.forEach((r, i) => {
      const rowNo = i + 2;
      const get = k => idx[k] === undefined ? "" : r[idx[k]];
      const packName = clean(get("pack")); const compRaw = String(get("comp") ?? "");
      if (!packName && !clean(compRaw) && !clean(get("division"))) return;
      let nm = parseName(get("pack"), forms, aliases);
      const nfix = nameFixes[packName];
      let edited = false;
      if (nfix) { nm = { ...nfix, issues: [] }; edited = true; }
      let cp = parseComp(compRaw);
      const cfix = compFixes[normKey(compRaw)];
      if (cfix) { cp = { items: cfix.map(x => ({ ...x, blend: x.blend || "", source: x.source || "(edited)", key: x.role === "Active" ? ingredientKey(x.name) : "", allStrengths: x.strength ? [x.strength] : [], flags: [] })), issues: [] }; edited = true; }
      const p = {
        row: rowNo, packName, division: clean(get("division")), sap: clean(get("sap")), packcfg: clean(get("packcfg")),
        hsn: clean(get("hsn")), category: clean(get("category")), segment: clean(get("segment")),
        gstrate: num(get("gstrate")), gst: num(get("gst")), pts: num(get("pts")), ptr: num(get("ptr")), mrp: num(get("mrp")),
        notes: [], brand: nm.brand, form: nm.form ? fullName(nm.form, ctx.formNames) : "", formCode: nfix ? "(set by you)" : nm.form, release: releaseOf(nm.brand || ""), strength: nm.strength, pack: nm.pack, packNote: nm.packNote || "", comp: clean(compRaw), items: cp.items, edited, issues: []
      };
      const add = (type, msg, extra = {}) => {
        const key = type + "|" + (type === "split" || type === "complex" || type === "mismatch" ? normKey(compRaw) : packName) + "|" + msg;
        const it = { key, type, msg, row: rowNo, packName, comp: p.comp, sap: p.sap, ok: !!okMarks[key], ...extra };
        p.issues.push(it); issues.push(it);
      };
      // pack-size problems are highlighted, not counted as issues
      const PACK_MSG = /pack size/i;
      nm.issues.filter(x => !PACK_MSG.test(x.msg)).forEach(x => add(x.type, x.msg, { token: x.token, guess: x.guess }));
      nm.issues.filter(x => PACK_MSG.test(x.msg)).forEach(x => { const n = { type: "pack", msg: x.msg, row: rowNo, packName, sap: p.sap, guess: x.guess }; p.notes.push(n); notes.push(n); });
      cp.issues.forEach(x => add(x.type, x.msg, { guess: x.guess }));
      if (!p.sap) add("missing", "SAP Product Code is blank");
      if (!p.division) add("missing", "Division is blank");
      const mm = checkStrength(p.strength, p.items); if (mm) add("mismatch", mm);
      products.push(p);
    });
    // same SAP + same product details (only prices differ) -> keep the row with the higher MRP
    const sameKey = p => [p.sap, normKey(p.packName), normKey(p.division), normKey(p.comp)].join("§");
    const grp = {}; products.forEach(p => { if (p.sap) (grp[sameKey(p)] = grp[sameKey(p)] || []).push(p); });
    const drop = new Set();
    Object.values(grp).filter(a => a.length > 1).forEach(a => {
      const keep = a.reduce((best, p) => ((p.mrp ?? -Infinity) >= (best.mrp ?? -Infinity) ? p : best));
      keep.mergedFrom = a.filter(p => p !== keep).map(p => ({ row: p.row, mrp: p.mrp, ptr: p.ptr, pts: p.pts }));
      a.forEach(p => { if (p !== keep) { drop.add(p); p.issues.forEach(i => { const k = issues.indexOf(i); if (k >= 0) issues.splice(k, 1); }); p.notes.forEach(n => { const k = notes.indexOf(n); if (k >= 0) notes.splice(k, 1); }); } });
    });
    for (let k = products.length - 1; k >= 0; k--) if (drop.has(products[k])) products.splice(k, 1);
    const seen = {}; products.forEach(p => { if (p.sap) (seen[p.sap] = seen[p.sap] || []).push(p); });
    Object.values(seen).filter(a => a.length > 1).forEach(a => a.forEach(p => { const key = "missing|" + p.packName + "|dup"; const it = { key, type: "missing", msg: `SAP code ${p.sap} used on ${a.length} rows`, row: p.row, packName: p.packName, comp: p.comp, sap: p.sap, ok: !!okMarks[key] }; p.issues.push(it); issues.push(it); }));
    return { products, issues, notes };
  }
  const num = v => { if (v === "" || v === null || v === undefined) return null; const n = typeof v === "number" ? v : parseFloat(String(v).replace(/[^0-9.\-]/g, "")); return isFinite(n) ? n : null; };

  // ---------- identity / history ----------
  // identity is based on the ORIGINAL text from the file (SAP + pack name + composition), so your on-page fixes never change a Product ID;
  // spacing, capitals, apostrophes and punctuation spacing are ignored
  const rawKey = t => clean(t).toLowerCase().replace(/['\u2019]/g, "").replace(/\s*([,;:+&()\/.-])\s*/g, "$1").replace(/\s+/g, " ");
  const idKey = p => [p.sap, rawKey(p.packName), rawKey(p.comp)].join("§");

  // "same product" key that ignores SAP code, pack size and a leading "New" in the brand name:
  // brand + formulation + strength + composition. Used when an SKU's exact key no longer matches.
  const famBrand = b => rawKey(b || "").replace(/^new\s+/, "");
  const famKey = (brand, form, strength, comp) => [famBrand(brand), rawKey(form || ""), rawKey(strength || ""), rawKey(comp || "")].join("§");
  const compOfKey = k => String(k || "").split("§").slice(2).join("§");

  function applyHistory(products, hist, month) {
    const ids = hist.ids || {}; let next = hist.nextId || 1;
    const byKey = {}; const bySap = {}; const byFam = {};
    for (const [id, r] of Object.entries(ids)) if (r.status !== "Retired") {
      (byKey[r.key] = byKey[r.key] || []).push(id); (bySap[r.sap] = bySap[r.sap] || []).push(id);
      if (r.status === "Active") { const f = famKey(r.brand, r.form, r.strength, compOfKey(r.key)); (byFam[f] = byFam[f] || []).push(id); }
    }
    const changes = { created: [], retired: [], reactivated: [], inactive: [], updated: [] };
    const used = new Set(); const newIds = JSON.parse(JSON.stringify(ids));
    // pass 1: exact matches first, so a fallback below can never take an ID that still matches exactly
    for (const p of products) {
      const id = (byKey[idKey(p)] || []).find(x => !used.has(x));
      if (!id) continue;
      if (newIds[id].status === "Inactive") { newIds[id].status = "Active"; newIds[id].timeline.push({ month, ev: "Back in list" }); changes.reactivated.push(id); }
      used.add(id); p.id = id;
    }
    // pass 2: same brand + formulation + strength + composition (pack size / SAP code / "New" prefix changed) → keep the ID
    for (const p of products) {
      if (p.id) continue;
      const cands = (byFam[famKey(p.brand, p.form, p.strength, p.comp)] || []).filter(x => !used.has(x));
      const id = cands.length === 1 ? cands[0] : cands.find(x => rawKey(newIds[x].pack || "") === rawKey(p.pack || "")) || null;
      if (!id) continue;
      const r = newIds[id], what = [];
      if (rawKey(r.pack || "") !== rawKey(p.pack || "")) what.push(`pack ${r.pack || "—"} → ${p.pack || "—"}`);
      if (String(r.sap ?? "") !== String(p.sap ?? "")) what.push(`SAP ${r.sap || "—"} → ${p.sap || "—"}`);
      if ((r.brand || "") !== (p.brand || "")) what.push(`brand ${r.brand || "—"} → ${p.brand || "—"}`);
      if (!what.length && rawKey(r.packName || "") !== rawKey(p.packName || "")) what.push(`SKU name ${r.packName} → ${p.packName}`);
      r.timeline.push({ month, ev: "Changed: " + what.join("; ") });
      Object.assign(r, { key: idKey(p), sap: p.sap, brand: p.brand, form: p.form, strength: p.strength, pack: p.pack, packName: p.packName });
      changes.updated.push(id); used.add(id); p.id = id;
    }
    // pass 3: anything still unmatched gets a new ID (an old ID with the same SAP code is retired and linked to it)
    for (const p of products) {
      if (p.id) continue;
      const k = idKey(p), id = "FL-" + String(next++).padStart(6, "0");
      newIds[id] = { key: k, sap: p.sap, brand: p.brand, form: p.form, strength: p.strength, pack: p.pack, packName: p.packName, status: "Active", created: month, timeline: [{ month, ev: "Created" }] };
      changes.created.push(id);
      const old = (bySap[p.sap] || []).find(o => !used.has(o) && newIds[o].status !== "Retired");
      if (old && p.sap) { newIds[old].status = "Retired"; newIds[old].replacedBy = id; newIds[old].timeline.push({ month, ev: "Retired, replaced by " + id }); newIds[id].replaces = old; newIds[id].timeline[0].ev = "Created (replaces " + old + ")"; changes.retired.push(old); used.add(old); }
      used.add(id); p.id = id;
    }
    for (const [id, r] of Object.entries(newIds)) if (!used.has(id) && r.status === "Active") { r.status = "Inactive"; r.timeline.push({ month, ev: "Not in list" }); changes.inactive.push(id); }
    return { ids: newIds, nextId: next, changes };
  }

  function compareMonths(products, prevSnap) {
    const moves = [], prices = [];
    if (!prevSnap) return { moves, prices, brandMoves: [] };
    const prevById = Object.fromEntries(prevSnap.products.map(x => [x.id, x]));
    const prevBySap = Object.fromEntries(prevSnap.products.map(x => [x.sap, x]));
    for (const p of products) {
      const o = prevById[p.id] || (p.sap && prevBySap[p.sap]);
      if (!o) continue;
      if (o.division !== p.division) moves.push({ id: p.id, brand: p.brand, packName: p.packName, sap: p.sap, from: o.division, to: p.division });
      if (o.pack !== undefined && (o.pack || "") !== (p.pack || "")) continue;   // pack size changed: not a price change
      for (const f of ["pts", "ptr", "mrp", "gst"]) if (o[f] != null && p[f] != null && Math.abs(o[f] - p[f]) > 0.005) prices.push({ id: p.id, brand: p.brand, packName: p.packName, field: f.toUpperCase(), old: o[f], now: p[f], pct: o[f] ? (p[f] - o[f]) / o[f] * 100 : null });
    }
    // brand-level
    const byBrand = {};
    for (const m of moves) (byBrand[m.brand + "|" + m.from + "|" + m.to] = byBrand[m.brand + "|" + m.from + "|" + m.to] || []).push(m);
    const brandMoves = Object.values(byBrand).map(ms => {
      const { brand, from } = ms[0];
      const stayed = products.filter(p => p.brand === brand && p.division === from).length;
      return { brand, from, to: ms[0].to, packs: ms.map(m => m.packName), saps: ms.map(m => m.sap), type: stayed ? "Partial move" : "Full move" };
    });
    return { moves, prices, brandMoves };
  }

  return { DEFAULT_FORMS, DEFAULT_ALIASES, FULL, fullName, mapHeaders, parseName, parseComp, processRows, applyHistory, compareMonths, normKey, clean, ingredientKey, idKey };
})();
export default FL;

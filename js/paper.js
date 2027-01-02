(window.CP_FILES = window.CP_FILES || {})["paper.js"] = "33.5"; // file version, checked by common.js
// v42: « Paper grading » page of the teacher. A paper copy of a remote quiz (bubble sheet made by paper_sheet.py) is
// photographed page by page; js/paper_read.js reads the bubbles in the browser (no AI, nothing leaves the phone before
// « Save »); the teacher checks the reading on the photo (a tap changes a bubble), picks the student, saves. The mark is
// computed by the database (t_paper_save). The photos then go to the teacher's Google Drive (Edge Function project-drive).

Object.assign(ERROR_MESSAGES, {
  NO_LAYOUT: "This version has no answer-sheet layout yet: load its layout file first (top of the page).",
  BAD_LAYOUT: "This is not a layout file of ClassPulse (layout_<code>_<version>.json).",
  LAYOUT_OTHER_VERSION: "This layout file is for another version.",
  LAYOUT_KEYS_NOT_FOUND: "Some questions of the sheet are not in this version of the quiz",
  BAD_VERSIONS: "Unknown version for this quiz.",
  STUDENT_HAS_COPY: "This student already has a paper copy in this quiz: open it in the list instead.",
  WHO_IS_IT: "Choose the student, or type a name for a copy outside the list.",
  NOT_IN_CLASS: "This student is not in the class of the quiz.",
  BAD_DATA: "The reading of the copy is not valid: read the photos again.",
  NOT_FOUND: "This copy does not exist any more (deleted?). Refresh the page.",
  BAD_PAGE: "Unknown page number.",
  TOO_MANY_REQUESTS: "Too many uploads in one hour: wait a little.",
  BAD_TICKET: "The upload permission has expired: press « Upload the photos again ».",
  DRIVE_NOT_SET: "Google Drive is not connected: connect it in ⚙ Supervision settings, then upload the photos again.",
  DRIVE_SCRIPT_ERROR: "Google Drive did not answer correctly: try again in a moment.",
  NO_FILE: "No photo to upload.",
  PAPER_COPIES_EXIST: "This version already has copies read with its sheet: a new sheet would not match them.",
});

const PP = { rq: new URLSearchParams(location.search).get("rq"), d: null, layouts: {}, copy: null, busy: false };
const PP_MAX_PX = 2400;        // long side of the photo kept for reading and for Drive
const PP_JPEG = 0.86;
const PP_READ_ERR = {
  CORNERS_NOT_FOUND: "The 4 black squares are not all visible. Take the photo again: the whole sheet, flat, with some margin.",
  NO_LAYOUT: "The QR code is of a version that has no layout here.",
  VERSION_UNKNOWN: "The QR code could not be read. Take the photo again, sharper, or add the other page first.",
  PAGE_UNKNOWN: "The page could not be found from the QR code.",
};
const PP_PB = { doubt: "not sure", double: "two bubbles", gap: "blank column inside the number", blank: "nothing filled", differ: "the two student numbers differ", over: "above the maximum" };

// ------------------------------------------------------------------ start
(async function ppStart() {
  const v = $("view");
  if (!PP.rq) { v.innerHTML = `<div class="card"><p>Open this page from ClassPulse: Remote quizzes → <strong>📷 Paper</strong>.</p></div>`; return; }
  const s = await db.auth.getSession();
  if (!s || !s.data || !s.data.session) {
    v.innerHTML = `<div class="card"><p>Log in first on the <a href="teacher.html">teacher page</a>, then come back here.</p></div>`; return;
  }
  await ppLoad();
})();

async function ppLoad() {
  try { PP.d = await rpc("t_paper_get", { p_rq: PP.rq }); }
  catch (e) { $("view").innerHTML = `<div class="card"><p class="pp-pb">${esc(errorText(e))}</p></div>`; return; }
  PP.layouts = {};
  (PP.d.versions || []).forEach((v) => { if (v.layout) PP.layouts[v.layout.code + "|" + v.label] = v.layout; });
  ppRender();
}

function ppVersion(label) { return (PP.d.versions || []).find((v) => v.label === label); }
function ppStudent(id) { return (PP.d.students || []).find((s) => s.id === id); }
function ppWho(sh) {
  const s = sh.student_id && ppStudent(sh.student_id);
  return s ? `${s.last_name} ${s.first_name}` : sh.guest_name || "—";
}
function ppNum(x) { return x == null || x === "" ? "—" : Number(x).toFixed(2).replace(/\.00$/, ""); }
function ppWrittenMax(lay) { return (lay ? lay.items : []).filter((it) => it.kind === "written").reduce((a, it) => a + Number(it.max), 0); }
// v45: with an own marking scheme the bubbles are worth their scheme total (real points), not total_points.
function ppBubblesMax(q) { return q.scheme ? Math.round(Number(q.scheme.bubbles) * 100) / 100 : Number(q.total_points); }
function ppWorth(it) { return it.worth != null && Number(it.worth) !== Number(it.max) ? ` · counts /${ppNum(it.worth)}` : ""; }

// ------------------------------------------------------------------ main view
function ppRender() {
  if (PP.copy) return ppRenderCopy();
  const d = PP.d, q = d.quiz, vers = d.versions || [];
  const ready = vers.filter((v) => v.layout).length;
  const sheets = d.sheets || [];
  const avg = sheets.length ? (sheets.reduce((a, s) => a + Number(s.mark || 0), 0) / sheets.length).toFixed(2) : "—";
  $("view").innerHTML = `
    <div class="card">
      <h3 style="margin-top:0">${esc(q.title)}</h3>
      <p class="small-t">Paper copies, read from photos. ${q.scheme ? `Marking scheme: bubbles /${ppBubblesMax(q)} + your marks, out of ${Number(q.total_points)}${q.scheme.cap ? " (capped)" : ""}.`
        : `Online part /${Number(q.total_points)} · your marks on the copy are added to it.`} <a href="marking.html?rq=${encodeURIComponent(PP.rq)}">⚖ Marking scheme</a>
        ${q.folder_url ? ` · <a href="${esc(q.folder_url)}" target="_blank" rel="noopener">📁 Photos in Drive</a>` : ""}</p>
      <div class="mp-kpis"><div><strong>${sheets.length}</strong><span>copies</span></div><div><strong>${avg}</strong><span>average</span></div>
        <div><strong>${ready} / ${vers.length}</strong><span>versions ready</span></div></div>
    </div>
    <div class="card"><h3 style="margin-top:0">Answer sheets</h3>
      <p class="muted small-t" style="margin-top:0">Each version needs once the layout of its paper sheet: make the sheets in ClassPulse (the layouts are then saved here), or load the layout file made with the exam (layout_&lt;code&gt;_&lt;version&gt;.json).</p>
      <p style="margin:4px 0 8px"><a class="btn sm" href="paper_sheet.html?rq=${encodeURIComponent(PP.rq)}">🖨 Print paper sheet</a></p>
      ${vers.map((v) => `<div class="row-actions" style="align-items:center;margin:4px 0">
        <strong style="min-width:90px">Version ${esc(v.label)}</strong>
        ${v.layout ? `<span class="chip green">ready</span> <span class="muted small-t">${v.layout.items.length} items · sheet ${esc(v.layout.code)} · your marks /${ppWrittenMax(v.layout)}</span>`
          : `<span class="chip">no layout</span>`}
        <label class="btn sec sm" style="margin-left:auto">${v.layout ? "Replace" : "Load"} the layout<input type="file" accept=".json,application/json" data-pplay="${esc(v.label)}" class="hidden"></label></div>`).join("")}
    </div>
    <div class="card"><h3 style="margin-top:0">New copy</h3>
      ${ready ? `<p class="small-t" style="margin-top:0">One photo per page of the copy, the sheet flat, the 4 black squares visible. You can add the pages one after the other.</p>
        <div class="row-actions">
          <label class="btn">📷 Take a photo<input type="file" accept="image/*" capture="environment" id="ppCam" class="hidden"></label>
          <label class="btn sec">🖼 Choose photos<input type="file" accept="image/*" multiple id="ppPick" class="hidden"></label></div>`
        : `<p class="muted">Load the layout of at least one version first.</p>`}
    </div>
    <div class="card"><div class="row-actions" style="justify-content:space-between;align-items:center">
        <h3 style="margin:0">Copies</h3><span><button class="btn sec sm" id="ppReload">↻ Refresh</button> ${sheets.length ? `<button class="btn sec sm" id="ppExport">⬇ Excel</button>` : ""}</span></div>
      <div class="mp-scroll"><table class="mp-table"><thead><tr><th>Student</th><th>Version</th><th>Bubbles /${ppBubblesMax(q)}</th><th>Your marks</th><th>Mark</th><th>Photos</th><th></th></tr></thead><tbody>
      ${sheets.map((sh) => {
        const s = sh.student_id && ppStudent(sh.student_id);
        const lay = (ppVersion(sh.version) || {}).layout;
        const pages = lay ? lay.pages.length : 0, got = (sh.photos || []).length;
        return `<tr><td><strong>${esc(ppWho(sh))}</strong><div class="muted small-t">${s ? esc(s.matricule) : "not in the list"}${(sh.flags || []).length ? ` · <span class="pp-pb">⚠ ${(sh.flags || []).length} to check</span>` : ""}</div></td>
          <td>${esc(sh.version)}</td><td>${ppNum(sh.auto_mark)}</td><td>${ppNum(sh.written_total)}</td>
          <td><strong>${ppNum(sh.mark)}</strong> / ${ppNum(sh.mark_max)}</td>
          <td class="small-t">${(sh.photos || []).slice().sort((a, b) => a.page - b.page).map((p) => p.url ? `<a href="${esc(p.url)}" target="_blank" rel="noopener">p.${p.page}</a>` : `p.${p.page}`).join(" ")}
            ${got < pages ? `<span class="pp-pb">${got}/${pages}</span>` : ""}</td>
          <td style="white-space:nowrap"><button class="btn sec sm" data-ppopen="${sh.id}">Open</button> <button class="btn sec sm" data-ppdel="${sh.id}" title="Delete this copy (the photos stay in Drive)">✕</button></td></tr>`;
      }).join("") || `<tr><td colspan="7" class="muted">No copy yet.</td></tr>`}
      </tbody></table></div>
      <p class="muted small-t">« Bubbles » is the mark of the bubbled questions, computed like the online answers. « Your marks » are the circles you filled on the copy for the written questions.</p>
    </div>`;
  document.querySelectorAll("[data-pplay]").forEach((i) => i.onchange = () => ppLoadLayout(i.dataset.pplay, i.files[0]));
  if ($("ppCam")) $("ppCam").onchange = (e) => ppNewCopy(e.target.files);
  if ($("ppPick")) $("ppPick").onchange = (e) => ppNewCopy(e.target.files);
  $("ppReload").onclick = ppLoad;
  if ($("ppExport")) $("ppExport").onclick = ppExport;
  document.querySelectorAll("[data-ppopen]").forEach((b) => b.onclick = () => ppOpenSheet(Number(b.dataset.ppopen)));
  document.querySelectorAll("[data-ppdel]").forEach((b) => b.onclick = () => ppDelete(Number(b.dataset.ppdel)));
}

async function ppLoadLayout(label, file) {
  if (!file) return;
  let lay;
  try { lay = JSON.parse(await ppText(file)); } catch (e) { toast(ERROR_MESSAGES.BAD_LAYOUT, "error"); return; }
  try {
    const r = await rpc("t_paper_layout_set", { p_rq: PP.rq, p_label: label, p_layout: lay });
    toast(`Version ${label}: ${r.items} items loaded${r.questions_not_on_paper ? `, ${r.questions_not_on_paper} question(s) of the quiz are not on the sheet` : ""}.`, "ok");
    await ppLoad();
  } catch (e) {
    const m = String(e.message || e);
    toast(errorText(e) + (/^LAYOUT_KEYS_NOT_FOUND:/.test(m) ? ": " + m.split(":").slice(1).join(":").trim() + ". Check that the layout is the one of this quiz." : ""), "error");
  }
}

function ppText(file) {
  return new Promise((ok, ko) => { const r = new FileReader(); r.onload = () => ok(String(r.result)); r.onerror = () => ko(r.error); r.readAsText(file); });
}

async function ppDelete(id) {
  const sh = (PP.d.sheets || []).find((s) => s.id === id);
  if (!sh || !confirm(`Delete the paper copy of ${ppWho(sh)}? Its photos stay in Drive.`)) return;
  try { await rpc("t_paper_delete", { p_rq: PP.rq, p_sheet: id }); toast("Copy deleted.", "ok"); await ppLoad(); }
  catch (e) { toast(errorText(e), "error"); }
}

// ------------------------------------------------------------------ photos -> reading
async function ppImage(file) {
  let src;
  try { src = await createImageBitmap(file, { imageOrientation: "from-image" }); }
  catch (e) {
    src = await new Promise((ok, ko) => { const im = new Image(); im.onload = () => ok(im); im.onerror = ko; im.src = URL.createObjectURL(file); });
  }
  const w0 = src.width || src.naturalWidth, h0 = src.height || src.naturalHeight;
  const k = Math.min(1, PP_MAX_PX / Math.max(w0, h0));
  const c = document.createElement("canvas");
  c.width = Math.round(w0 * k); c.height = Math.round(h0 * k);
  c.getContext("2d").drawImage(src, 0, 0, c.width, c.height);
  return c;
}

function ppEmptyCopy(sheet) {
  return { sheet: sheet ? sheet.id : null, old: sheet || null, version: sheet ? sheet.version : null, pages: [], errors: [],
    student_id: sheet ? sheet.student_id : null, guest_name: sheet ? sheet.guest_name || "" : "", note: sheet ? sheet.note || "" : "",
    written: sheet ? Object.assign({}, sheet.written || {}) : {}, writtenSet: {}, edited: [], who: sheet ? "kept" : "" };
}

async function ppNewCopy(files) {
  if (!files || !files.length) return;
  if (!PP.copy) PP.copy = ppEmptyCopy(null);
  await ppAddPhotos(files);
}

async function ppAddPhotos(files) {
  const c = PP.copy;
  c.errors = [];
  $("view").classList.add("pp-busy");
  toast(`Reading ${files.length} photo(s)…`, "ok");
  for (const f of Array.from(files)) {
    let canvas, res;
    try {
      canvas = await ppImage(f);
      const img = canvas.getContext("2d").getImageData(0, 0, canvas.width, canvas.height);
      res = CPPaper.read(img, PP.layouts);
      if (!res.ok && (res.error === "VERSION_UNKNOWN" || res.error === "PAGE_UNKNOWN") && c.version) {
        // the QR of this page is not readable: try the pages of the version of the other photos that are still missing
        const lay = ppLayoutOf(c.version);
        for (const p of lay ? lay.pages : []) {
          if (c.pages.some((x) => x.page === p.page)) continue;
          const r2 = CPPaper.read(img, PP.layouts, { code: lay.code, version: c.version, page: p.page });
          if (r2.ok) { res = r2; res.warn.push("PAGE_GUESSED"); break; }
        }
      }
    } catch (e) { res = { ok: false, error: "IMAGE_ERROR" }; }
    if (!res.ok) { c.errors.push(`${f.name}: ${PP_READ_ERR[res.error] || "this photo could not be read (" + res.error + ")."}`); continue; }
    if (c.version && res.version !== c.version) { c.errors.push(`${f.name}: this page is of version ${res.version}, the copy is version ${c.version}. Is it another copy?`); continue; }
    c.version = res.version;
    c.pages = c.pages.filter((x) => x.page !== res.page).concat([{ page: res.page, canvas, res, groups: res.groups, done: false }])
      .sort((a, b) => a.page - b.page);
  }
  $("view").classList.remove("pp-busy");
  if (!c.pages.length && !c.sheet) { const errs = c.errors; PP.copy = null; ppRender(); errs.forEach((e) => toast(e, "error")); return; }
  ppRead();
  ppRender();
}

function ppLayoutOf(version) {
  return Object.entries(PP.layouts).filter(([k]) => k.endsWith("|" + version)).map(([, l]) => l)[0] || null;
}

// The answers of the copy, from the groups of all its pages (after the taps of the teacher).
function ppRead() {
  const c = PP.copy, lay = ppLayoutOf(c.version);
  if (!lay || !c.pages.length) return;
  const groups = {};
  c.pages.forEach((p) => Object.assign(groups, p.groups));
  const a = CPPaper.answers(lay, groups);
  c.read = a;
  lay.items.filter((it) => it.kind === "written").forEach((it) => {
    if (!c.writtenSet[it.group] && it.group in a.written) c.written[it.group] = a.written[it.group];
  });
  if (!c.student_id && c.who !== "guest" && a.matricule) {
    const s = (PP.d.students || []).find((x) => String(x.matricule) === a.matricule);
    if (s) { c.student_id = s.id; c.who = "auto"; }
  }
  if (a.version_bubble && a.version_bubble !== c.version) a.problems.push({ key: "version", what: "bubble " + a.version_bubble });
}

// ------------------------------------------------------------------ review of one copy
function ppRenderCopy() {
  const c = PP.copy, lay = ppLayoutOf(c.version), q = PP.d.quiz;
  const a = c.read || { answers: (c.old || {}).answers || {}, problems: [], matricule: (c.old || {}).matricule_read || "" };
  const missing = lay ? lay.pages.filter((p) => !c.pages.some((x) => x.page === p.page) && !((c.old || {}).photos || []).some((x) => x.page === p.page)) : [];
  const taken = new Set((PP.d.sheets || []).filter((s) => s.student_id && s.id !== c.sheet).map((s) => s.student_id));
  const st = c.student_id && ppStudent(c.student_id);
  const items = lay ? lay.items.filter((it) => it.kind !== "written") : [];
  const written = lay ? lay.items.filter((it) => it.kind === "written") : [];
  const pbKeys = new Set(a.problems.map((p) => p.key));
  $("view").innerHTML = `
    <div class="card">
      <div class="row-actions" style="justify-content:space-between;align-items:center">
        <button class="btn sec sm" id="ppBack">← Copies</button><strong>${c.sheet ? "Copy of " + esc(ppWho(c.old)) : "New copy"} · version ${esc(c.version || "?")}</strong></div>
      ${c.errors.map((e) => `<p class="pp-pb small-t">⚠ ${esc(e)}</p>`).join("")}
      ${missing.length ? `<p class="small-t">Page(s) still missing: <strong>${missing.map((p) => p.page).join(", ")}</strong>.</p>` : ""}
      <div class="row-actions">
        <label class="btn sm">📷 ${c.pages.length ? "Add or replace a page" : "Take the photos"}<input type="file" accept="image/*" capture="environment" id="ppCam2" class="hidden"></label>
        <label class="btn sec sm">🖼 Choose photos<input type="file" accept="image/*" multiple id="ppPick2" class="hidden"></label></div>
    </div>
    <div class="card"><h3 style="margin-top:0">Who</h3>
      <p class="small-t" style="margin-top:0">Student number read on the copy: <strong>${esc(a.matricule || "—")}</strong>${a.matricule && !st && c.who !== "guest" ? ` <span class="pp-pb">· not found in the class</span>` : ""}${st && c.who === "auto" ? ` <span class="pp-ok">· found</span>` : ""}</p>
      <select id="ppWho">
        <option value="">— choose the student —</option>
        ${(PP.d.students || []).map((s) => `<option value="${s.id}" ${s.id === c.student_id ? "selected" : ""} ${taken.has(s.id) ? "disabled" : ""}>${esc(s.matricule)} · ${esc(s.last_name)} ${esc(s.first_name)}${taken.has(s.id) ? " (has a copy)" : ""}</option>`).join("")}
        <option value="guest" ${!c.student_id && c.who === "guest" ? "selected" : ""}>Not in the list (type a name)</option>
      </select>
      ${!c.student_id && c.who === "guest" ? `<input id="ppGuest" type="text" maxlength="120" placeholder="last and first name" value="${esc(c.guest_name)}" style="margin-top:6px">` : ""}
    </div>
    ${c.pages.length ? `<div class="card"><h3 style="margin-top:0">Check the reading</h3>
      <p class="small-t pp-legend" style="margin-top:0">Tap a bubble to fill it or to empty it. <span style="background:#1E7F4F"></span>read as filled <span style="background:#E08A00"></span>to check</p>
      ${c.pages.map((p, i) => `<div class="pp-photo"><div class="small-t"><strong>Page ${p.page}</strong>${p.res.warn.includes("PAGE_GUESSED") ? ` <span class="pp-pb">(QR not read: page guessed)</span>` : ""}${p.res.warn.includes("LOW_RESOLUTION") ? ` <span class="pp-pb">(photo too small: come closer)</span>` : ""}</div>
        <canvas data-ppcv="${i}"></canvas></div>`).join("")}</div>` : ""}
    <div class="card"><h3 style="margin-top:0">Answers</h3>
      ${a.problems.length ? `<p class="pp-pb small-t" style="margin-top:0">⚠ To check: ${a.problems.map((p) => `${esc(p.key)} (${esc(PP_PB[p.what] || p.what)})`).join(" · ")}</p>` : c.pages.length ? `<p class="pp-ok small-t" style="margin-top:0">✓ Every bubble is clear.</p>` : ""}
      <div class="pp-grid">${items.map((it) => {
        const v = (c.read ? a.answers : ((c.old || {}).answers || {}))[it.key];
        const txt = v == null ? "—" : v.positions ? v.positions.map((x) => x + 1).join(", ") : String(v.number);
        return `<div class="small-t ${pbKeys.has(it.key) ? "pp-pb" : ""}"><strong>${esc(it.key)}</strong>: ${esc(txt)}</div>`;
      }).join("")}</div>
      ${written.length ? `<h4>Your marks on the copy</h4><div class="pp-grid">${written.map((it) => `<label class="small-t">${esc(ppGroupName(it.group))} (max ${Number(it.max)}${ppWorth(it)})
          <input type="number" min="0" max="${Number(it.max)}" step="0.25" data-ppw="${esc(it.group)}" value="${c.written[it.group] == null ? "" : c.written[it.group]}"
            class="${pbKeys.has(it.group) ? "pp-pb" : ""}" style="max-width:110px"></label>`).join("")}</div>` : ""}
      <textarea id="ppNote" rows="2" maxlength="2000" placeholder="note (optional)" style="margin-top:8px">${esc(c.note)}</textarea>
      <div class="row-actions" style="margin-top:8px">
        <button class="btn" id="ppSave">💾 Save${c.pages.length ? " and send the photos to Drive" : ""}</button>
        <button class="btn sec" id="ppCancel">Cancel</button></div>
      <p class="muted small-t">The mark is computed by ClassPulse when you save: bubbles /${ppBubblesMax(q)} + your marks${lay ? " /" + ppWrittenMax(lay) : ""}.</p>
    </div>`;
  $("ppBack").onclick = $("ppCancel").onclick = () => { if (!c.pages.length || confirm("Leave this copy without saving?")) { PP.copy = null; ppRender(); } };
  $("ppCam2").onchange = (e) => ppAddPhotos(e.target.files);
  $("ppPick2").onchange = (e) => ppAddPhotos(e.target.files);
  $("ppWho").onchange = (e) => {
    const v = e.target.value;
    c.student_id = v && v !== "guest" ? v : null; c.who = v === "guest" ? "guest" : v ? "chosen" : "";
    ppRenderCopy();
  };
  if ($("ppGuest")) $("ppGuest").oninput = (e) => { c.guest_name = e.target.value; };
  $("ppNote").oninput = (e) => { c.note = e.target.value; };
  document.querySelectorAll("[data-ppw]").forEach((i) => i.onchange = () => {
    c.writtenSet[i.dataset.ppw] = true;
    c.written[i.dataset.ppw] = i.value === "" ? null : Number(i.value);
  });
  $("ppSave").onclick = ppSave;
  c.pages.forEach((p, i) => ppDraw(p, document.querySelector(`[data-ppcv="${i}"]`)));
}

function ppGroupName(g) {
  // v43: a sheet made by ClassPulse gives the name of each mark line (« label »)
  for (const lay of Object.values(PP.layouts)) {
    const it = lay.items.find((x) => x.kind === "written" && x.group === g && x.label);
    if (it) return it.label;
  }
  const m = /^e(\d+)(?:q(\d+))?_mark$/.exec(g);
  return m ? `Ex. ${m[1]}${m[2] ? " · Q" + m[2] : ""}` : g;
}

// The photo with a circle on every bubble that matters: green = read as filled, orange = a group to check.
function ppDraw(p, cv) {
  const src = p.canvas;
  cv.width = src.width; cv.height = src.height;
  const g = cv.getContext("2d");
  g.drawImage(src, 0, 0);
  const bad = new Set(Object.entries(p.groups).filter(([, x]) => x.state === "doubt" || x.state === "double").map(([k]) => k));
  const lw = Math.max(2, src.width / 500);
  p.res.bubbles.forEach((b, i) => {
    const grp = p.groups[b.g], on = grp && grp.chosen.includes(i);
    if (!on && !bad.has(b.g)) return;
    g.beginPath(); g.arc(b.x, b.y, b.r * 1.35, 0, 2 * Math.PI);
    g.lineWidth = lw * (on ? 1.6 : 1); g.strokeStyle = bad.has(b.g) ? "#E08A00" : "#1E7F4F"; g.stroke();
  });
  cv.onclick = (e) => {
    const box = cv.getBoundingClientRect();
    const x = (e.clientX - box.left) * cv.width / box.width, y = (e.clientY - box.top) * cv.height / box.height;
    let best = -1, dmin = Infinity;
    p.res.bubbles.forEach((b, i) => { const d = Math.hypot(b.x - x, b.y - y); if (d < dmin && d < b.r * 1.8) { dmin = d; best = i; } });
    if (best < 0) return;
    ppToggle(p, best);
    ppRead(); ppRenderCopy();
  };
}

function ppToggle(p, i) {
  const b = p.res.bubbles[i], grp = p.groups[b.g];
  if (!grp) return;
  const multi = CPPaper.isMulti(b.g, grp.idx.length, ppVersion(PP.copy.version) ? ppVersion(PP.copy.version).layout : null);
  let chosen = grp.chosen.slice();
  if (multi) chosen = chosen.includes(i) ? chosen.filter((x) => x !== i) : chosen.concat([i]).sort((m, n) => m - n);
  else chosen = chosen.length === 1 && chosen[0] === i ? [] : [i];
  p.groups[b.g] = Object.assign({}, grp, { chosen, labels: chosen.map((k) => p.res.bubbles[k].l), state: chosen.length ? "ok" : "blank", byHand: true });
  // a tap on a mark of the teacher sets that mark again from the bubbles
  if (/_mark(_\w+)?$/.test(b.g)) delete PP.copy.writtenSet[b.g.replace(/_mark_\w+$/, "_mark")];
  if (!PP.copy.edited.includes(b.g)) PP.copy.edited.push(b.g);
}

// ------------------------------------------------------------------ save + photos to Drive
async function ppSave() {
  const c = PP.copy, a = c.read;
  if (!c.version) { toast("Take the photos of the copy first.", "error"); return; }
  if (!c.student_id && !(c.who === "guest" && c.guest_name.trim())) { toast(ERROR_MESSAGES.WHO_IS_IT, "error"); return; }
  const written = {}, lay = ppLayoutOf(c.version);
  Object.entries(c.written).forEach(([k, v]) => { if (v != null && v !== "" && !isNaN(v)) written[k] = Number(v); });
  const over = (lay ? lay.items : []).find((it) => it.kind === "written" && written[it.group] != null && (written[it.group] < 0 || written[it.group] > Number(it.max)));
  if (over) { toast(`${ppGroupName(over.group)}: the mark must be between 0 and ${Number(over.max)}.`, "error"); return; }
  const data = {
    version: c.version, student_id: c.student_id || "", guest_name: c.student_id ? "" : c.guest_name.trim(),
    matricule_read: a ? a.matricule : (c.old || {}).matricule_read || "",
    answers: a ? a.answers : (c.old || {}).answers || {}, written,
    flags: a ? a.problems.filter((p) => !c.edited.includes(p.key)).map((p) => p.key + ": " + (PP_PB[p.what] || p.what))
      .concat(c.edited.map((g) => g + ": changed by hand")) : (c.old || {}).flags || [],
    note: c.note,
  };
  const btn = $("ppSave");
  btn.disabled = true;
  let r;
  try { r = await rpc("t_paper_save", { p_rq: PP.rq, p_sheet: c.sheet, p_data: data }); }
  catch (e) { btn.disabled = false; toast(errorText(e), "error"); return; }
  c.sheet = r.id;
  toast(`Saved: ${ppNum(r.mark)} / ${ppNum(r.mark_max)}`, "ok");
  const fails = await ppUpload(c);
  if (fails.length) {
    btn.disabled = false;
    btn.textContent = "⬆ Upload the photos again";
    btn.onclick = async () => { btn.disabled = true; const f2 = await ppUpload(c); if (!f2.length) { PP.copy = null; await ppLoad(); } else btn.disabled = false; };
    toast(`Mark saved, but ${fails.length} photo(s) not sent to Drive: ${fails[0]}`, "error");
    return;
  }
  PP.copy = null;
  await ppLoad();
}

// Sends the pages not sent yet. Returns the error messages.
async function ppUpload(c) {
  const fails = [];
  for (const p of c.pages.filter((x) => !x.done)) {
    try {
      const blob = await new Promise((ok) => p.canvas.toBlob(ok, "image/jpeg", PP_JPEG));
      const b64 = await fileToBase64(blob);
      const ticket = await rpc("t_paper_ticket", { p_rq: PP.rq, p_sheet: c.sheet, p_page: p.page });
      let res;
      try {
        res = await fetch(CONFIG.supabaseUrl.replace(/\/$/, "") + "/functions/v1/project-drive", {
          method: "POST", headers: { "Content-Type": "application/json", apikey: CONFIG.supabaseAnonKey, Authorization: "Bearer " + CONFIG.supabaseAnonKey },
          body: JSON.stringify({ action: "paper_photo", ticket, data: b64, mime: "image/jpeg" }),
        });
      } catch (e) { throw new Error(ERROR_MESSAGES.NETWORK || "Network problem."); }
      const j = await res.json().catch(() => null);
      if (!j || !j.ok) throw new Error(errorText({ message: (j && j.error) || "HTTP " + res.status }));
      p.done = true;
    } catch (e) { fails.push(`page ${p.page}: ${e.message || e}`); }
  }
  return fails;
}

// An old copy: its answers as saved, its photos in Drive; new photos read again replace the answers.
function ppOpenSheet(id) {
  const sh = (PP.d.sheets || []).find((s) => s.id === id);
  if (!sh) return;
  PP.copy = ppEmptyCopy(sh);
  PP.copy.who = sh.student_id ? "chosen" : "guest";
  ppRender();
}

// ------------------------------------------------------------------ Excel
function ppExport() {
  const d = PP.d, q = d.quiz, sheets = d.sheets || [];
  const keys = [], wgroups = [];
  (d.versions || []).forEach((v) => (v.layout ? v.layout.items : []).forEach((it) => {
    if (it.kind === "written") { if (!wgroups.includes(it.group)) wgroups.push(it.group); }
    else if (!keys.includes(it.key)) keys.push(it.key);
  }));
  const head = ["Student number", "Last name", "First name", "Version", `Bubbles /${ppBubblesMax(q)}`, "Your marks", "Mark", "Out of",
    ...wgroups.map(ppGroupName), ...keys, "To check", "Note", "Photos"];
  const rows = sheets.map((sh) => {
    const s = sh.student_id && ppStudent(sh.student_id), det = {};
    (sh.detail || []).forEach((x) => { det[x.key] = Number(x.score); });
    return [s ? s.matricule : sh.matricule_read || "", s ? s.last_name : sh.guest_name || "", s ? s.first_name : "", sh.version,
      sh.auto_mark == null ? "" : Number(sh.auto_mark), Number(sh.written_total || 0), Number(sh.mark || 0), Number(sh.mark_max || 0),
      ...wgroups.map((g) => (sh.written || {})[g] == null ? "" : Number(sh.written[g])), ...keys.map((k) => k in det ? det[k] : ""),
      (sh.flags || []).join(" ; "), sh.note || "", (sh.photos || []).map((p) => p.url).join(" ")];
  });
  const wb = XLSX.utils.book_new(), ws = XLSX.utils.aoa_to_sheet([head, ...rows]);
  ws["!cols"] = head.map((h) => ({ wch: Math.max(8, Math.min(24, String(h).length + 2)) }));
  XLSX.utils.book_append_sheet(wb, ws, "Paper copies");
  XLSX.writeFile(wb, `paper_${String(q.title).replace(/[^\w-]+/g, "_").slice(0, 40)}.xlsx`);
}

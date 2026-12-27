(window.CP_FILES = window.CP_FILES || {})["paper_sheet_page.js"] = "33.5"; // file version, checked by the page
// v43: « Print paper sheet » page of the teacher. ClassPulse makes the paper answer sheet of each version of a remote quiz
// from its questions (js/paper_sheet.js), saves where each bubble is (t_paper_layout_set), and prints the sheets.
// The photos of the filled sheets are then graded on paper.html, as the sheets made with the exam.

Object.assign(ERROR_MESSAGES, {
  BAD_LAYOUT: "The sheet could not be saved (layout not valid).",
  LAYOUT_OTHER_VERSION: "The sheet is for another version.",
  LAYOUT_KEYS_NOT_FOUND: "Some questions of the sheet are not in this version of the quiz",
  BAD_VERSIONS: "Unknown version for this quiz.",
  PAPER_COPIES_EXIST: "This version already has copies read with its sheet: a new sheet would not match them. Delete those copies first, or keep the sheet you printed.",
});

const PS = { rq: new URLSearchParams(location.search).get("rq"), d: null, lang: "fr", matCols: 12, marks: [], subject: false,
  context: true, made: null };
const PS_WHY = {
  choices: "a question with choices needs 2 to 12 choices",
  type: "this kind of question cannot go on paper",
  negative: "a negative answer cannot be written with bubbles",
  no_answer: "the answer of the question is not set",
  too_long: "the number has too many digits (12 at most)",
  not_exact: "the right answer needs more than 3 digits after the decimal point: the tolerance of the question decides",
};

(async function psStart() {
  const v = $("view");
  if (!PS.rq) { v.innerHTML = `<div class="card"><p>Open this page from ClassPulse: Remote quizzes → <strong>🖨 Sheet</strong>.</p></div>`; return; }
  const s = await db.auth.getSession();
  if (!s || !s.data || !s.data.session) {
    v.innerHTML = `<div class="card"><p>Log in first on the <a href="teacher.html">teacher page</a>, then come back here.</p></div>`; return;
  }
  await psLoad();
})();

async function psLoad() {
  try { PS.d = await rpc("t_paper_sheet_data", { p_rq: PS.rq }); }
  catch (e) { $("view").innerHTML = `<div class="card"><p class="pp-pb">${esc(errorText(e))}</p></div>`; return; }
  const ml = Number(PS.d.mat_len) || 0;
  PS.matCols = ml >= 4 && ml <= 16 ? ml : 12;
  // the mark lines of a sheet made here before come back as they were
  const v0 = (PS.d.versions || []).find((v) => v.layout_made_by === "classpulse-v43" && (v.layout_marks || []).length);
  PS.marks = v0 ? v0.layout_marks.map((m) => ({ label: m.label, max: Number(m.max), step: 0.25 })) : [];
  psRender();
}

function psTitle() { const q = PS.d.quiz; return q.student_title || q.title; }

// The layouts of all versions, with one code for the quiz.
function psBuild() {
  const vers = PS.d.versions || [], labels = vers.map((v) => v.label);
  const out = vers.map((v) => Object.assign({ label: v.label }, CPSheet.build({
    title: psTitle(), code: "", version: v.label, versions: labels, questions: v.questions, marks: PS.marks,
    matCols: PS.matCols, lang: PS.lang })));
  const code = CPSheet.sheetCode(PS.rq, out.map((x) => x.layout));
  out.forEach((x) => { x.layout.code = code; });
  return out;
}

function psRender() {
  const d = PS.d, q = d.quiz, vers = d.versions || [];
  const built = psBuild();
  const blocked = vers.filter((v) => v.copies > 0);
  const old = vers.filter((v) => v.layout_code && !v.copies);
  const probs = built.filter((b) => b.problems.length);
  $("view").innerHTML = `
    <div class="card">
      <h3 style="margin-top:0">${esc(q.title)}</h3>
      <p class="small-t" style="margin-top:0">${esc(d.quiz.class || "")} · ${vers.length} version${vers.length > 1 ? "s" : ""} (${vers.map((v) => esc(v.label)).join(", ")})
        · ${vers.length ? vers[0].questions.length : 0} questions · online part /${Number(q.total_points)}</p>
      <p class="small-t">ClassPulse makes the answer sheet from the questions: numbered circles for a question with choices, digit columns
        for a number, and the lines where you circle your marks of the written questions. Print it, the students fill it,
        then grade the photos in <a href="paper.html?rq=${encodeURIComponent(PS.rq)}">📷 Paper</a>.</p>
      ${q.graded ? "" : `<p class="pp-pb small-t">This quiz is not graded: the photos can only be graded for a graded quiz.</p>`}
    </div>
    <div class="card"><h3 style="margin-top:0">Settings</h3>
      <div class="row-actions" style="align-items:center;flex-wrap:wrap;gap:8px">
        <label class="small-t">Language of the sheet
          <select id="psLang"><option value="fr"${PS.lang === "fr" ? " selected" : ""}>Français</option><option value="en"${PS.lang === "en" ? " selected" : ""}>English</option></select></label>
        <label class="small-t">Student number: <input id="psMat" type="number" min="4" max="16" value="${PS.matCols}" style="width:60px"> digits</label>
      </div>
      <h4 style="margin:12px 0 4px">Your marks on the copy (written questions)</h4>
      <p class="muted small-t" style="margin-top:0">One line per mark you will circle on the copy before the photo. It is added to the online part.</p>
      <table class="mp-table"><thead><tr><th>Name on the sheet</th><th>Out of</th><th>Step</th><th></th></tr></thead><tbody>
        ${PS.marks.map((m, i) => `<tr><td><input data-psml="${i}" value="${esc(m.label)}" maxlength="40" style="width:100%"></td>
          <td><input data-psmm="${i}" type="number" min="0.25" max="20" step="0.25" value="${m.max}" style="width:70px"></td>
          <td><select data-psms="${i}">${[0.25, 0.5, 1].map((s) => `<option value="${s}"${m.step === s ? " selected" : ""}>${s}</option>`).join("")}</select></td>
          <td><button class="btn sec sm" data-psmx="${i}">✕</button></td></tr>`).join("") || `<tr><td colspan="4" class="muted small-t">No written question.</td></tr>`}
      </tbody></table>
      <p style="margin:6px 0"><button class="btn sec sm" id="psAddMark">＋ Add a mark line</button></p>
      <h4 style="margin:12px 0 4px">Print also</h4>
      <label class="small-t"><input type="checkbox" id="psSubj"${PS.subject ? " checked" : ""}> the questions, before the answer sheet</label>
      <label class="small-t" style="margin-left:12px"><input type="checkbox" id="psCtx"${PS.context ? " checked" : ""}${PS.subject ? "" : " disabled"}> with the context</label>
    </div>
    ${probs.length ? `<div class="card"><h3 style="margin-top:0">To check</h3>${probs.map((b) => `<p class="small-t" style="margin:4px 0"><strong>Version ${esc(b.label)}</strong>:
        ${b.problems.map((p) => `${esc(p.key)}: ${esc(PS_WHY[p.why] || p.why)}${p.why === "not_exact" ? "" : " (not on the sheet)"}`).join(" · ")}</p>`).join("")}</div>` : ""}
    <div class="card"><h3 style="margin-top:0">Make the sheets</h3>
      ${blocked.length ? `<p class="pp-pb small-t">${blocked.map((v) => `Version ${esc(v.label)}: ${v.copies} cop${v.copies > 1 ? "ies" : "y"} already read with its sheet`).join(" · ")}.
        A new sheet for ${blocked.length > 1 ? "these versions" : "this version"} is not possible: the copies would not match it.</p>` : ""}
      ${old.length ? `<p class="small-t">${old.map((v) => `Version ${esc(v.label)}`).join(", ")} already ${old.length > 1 ? "have" : "has"} a sheet${old.some((v) => v.layout_made_by !== "classpulse-v43") ? " (made with the exam)" : ""}.
        Making the sheets here replaces it: sheets printed before cannot be read any more.</p>` : ""}
      <p class="small-t" style="margin-top:0">${built.map((b) => `Version ${esc(b.label)}: ${b.layout.pages.length} page${b.layout.pages.length > 1 ? "s" : ""}`).join(" · ")}</p>
      <div class="row-actions"><button class="btn" id="psMake"${blocked.length === vers.length || !vers.length ? " disabled" : ""}>Make the sheets</button></div>
      <div id="psMade"></div>
    </div>
    <div class="card"><h3 style="margin-top:0">Preview</h3>
      <div class="row-actions" style="align-items:center">${vers.map((v, i) => `<button class="btn sec sm" data-psprev="${i}">Version ${esc(v.label)}</button>`).join(" ")}</div>
      <div id="psPrev" class="ps-prev"></div>
    </div>`;
  $("psLang").onchange = (e) => { PS.lang = e.target.value; psRender(); };
  $("psMat").onchange = (e) => { const n = Math.round(Number(e.target.value)); PS.matCols = n >= 4 && n <= 16 ? n : PS.matCols; psRender(); };
  document.querySelectorAll("[data-psml]").forEach((i) => i.onchange = () => { PS.marks[i.dataset.psml].label = i.value.trim(); psRender(); });
  document.querySelectorAll("[data-psmm]").forEach((i) => i.onchange = () => {
    const v = Math.round(Number(i.value) * 4) / 4; if (v > 0 && v <= 20) PS.marks[i.dataset.psmm].max = v; psRender(); });
  document.querySelectorAll("[data-psms]").forEach((i) => i.onchange = () => { PS.marks[i.dataset.psms].step = Number(i.value); psRender(); });
  document.querySelectorAll("[data-psmx]").forEach((b) => b.onclick = () => { PS.marks.splice(Number(b.dataset.psmx), 1); psRender(); });
  $("psAddMark").onclick = () => { PS.marks.push({ label: "Question " + (PS.marks.length + 1), max: 2, step: 0.25 }); psRender(); };
  $("psSubj").onchange = (e) => { PS.subject = e.target.checked; psRender(); };
  $("psCtx").onchange = (e) => { PS.context = e.target.checked; };
  $("psMake").onclick = () => psMake(built);
  document.querySelectorAll("[data-psprev]").forEach((b) => b.onclick = () => psPreview(built[Number(b.dataset.psprev)]));
  if (built.length) psPreview(built[0]);
  if (PS.made) psShowMade();
}

function psPreview(b) {
  const box = $("psPrev");
  box.innerHTML = `<div class="ps-zoom">${CPSheet.sheetHtml(b.layout, { lang: PS.lang })}</div>`;
  const z = Math.min(1, (box.clientWidth - 4) / (210 * 96 / 25.4));
  box.querySelector(".ps-zoom").style.zoom = z > 0 ? z : 0.4;
}

async function psMake(built) {
  const btn = $("psMake");
  btn.disabled = true;
  const vers = PS.d.versions || [], done = [], errs = [];
  for (const b of built) {
    const v = vers.find((x) => x.label === b.label);
    if (v.copies > 0) { errs.push(`Version ${b.label}: ${ERROR_MESSAGES.PAPER_COPIES_EXIST}`); continue; }
    try {
      const r = await rpc("t_paper_layout_set", { p_rq: PS.rq, p_label: b.label, p_layout: b.layout });
      done.push(Object.assign({ notOnPaper: r.questions_not_on_paper }, b));
    } catch (e) { errs.push(`Version ${b.label}: ${errorText(e)}`); }
  }
  PS.made = { done, errs, lang: PS.lang, subject: PS.subject, context: PS.context };
  errs.forEach((e) => toast(e, "error"));
  if (done.length) toast(`Sheets saved: version${done.length > 1 ? "s" : ""} ${done.map((b) => b.label).join(", ")}.`, "ok");
  try { PS.d = await rpc("t_paper_sheet_data", { p_rq: PS.rq }); } catch (e) { /* the page keeps what it has */ }
  psRender();
}

function psShowMade() {
  const m = PS.made;
  $("psMade").innerHTML = m.done.length ? `
    <p class="pp-ok small-t">Saved: ${m.done.map((b) => `version ${esc(b.label)} (sheet ${esc(b.layout.code)}${b.notOnPaper ? `, ${b.notOnPaper} question(s) not on the sheet` : ""})`).join(", ")}.
      The photos of these sheets can now be graded in <a href="paper.html?rq=${encodeURIComponent(PS.rq)}">📷 Paper</a>.</p>
    <div class="row-actions">${m.done.map((b, i) => `<button class="btn sm" data-psprint="${i}">🖨 Print version ${esc(b.label)}</button>`).join(" ")}
      ${m.done.length > 1 ? `<button class="btn sm" data-psprint="all">🖨 Print all</button>` : ""}</div>
    <p class="muted small-t">In the print window: paper A4, scale 100 % (« Actual size », not « Fit to page »), no margins added. Print one sheet per student,
      in black and white. Check once with a ruler that the black squares are 9 mm wide.</p>` : "";
  document.querySelectorAll("[data-psprint]").forEach((b) => b.onclick = () => psPrint(b.dataset.psprint === "all" ? m.done : [m.done[Number(b.dataset.psprint)]]));
}

function psPrint(list) {
  const m = PS.made, vers = PS.d.versions || [];
  let html = "";
  for (const b of list) {
    const v = vers.find((x) => x.label === b.label);
    if (m.subject && v) html += CPSheet.subjectHtml(v, { lang: m.lang, title: psTitle(), context: m.context });
    html += CPSheet.sheetHtml(b.layout, { lang: m.lang });
  }
  $("psPrint").innerHTML = html;
  const done = () => { $("psPrint").innerHTML = ""; window.removeEventListener("afterprint", done); };
  window.addEventListener("afterprint", done);
  setTimeout(() => window.print(), 50);
}

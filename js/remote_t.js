(window.CP_FILES = window.CP_FILES || {})["remote_t.js"] = "33.5"; // file version, checked by common.js
// v33.4.7 (teacher console): remote quizzes. A prepared quiz answered at home, outside any session, until a deadline.
// - « Remote quiz » tab of the class: choose a prepared quiz, the deadline, the whole class or a group; notify the phones;
// - the list: open / closed, how many started and submitted; extend, close now, delete;
// - the results: counts per option (survey) or the right option (graded), one row per student, Excel export.
// Kept apart from the sessions: no attendance, no absence, not in the marks columns.
// v36: online mock exam. Attempts (1 to 5, best or last mark kept), chosen students only, a context page
// (HTML uploaded by the teacher, shown next to the questions), the mark shown right after each submission.
// v37: versions A to D. The teacher picks 2 to 4 prepared quizzes (same number of questions, same points); each student
// gets one version at random at the start of each attempt, balanced across the class, and a version not had yet on a new
// attempt. Each version may have its own context page. Results: version per student, question counts per version.
// v38: a time per attempt (1 to 300 minutes, or none). The student presses « Start », the clock runs, he may submit
// before the end, and at the end the answers saved are handed in. Results: start time and time taken.
// v38.1: trap answers. A numeric question may carry a trap value (num_spec.trap): the wrong value a student gets when
// he uses the hidden line of the context page (copied into an AI assistant). The results show ⚠ and a count per student,
// for the teacher only. It never changes the mark: the teacher decides (oral, interview).
// v39: « Show the right answers to the students »: never / after the quiz closes / after the student's last attempt /
// after each attempt. And an « Answer key » page (an .html file) per quiz or per version, that the students open once the
// answers are shown. Nothing is shown while an attempt is still running.
// v40: « Answer sheet »: buttons (as before) or bubbles, like the paper answer sheet of the final exam (numbered circles
// in the paper order of the choices, digit columns for a number). « Title for the students » (the teacher keeps the real
// title in his lists and results) and « Show the variant (A, B...) to the students ».
// v41: « Opens at » (optional). Before that time the students see the quiz in their list with its opening time, but no
// question, no context page and no answer key; « Start » appears at the opening. The list shows « scheduled ».
// v42: « 📷 Paper » opens paper.html: the paper copies of a graded quiz, read from photos, with the marks of the teacher.
// v43: « 🖨 Sheet » opens paper_sheet.html: ClassPulse makes the paper answer sheet of the quiz from its questions.

const RQ = { data: null, open: null, res: null, students: null, picked: new Set(), ctx: null, ver: null };
const RQ_CONTEXT_MAX = 600000;   // characters, checked again by the database

if (typeof ERROR_MESSAGES !== "undefined") Object.assign(ERROR_MESSAGES, {
  BAD_ATTEMPTS: "The number of attempts must be between 1 and 5.",
  BAD_KEEP_MODE: "Choose which mark is kept: the best or the last.",
  BAD_STUDENTS: "One of the chosen students is not in this class any more: choose again.",
  CONTEXT_TOO_BIG: "The context page is too big (600 KB at most): remove the pictures, or make them smaller.",
  BAD_OPTION: "Invalid option.",
  REMOTE_QUIZ_NOT_FOUND: "Remote quiz not found.",
  BAD_VERSIONS: "Versions: choose 2 to 4 different prepared quizzes.",
  VERSIONS_LOCKED: "The versions cannot change any more: students have already started.",
  VERSIONS_NOT_SAME_COUNT: "The versions must have the same number of questions.",
  VERSIONS_NOT_SAME_POINTS: "The versions must have the same total of points.",
  VERSIONS_NOT_SAME_KIND: "The versions must all be graded, or all be surveys.",
  BAD_TIME_LIMIT: "The time per attempt must be a whole number of minutes, from 1 to 300 (or empty: no time limit).",
  BAD_REVEAL: "Choose when the right answers are shown.",
  BAD_OPENING: "The opening must be at least 5 minutes before the deadline, and at most 90 days from now.",
  ANSWER_KEY_TOO_BIG: "The answer key page is too big (600 KB at most): remove the pictures, or make them smaller.",
});
const RQ_SHEET_HELP = `Bubbles: as on the paper answer sheet. The choices keep the order of the prepared quiz (no shuffle), so their numbers match the answer key; the student fills the circles. A number is filled one digit per column (0 to 9), the last digit on the right: 6 columns, or the number set in the question (cols); a question with « pick » is one row of numbered circles. A number that is not a whole number ≥ 0 keeps the number box.`;
function rqSheetSelect(id, cur) {
  return `<select id="${id}"><option value="normal" ${cur !== "bubbles" ? "selected" : ""}>Buttons and a number box</option><option value="bubbles" ${cur === "bubbles" ? "selected" : ""}>Bubbles, like the paper sheet</option></select>`;
}
const RQ_REVEAL = [
  ["never", "Never"],
  ["after_close", "After the quiz closes"],
  ["after_last", "After the student's last attempt"],
  ["after_each", "After each attempt"],
];
const rqRevealText = (m) => ({ after_close: "answers shown after closing", after_last: "answers shown after the last attempt", after_each: "answers shown after each attempt" })[m] || "";
const rqRevealSelect = (id, cur) => `<select id="${id}">${RQ_REVEAL.map(([v, t]) => `<option value="${v}" ${v === (cur || "never") ? "selected" : ""}>${t}</option>`).join("")}</select>`;
const RQ_REVEAL_HELP = `Right answers: each question then shows the student's answer, the right answer and the points (the points only if the mark is shown).
  Nothing is shown while an attempt is still running. « After each attempt » with several attempts: the student sees the answers before the next attempt.
  « After the student's last attempt »: careful, he may pass them to students who have not finished yet; versions and shuffled options make this harder.`;
if (typeof ERROR_MESSAGES !== "undefined") {
  ERROR_MESSAGES.TEMPLATE_NOT_FOUND = ERROR_MESSAGES.TEMPLATE_NOT_FOUND || "Prepared quiz not found.";
  ERROR_MESSAGES.REMOTE_NO_DRAW = ERROR_MESSAGES.REMOTE_NO_DRAW || "A prepared quiz with drawn questions cannot be sent as a remote quiz.";
}
const RQ_LABELS = ["A", "B", "C", "D"];

if (typeof SPACE_TABS !== "undefined" && !SPACE_TABS.class.includes("remote")) SPACE_TABS.class.push("remote");
if (typeof TAB_LABEL !== "undefined") TAB_LABEL.remote = "Remote quiz";
document.addEventListener("cp-tab", (e) => { if (e.detail === "remote") rqLoad(); });
if (typeof selectClass === "function") {
  const rqSelectBefore = selectClass;
  // eslint-disable-next-line no-global-assign
  selectClass = async function (id) { await rqSelectBefore(id); RQ.open = null; RQ.students = null; if (activeTab === "remote") rqLoad(); };
}

const rqWhen = (t) => t ? new Date(t).toLocaleString([], { weekday: "short", day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" }) : "";
const rqLocal = (t) => { const d = new Date(t); return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16); };
const rqGroup = (g) => g ? g.replace(":", " ") : "Whole class";
const rqWho = (q) => q.student_ids && q.student_ids.length ? `${q.student_ids.length} chosen student${q.student_ids.length > 1 ? "s" : ""}` : rqGroup(q.group);
const rqVersText = (q) => q.versions && q.versions.length ? `${q.versions.length} versions (${q.versions.map((v) => v.label).join(", ")})` : "";
const rqNorm = (t) => String(t || "").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");
const rqKeepText = (q) => (q.max_attempts > 1 ? `${q.max_attempts} attempts, ${q.keep_mode === "last" ? "last" : "best"} mark kept` : "1 attempt") + (q.time_limit_min ? `, ${q.time_limit_min} min each` : "");
// v38: the time limit typed by the teacher: null (none) or whole minutes 1..300 (checked again by the database).
function rqTimeValue(id) {
  const v = String($(id).value || "").trim();
  if (v === "") return null;
  const n = Number(v);
  if (!Number.isInteger(n) || n < 1 || n > 300) throw new Error(ERROR_MESSAGES.BAD_TIME_LIMIT);
  return n;
}
const rqTaken = (b, s) => { if (!b || !s) return ""; const m = Math.round((new Date(s) - new Date(b)) / 60000); return m < 60 ? `${m} min` : `${Math.floor(m / 60)} h ${String(m % 60).padStart(2, "0")}`; };

async function rqStudents() {
  if (!RQ.students) RQ.students = ((await rpc("t_list_students", { p_class: classId })) || []).filter((s) => !s.removed && !s.removed_at);
  return RQ.students;
}

// The checklist of students (create form and settings of a quiz).
function rqPickerHtml(prefix) {
  return `<div class="rq-pick" id="${prefix}Pick">
      <input type="search" id="${prefix}PickFind" placeholder="Search a name or a student number">
      <div class="row-actions" style="margin:6px 0"><span class="muted small-t" id="${prefix}PickCount"></span>
        <button class="btn sec sm" type="button" id="${prefix}PickNone">Untick all</button></div>
      <div class="rq-pick-list" id="${prefix}PickList" style="max-height:260px;overflow:auto;border:1px solid #E3E9EF;border-radius:10px;padding:6px"></div></div>`;
}
async function rqPickerFill(prefix) {
  const list = $(prefix + "PickList");
  list.innerHTML = `<p class="muted small-t">Loading the students…</p>`;
  let all;
  try { all = await rqStudents(); } catch (e) { list.innerHTML = `<p class="muted">${esc(e.message)}</p>`; return; }
  const draw = () => {
    const f = rqNorm($(prefix + "PickFind").value);
    const shown = all.filter((s) => !f || rqNorm(`${s.last_name} ${s.first_name} ${s.matricule}`).includes(f));
    list.innerHTML = shown.map((s) => `<label class="tick" style="display:flex;gap:8px;align-items:center;margin:2px 0">
        <input type="checkbox" style="width:auto;margin:0" data-rqpick="${s.id}" ${RQ.picked.has(s.id) ? "checked" : ""}>
        <span><strong>${esc(s.last_name)}</strong> ${esc(s.first_name)} <span class="muted small-t">${esc(s.matricule)}${s.td_group ? " · " + esc(s.td_group) : ""}</span></span></label>`).join("")
      || `<p class="muted small-t">Nobody for this search.</p>`;
    list.querySelectorAll("[data-rqpick]").forEach((c) => c.onchange = () => { c.checked ? RQ.picked.add(c.dataset.rqpick) : RQ.picked.delete(c.dataset.rqpick); count(); });
    count();
  };
  const count = () => { $(prefix + "PickCount").textContent = `${RQ.picked.size} chosen`; };
  $(prefix + "PickFind").oninput = draw;
  $(prefix + "PickNone").onclick = () => { RQ.picked.clear(); draw(); };
  draw();
}

// Read the context page chosen by the teacher (an .html file, shown to the students without its scripts).
function rqReadContext(input, kind) {
  return new Promise((resolve, reject) => {
    const f = input && input.files && input.files[0];
    if (!f) { resolve(null); return; }
    if (!/\.html?$/i.test(f.name)) { reject(new Error(`Choose an .html file for the ${kind || "context"} page.`)); return; }
    const rd = new FileReader();
    rd.onload = () => {
      const html = String(rd.result || "");
      if (html.length > RQ_CONTEXT_MAX) reject(new Error(ERROR_MESSAGES[kind ? "ANSWER_KEY_TOO_BIG" : "CONTEXT_TOO_BIG"])); else resolve(html);
    };
    rd.onerror = () => reject(new Error("Unreadable file."));
    rd.readAsText(f);
  });
}

// Show a context page in a window above the page (no script runs in it).
function rqShowContext(title, html) {
  let ov = $("rqCtxOverlay");
  if (!ov) {
    ov = document.createElement("div");
    ov.id = "rqCtxOverlay";
    ov.style.cssText = "position:fixed;inset:0;z-index:1000;background:rgba(11,37,69,.55);display:flex;flex-direction:column;padding:10px";
    document.body.appendChild(ov);
  }
  ov.innerHTML = `<div style="display:flex;justify-content:space-between;align-items:center;background:#fff;border-radius:10px 10px 0 0;padding:8px 12px">
      <strong>${esc(title)}</strong><button class="btn sm" id="rqCtxClose">✕ Close</button></div>
    <iframe id="rqCtxFrame" sandbox="" referrerpolicy="no-referrer" style="flex:1;width:100%;border:0;background:#fff;border-radius:0 0 10px 10px"></iframe>`;
  $("rqCtxFrame").srcdoc = html || "<p>No context page.</p>";
  ov.style.display = "flex";
  $("rqCtxClose").onclick = () => { ov.style.display = "none"; $("rqCtxFrame").srcdoc = ""; };
}

async function rqLoad() {
  const box = $("rqBox");
  if (!classId) { box.innerHTML = `<div class="card"><p class="muted">Choose a class first.</p></div>`; return; }
  if (isAssistant()) { box.innerHTML = `<div class="card"><p class="muted">Only the teacher of the class sends remote quizzes.</p></div>`; return; }
  try { RQ.data = await rpc("t_rq_list", { p_class: classId }); }
  catch (e) { box.innerHTML = `<div class="card"><p class="muted">${esc(e.message)}</p></div>`; return; }
  if (RQ.open) { await rqOpenResults(RQ.open); return; }
  rqRender();
}

function rqRender() {
  const box = $("rqBox");
  const d = RQ.data;
  const def = new Date(); def.setDate(def.getDate() + 7); def.setHours(23, 59, 0, 0);
  const folders = {};
  (d.templates || []).forEach((t) => { (folders[t.folder || "—"] = folders[t.folder || "—"] || []).push(t); });
  const tplOptions = Object.keys(folders).sort().map((f) => `<optgroup label="${esc(f)}">${folders[f].map((t) =>
    `<option value="${t.id}" ${t.draw ? "disabled" : ""}>${esc(t.title)} · ${t.count} q · ${t.kind === "survey" || !t.graded ? "survey" : "graded"}${t.draw ? " (drawn questions: not possible)" : ""}</option>`).join("")}</optgroup>`).join("");
  box.innerHTML = `
    <div class="card">
      <h3 style="margin-top:0">New remote quiz</h3>
      <p class="muted small-t">The students answer at home, on their phone, until the deadline. No session, no attendance, nothing in the marks columns.</p>
      ${(d.templates || []).length ? `<div class="form-grid rq-form">
        <label>Prepared quiz <select id="rqTpl"><option value="">— choose —</option>${tplOptions}</select></label>
        <label>Opens at (optional) <input type="datetime-local" id="rqOpens"></label>
        <label>Deadline <input type="datetime-local" id="rqUntil" value="${rqLocal(def)}"></label>
        <label>Who <select id="rqGroup"><option value="">Whole class</option>${(d.groups || []).map((g) => `<option value="${esc(g)}">${esc(rqGroup(g))}</option>`).join("")}
          <option value="__pick">Chosen students…</option></select></label>
      </div>
      <div id="rqPickBox" class="hidden">${rqPickerHtml("rqNew")}</div>
      <div class="form-grid rq-form">
        <label>Attempts per student <select id="rqAttempts">${[1, 2, 3, 4, 5].map((n) => `<option value="${n}">${n}</option>`).join("")}</select></label>
        <label id="rqKeepLbl" class="hidden">Mark kept <select id="rqKeep"><option value="best">The best attempt</option><option value="last">The last attempt</option></select></label>
        <label>Time per attempt (minutes) <input type="number" id="rqTime" min="1" max="300" step="1" placeholder="none" inputmode="numeric"></label>
        <label><span id="rqCtxLbl">Context page (optional)</span> <input type="file" id="rqCtxFile" accept=".html,.htm,text/html"></label>
      </div>
      <div class="form-grid rq-form">
        <label>Show the right answers to the students ${rqRevealSelect("rqReveal", "never")}</label>
        <label><span id="rqKeyLbl">Answer key page (optional)</span> <input type="file" id="rqKeyFile" accept=".html,.htm,text/html"></label>
      </div>
      <div class="form-grid rq-form">
        <label>Answer sheet ${rqSheetSelect("rqSheet", "normal")}</label>
        <label>Title for the students (optional) <input type="text" id="rqStuTitle" maxlength="200" placeholder="same as the prepared quiz"></label>
      </div>
      <p class="muted small-t">${RQ_SHEET_HELP}</p>
      <p class="muted small-t">${RQ_REVEAL_HELP} Answer key page: an .html file (the corrected exam), opened with an « Answer key » button once the answers are shown.</p>
      <p class="muted small-t">Context page: an .html file (statement, schema, data) the students open with a « Context » button next to the questions. Its scripts do not run.
        Time per attempt: empty = no clock. With a time, the student presses « Start », the questions appear and the clock runs; he may submit before the end; at the end his saved answers are handed in. Each new attempt gets the full time again.</p>
      <div class="rq-ticks"><label class="tick"><input type="checkbox" id="rqVersOn"> Several versions: each student gets one at random, another one on a new attempt</label></div>
      <div id="rqVersBox" class="hidden">
        <p class="muted small-t">Version A is the prepared quiz chosen above. Add 1 to 3 more: same number of questions and same points. The draw is balanced: each version is given about as often.</p>
        ${RQ_LABELS.slice(1).map((l) => `<div class="form-grid rq-form">
          <label>Version ${l} <select id="rqVer${l}"><option value="">— none —</option>${tplOptions}</select></label>
          <label>Context page of version ${l} <input type="file" id="rqVerCtx${l}" accept=".html,.htm,text/html"></label>
          <label>Answer key page of version ${l} <input type="file" id="rqVerKey${l}" accept=".html,.htm,text/html"></label></div>`).join("")}
      </div>
      <div class="rq-ticks"><label class="tick"><input type="checkbox" id="rqNotify" checked> Notify the phones (students who turned the notifications on)</label>
      <label class="tick"><input type="checkbox" id="rqShowMark"> Graded quiz: show the mark to the student once the quiz is closed</label>
      <label class="tick"><input type="checkbox" id="rqMarkAfter"> Graded quiz: show the mark right after each submission</label></div>
      <div class="row-actions"><button id="rqCreate" class="btn">Send the quiz</button></div>`
      : `<p class="muted">No prepared quiz yet: prepare one first (Quizzes › Prepared quizzes), then come back.</p>`}
    </div>
    <div class="card">
      <h3 style="margin-top:0">Remote quizzes of this class</h3>
      ${(d.quizzes || []).length ? `<div class="mp-scroll"><table class="mp-table rq-table"><thead><tr><th>Quiz</th><th>Who</th><th>Deadline</th><th>Status</th><th>Started</th><th>Submitted</th><th></th></tr></thead><tbody>
        ${d.quizzes.map((q) => `<tr>
          <td><button class="lnk" data-rqres="${q.id}"><strong>${esc(q.title)}</strong></button><div class="muted small-t">${q.student_title ? `students see « ${esc(q.student_title)} » · ` : ""}${q.count} questions · ${q.graded ? "graded /" + Number(q.total_points) + (q.show_mark ? ", mark shown after" : ", mark hidden") : "survey"}</div></td>
          <td class="small-t">${esc(rqWho(q))}<div class="muted">${esc(rqKeepText(q))}${q.has_context ? " · context" : ""}${rqVersText(q) ? " · " + esc(rqVersText(q)) : ""}${rqRevealText(q.reveal_mode) ? " · " + esc(rqRevealText(q.reveal_mode)) : ""}</div></td>
          <td class="small-t">${esc(rqWhen(q.closed_at || q.closes_at))}</td>
          <td>${q.open ? `<span class="chip green">open</span>` : q.not_yet ? `<span class="chip">scheduled</span><div class="muted small-t">opens ${esc(rqWhen(q.opens_at))}</div>` : `<span class="chip">closed</span>`}</td>
          <td>${q.started} / ${q.eligible}</td>
          <td>${q.submitted} / ${q.eligible}</td>
          <td style="white-space:nowrap"><button class="btn sec sm" data-rqres="${q.id}">Results</button>
            ${q.graded ? `<a class="btn sec sm" href="paper.html?rq=${q.id}" target="_blank" rel="noopener" title="Grade paper copies from photos">📷 Paper</a> <a class="btn sec sm" href="paper_sheet.html?rq=${q.id}" target="_blank" rel="noopener" title="Print the paper answer sheet of this quiz">🖨 Sheet</a>` : ""}
            <button class="btn sec sm" data-rqext="${q.id}">${q.open ? "Change deadline" : "Reopen"}</button>
            ${q.open ? `<button class="btn sec sm" data-rqclose="${q.id}">Close now</button>` : ""}
            <button class="btn sec sm" data-rqdel="${q.id}" title="Delete the quiz and its answers">✕</button></td></tr>`).join("")}
        </tbody></table></div>` : `<p class="muted">None yet.</p>`}
    </div>`;
  if ($("rqCreate")) {
    $("rqCreate").onclick = rqCreate;
    RQ.picked = new Set();
    $("rqGroup").onchange = () => {
      const pick = $("rqGroup").value === "__pick";
      $("rqPickBox").classList.toggle("hidden", !pick);
      if (pick) rqPickerFill("rqNew");
    };
    $("rqAttempts").onchange = () => $("rqKeepLbl").classList.toggle("hidden", Number($("rqAttempts").value) < 2);
    $("rqVersOn").onchange = () => {
      const on = $("rqVersOn").checked;
      $("rqVersBox").classList.toggle("hidden", !on);
      $("rqCtxLbl").textContent = on ? "Context page of version A" : "Context page (optional)";
      $("rqKeyLbl").textContent = on ? "Answer key page of version A" : "Answer key page (optional)";
    };
  }
  box.querySelectorAll("[data-rqres]").forEach((b) => b.onclick = () => rqOpenResults(b.dataset.rqres));
  box.querySelectorAll("[data-rqext]").forEach((b) => b.onclick = () => rqExtend(b.dataset.rqext));
  box.querySelectorAll("[data-rqclose]").forEach((b) => b.onclick = () => rqClose(b.dataset.rqclose));
  box.querySelectorAll("[data-rqdel]").forEach((b) => b.onclick = () => rqDelete(b.dataset.rqdel));
}

async function rqCreate() {
  const tpl = $("rqTpl").value, until = $("rqUntil").value;
  if (!tpl) { toast("Choose a prepared quiz.", "error"); return; }
  if (!until) { toast("Choose the deadline.", "error"); return; }
  const opens = $("rqOpens").value;
  if (opens && new Date(opens) >= new Date(until)) { toast(ERROR_MESSAGES.BAD_OPENING, "error"); return; }
  const pick = $("rqGroup").value === "__pick";
  if (pick && !RQ.picked.size) { toast("Tick at least one student.", "error"); return; }
  let html, key;
  try { html = await rqReadContext($("rqCtxFile")); key = await rqReadContext($("rqKeyFile"), "answer key"); } catch (e) { toast(e.message, "error"); return; }
  const opts = { max_attempts: Number($("rqAttempts").value), keep_mode: $("rqKeep").value, mark_after_submit: $("rqMarkAfter").checked,
    reveal_answers: $("rqReveal").value, answer_style: $("rqSheet").value };
  if ($("rqStuTitle").value.trim()) opts.student_title = $("rqStuTitle").value.trim();
  if (opens) opts.opens_at = new Date(opens).toISOString();
  try { const tl = rqTimeValue("rqTime"); if (tl) opts.time_limit_min = tl; } catch (e) { toast(e.message, "error"); return; }
  if (pick) opts.students = [...RQ.picked];
  if ($("rqVersOn").checked) {
    // Versions: A = the prepared quiz above, then B, C, D in the order chosen (empty ones skipped).
    const tids = [tpl], files = [$("rqCtxFile")], keyFiles = [$("rqKeyFile")];
    RQ_LABELS.slice(1).forEach((l) => { if ($("rqVer" + l).value) { tids.push($("rqVer" + l).value); files.push($("rqVerCtx" + l)); keyFiles.push($("rqVerKey" + l)); } });
    if (tids.length < 2) { toast("Choose at least version B, or untick « Several versions ».", "error"); return; }
    if (new Set(tids).size !== tids.length) { toast(ERROR_MESSAGES.BAD_VERSIONS, "error"); return; }
    opts.versions = tids;
    opts.version_contexts = {};
    try {
      for (let i = 0; i < files.length; i++) { const h = i === 0 ? html : await rqReadContext(files[i]); if (h) opts.version_contexts[RQ_LABELS[i]] = h; }
    } catch (e) { toast(e.message, "error"); return; }
    if (!Object.keys(opts.version_contexts).length) delete opts.version_contexts;
    opts.version_answer_keys = {};
    try {
      for (let i = 0; i < keyFiles.length; i++) { const h = i === 0 ? key : await rqReadContext(keyFiles[i], "answer key"); if (h) opts.version_answer_keys[RQ_LABELS[i]] = h; }
    } catch (e) { toast(e.message, "error"); return; }
    if (!Object.keys(opts.version_answer_keys).length) delete opts.version_answer_keys;
  } else {
    if (html) opts.context_html = html;
    if (key) opts.answer_key_html = key;
  }
  const btn = $("rqCreate"); btn.disabled = true;
  try {
    await rpc("t_rq_create_v36", { p_class: classId, p_template: tpl, p_closes_at: new Date(until).toISOString(),
      p_group: pick ? "" : $("rqGroup").value, p_show_mark: $("rqShowMark").checked, p_notify: $("rqNotify").checked, p_opts: opts });
    toast("Remote quiz sent.", "ok");
    await rqLoad();
  } catch (e) { toast(e.message, "error"); btn.disabled = false; }
}

async function rqExtend(id) {
  const q = (RQ.data.quizzes || []).find((x) => x.id === id) || (RQ.res && RQ.res.quiz);
  const base = q && q.open ? new Date(q.closes_at) : (() => { const d = new Date(); d.setDate(d.getDate() + 1); d.setHours(23, 59, 0, 0); return d; })();
  const v = prompt("New deadline (YYYY-MM-DD HH:MM):", rqLocal(base).replace("T", " "));
  if (v === null) return;
  const t = new Date(v.trim().replace(" ", "T"));
  if (isNaN(t)) { toast("Unreadable date.", "error"); return; }
  try { await rpc("t_rq_update", { p_id: id, p_closes_at: t.toISOString(), p_close: false, p_show_mark: null }); toast("Deadline changed.", "ok"); await rqLoad(); }
  catch (e) { toast(e.message, "error"); }
}
async function rqClose(id) {
  if (!confirm("Close this quiz now? The students can no longer answer (you can reopen it).")) return;
  try { await rpc("t_rq_update", { p_id: id, p_closes_at: null, p_close: true, p_show_mark: null }); toast("Closed.", "ok"); await rqLoad(); }
  catch (e) { toast(e.message, "error"); }
}
async function rqDelete(id) {
  if (!confirm("Delete this remote quiz and ALL its answers? This cannot be undone.")) return;
  try { await rpc("t_rq_delete", { p_id: id }); RQ.open = null; toast("Deleted.", "ok"); await rqLoad(); }
  catch (e) { toast(e.message, "error"); }
}

// ---------------------------------------------------------------- results
async function rqOpenResults(id) {
  RQ.open = id;
  try { RQ.res = await rpc("t_rq_results", { p_id: id }); }
  catch (e) { toast(e.message, "error"); RQ.open = null; rqRender(); return; }
  rqRenderResults();
}

function rqAnswerText(qq, c) {
  if (!c) return "";
  if (qq.qtype === "number") return c.n == null ? "" : String(c.n);
  return (c.c || []).map((i) => LETTERS[i] || "?").join("");
}

function rqIsTrap(qq, c) {
  if (!qq || qq.qtype !== "number" || qq.trap == null || !c || c.n == null) return false;
  const t = Number(qq.trap), tol = Math.max(Number(qq.tolerance || 0), 0) / 100;
  return Math.abs(Number(c.n) - t) <= Math.max(tol * Math.abs(t), 1e-9);
}

function rqTrapCount(s, qs) { return qs.filter((qq) => rqIsTrap(qq, (s.choices || {})[qq.id])).length; }

function rqHasTrap(r) {
  return [...(r.questions || []), ...(r.versions || []).flatMap((v) => v.questions || [])].some((qq) => qq.trap != null);
}

function rqRenderResults() {
  const box = $("rqBox");
  const r = RQ.res, q = r.quiz, sts = r.students || [];
  const vers = r.versions || [];
  if (!vers.some((v) => v.label === RQ.ver)) RQ.ver = vers.length ? vers[0].label : null;
  const qs = RQ.ver ? vers.find((v) => v.label === RQ.ver).questions || [] : r.questions || [];
  const qsOf = (s) => (vers.find((v) => v.label === s.version) || {}).questions || r.questions || [];
  const trapOn = rqHasTrap(r);
  const verPick = vers.length ? `<div class="row-actions" style="margin:0 0 8px">Version: ${vers.map((v) =>
      `<button class="btn ${v.label === RQ.ver ? "" : "sec"} sm" data-rqver="${v.label}" title="${esc(v.title)}">${v.label} · ${sts.filter((s) => s.version === v.label).length} student(s)</button>`).join(" ")}</div>
    <p class="muted small-t" style="margin-top:0">${esc(vers.find((v) => v.label === RQ.ver).title)}: the counts below are the current attempts that got this version.</p>` : "";
  const qHtml = qs.map((qq, i) => {
    let body;
    if (qq.qtype === "choice") {
      const tot = Math.max(1, qq.answers);
      body = (qq.options || []).map((o, k) => {
        const n = (qq.counts || [])[k] || 0, pct = Math.round(100 * n / tot);
        const good = !qq.survey && (qq.correct || []).includes(k);
        return `<div class="rq-bar-row"><span class="rq-opt">${LETTERS[k]}. ${esc(o)}${good ? " ✓" : ""}</span>
          <span class="rq-bar"><span class="rq-fill ${good ? "good" : ""}" style="width:${pct}%"></span></span><span class="rq-n">${n} · ${pct} %</span></div>`;
      }).join("");
    } else {
      const vals = sts.map((s) => s.choices[qq.id]).filter((c) => c && c.n != null);
      const ok = vals.filter((c) => Number(c.s) > 0).length;
      const nTrap = vals.filter((c) => rqIsTrap(qq, c)).length;
      body = `<p class="small-t muted">Number${qq.unit ? " (" + esc(qq.unit) + ")" : ""}: ${vals.length} answers${qq.survey ? "" : `, ${ok} right`}${qq.trap != null ? `, <span class="chip ${nTrap ? "red" : ""}">⚠ ${nTrap} trap answer(s)</span> <span class="muted">(trap value ${esc(String(qq.trap))})</span>` : ""}.</p>`;
    }
    return `<div class="rq-q"><div><strong>${i + 1}.</strong> ${esc(qq.text)} <span class="muted small-t">${qq.answers} answers${qq.survey ? " · survey" : ""}</span></div>${body}</div>`;
  }).join("");
  const graded = q.graded && Number(r.max) > 0;
  const multi = q.max_attempts > 1 || sts.some((s) => (s.attempts || []).length);
  box.innerHTML = `
    <div class="card">
      <div class="row-actions" style="justify-content:space-between;align-items:center">
        <button class="btn sec sm" id="rqBack">← Remote quizzes</button>
        <span><button class="btn sec sm" id="rqReload">↻ Refresh</button> <button class="btn sec sm" id="rqExport">⬇ Excel</button>${q.graded ? ` <a class="btn sec sm" href="marking.html?rq=${q.id}" target="_blank" rel="noopener">⚖ Marking scheme</a> <a class="btn sec sm" href="paper.html?rq=${q.id}" target="_blank" rel="noopener">📷 Paper copies</a>` : ""}</span></div>
      <h3>${esc(q.title)}</h3>
      <p class="small-t">${esc(rqWho(q))} · ${esc(rqKeepText(q))}${rqVersText(q) ? " · " + esc(rqVersText(q)) : ""} · ${q.open ? `<span class="chip green">open</span> until ${esc(rqWhen(q.closes_at))}` : q.not_yet ? `<span class="chip">scheduled</span> opens ${esc(rqWhen(q.opens_at))}, until ${esc(rqWhen(q.closes_at))}` : `<span class="chip">closed</span> ${esc(rqWhen(q.closed_at || q.closes_at))}`}
        · ${q.graded ? `graded /${Number(q.total_points)}` : "survey"}</p>
      <div class="mp-kpis"><div><strong>${q.eligible}</strong><span>students</span></div><div><strong>${q.started}</strong><span>started</span></div><div><strong>${q.submitted}</strong><span>submitted</span></div>
        ${graded ? `<div><strong>${rqAvg(sts)}</strong><span>average /${Number(q.total_points)}</span></div>` : ""}</div>
      <div class="row-actions">
        <button class="btn sec sm" id="rqExt">${q.open ? "Change deadline" : "Reopen"}</button>
        ${q.open ? `<button class="btn sec sm" id="rqCl">Close now</button>` : ""}
        ${q.graded ? `<label class="tick" style="margin:0"><input type="checkbox" id="rqSm" ${q.show_mark ? "checked" : ""}> Show the mark to the students once closed</label>` : ""}
      </div>
    </div>
    ${rqSettingsHtml(q)}
    <div class="card"><h3 style="margin-top:0">Questions</h3>${verPick}${qHtml}</div>
    <div class="card"><h3 style="margin-top:0">Students</h3>
      <div class="mp-scroll"><table class="mp-table"><thead><tr><th>Student</th><th>Group</th>${vers.length ? "<th>Version</th>" : ""}${multi ? "<th>Attempt</th>" : ""}<th>Answered</th>${q.time_limit_min ? "<th>Started</th><th>Time taken</th>" : ""}<th>Submitted</th>${graded ? `<th>Mark /${Number(q.total_points)}</th>` : ""}${trapOn ? `<th title="Answers equal to a trap value">⚠ Trap</th>` : ""}<th></th></tr></thead><tbody>
      ${sts.map((s) => `<tr><td><strong>${esc(s.last_name)}</strong> ${esc(s.first_name)}<div class="muted small-t">${esc(s.matricule)}</div></td>
        <td class="small-t">${esc([s.td, s.tp].filter(Boolean).join(" · "))}</td>
        ${vers.length ? `<td><strong>${esc(s.version || "—")}</strong></td>` : ""}
        ${multi ? `<td>${s.attempt || 1} / ${q.max_attempts}</td>` : ""}
        <td>${s.answered} / ${qs.length}</td>
        ${q.time_limit_min ? `<td class="small-t">${s.began_at ? esc(rqWhen(s.began_at)) : "—"}</td><td class="small-t">${s.began_at ? (s.submitted_at ? esc(rqTaken(s.began_at, s.submitted_at)) : `<span class="chip green">running</span>`) : "—"}</td>` : ""}
        <td class="small-t">${s.submitted_at ? esc(rqWhen(s.submitted_at)) : s.answered ? `<span class="muted">not submitted</span>` : "—"}</td>
        ${graded ? `<td>${s.mark == null ? "—" : `<strong>${Number(s.mark).toFixed(2)}</strong>`}${rqHistory(s)}</td>` : ""}
        ${trapOn ? (() => { const n = rqTrapCount(s, qsOf(s)); return `<td>${n ? `<span class="chip red">⚠ ${n}</span>` : `<span class="muted">0</span>`}</td>`; })() : ""}
        <td>${s.submitted_at && q.open ? `<button class="btn sec sm" data-rqreopen="${s.id}" title="He may change his answers again${q.time_limit_min ? " (he presses Start again and gets the full time)" : ""}">Let him change</button>` : ""}</td></tr>`).join("")
        || `<tr><td colspan="9" class="muted">Nobody here.</td></tr>`}</tbody></table></div>
      <p class="muted small-t">« Answered » counts the answers saved, submitted or not. When the quiz closes, the answers saved count even if not submitted.${q.time_limit_min ? ` Timed: ${q.time_limit_min} min per attempt from the student's « Start »; at the end his saved answers are handed in by themselves.` : ""}${multi ? ` The mark is the ${q.keep_mode === "last" ? "last" : "best"} of the attempts; the marks of the earlier attempts are shown under it.` : ""}${trapOn ? ` « ⚠ Trap » counts the answers equal to a trap value (the hidden line of the context page, seen by an AI assistant when the page is copied). A hint only, the mark is not changed: you decide, for example by an oral.` : ""}</p>
    </div>`;
  $("rqBack").onclick = () => { RQ.open = null; rqLoad(); };
  $("rqReload").onclick = () => rqOpenResults(q.id);
  $("rqExport").onclick = rqExport;
  box.querySelectorAll("[data-rqver]").forEach((b) => b.onclick = () => { RQ.ver = b.dataset.rqver; rqRenderResults(); });
  $("rqExt").onclick = () => rqExtend(q.id);
  if ($("rqCl")) $("rqCl").onclick = () => rqClose(q.id);
  if ($("rqSm")) $("rqSm").onchange = async (e) => {
    try { await rpc("t_rq_update", { p_id: q.id, p_closes_at: null, p_close: false, p_show_mark: e.target.checked }); toast("Saved.", "ok"); }
    catch (err) { toast(err.message, "error"); e.target.checked = !e.target.checked; }
  };
  rqSettingsWire(q);
  box.querySelectorAll("[data-rqreopen]").forEach((b) => b.onclick = async () => {
    try { await rpc("t_rq_reopen_student", { p_id: q.id, p_student: b.dataset.rqreopen }); toast("He can change his answers again.", "ok"); rqOpenResults(q.id); }
    catch (e) { toast(e.message, "error"); }
  });
}

function rqAvg(sts) {
  const m = sts.filter((s) => s.mark != null).map((s) => Number(s.mark));
  return m.length ? (m.reduce((a, b) => a + b, 0) / m.length).toFixed(2) : "—";
}

function rqHistory(s) {
  const a = (s.attempts || []).filter((t) => t.mark != null);
  return a.length ? `<div class="muted small-t">before: ${a.map((t) => Number(t.mark).toFixed(2) + (t.version ? ` (${esc(t.version)})` : "")).join(", ")}</div>` : "";
}

// v36: settings of a sent quiz (attempts, mark kept, students, context page, mark after each submission).
function rqSettingsHtml(q) {
  return `<div class="card"><h3 style="margin-top:0">Settings</h3>
    <div class="form-grid rq-form">
      <label>Attempts per student <select id="rqSetAtt">${[1, 2, 3, 4, 5].map((n) => `<option value="${n}" ${n === q.max_attempts ? "selected" : ""}>${n}</option>`).join("")}</select></label>
      <label>Mark kept <select id="rqSetKeep"><option value="best" ${q.keep_mode !== "last" ? "selected" : ""}>The best attempt</option><option value="last" ${q.keep_mode === "last" ? "selected" : ""}>The last attempt</option></select></label>
      <label>Time per attempt (minutes) <input type="number" id="rqSetTime" min="1" max="300" step="1" placeholder="none" value="${q.time_limit_min || ""}" inputmode="numeric"></label>
      <label>Opens at (empty = open now) <input type="datetime-local" id="rqSetOpens" value="${q.opens_at ? rqLocal(new Date(q.opens_at)) : ""}"></label>
      <label>Who <select id="rqSetWho"><option value="all" ${q.student_ids ? "" : "selected"}>${esc(rqGroup(q.group))}</option><option value="pick" ${q.student_ids ? "selected" : ""}>Chosen students…</option></select></label>
    </div>
    <div id="rqSetPickBox" class="${q.student_ids ? "" : "hidden"}">${rqPickerHtml("rqSet")}</div>
    <div class="form-grid rq-form">
      <label>Answer sheet ${rqSheetSelect("rqSetSheet", q.answer_style)}</label>
      <label>Title for the students <input type="text" id="rqSetStuTitle" maxlength="200" placeholder="${esc(q.title)}" value="${esc(q.student_title || "")}"></label>
    </div>
    ${(q.versions || []).length ? `<div class="rq-ticks"><label class="tick"><input type="checkbox" id="rqSetShowVer" ${q.show_version !== false ? "checked" : ""}> Show the variant (A, B…) to the students</label></div>` : ""}
    <p class="muted small-t">${RQ_SHEET_HELP}</p>
    ${q.graded ? `<div class="rq-ticks"><label class="tick"><input type="checkbox" id="rqSetAfter" ${q.mark_after_submit ? "checked" : ""}> Show the mark right after each submission</label></div>
      <div class="form-grid rq-form"><label>Show the right answers to the students ${rqRevealSelect("rqSetReveal", q.reveal_mode)}</label></div>
      <p class="muted small-t">${RQ_REVEAL_HELP}</p>` : ""}
    <p class="small-t">Context page: ${q.has_context ? `<strong>yes</strong> (${Math.ceil(q.context_size / 1024)} KB) <button class="btn sec sm" id="rqSetCtxSee">See it</button> <button class="btn sec sm" id="rqSetCtxDel">Remove</button>` : "none"}
      · <label style="display:inline">${q.has_context ? "Replace" : "Add"}: <input type="file" id="rqSetCtxFile" accept=".html,.htm,text/html" style="width:auto"></label></p>
    <p class="small-t">Answer key page: ${q.has_answer_key ? `<strong>yes</strong> (${Math.ceil(q.answer_key_size / 1024)} KB) <button class="btn sec sm" id="rqSetKeySee">See it</button> <button class="btn sec sm" id="rqSetKeyDel">Remove</button>` : "none"}
      · <label style="display:inline">${q.has_answer_key ? "Replace" : "Add"}: <input type="file" id="rqSetKeyFile" accept=".html,.htm,text/html" style="width:auto"></label></p>
    ${q.versions && q.versions.length ? `<p class="small-t" style="margin-bottom:4px"><strong>Versions</strong> <span class="muted">(fixed once a student has started; a version without its own context page or answer key page uses the one above)</span></p>
      <div class="mp-scroll"><table class="mp-table"><thead><tr><th>Version</th><th>Prepared quiz</th><th>Given</th><th>Context page</th><th>Answer key page</th></tr></thead><tbody>
      ${q.versions.map((v) => `<tr><td><strong>${esc(v.label)}</strong></td><td class="small-t">${esc(v.title)} · ${v.count} q</td><td>${v.given}</td>
        <td class="small-t">${v.has_context ? `${Math.ceil(v.context_size / 1024)} KB <button class="btn sec sm" data-rqvsee="${v.label}">See it</button> <button class="btn sec sm" data-rqvdel="${v.label}">Remove</button>` : "none"}
          · ${v.has_context ? "Replace" : "Add"}: <input type="file" data-rqvfile="${v.label}" accept=".html,.htm,text/html" style="width:auto"></td>
        <td class="small-t">${v.has_answer_key ? `${Math.ceil(v.answer_key_size / 1024)} KB <button class="btn sec sm" data-rqvksee="${v.label}">See it</button> <button class="btn sec sm" data-rqvkdel="${v.label}">Remove</button>` : "none"}
          · ${v.has_answer_key ? "Replace" : "Add"}: <input type="file" data-rqvkfile="${v.label}" accept=".html,.htm,text/html" style="width:auto"></td></tr>`).join("")}
      </tbody></table></div>` : ""}
    <div class="row-actions"><button class="btn" id="rqSetSave">Save the settings</button></div></div>`;
}

function rqSettingsWire(q) {
  RQ.picked = new Set(q.student_ids || []);
  if (q.student_ids) rqPickerFill("rqSet");
  $("rqSetWho").onchange = () => {
    const pick = $("rqSetWho").value === "pick";
    $("rqSetPickBox").classList.toggle("hidden", !pick);
    if (pick) rqPickerFill("rqSet");
  };
  if ($("rqSetCtxSee")) $("rqSetCtxSee").onclick = async () => {
    try { const c = await rpc("t_rq_context", { p_id: q.id }); rqShowContext(c.title, c.html); } catch (e) { toast(e.message, "error"); }
  };
  if ($("rqSetCtxDel")) $("rqSetCtxDel").onclick = async () => {
    if (!confirm("Remove the context page of this quiz?")) return;
    try { await rpc("t_rq_set", { p_id: q.id, p_opts: { context_html: null } }); toast("Removed.", "ok"); rqOpenResults(q.id); } catch (e) { toast(e.message, "error"); }
  };
  if ($("rqSetKeySee")) $("rqSetKeySee").onclick = async () => {
    try { const c = await rpc("t_rq_answer_key", { p_id: q.id, p_label: null }); rqShowContext(c.title, c.html); } catch (e) { toast(e.message, "error"); }
  };
  if ($("rqSetKeyDel")) $("rqSetKeyDel").onclick = async () => {
    if (!confirm("Remove the answer key page of this quiz?")) return;
    try { await rpc("t_rq_set", { p_id: q.id, p_opts: { answer_key_html: null } }); toast("Removed.", "ok"); rqOpenResults(q.id); } catch (e) { toast(e.message, "error"); }
  };
  document.querySelectorAll("[data-rqvksee]").forEach((b) => b.onclick = async () => {
    try { const c = await rpc("t_rq_answer_key", { p_id: q.id, p_label: b.dataset.rqvksee }); rqShowContext(c.title, c.html); } catch (e) { toast(e.message, "error"); }
  });
  document.querySelectorAll("[data-rqvkdel]").forEach((b) => b.onclick = async () => {
    if (!confirm(`Remove the answer key page of version ${b.dataset.rqvkdel}?`)) return;
    try { await rpc("t_rq_set", { p_id: q.id, p_opts: { version_answer_keys: { [b.dataset.rqvkdel]: null } } }); toast("Removed.", "ok"); rqOpenResults(q.id); } catch (e) { toast(e.message, "error"); }
  });
  document.querySelectorAll("[data-rqvsee]").forEach((b) => b.onclick = async () => {
    try { const c = await rpc("t_rq_context_v", { p_id: q.id, p_label: b.dataset.rqvsee }); rqShowContext(c.title, c.html); } catch (e) { toast(e.message, "error"); }
  });
  document.querySelectorAll("[data-rqvdel]").forEach((b) => b.onclick = async () => {
    if (!confirm(`Remove the context page of version ${b.dataset.rqvdel}?`)) return;
    try { await rpc("t_rq_set", { p_id: q.id, p_opts: { version_contexts: { [b.dataset.rqvdel]: null } } }); toast("Removed.", "ok"); rqOpenResults(q.id); } catch (e) { toast(e.message, "error"); }
  });
  $("rqSetSave").onclick = async () => {
    const opts = { max_attempts: Number($("rqSetAtt").value), keep_mode: $("rqSetKeep").value };
    try { opts.time_limit_min = rqTimeValue("rqSetTime"); } catch (e) { toast(e.message, "error"); return; }
    if (opts.time_limit_min !== (q.time_limit_min || null) && q.started && !confirm("Students have already started. The new time counts from their own start. Change it?")) return;
    if ($("rqSetAfter")) opts.mark_after_submit = $("rqSetAfter").checked;
    if ($("rqSetReveal")) opts.reveal_answers = $("rqSetReveal").value;
    opts.answer_style = $("rqSetSheet").value;
    opts.student_title = $("rqSetStuTitle").value.trim() || null;
    const setOpens = $("rqSetOpens").value;
    if (setOpens && new Date(setOpens) >= new Date(q.closes_at)) { toast(ERROR_MESSAGES.BAD_OPENING, "error"); return; }
    opts.opens_at = setOpens ? new Date(setOpens).toISOString() : null;
    if ($("rqSetShowVer")) opts.show_version = $("rqSetShowVer").checked;
    if ($("rqSetWho").value === "pick") {
      if (!RQ.picked.size) { toast("Tick at least one student.", "error"); return; }
      opts.students = [...RQ.picked];
    } else opts.students = null;
    if (q.student_ids && opts.students === null && !confirm("Open the quiz to the whole class again?")) return;
    try {
      const html = await rqReadContext($("rqSetCtxFile")); if (html) opts.context_html = html;
      const vc = {};
      for (const inp of document.querySelectorAll("[data-rqvfile]")) { const h = await rqReadContext(inp); if (h) vc[inp.dataset.rqvfile] = h; }
      if (Object.keys(vc).length) opts.version_contexts = vc;
      const key = await rqReadContext($("rqSetKeyFile"), "answer key"); if (key) opts.answer_key_html = key;
      const vk = {};
      for (const inp of document.querySelectorAll("[data-rqvkfile]")) { const h = await rqReadContext(inp, "answer key"); if (h) vk[inp.dataset.rqvkfile] = h; }
      if (Object.keys(vk).length) opts.version_answer_keys = vk;
    } catch (e) { toast(e.message, "error"); return; }
    const b = $("rqSetSave"); b.disabled = true;
    try { await rpc("t_rq_set", { p_id: q.id, p_opts: opts }); toast("Saved.", "ok"); await rqOpenResults(q.id); }
    catch (e) { toast(e.message, "error"); b.disabled = false; }
  };
}

function rqExport() {
  const r = RQ.res, q = r.quiz, sts = r.students || [];
  const vers = r.versions || [];
  const qs = r.questions || [];
  // With versions, question n of a student is question n of his own version.
  const qsOf = (s) => (vers.find((v) => v.label === s.version) || {}).questions || qs;
  const graded = q.graded && Number(r.max) > 0;
  const trapOn = rqHasTrap(r);
  const wb = XLSX.utils.book_new();
  const head = ["Student number", "Last name", "First name", "TD", "TP", ...(vers.length ? ["Version"] : []), "Attempt", "Answered", ...(q.time_limit_min ? ["Started", "Time taken"] : []), "Submitted", ...(graded ? ["Score", "Mark /" + Number(q.total_points), "Earlier attempts"] : []), ...(trapOn ? ["Trap answers"] : []),
    ...qs.map((qq, i) => `Q${i + 1}${qq.ref && !vers.length ? " " + qq.ref : ""}`)];
  const rows = sts.map((s) => [s.matricule, s.last_name, s.first_name, s.td || "", s.tp || "", ...(vers.length ? [s.version || ""] : []), s.attempt || 1, s.answered, ...(q.time_limit_min ? [s.began_at ? rqWhen(s.began_at) : "", rqTaken(s.began_at, s.submitted_at)] : []), s.submitted_at ? rqWhen(s.submitted_at) : "",
    ...(graded ? [s.score == null ? "" : Number(s.score), s.mark == null ? "" : Number(s.mark),
                  (s.attempts || []).filter((t) => t.mark != null).map((t) => Number(t.mark).toFixed(2) + (t.version ? ` (${t.version})` : "")).join(" ; ")] : []),
    ...(trapOn ? [rqTrapCount(s, qsOf(s))] : []),
    ...qsOf(s).map((qq) => rqAnswerText(qq, s.choices[qq.id]))]);
  const ws = XLSX.utils.aoa_to_sheet([head, ...rows]);
  ws["!cols"] = head.map((h) => ({ wch: Math.max(8, Math.min(24, h.length + 2)) }));
  XLSX.utils.book_append_sheet(wb, ws, "Students");
  const sum = [[...(vers.length ? ["Version"] : []), "Question", "Text", "Option", "Answers", "Correct"]];
  (vers.length ? vers : [{ label: null, questions: qs }]).forEach((v) => (v.questions || []).forEach((qq, i) => {
    const pre = v.label ? [v.label] : [];
    if (qq.qtype === "choice") (qq.options || []).forEach((o, k) => sum.push([...pre, `Q${i + 1}`, k === 0 ? qq.text : "", `${LETTERS[k]}. ${o}`, (qq.counts || [])[k] || 0,
      qq.survey ? "" : (qq.correct || []).includes(k) ? "yes" : ""]));
    else sum.push([...pre, `Q${i + 1}`, qq.text, "number", qq.answers, ""]);
  }));
  const ws2 = XLSX.utils.aoa_to_sheet(sum);
  ws2["!cols"] = [...(vers.length ? [{ wch: 8 }] : []), { wch: 8 }, { wch: 60 }, { wch: 60 }, { wch: 9 }, { wch: 8 }];
  XLSX.utils.book_append_sheet(wb, ws2, "Summary");
  const cls = (classNames[classId] || "class").replace(/[^\w-]+/g, "_");
  const ttl = q.title.replace(/[^\w-]+/g, "_").slice(0, 40);
  XLSX.writeFile(wb, `RemoteQuiz_${cls}_${ttl}_${new Date().toISOString().slice(0, 10)}.xlsx`);
}

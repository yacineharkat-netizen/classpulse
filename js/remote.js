(window.CP_FILES = window.CP_FILES || {})["remote.js"] = "33.5"; // file version, checked by common.js
// v33.4.7 (2): a remote quiz, answered by the student at home until the deadline (phone first).
// - every question on one page; each answer is saved at once (a short pause groups quick taps);
// - « Submit » hands the quiz in (one time): after that the answers can no longer change;
// - at the deadline the quiz closes by itself: the answers saved count, submitted or not;
// - the mark is shown only if the teacher chose it, once the quiz is closed.
// v37: the version drawn for this attempt is shown under the title; a new attempt reloads the context page.
// v36: online mock exam. Several attempts (« Start attempt 2 »), a « Context » button that opens the page of the
// teacher (statement, schema, data; no script runs in it), the mark right after each submission if the teacher chose it.
// v38: a time per attempt (e.g. 90 minutes). A « Start » page comes first, questions and context stay hidden until Start;
// the clock shows the time left; the student may submit before the end; at the end the answers saved are handed in.
// v39: the right answers, when the teacher chose to show them (after the quiz closes, after the last attempt, or after
// each attempt): each question shows the student's answer, the right answer and the points; « Answer key » buttons open
// the answer key page of each version the student had (no script runs in it).
// v40: a bubble answer sheet, like the paper sheet of the final exam (when the teacher chose it): the choices are numbered
// in the order of the paper version and the student fills the circles of the answers; a number is given by filling one
// digit per column (0 to 9), the last digit on the right; a « number of the proposition » question is one row of
// numbered circles. The teacher may give the students another title, and show the variant (A, B...) or not.
// v41: « Opens at »: before the opening, the page shows the opening time and a countdown, no question; it reloads by itself.

const rqParams = new URLSearchParams(location.search);
const rqId = rqParams.get("q");
let rqToken = null, rqData = null, rqClockGap = 0, rqTimer = null;
const rqDrafts = {}, rqSaving = {}, rqWait = {};
const RQ_LETTERS = "ABCDEFGH";
let rqCtxHtml = null;
const rqKeyHtml = {};
const rqDigits = {}; // v40: index -> one digit (or null) per column of a number question on the bubble sheet
const RQ_REVEAL_WHEN = {
  after_close: "The right answers will be shown here once the quiz is closed.",
  after_last: "The right answers will be shown here after your last attempt.",
  after_each: "The right answers will be shown here once this attempt is submitted.",
};

if (typeof ERROR_MESSAGES !== "undefined") Object.assign(ERROR_MESSAGES, {
  NO_ATTEMPT_LEFT: "You have used all your attempts.",
  NOT_SUBMITTED: "Submit this attempt first.",
  REMOTE_QUIZ_NOT_FOUND: "This quiz is not for you, or it was deleted.",
  NOT_STARTED: "Press « Start » first.",
  TIME_UP: "The time is up: this answer was not saved.",
  ANSWERS_HIDDEN: "The answers are not shown yet.",
  NO_ANSWER_KEY: "No answer key page for this version.",
  NOT_OPEN_YET: "This quiz is not open yet.",
});
const rqTime = (t) => new Date(t).toLocaleString([], { weekday: "long", day: "numeric", month: "long", hour: "2-digit", minute: "2-digit" });

async function rqStart() {
  if (!rqId) { await rqList(); return; }
  // the class of this quiz is not in the link: try the tokens of this device
  for (const t of accountTokens()) {
    try { rqData = await rpc("s_rq_get", { p_device: t.token, p_id: rqId }); rqToken = t.token; break; } catch (e) { /* next */ }
  }
  if (!rqToken) {
    $("view").innerHTML = accountTokens().length
      ? `<div class="card"><p>This quiz is not for you, or it was deleted.</p><a href="index.html"><button>Home</button></a></div>`
      : `<div class="card"><p>This device is not signed in.</p><a href="index.html"><button>Sign in</button></a></div>`;
    return;
  }
  rqShow();
}

async function rqList() {
  const cards = [];
  for (const t of accountTokens()) {
    try { (await rpc("s_rq_list", { p_device: t.token }) || []).forEach((q) => cards.push(q)); } catch (e) { /* next */ }
  }
  $("view").innerHTML = cards.length ? cards.map((q) => `<a class="card s-card mp-home rq-home" href="remote.html?q=${encodeURIComponent(q.id)}">
      <strong>📝 ${esc(q.title)}</strong><span class="muted" style="font-size:14px">${q.open ? "until " + esc(rqTime(q.closes_at)) : q.not_yet ? "opens " + esc(rqTime(q.opens_at)) : "closed"}${q.time_limit_min ? ` · ⏱ ${q.time_limit_min} min` : ""}${q.max_attempts > 1 ? ` · attempt ${q.attempt} / ${q.max_attempts}` : ""}${q.submitted_at ? " · submitted ✓" : ""}</span></a>`).join("")
    : `<div class="card"><p class="muted">No remote quiz for you at the moment.</p><a href="index.html"><button>Home</button></a></div>`;
}

async function rqRefresh() {
  try { rqData = await rpc("s_rq_get", { p_device: rqToken, p_id: rqId }); } catch (e) { toast(e.message, "error"); return; }
  rqShow();
}

function rqTimed() { return !!rqData.time_limit_min; }
function rqTimeUp() { return !!rqData.ends_at && rqLeft() <= 0; }
function rqEditable() { return rqData.open && !rqData.submitted_at && !rqData.needs_start && !rqTimeUp(); }

function rqShow() {
  rqBubbleCss();
  rqClockGap = new Date(rqData.now).getTime() - Date.now();
  (rqData.items || []).forEach((it) => { if (!(it.index in rqDrafts)) rqDrafts[it.index] = it.qtype === "number" ? it.my_number : (it.my_answer || []); });
  rqRender();
  clearInterval(rqTimer);
  if (rqData.open) rqTimer = setInterval(rqCountdown, 1000);
  else if (rqData.not_yet) rqTimer = setInterval(rqOpenCountdown, 1000);
}

// v41: the quiz opens later. Count down to the opening, then reload: « Start » appears.
function rqToOpen() { return new Date(rqData.opens_at).getTime() - (Date.now() + rqClockGap); }
function rqOpenCountdown() {
  const el = $("rqOpensIn"), ms = rqToOpen();
  if (el) el.textContent = rqLeftText(ms).replace("closed", "now").replace(" left", "");
  if (ms <= 0) { clearInterval(rqTimer); setTimeout(rqRefresh, 1500); }
}

function rqLeft() { return new Date(rqData.ends_at || rqData.closes_at).getTime() - (Date.now() + rqClockGap); }
function rqLeftText(ms) {
  if (ms <= 0) return "closed";
  const m = Math.floor(ms / 60000), d = Math.floor(m / 1440), h = Math.floor((m % 1440) / 60);
  if (rqData && rqData.ends_at) return `${h ? h + " h " : ""}${m % 60} min ${String(Math.floor(ms / 1000) % 60).padStart(2, "0")} s left`;
  return d ? `${d} d ${h} h left` : h ? `${h} h ${m % 60} min left` : `${m} min ${Math.floor(ms / 1000) % 60} s left`;
}
function rqCountdown() {
  const el = $("rqLeft"); const ms = rqLeft();
  if (el) { el.textContent = rqLeftText(ms); el.style.color = rqData.ends_at && ms < 5 * 60000 ? "#B83227" : ""; }
  if (ms <= 0) { clearInterval(rqTimer); if (rqData.ends_at && !rqData.submitted_at) rqTimeIsUp(); else setTimeout(rqRefresh, 1500); }
}

// v38: the time of the attempt is over. Lock the page, send the answers still waiting, hand in, then reload.
async function rqTimeIsUp() {
  document.querySelectorAll("#view button[data-rqk], #view input[id^=rqNum], #view button[data-rqnum], #view .rq-bub, #rqSubmit").forEach((b) => b.disabled = true);
  const pending = Object.keys(rqWait).map(Number);
  for (const i of pending) { clearTimeout(rqWait[i]); delete rqWait[i]; await rqSavePending(i); }
  try { await rpc("s_rq_submit", { p_device: rqToken, p_id: rqId }); } catch (e) { /* nothing saved, or closed: the server hands in by itself */ }
  toast("The time is up: your answers were handed in.", "ok");
  await rqRefresh();
}

// v38: the student presses « Start »: the clock of this attempt starts now.
async function rqBegin() {
  if (!confirm(`Start now? You will have ${rqData.time_limit_min} minutes. The clock cannot be stopped, even if you leave the page.`)) return;
  const b = $("rqBegin"); b.disabled = true;
  try { rqData = await rpc("s_rq_start", { p_device: rqToken, p_id: rqId }); rqCtxHtml = null; rqShow(); window.scrollTo(0, 0); }
  catch (e) { toast(e.message, "error"); b.disabled = false; if (["QUIZ_CLOSED", "ALREADY_SUBMITTED", "NOT_STARTED", "TIME_UP"].includes(e.code)) rqRefresh(); }
}

function rqAnsweredCount() {
  return (rqData.items || []).filter((it) => it.qtype === "number" ? rqDrafts[it.index] != null && rqDrafts[it.index] !== "" : (rqDrafts[it.index] || []).length).length;
}

function rqRender() {
  const d = rqData, edit = rqEditable(), n = (d.items || []).length, done = rqAnsweredCount();
  let head;
  if (d.not_yet) head = `<div class="card"><p><strong>🕘 This quiz opens ${esc(rqTime(d.opens_at))}.</strong></p>
      <p>Opens in <strong id="rqOpensIn">${esc(rqLeftText(rqToOpen()).replace(" left", ""))}</strong>. Keep this page open: it reloads by itself at the opening.</p>
      ${d.time_limit_min ? `<p>Timed test: ${d.time_limit_min} minutes from your « Start ». The quiz closes ${esc(rqTime(d.closes_at))}: start early to have your full time.</p>` : `<p class="muted">Deadline: ${esc(rqTime(d.closes_at))}.</p>`}</div>`;
  else if (!d.open) head = `<div class="card"><p><strong>This quiz is closed.</strong> ${d.submitted_at ? "You submitted it " + esc(rqTime(d.submitted_at)) + "." : done ? "Your saved answers count." : "You did not answer."}</p>
      ${d.mark != null ? `<p class="rq-mark">Your mark: <strong>${Number(d.mark).toFixed(2)} / ${Number(d.total_points)}</strong></p>` : ""}</div>`;
  else if (d.submitted_at) head = `<div class="card"><p><strong>✓ Submitted</strong> ${esc(rqTime(d.submitted_at))}. ${d.can_retry ? "These answers can no longer change." : "Your answers can no longer change."}</p>
      ${d.attempt_mark != null ? `<p class="rq-mark">Mark of this attempt: <strong>${Number(d.attempt_mark).toFixed(2)} / ${Number(d.total_points)}</strong>${d.max_attempts > 1 ? `<br>Mark kept (${d.keep_mode === "last" ? "last attempt" : "best attempt"}): <strong>${Number(d.mark).toFixed(2)} / ${Number(d.total_points)}</strong>` : ""}</p>` : ""}
      ${d.can_retry ? `<button id="rqRetry" style="width:100%">Start attempt ${d.attempt + 1} (${d.max_attempts - d.attempt} left)</button>
        <p class="muted small-t">${d.keep_mode === "last" ? "Careful: the last attempt counts, even if it is worse." : "The best of your attempts counts."}</p>` : ""}</div>`;
  else if (d.needs_start) {
    const short = new Date(d.closes_at).getTime() - (Date.now() + rqClockGap) < d.time_limit_min * 60000;
    head = `<div class="card"><p><strong>⏱ Timed test: ${d.time_limit_min} minutes${d.max_attempts > 1 ? " per attempt" : ""}.</strong></p>
      <p>The questions appear when you press <strong>Start</strong>. The clock starts then and cannot be stopped, even if you leave the page.
      You may submit before the end. At the end, the answers saved are handed in by themselves.</p>
      <p class="muted">Deadline of the quiz: ${esc(rqTime(d.closes_at))}.${short ? " <strong>Careful: the quiz closes before the end of your time.</strong>" : ""}</p>
      <button id="rqBegin" style="width:100%">Start (${d.time_limit_min} min)</button></div>`;
  }
  else if (d.ends_at && rqTimeUp()) head = `<div class="card"><p><strong>⏱ The time is up.</strong> Your answers saved are being handed in…</p></div>`;
  else if (d.ends_at) head = `<div class="card" style="position:sticky;top:0;z-index:40"><p><strong style="font-size:18px">⏱ <span id="rqLeft">${esc(rqLeftText(rqLeft()))}</span></strong>
      <br><span class="muted">Ends at ${esc(new Date(d.ends_at).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }))}. Each answer is saved at once. You may press <strong>Submit</strong> before the end; at the end, the answers saved are handed in by themselves.</span></p></div>`;
  else head = `<div class="card"><p>Answer at your pace: each answer is saved at once, you can come back later. Then press <strong>Submit</strong>.
      <br><span class="muted">Deadline: ${esc(rqTime(d.closes_at))} · <span id="rqLeft">${esc(rqLeftText(rqLeft()))}</span>. At the deadline, the answers saved count even if not submitted.</span></p></div>`;
  const keys = d.answers_shown ? (d.answer_keys || []) : [];
  const reveal = d.answers_shown
    ? `<div class="card" id="rqRevealNote"><p><strong>✓ The right answers are shown below</strong> under each question.</p>
        ${keys.length ? `<div class="row-actions">${keys.map((k, i) => `<button class="sec" data-rqkey="${esc(k.label || "")}" style="width:auto">📘 Answer key${rqKeyName(d, keys, k, i)}</button>`).join(" ")}</div>` : ""}</div>`
    : (d.submitted_at || !d.open) && RQ_REVEAL_WHEN[d.reveal_mode] && !d.needs_start ? `<p class="muted small-t" id="rqRevealNote">${RQ_REVEAL_WHEN[d.reveal_mode]}</p>` : "";
  const items = (d.items || []).map((it) => {
    const mine = rqDrafts[it.index];
    let body;
    if (rqBubbles() && it.qtype === "number" && it.bubble) body = it.bubble.pick ? rqPickHtml(it, mine, edit) : rqColsHtml(it, mine, edit);
    else if (rqBubbles() && it.qtype === "choice") body = rqChoiceBubblesHtml(it, mine, edit);
    else if (it.qtype === "number") {
      body = `<div class="row"><input type="number" step="any" inputmode="decimal" id="rqNum${it.index}" value="${mine == null ? "" : esc(String(mine))}" ${edit ? "" : "disabled"} style="max-width:200px">
        ${it.unit ? `<span>${esc(it.unit)}</span>` : ""} ${edit ? `<button class="small" data-rqnum="${it.index}">Save</button>` : ""}</div>`;
    } else {
      const kind = it.survey ? "Your opinion, not graded" : it.multiple === false ? "Only one correct answer" : it.multiple ? "Several correct answers: tick all" : "One or more answers may be correct";
      body = `<div class="answer-kind ${it.survey || it.multiple === false ? "single" : "multi"}" style="display:inline-block;margin-bottom:4px">${kind}</div>` +
        (it.options || []).map((o, k) => `<button class="rq-opt-btn ${(mine || []).includes(k) ? "on" : ""}" data-rqi="${it.index}" data-rqk="${k}" ${edit ? "" : "disabled"}${rqOptStyle(it, k, mine)}>
          <strong>${RQ_LETTERS[k]}.</strong> ${esc(o)}${rqOptTag(it, k, mine)}</button>`).join("");
    }
    if (it.result) body += rqResultHtml(it);
    const ok = it.qtype === "number" ? mine != null && mine !== "" : (mine || []).length;
    return `<div class="rq-item ${ok ? "done" : ""}" id="rqItem${it.index}"><div class="rq-qt">${it.index + 1}. ${esc(it.text)}</div>${body}
      <div class="rq-saved" id="rqSaved${it.index}">${ok && !it.result ? "✓ saved" : ""}</div></div>`;
  }).join("");
  const past = (d.attempts || []).length ? `<div class="card small-t">Earlier attempts: ${d.attempts.map((t) => `n° ${t.n}${t.version ? " (variant " + esc(t.version) + ")" : ""}${t.mark != null ? " → " + Number(t.mark).toFixed(2) + " / " + Number(d.total_points) : ""}`).join(" · ")}</div>` : "";
  $("view").innerHTML = `<div class="card"><strong style="font-size:18px">${esc(d.title)}</strong><div class="muted">${esc(d.class || "")} · ${esc(d.student.last_name)} ${esc(d.student.first_name)}${d.version ? ` · variant ${esc(d.version)}` : ""}${d.max_attempts > 1 ? ` · attempt ${d.attempt} / ${d.max_attempts}` : ""}</div></div>
    ${d.has_context ? `<button id="rqCtxBtn" class="rq-ctx-btn" style="position:fixed;top:10px;right:10px;z-index:50;width:auto;box-shadow:0 2px 8px rgba(0,0,0,.25)">📄 Context</button>` : ""}
    ${head}${reveal}${past}${items}
    ${edit ? `<div class="rq-bottom"><button id="rqSubmit" style="width:100%">Submit (${done} / ${n} answered)</button></div>` : ""}
    <p><a href="index.html">⌂ Home</a></p>`;
  if ($("rqCtxBtn")) $("rqCtxBtn").onclick = rqContext;
  if ($("rqRetry")) $("rqRetry").onclick = rqRetry;
  if ($("rqBegin")) $("rqBegin").onclick = rqBegin;
  document.querySelectorAll("[data-rqkey]").forEach((b) => b.onclick = () => rqAnswerKey(b.dataset.rqkey));
  if (!edit) return;
  document.querySelectorAll("[data-rqk]").forEach((b) => b.onclick = () => rqTap(Number(b.dataset.rqi), Number(b.dataset.rqk)));
  document.querySelectorAll("[data-rqp]").forEach((b) => b.onclick = () => rqTapPick(Number(b.dataset.rqp), Number(b.dataset.rqv)));
  document.querySelectorAll("[data-rqc]").forEach((b) => b.onclick = () => rqTapDigit(Number(b.dataset.rqc), Number(b.dataset.rqcol), Number(b.dataset.rqd)));
  document.querySelectorAll("[data-rqnum]").forEach((b) => b.onclick = () => rqSaveNumber(Number(b.dataset.rqnum)));
  document.querySelectorAll("input[id^=rqNum]").forEach((i) => i.onchange = () => rqSaveNumber(Number(i.id.slice(5))));
  $("rqSubmit").onclick = rqSubmit;
}

function rqTap(index, pos) {
  const it = rqData.items.find((x) => x.index === index);
  const cur = rqDrafts[index] || [];
  const single = it.survey || it.multiple === false;
  rqDrafts[index] = single ? [pos] : (cur.includes(pos) ? cur.filter((p) => p !== pos) : cur.concat(pos));
  document.querySelectorAll(`[data-rqi="${index}"]`).forEach((b) => b.classList.toggle("on", rqDrafts[index].includes(Number(b.dataset.rqk))));
  // a short pause groups several quick taps on a multiple-answer question
  clearTimeout(rqWait[index]);
  rqWait[index] = setTimeout(() => rqSaveChoice(index), single ? 0 : 700);
}

function rqMark(index, text, ok) {
  const el = $("rqSaved" + index); if (el) { el.textContent = text; el.style.color = ok ? "" : "#B83227"; }
  const item = $("rqItem" + index); if (item) item.classList.toggle("done", !!ok && text.startsWith("✓"));
  const sb = $("rqSubmit"); if (sb) sb.textContent = `Submit (${rqAnsweredCount()} / ${rqData.items.length} answered)`;
}

async function rqSaveChoice(index) {
  const pos = rqDrafts[index] || [];
  if (!pos.length) { rqMark(index, "Tick at least one answer.", false); return; }
  rqMark(index, "saving…", true);
  try { await rpc("s_rq_answer", { p_device: rqToken, p_id: rqId, p_index: index, p_positions: pos, p_number: null }); rqMark(index, "✓ saved", true); }
  catch (e) { rqMark(index, e.message, false); if (["QUIZ_CLOSED", "ALREADY_SUBMITTED", "NOT_STARTED", "TIME_UP"].includes(e.code)) rqRefresh(); }
}

async function rqSaveNumber(index) {
  if (rqSaving[index]) return;
  const v = $("rqNum" + index).value.trim().replace(",", ".");
  if (v === "" || isNaN(Number(v))) { rqMark(index, "Type a number.", false); return; }
  rqDrafts[index] = Number(v);
  await rqSaveNumberValue(index, Number(v));
}

async function rqSaveNumberValue(index, value) {
  rqSaving[index] = true; rqMark(index, "saving…", true);
  try { await rpc("s_rq_answer", { p_device: rqToken, p_id: rqId, p_index: index, p_positions: null, p_number: value }); rqMark(index, "✓ saved", true); }
  catch (e) { rqMark(index, e.message, false); if (["QUIZ_CLOSED", "ALREADY_SUBMITTED", "NOT_STARTED", "TIME_UP"].includes(e.code)) rqRefresh(); }
  finally { rqSaving[index] = false; }
}

// An answer still waiting to be saved (quick taps), saved at once (e.g. when the time is up).
async function rqSavePending(index) {
  const it = rqData.items.find((x) => x.index === index);
  if (it && it.qtype === "number") { if (rqDrafts[index] != null && rqDrafts[index] !== "") await rqSaveNumberValue(index, Number(rqDrafts[index])); }
  else await rqSaveChoice(index);
}

async function rqSubmit() {
  const n = rqData.items.length, done = rqAnsweredCount();
  if (!done) { toast("Answer at least one question.", "error"); return; }
  if (!confirm(done < n ? `You answered ${done} of ${n} questions. Submit anyway? You can no longer change your answers.`
                        : "Submit the quiz? You can no longer change your answers.")) return;
  const b = $("rqSubmit"); b.disabled = true;
  try { await rpc("s_rq_submit", { p_device: rqToken, p_id: rqId }); clearInterval(rqTimer); toast("Submitted ✓", "ok"); await rqRefresh(); }
  catch (e) { toast(e.message, "error"); b.disabled = false; }
}

async function rqRetry() {
  if (!confirm(`Start attempt ${rqData.attempt + 1}? The questions come back empty. Your mark of this attempt is kept.${rqTimed() ? ` You will press « Start » again and get ${rqData.time_limit_min} new minutes.` : ""}`)) return;
  const b = $("rqRetry"); b.disabled = true;
  try {
    await rpc("s_rq_retry", { p_device: rqToken, p_id: rqId });
    Object.keys(rqDrafts).forEach((k) => delete rqDrafts[k]);
    Object.keys(rqDigits).forEach((k) => delete rqDigits[k]);
    rqCtxHtml = null; // v37: a new attempt may come with another version, so another context page
    toast(`Attempt ${rqData.attempt + 1}: good luck.`, "ok");
    await rqRefresh();
    window.scrollTo(0, 0);
  } catch (e) { toast(e.message, "error"); b.disabled = false; }
}

// The context page of the teacher, in a window above the questions (no script runs in it).
async function rqContext() {
  if (rqCtxHtml === null) {
    try { rqCtxHtml = (await rpc("s_rq_context", { p_device: rqToken, p_id: rqId })).html || ""; }
    catch (e) { toast(e.message, "error"); return; }
  }
  let ov = $("rqCtxOverlay");
  if (!ov) {
    ov = document.createElement("div");
    ov.id = "rqCtxOverlay";
    ov.style.cssText = "position:fixed;inset:0;z-index:1000;background:rgba(11,37,69,.55);display:flex;flex-direction:column;padding:8px";
    ov.innerHTML = `<div style="display:flex;justify-content:space-between;align-items:center;background:#fff;border-radius:10px 10px 0 0;padding:6px 10px">
        <strong>Context</strong><button id="rqCtxClose" style="width:auto">✕ Back to the questions</button></div>
      <iframe id="rqCtxFrame" sandbox="" referrerpolicy="no-referrer" title="Context" style="flex:1;width:100%;border:0;background:#fff;border-radius:0 0 10px 10px"></iframe>`;
    document.body.appendChild(ov);
    $("rqCtxClose").onclick = () => { ov.style.display = "none"; };
  }
  // v38 fix: after a new attempt (another version) the window already exists: put the new page in it.
  const doc = rqCtxHtml || "<p>No context page.</p>";
  if ($("rqCtxFrame").srcdoc !== doc) $("rqCtxFrame").srcdoc = doc;
  ov.style.display = "flex";
}

// v39: the right answers under each question, once the teacher's choice allows it.
function rqOptStyle(it, k, mine) {
  if (!it.correct) return "";
  const right = it.correct.includes(k), picked = (mine || []).includes(k);
  if (right) return ` style="border:2px solid #2E7D4F;background:${picked ? "#DCEFE3" : "#F1F8F3"}"`;
  if (picked) return ` style="border:2px solid #B83227;background:#FBE9E7"`;
  return "";
}
function rqOptTag(it, k, mine) {
  if (!it.correct) return "";
  const right = it.correct.includes(k), picked = (mine || []).includes(k);
  if (right && picked) return ` <span style="color:#2E7D4F;font-weight:600">✓ your answer, right</span>`;
  if (right) return ` <span style="color:#2E7D4F;font-weight:600">✓ right answer</span>`;
  if (picked) return ` <span style="color:#B83227;font-weight:600">✗ your answer, wrong</span>`;
  return "";
}
function rqNumberText(n, unit) {
  if (!n) return "";
  const u = unit ? " " + unit : "";
  if (n.min != null && n.max != null) return `between ${n.min} and ${n.max}${u}`;
  if (n.value == null) return "";
  return `${n.value}${u}${n.tolerance ? ` (± ${n.tolerance} %)` : ""}`;
}
function rqResultHtml(it) {
  const label = { right: "✓ Right", partial: "◐ Partly right", wrong: "✗ Wrong", empty: "— Not answered" }[it.result] || "";
  const color = it.result === "right" ? "#2E7D4F" : it.result === "partial" ? "#9A6A00" : "#B83227";
  const pts = it.worth != null ? ` · ${Number(it.earned).toFixed(2)} / ${Number(it.worth).toFixed(2)}` : "";
  const num = it.qtype === "number" ? `<div>Right answer: <strong>${esc(rqNumberText(it.right_number, it.unit))}</strong></div>` : "";
  return `<div class="rq-result" style="margin-top:6px;padding:6px 10px;border-radius:8px;background:#F5F7FA;font-size:14px">
    <strong style="color:${color}">${label}</strong>${pts}${num}</div>`;
}

// v40: the bubble answer sheet.
function rqBubbles() { return !!rqData && rqData.answer_style === "bubbles"; }
function rqBubbleCss() {
  if (document.getElementById("rqBubCss")) return;
  const st = document.createElement("style");
  st.id = "rqBubCss";
  st.textContent = `.rq-bub-list { list-style: none; margin: 4px 0 8px; padding: 0; }
.rq-bub-list li { padding: 5px 8px; margin: 3px 0; border-radius: 8px; border: 1px solid transparent; }
.rq-bub-row { display: flex; flex-wrap: wrap; gap: 6px; margin: 8px 0 4px; }
.rq-bub { width: 36px !important; height: 36px; min-width: 0; padding: 0 !important; margin: 0 !important; border-radius: 50% !important;
  border: 2px solid #0B2545 !important; background: #fff !important; color: #0B2545 !important; font-size: 14px; font-weight: 600;
  display: inline-flex; align-items: center; justify-content: center; }
.rq-bub.on { background: #444 !important; color: #fff !important; border-color: #444 !important; }
.rq-bub.ok { box-shadow: 0 0 0 3px #2E7D4F; }
.rq-bub.bad { box-shadow: 0 0 0 3px #B83227; }
.rq-bub:disabled { opacity: 1; cursor: default; }
.rq-cols { display: flex; gap: 6px; margin: 8px 0 4px; overflow-x: auto; padding-bottom: 4px; }
.rq-col { display: flex; flex-direction: column; align-items: center; gap: 4px; }
.rq-col .rq-box { width: 34px; height: 34px; border: 2px solid #0B2545; border-radius: 4px; display: flex; align-items: center; justify-content: center; font-size: 18px; font-weight: 700; color: #0B2545; }
.rq-col .rq-bub { width: 30px !important; height: 30px; font-size: 13px; }
.rq-bub-hint { font-size: 13px; color: #5B6B7C; }`;
  document.head.appendChild(st);
}
function rqKeyName(d, keys, k, i) {
  if (d.version) return k.label && (keys.length > 1 || d.version !== k.label) ? " · variant " + esc(k.label) : "";
  return keys.length > 1 ? " " + (i + 1) : ""; // the teacher hides the variant: no letter
}
// A choice question: the choices numbered as on paper, then one row of circles to fill.
function rqChoiceBubblesHtml(it, mine, edit) {
  const kind = it.survey ? "Your opinion, not graded" : it.multiple === false ? "Only one correct answer" : it.multiple ? "Several correct answers: fill all" : "One or more answers may be correct";
  const opts = it.options || [];
  return `<div class="answer-kind ${it.survey || it.multiple === false ? "single" : "multi"}" style="display:inline-block;margin-bottom:4px">${kind}</div>
    <ol class="rq-bub-list">${opts.map((o, k) => `<li${rqOptStyle(it, k, mine)}><strong>${k + 1}.</strong> ${esc(o)}${rqOptTag(it, k, mine)}</li>`).join("")}</ol>
    <div class="rq-bub-hint">Fill the circles of your answers. Tap again to clear a circle.</div>
    <div class="rq-bub-row">${opts.map((o, k) => {
      const on = (mine || []).includes(k), mark = it.correct ? (it.correct.includes(k) ? " ok" : on ? " bad" : "") : "";
      return `<button class="rq-bub${on ? " on" : ""}${mark}" data-rqi="${it.index}" data-rqk="${k}" aria-label="Choice ${k + 1}" ${edit ? "" : "disabled"}>${k + 1}</button>`;
    }).join("")}</div>`;
}
// « Number of the proposition »: one row of numbered circles, one to fill.
function rqPickHtml(it, mine, edit) {
  const right = it.right_number && it.right_number.value != null ? Number(it.right_number.value) : null;
  let row = "";
  for (let v = 1; v <= it.bubble.pick; v++) {
    const on = mine != null && Number(mine) === v, mark = right != null ? (v === right ? " ok" : on ? " bad" : "") : "";
    row += `<button class="rq-bub${on ? " on" : ""}${mark}" data-rqp="${it.index}" data-rqv="${v}" aria-label="${v}" ${edit ? "" : "disabled"}>${v}</button>`;
  }
  return `<div class="rq-bub-hint">Fill one circle: the number of your answer.</div><div class="rq-bub-row">${row}</div>`;
}
// A number: one column per digit, the last digit on the right; the box above each column shows the digit filled.
function rqColsHtml(it, mine, edit) {
  const n = it.bubble.cols;
  if (!rqDigits[it.index] || rqDigits[it.index].length !== n) {
    const txt = mine == null || mine === "" ? "" : String(Math.trunc(Number(mine)));
    rqDigits[it.index] = txt.length && txt.length <= n && /^[0-9]+$/.test(txt) ? Array(n - txt.length).fill(null).concat([...txt].map(Number)) : Array(n).fill(null);
  }
  const dg = rqDigits[it.index];
  // v40.1: a one-digit answer (a known small range, e.g. a message number 0 to 8) is one horizontal row
  if (n === 1) {
    let row = "";
    for (let v = 0; v <= 9; v++) row += `<button class="rq-bub${dg[0] === v ? " on" : ""}" data-rqc="${it.index}" data-rqcol="0" data-rqd="${v}" aria-label="${v}" ${edit ? "" : "disabled"}>${v}</button>`;
    return `<div class="rq-bub-hint">Fill one circle.${it.unit ? " Unit: " + esc(it.unit) + "." : ""}</div><div class="rq-bub-row">${row}</div><span id="rqBox${it.index}_0" hidden></span>`;
  }
  let cols = "";
  for (let c = 0; c < n; c++) {
    let bubs = "";
    for (let v = 0; v <= 9; v++) bubs += `<button class="rq-bub${dg[c] === v ? " on" : ""}" data-rqc="${it.index}" data-rqcol="${c}" data-rqd="${v}" aria-label="Column ${c + 1}: ${v}" ${edit ? "" : "disabled"}>${v}</button>`;
    cols += `<div class="rq-col"><div class="rq-box" id="rqBox${it.index}_${c}">${dg[c] == null ? "" : dg[c]}</div>${bubs}</div>`;
  }
  return `<div class="rq-bub-hint">One digit per column, the last digit on the right. Leave the first columns empty if the number is short.${it.unit ? " Unit: " + esc(it.unit) + "." : ""}</div><div class="rq-cols">${cols}</div>`;
}
function rqTapPick(index, v) {
  const cur = rqDrafts[index];
  rqDrafts[index] = cur != null && Number(cur) === v ? null : v;
  document.querySelectorAll(`[data-rqp="${index}"]`).forEach((b) => b.classList.toggle("on", rqDrafts[index] != null && Number(b.dataset.rqv) === rqDrafts[index]));
  clearTimeout(rqWait[index]); delete rqWait[index];
  if (rqDrafts[index] == null) { rqMark(index, "Fill one circle.", false); return; }
  rqSaveNumberValue(index, rqDrafts[index]);
}
// The number given by the columns: { empty } , { gap } (a digit missing inside the number) or { value }.
function rqDigitsValue(dg) {
  const s = dg.map((d) => d == null ? " " : String(d)).join("").replace(/^ +/, "");
  if (!s) return { empty: true };
  if (s.includes(" ")) return { gap: true };
  return { value: Number(s) };
}
function rqTapDigit(index, col, v) {
  const dg = rqDigits[index];
  dg[col] = dg[col] === v ? null : v;
  document.querySelectorAll(`[data-rqc="${index}"][data-rqcol="${col}"]`).forEach((b) => b.classList.toggle("on", Number(b.dataset.rqd) === dg[col]));
  const box = document.getElementById(`rqBox${index}_${col}`); if (box) box.textContent = dg[col] == null ? "" : dg[col];
  const r = rqDigitsValue(dg);
  clearTimeout(rqWait[index]); delete rqWait[index];
  rqDrafts[index] = r.value != null ? r.value : null;
  if (r.empty) { rqMark(index, "Fill one digit per column.", false); return; }
  if (r.gap) { rqMark(index, "A column is empty inside the number: fill it, the last digit on the right.", false); return; }
  // a short pause groups the taps of one number
  rqMark(index, "…", true);
  rqWait[index] = setTimeout(() => { delete rqWait[index]; rqSaveNumberValue(index, r.value); }, 700);
}

// v39: the answer key page of one version (or of the quiz), in a window above the questions (no script runs in it).
async function rqAnswerKey(label) {
  if (!(label in rqKeyHtml)) {
    try { rqKeyHtml[label] = await rpc("s_rq_answer_key", { p_device: rqToken, p_id: rqId, p_label: label || null }); }
    catch (e) { toast(e.message, "error"); return; }
  }
  const k = rqKeyHtml[label];
  let ov = $("rqKeyOverlay");
  if (!ov) {
    ov = document.createElement("div");
    ov.id = "rqKeyOverlay";
    ov.style.cssText = "position:fixed;inset:0;z-index:1000;background:rgba(11,37,69,.55);display:flex;flex-direction:column;padding:8px";
    ov.innerHTML = `<div style="display:flex;justify-content:space-between;align-items:center;background:#fff;border-radius:10px 10px 0 0;padding:6px 10px">
        <strong id="rqKeyTitle">Answer key</strong><button id="rqKeyClose" style="width:auto">✕ Back</button></div>
      <iframe id="rqKeyFrame" sandbox="" referrerpolicy="no-referrer" title="Answer key" style="flex:1;width:100%;border:0;background:#fff;border-radius:0 0 10px 10px"></iframe>`;
    document.body.appendChild(ov);
    $("rqKeyClose").onclick = () => { ov.style.display = "none"; };
  }
  $("rqKeyTitle").textContent = k.title || "Answer key";
  const doc = k.html || "<p>No answer key page.</p>";
  if ($("rqKeyFrame").srcdoc !== doc) $("rqKeyFrame").srcdoc = doc;
  ov.style.display = "flex";
}

rqStart();

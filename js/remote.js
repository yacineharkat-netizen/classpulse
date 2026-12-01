(window.CP_FILES = window.CP_FILES || {})["remote.js"] = "33.4.7"; // file version, checked by common.js
// v33.4.7 (2): a remote quiz, answered by the student at home until the deadline (phone first).
// - every question on one page; each answer is saved at once (a short pause groups quick taps);
// - « Submit » hands the quiz in (one time): after that the answers can no longer change;
// - at the deadline the quiz closes by itself: the answers saved count, submitted or not;
// - the mark is shown only if the teacher chose it, once the quiz is closed.

const rqParams = new URLSearchParams(location.search);
const rqId = rqParams.get("q");
let rqToken = null, rqData = null, rqClockGap = 0, rqTimer = null;
const rqDrafts = {}, rqSaving = {}, rqWait = {};
const RQ_LETTERS = "ABCDEFGH";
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
      <strong>📝 ${esc(q.title)}</strong><span class="muted" style="font-size:14px">${q.open ? "until " + esc(rqTime(q.closes_at)) : "closed"}${q.submitted_at ? " · submitted ✓" : ""}</span></a>`).join("")
    : `<div class="card"><p class="muted">No remote quiz for you at the moment.</p><a href="index.html"><button>Home</button></a></div>`;
}

async function rqRefresh() {
  try { rqData = await rpc("s_rq_get", { p_device: rqToken, p_id: rqId }); } catch (e) { toast(e.message, "error"); return; }
  rqShow();
}

function rqEditable() { return rqData.open && !rqData.submitted_at; }

function rqShow() {
  rqClockGap = new Date(rqData.now).getTime() - Date.now();
  (rqData.items || []).forEach((it) => { if (!(it.index in rqDrafts)) rqDrafts[it.index] = it.qtype === "number" ? it.my_number : (it.my_answer || []); });
  rqRender();
  clearInterval(rqTimer);
  if (rqData.open) rqTimer = setInterval(rqCountdown, 1000);
}

function rqLeft() { return new Date(rqData.closes_at).getTime() - (Date.now() + rqClockGap); }
function rqLeftText(ms) {
  if (ms <= 0) return "closed";
  const m = Math.floor(ms / 60000), d = Math.floor(m / 1440), h = Math.floor((m % 1440) / 60);
  return d ? `${d} d ${h} h left` : h ? `${h} h ${m % 60} min left` : `${m} min ${Math.floor(ms / 1000) % 60} s left`;
}
function rqCountdown() {
  const el = $("rqLeft"); const ms = rqLeft();
  if (el) el.textContent = rqLeftText(ms);
  if (ms <= 0) { clearInterval(rqTimer); setTimeout(rqRefresh, 1500); }
}

function rqAnsweredCount() {
  return (rqData.items || []).filter((it) => it.qtype === "number" ? rqDrafts[it.index] != null && rqDrafts[it.index] !== "" : (rqDrafts[it.index] || []).length).length;
}

function rqRender() {
  const d = rqData, edit = rqEditable(), n = (d.items || []).length, done = rqAnsweredCount();
  let head;
  if (!d.open) head = `<div class="card"><p><strong>This quiz is closed.</strong> ${d.submitted_at ? "You submitted it " + esc(rqTime(d.submitted_at)) + "." : done ? "Your saved answers count." : "You did not answer."}</p>
      ${d.mark != null ? `<p class="rq-mark">Your mark: <strong>${Number(d.mark).toFixed(2)} / ${Number(d.total_points)}</strong></p>` : ""}</div>`;
  else if (d.submitted_at) head = `<div class="card"><p><strong>✓ Submitted</strong> ${esc(rqTime(d.submitted_at))}. Your answers can no longer change.</p></div>`;
  else head = `<div class="card"><p>Answer at your pace: each answer is saved at once, you can come back later. Then press <strong>Submit</strong>.
      <br><span class="muted">Deadline: ${esc(rqTime(d.closes_at))} · <span id="rqLeft">${esc(rqLeftText(rqLeft()))}</span>. At the deadline, the answers saved count even if not submitted.</span></p></div>`;
  const items = (d.items || []).map((it) => {
    const mine = rqDrafts[it.index];
    let body;
    if (it.qtype === "number") {
      body = `<div class="row"><input type="number" step="any" inputmode="decimal" id="rqNum${it.index}" value="${mine == null ? "" : esc(String(mine))}" ${edit ? "" : "disabled"} style="max-width:200px">
        ${it.unit ? `<span>${esc(it.unit)}</span>` : ""} ${edit ? `<button class="small" data-rqnum="${it.index}">Save</button>` : ""}</div>`;
    } else {
      const kind = it.survey ? "Your opinion, not graded" : it.multiple === false ? "Only one correct answer" : it.multiple ? "Several correct answers: tick all" : "One or more answers may be correct";
      body = `<div class="answer-kind ${it.survey || it.multiple === false ? "single" : "multi"}" style="display:inline-block;margin-bottom:4px">${kind}</div>` +
        (it.options || []).map((o, k) => `<button class="rq-opt-btn ${(mine || []).includes(k) ? "on" : ""}" data-rqi="${it.index}" data-rqk="${k}" ${edit ? "" : "disabled"}>
          <strong>${RQ_LETTERS[k]}.</strong> ${esc(o)}</button>`).join("");
    }
    const ok = it.qtype === "number" ? mine != null && mine !== "" : (mine || []).length;
    return `<div class="rq-item ${ok ? "done" : ""}" id="rqItem${it.index}"><div class="rq-qt">${it.index + 1}. ${esc(it.text)}</div>${body}
      <div class="rq-saved" id="rqSaved${it.index}">${ok ? "✓ saved" : ""}</div></div>`;
  }).join("");
  $("view").innerHTML = `<div class="card"><strong style="font-size:18px">${esc(d.title)}</strong><div class="muted">${esc(d.class || "")} · ${esc(d.student.last_name)} ${esc(d.student.first_name)}</div></div>
    ${head}${items}
    ${edit ? `<div class="rq-bottom"><button id="rqSubmit" style="width:100%">Submit (${done} / ${n} answered)</button></div>` : ""}
    <p><a href="index.html">⌂ Home</a></p>`;
  if (!edit) return;
  document.querySelectorAll("[data-rqk]").forEach((b) => b.onclick = () => rqTap(Number(b.dataset.rqi), Number(b.dataset.rqk)));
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
  catch (e) { rqMark(index, e.message, false); if (["QUIZ_CLOSED", "ALREADY_SUBMITTED"].includes(e.code)) rqRefresh(); }
}

async function rqSaveNumber(index) {
  if (rqSaving[index]) return;
  const v = $("rqNum" + index).value.trim().replace(",", ".");
  if (v === "" || isNaN(Number(v))) { rqMark(index, "Type a number.", false); return; }
  rqDrafts[index] = Number(v);
  rqSaving[index] = true; rqMark(index, "saving…", true);
  try { await rpc("s_rq_answer", { p_device: rqToken, p_id: rqId, p_index: index, p_positions: null, p_number: Number(v) }); rqMark(index, "✓ saved", true); }
  catch (e) { rqMark(index, e.message, false); if (["QUIZ_CLOSED", "ALREADY_SUBMITTED"].includes(e.code)) rqRefresh(); }
  finally { rqSaving[index] = false; }
}

async function rqSubmit() {
  const n = rqData.items.length, done = rqAnsweredCount();
  if (!done) { toast("Answer at least one question.", "error"); return; }
  if (!confirm(done < n ? `You answered ${done} of ${n} questions. Submit anyway? You can no longer change your answers.`
                        : "Submit the quiz? You can no longer change your answers.")) return;
  const b = $("rqSubmit"); b.disabled = true;
  try { await rpc("s_rq_submit", { p_device: rqToken, p_id: rqId }); toast("Submitted ✓", "ok"); await rqRefresh(); }
  catch (e) { toast(e.message, "error"); b.disabled = false; }
}

rqStart();

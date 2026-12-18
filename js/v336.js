(window.CP_FILES = window.CP_FILES || {})["v336.js"] = "33.5"; // file version, checked by the page
// v33.6 (teacher console): lot 3 of the mini-project, a second card under the « Mini-project » tab (v3347.js is not changed).
// - settings: window of the graded test, weights of the mark (automatic checks, questions, video; 20 in all), check 14 for the
//   variant or not, % of students drawn for the oral;
// - one row per student: best result of the graded test (checks 1-13 over the 2 attempts, check 14 over its 2 attempts),
//   the 7 questions (right / wrong, with the expected answers), the video link (public or not, the 4 criteria you tick),
//   the oral (drawn, 3 questions for him, free mark without ceiling, note), the mark on 20;
// - « Draw for the oral », « → Results » (the mark on 20 as one column, the oral as another one), Excel export.

Object.assign(ERROR_MESSAGES, {
  MP_BAD_WINDOW: "Give both the start and the end of the test, the end after the start.",
  MP_BAD_WEIGHTS: "The three weights must be numbers that add up to 20.",
  MP_BAD_RATE: "Give a percentage between 1 and 100.",
  MP_NO_VIDEO: "This student has not given a video link.",
});
if (typeof MP_LABELS !== "undefined") MP_LABELS[14] = "Data kept after a restart";

const L3T = { data: null, classId: null, filter: "", open: {} };
const L3_ALL = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14];
const L3_CRIT = [["plan", "Plan followed, 4-6 min"], ["code", "Personal code visible"], ["live", "Live test: publish → recent, alert"], ["explain", "Explains with his voice, security point"]];

// the questions of the oral (the student is drawn: 3 of them, always the same for him). « remote »: by video call; « room »: in person.
const L3_ORAL = [
  { id: 1, q: "Why does your sensor publish in QoS 1 rather than QoS 0? What do you lose or gain?",
    remote: "Share your screen and show where the QoS is set in your sensor.", room: "Show on your VM where the QoS is set in your sensor." },
  { id: 2, q: "Where is the classpulse account limited in your configuration? What happens if it subscribes to # ?",
    remote: "Share your screen and open your ACL file.", room: "Open your ACL file on the VM and explain each line." },
  { id: 3, q: "What volume of data does your chain send per day (size of a message × messages per day)?",
    remote: "Compute it aloud from your own settings.", room: "Compute it on the board from your own settings." },
  { id: 4, q: "If a message of the sensor arrives twice, what does your processing do? How do you avoid it?",
    remote: "Show the part of your code that receives the messages.", room: "Show the part of your code that receives the messages." },
  { id: 5, q: "Why must recent survive a restart? Where is it stored on your side?",
    remote: "Share your screen and show the file or the database.", room: "Show the file or the database on the VM." },
  { id: 6, q: "Is your port 22 open? To whom? How do you limit it?", variant: false,
    remote: "Share the network rules (NSG) of your VM.", room: "Open the network rules (NSG) of your VM in the Azure portal." },
  { id: 7, q: "What changes if you go from 1 sensor to 1,000? Which component gives way first?",
    remote: "Answer with figures from your own chain.", room: "Answer with figures from your own chain." },
  { id: 8, q: "Why does a Let's Encrypt certificate need a DNS name?", variant: false,
    remote: "Show the certificate of your broker or of your API.", room: "Show the certificate of your broker or of your API." },
  { id: 9, q: "What is a tunnel useful for (variant), and what is its weakness in production?",
    remote: "Explain it on the diagram of your architecture.", room: "Explain it on the diagram of your architecture." },
  { id: 10, q: "Your tunnel address changes when it restarts: what does that break, and how would you avoid it in production?", variant: true,
    remote: "Share your screen and restart one tunnel.", room: "Restart one tunnel and show what changes." },
  { id: 11, q: "What runs in each of your containers, and what happens to recent if you remove a container?", variant: true,
    remote: "Share your screen: docker ps, then your volumes.", room: "Show docker ps and your volumes." },
];
function l3OralQuestions(row, turn) {
  const list = L3_ORAL.filter((x) => x.variant === undefined || x.variant === !!row.variant);
  let h = 7 + (turn || 0); for (const ch of String(row.student_id)) h = (Math.imul(h, 31) + ch.charCodeAt(0)) >>> 0;
  const pool = list.slice(), out = [];
  while (out.length < 3 && pool.length) { h = (Math.imul(h, 1103515245) + 12345) >>> 0; out.push(pool.splice((h >>> 8) % pool.length, 1)[0]); }
  return out;
}

// ------------------------------------------------------------------ loading, hooked on the mini-project tab of v3347.js
const l3tLoadBefore = mpLoad;
// eslint-disable-next-line no-global-assign
mpLoad = async function () {
  await l3tLoadBefore();
  if (!MP.data || !MP.data.miniproject || MP.classId !== classId) return;
  try { L3T.data = await rpc("t_mp_lot3", { p_class: classId }); L3T.classId = classId; } catch (e) { L3T.data = null; return; }
  l3tRender();
};
const l3tRenderBefore = mpRender;
// eslint-disable-next-line no-global-assign
mpRender = function () { l3tRenderBefore(); l3tRender(); };

const l3tWhen = (t) => t ? new Date(t).toLocaleString([], { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" }) : "";
const l3tLocal = (t) => t ? new Date(new Date(t).getTime() - new Date(t).getTimezoneOffset() * 60000).toISOString().slice(0, 16) : "";
const l3tW = () => Object.assign({ auto: 12, questions: 5, video: 3, reboot_variant: true }, (L3T.data && L3T.data.weights) || {});

function l3tRow(id) { return (L3T.data.students || []).find((x) => x.student_id === id) || {}; }

// best result of each check over the graded attempts: { id: {ok, na, detail} }
function l3tBest(lot) {
  const best = {};
  (lot.tests || []).filter((r) => r.status === "done").forEach((r) => (r.results || []).forEach((x) => {
    if (x.id > 13) return;
    const b = best[x.id];
    if (!b || (x.ok && !x.na && !b.ok) || (x.na && !b.ok)) best[x.id] = { ok: !!x.ok && !x.na, na: !!x.na, detail: x.detail };
  }));
  (lot.reboots || []).filter((r) => r.status === "done").forEach((r) => (r.results || []).forEach((x) => {
    if (x.id !== 14) return;
    if (!best[14] || (x.ok && !best[14].ok)) best[14] = { ok: !!x.ok, na: false, detail: x.detail };
  }));
  return best;
}
function l3tApplies(row, i) {
  if (row.variant && MP_VM_ONLY.includes(i)) return false;
  if (i === 14 && row.variant && l3tW().reboot_variant === false) return false;
  return true;
}
// the mark on 20: automatic part (points of the checks passed over the points that apply), questions, video
function l3tMark(row, lot) {
  const w = l3tW(), pts = (MP.data.miniproject && MP.data.miniproject.points) || {};
  const best = l3tBest(lot);
  let got = 0, tot = 0;
  L3_ALL.forEach((i) => { if (!l3tApplies(row, i)) return; const p = Number(pts[i] != null ? pts[i] : 1); tot += p; if (best[i] && best[i].ok) got += p; });
  const auto = tot ? w.auto * got / tot : 0;
  const right = (lot.questions || []).filter((q) => q.ok).length, nq = (lot.questions || []).length || 7;
  const ques = w.questions * right / nq;
  const vm = lot.video_marks;
  const provisional = !vm && lot.video_check === "public";
  const video = vm ? w.video * L3_CRIT.filter(([k]) => vm[k]).length / 4 : provisional ? w.video : 0;
  const tested = (lot.tests || []).some((r) => r.status === "done") || (lot.reboots || []).some((r) => r.status === "done");
  const any = tested || !!lot.answers_at || !!lot.video_url;
  const r2 = (x) => Math.round(x * 100) / 100;
  return { any, tested, got, tot, auto: r2(auto), right, ques: r2(ques), video: r2(video), provisional, on20: r2(auto + ques + video) };
}

function l3tDots(row, lot) {
  const best = l3tBest(lot);
  if (!(lot.tests || []).length && !(lot.reboots || []).length) return `<span class="muted small-t">no attempt</span>`;
  const running = (lot.tests || []).concat(lot.reboots || []).some((r) => r.status === "running" || r.status === "waiting");
  return `<span class="mp-dots wide">${L3_ALL.map((i) => { const b = best[i];
    const cls = !l3tApplies(row, i) ? "skip" : b ? (b.ok ? "ok" : "ko") : "na";
    return `<span class="mp-dot sm ${cls}" title="${i}. ${esc(MP_LABELS[i] || "")}: ${esc(b ? b.detail : "not reached")}">${i}</span>`; }).join("")}</span>
    <div class="muted small-t">${(lot.tests || []).length} test attempt(s) · ${(lot.reboots || []).length} check 14${lot.reboot_self ? ` · ${lot.reboot_self} practice` : ""}${running ? " · <span class=\"mp-run\">running…</span>" : ""}</div>`;
}

function l3tVideo(row, lot) {
  if (!lot.video_url) return `<span class="muted small-t">no link</span>`;
  const c = lot.video_check || "";
  const chip = c === "public" ? `<span class="chip ok">public</span>` : c === "private" ? `<span class="chip red">private</span>`
    : c === "not_found" ? `<span class="chip red">not found</span>` : `<span class="chip">${c ? "not checked" : "checking…"}</span>`;
  const vm = lot.video_marks;
  return `<div class="small-t"><a href="${esc(lot.video_url)}" target="_blank" rel="noopener noreferrer">▶ open</a> ${chip}
      <button class="lnk small-t" data-l3vcheck="${row.student_id}" title="Check the link again">↻</button></div>
    <details ${L3T.open["v" + row.student_id] ? "open" : ""} data-l3open="v${row.student_id}"><summary class="small-t">${vm ? L3_CRIT.filter(([k]) => vm[k]).length + " / 4 criteria" : "not watched"}</summary>
      ${L3_CRIT.map(([k, label]) => `<label class="tick small-t" style="margin:0"><input type="checkbox" style="width:auto" data-l3crit="${row.student_id}" data-k="${k}" ${vm && vm[k] ? "checked" : ""}> ${esc(label)}</label>`).join("")}
      ${vm ? `<button class="lnk small-t" data-l3vclear="${row.student_id}">not watched</button>` : ""}</details>`;
}

function l3tOral(row, lot) {
  const turn = L3T.open["t" + row.student_id] || 0;
  return `<label class="tick small-t" style="margin:0"><input type="checkbox" style="width:auto" data-l3drawn="${row.student_id}" ${lot.oral_drawn ? "checked" : ""}> drawn</label>
    ${lot.oral_drawn ? `<div class="row" style="gap:4px;align-items:center"><input data-l3mark="${row.student_id}" inputmode="decimal" style="width:64px" placeholder="mark" value="${lot.oral_mark != null ? esc(String(lot.oral_mark)) : ""}">
      <input data-l3note="${row.student_id}" style="width:130px" placeholder="note" value="${esc(lot.oral_note || "")}"></div>
      <details ${L3T.open["q" + row.student_id] ? "open" : ""} data-l3open="q${row.student_id}"><summary class="small-t">3 questions</summary><ol class="small-t" style="margin:4px 0 0 16px;padding:0">
        ${l3OralQuestions(row, turn).map((x) => `<li><strong>${esc(x.q)}</strong><br><span class="muted">Remote: ${esc(x.remote)}<br>In person: ${esc(x.room)}</span></li>`).join("")}</ol>
        <button class="lnk small-t" data-l3turn="${row.student_id}">other questions</button></details>` : ""}`;
}

function l3tQuestions(lot) {
  const q = lot.questions || [];
  if (!lot.answers_at) return `<span class="muted small-t">no answer</span>`;
  const right = q.filter((x) => x.ok).length;
  return `<details><summary class="small-t"><strong>${right} / ${q.length}</strong></summary><div class="small-t">${q.map((x) =>
    `<div>${x.ok ? "✓" : "✗"} ${x.id}. ${esc(x.given != null ? x.given : "—")} <span class="muted">(expected ${esc(String(x.answer))})</span></div>`).join("")}</div></details>`;
}

function l3tRows() {
  let list = (MP.data.students || []).slice();
  const q = MP.search.trim().toLowerCase();
  if (q) list = list.filter((r) => (r.last_name + " " + r.first_name + " " + r.matricule + " " + r.code).toLowerCase().includes(q));
  const f = L3T.filter;
  if (f === "drawn") list = list.filter((r) => l3tRow(r.student_id).oral_drawn);
  if (f === "novideo") list = list.filter((r) => !l3tRow(r.student_id).video_url || l3tRow(r.student_id).video_check !== "public");
  if (f === "notest") list = list.filter((r) => !(l3tRow(r.student_id).tests || []).some((x) => x.status === "done"));
  const name = (r) => (r.last_name + " " + r.first_name).toLowerCase();
  return list.sort((a, b) => name(a).localeCompare(name(b)));
}

function l3tRender() {
  const host = $("mpBox");
  if (!host || !L3T.data || L3T.classId !== classId || !MP.data || !MP.data.miniproject) return;
  const old = $("l3tCard"); if (old) old.remove();
  const d = L3T.data, w = l3tW(), oral = Object.assign({ rate: 25 }, d.oral || {});
  const all = MP.data.students || [];
  const lots = all.map((r) => l3tRow(r.student_id));
  const n = { all: all.length, tested: lots.filter((l) => (l.tests || []).some((x) => x.status === "done")).length,
    r14: lots.filter((l) => (l3tBest(l)[14] || {}).ok).length, answers: lots.filter((l) => l.answers_at).length,
    video: lots.filter((l) => l.video_url).length, pub: lots.filter((l) => l.video_check === "public").length, drawn: lots.filter((l) => l.oral_drawn).length };
  const card = document.createElement("div");
  card.className = "card"; card.id = "l3tCard";
  card.innerHTML = `<div class="card-head wrap"><h2 style="margin:0">📝 Graded test, video and oral (lot 3)</h2><span class="grow"></span>
      <span class="muted small-t">${d.test_start ? `Test ${esc(l3tWhen(d.test_start))} → ${esc(l3tWhen(d.test_end))}${d.test_open ? " · <strong>open now</strong>" : ""}` : "no test window yet: the students do not see the test"}</span></div>
    <details id="l3tSet" ${d.test_start ? "" : "open"}><summary class="small-t">Settings of lot 3</summary>
      <div class="form-grid mp-form">
        <label>Test opens <input id="l3tStart" type="datetime-local" value="${l3tLocal(d.test_start)}"></label>
        <label>Test closes <input id="l3tEnd" type="datetime-local" value="${l3tLocal(d.test_end)}"></label>
        <label>Automatic checks (on 20) <input id="l3tWa" inputmode="decimal" value="${esc(String(w.auto))}"></label>
        <label>Questions (on 20) <input id="l3tWq" inputmode="decimal" value="${esc(String(w.questions))}"></label>
        <label>Video (on 20) <input id="l3tWv" inputmode="decimal" value="${esc(String(w.video))}"></label>
        <label>Drawn for the oral (%) <input id="l3tRate" inputmode="decimal" value="${esc(String(oral.rate))}"></label>
      </div>
      <label class="tick small-t"><input type="checkbox" id="l3tRv" style="width:auto" ${w.reboot_variant !== false ? "checked" : ""}> Check 14 (restart) also for the variant (restart of the containers)</label>
      <p class="muted small-t">The three weights add up to 20 (video at 0 = the video is only a control). The oral is apart: a free mark, without ceiling, sent to the Results as its own column.
        Empty dates = no test. The students have 2 attempts of checks 1-13 and 2 of check 14; each check counts its best result.</p>
      <div class="row"><button id="l3tSave" class="btn gr sm">Save</button></div></details>
    <div class="mp-kpis"><div><span>Tested</span><strong>${n.tested}</strong></div><div><span>Check 14 passed</span><strong>${n.r14}</strong></div>
      <div><span>Answers given</span><strong>${n.answers}</strong></div><div><span>Videos (public)</span><strong>${n.video} (${n.pub})</strong></div>
      <div><span>Drawn for the oral</span><strong>${n.drawn}</strong></div></div>
    <div class="card-head wrap" style="gap:8px;margin-top:8px">
      <span class="pills">${[["", "All", n.all], ["drawn", "Drawn for the oral", n.drawn], ["novideo", "Video missing or private", n.all - n.pub], ["notest", "Not tested", n.all - n.tested]]
        .map(([k, l, c]) => `<button class="pill ${L3T.filter === k ? "on" : ""}" data-l3f="${k}">${l} (${c})</button>`).join("")}</span><span class="grow"></span>
      <button id="l3tDraw" class="btn sec sm" title="Draw ${esc(String(oral.rate))} % of the class among the students not drawn yet">🎲 Draw for the oral</button>
      <button id="l3tResults" class="btn sec sm" title="The mark on 20 as one column of the Results, the oral marks as another one">→ Results</button>
      <button id="l3tExcel" class="btn sec sm">⬇ Excel</button></div>
    <div class="mp-scroll"><table class="mp-table"><thead><tr><th>Student</th><th>Graded test (best of the attempts)</th><th>Questions</th><th>Video</th><th>Oral</th><th>Mark / 20</th></tr></thead>
      <tbody>${l3tRows().map((r) => { const lot = l3tRow(r.student_id), k = l3tMark(r, lot);
        return `<tr><td><button class="lnk" data-mpopen="${r.student_id}"><strong>${esc(r.last_name)}</strong> ${esc(r.first_name)}</button><div class="muted small-t">${esc(r.matricule)}${r.variant ? " · variant" : ""}</div></td>
          <td>${l3tDots(r, lot)}</td><td>${l3tQuestions(lot)}</td><td>${l3tVideo(r, lot)}</td><td>${l3tOral(r, lot)}</td>
          <td class="small-t">${k.any ? `<strong>${k.on20}</strong><div class="muted" title="automatic ${k.got}/${k.tot} pts · questions ${k.right} right · video${k.provisional ? " (link public, not watched yet)" : ""}">${k.auto} + ${k.ques} + ${k.video}${k.provisional ? "*" : ""}</div>` : `<span class="muted">absent</span>`}</td></tr>`; }).join("")
        || `<tr><td colspan="6" class="muted">Nobody here.</td></tr>`}</tbody></table></div>
    <p class="muted small-t">Mark = automatic + questions + video. * = the video link is public but you have not ticked its criteria yet: it counts in full until you do.
      Dots 1-14: best result over the attempts (grey dashed = does not apply). The search box of the card above also filters this list.</p>`;
  host.appendChild(card);
  l3tWire(card);
}

function l3tWire(card) {
  $("l3tSave").onclick = l3tSave;
  $("l3tDraw").onclick = l3tDraw;
  $("l3tResults").onclick = l3tToResults;
  $("l3tExcel").onclick = l3tExcel;
  card.querySelectorAll("[data-l3f]").forEach((b) => b.onclick = () => { L3T.filter = b.dataset.l3f; l3tRender(); });
  card.querySelectorAll("[data-mpopen]").forEach((b) => b.onclick = () => window.openDrawer && window.openDrawer(b.dataset.mpopen));
  card.querySelectorAll("[data-l3open]").forEach((x) => x.ontoggle = () => { L3T.open[x.dataset.l3open] = x.open; });
  card.querySelectorAll("[data-l3turn]").forEach((b) => b.onclick = () => { const k = "t" + b.dataset.l3turn; L3T.open[k] = (L3T.open[k] || 0) + 1; L3T.open["q" + b.dataset.l3turn] = true; l3tRender(); });
  card.querySelectorAll("[data-l3vcheck]").forEach((b) => b.onclick = () => l3tVideoCheck(b.dataset.l3vcheck));
  card.querySelectorAll("[data-l3crit]").forEach((b) => b.onchange = () => {
    const id = b.dataset.l3crit, marks = {};
    card.querySelectorAll(`[data-l3crit="${id}"]`).forEach((x) => { marks[x.dataset.k] = x.checked; });
    l3tCall("t_mp_video_mark", { p_class: classId, p_student: id, p_marks: marks }, () => { l3tRow(id).video_marks = marks; });
  });
  card.querySelectorAll("[data-l3vclear]").forEach((b) => b.onclick = () => l3tCall("t_mp_video_mark", { p_class: classId, p_student: b.dataset.l3vclear, p_marks: null }, () => { l3tRow(b.dataset.l3vclear).video_marks = null; }));
  card.querySelectorAll("[data-l3drawn]").forEach((b) => b.onchange = () => l3tOralSave(b.dataset.l3drawn, { drawn: b.checked }));
  card.querySelectorAll("[data-l3mark]").forEach((b) => b.onchange = () => l3tOralSave(b.dataset.l3mark, { mark: b.value }));
  card.querySelectorAll("[data-l3note]").forEach((b) => b.onchange = () => l3tOralSave(b.dataset.l3note, { note: b.value }));
}

async function l3tCall(fn, args, after) {
  try { await rpc(fn, args); if (after) after(); l3tRender(); }
  catch (e) { toast(e.message, "error"); l3tRender(); }
}

async function l3tOralSave(id, change) {
  const lot = l3tRow(id);
  let mark = lot.oral_mark;
  if ("mark" in change) {
    const t = String(change.mark).trim().replace(",", ".");
    if (t !== "" && !/^\d+(\.\d+)?$/.test(t)) { toast("Type a mark (a number), or nothing.", "error"); l3tRender(); return; }
    mark = t === "" ? null : Number(t);
  }
  const drawn = "drawn" in change ? change.drawn : lot.oral_drawn;
  if (!drawn && lot.oral_mark != null && !confirm("This student has an oral mark: take him off the oral and remove his mark?")) { l3tRender(); return; }
  const note = "note" in change ? change.note : lot.oral_note;
  await l3tCall("t_mp_oral_set", { p_class: classId, p_student: id, p_drawn: drawn, p_mark: drawn ? mark : null, p_note: note || "" },
    () => Object.assign(lot, { oral_drawn: drawn, oral_mark: drawn ? mark : null, oral_note: note || "" }));
}

async function l3tSave() {
  const v = (id) => $(id).value.trim().replace(",", ".");
  const s = $("l3tStart").value, e = $("l3tEnd").value;
  try {
    await rpc("t_mp_lot3_save", { p_class: classId, p_test_start: s ? new Date(s).toISOString() : null, p_test_end: e ? new Date(e).toISOString() : null,
      p_weights: { auto: v("l3tWa"), questions: v("l3tWq"), video: v("l3tWv"), reboot_variant: $("l3tRv").checked }, p_oral: { rate: v("l3tRate") } });
    toast("Saved.", "ok");
    await mpLoad();
  } catch (x) { toast(x.message, "error"); }
}

async function l3tDraw() {
  const rate = Number(String(Object.assign({ rate: 25 }, L3T.data.oral || {}).rate));
  const drawn = (L3T.data.students || []).filter((x) => x.oral_drawn).length;
  let again = false;
  if (drawn) {
    const a = prompt(`${drawn} student(s) are already drawn. Type « add » to complete up to ${rate} %, or « again » to draw everybody again (those with an oral mark keep their place):`, "add");
    if (a === null) return;
    if (!["add", "again"].includes(a.trim().toLowerCase())) { toast("Type add or again.", "error"); return; }
    again = a.trim().toLowerCase() === "again";
  } else if (!confirm(`Draw ${rate} % of the class for the oral?`)) return;
  try {
    const r = await rpc("t_mp_oral_draw", { p_class: classId, p_rate: rate, p_again: again });
    toast(`${r.drawn} of ${r.total} student(s) drawn for the oral${r.added ? ` (${r.added} new)` : ""}.`, "ok");
    L3T.filter = "drawn";
    await mpLoad();
  } catch (e) { toast(e.message, "error"); }
}

async function l3tVideoCheck(id) {
  try { await mpInvoke({ class_id: classId, student_id: id, kind: "video" }); toast("Checking the link…", "ok"); setTimeout(mpLoad, 4000); }
  catch (e) { toast(e.message, "error"); }
}

// the mark on 20 and the oral go to the Results (a mark corrected by hand in the Results is kept, as for « → Results » of v33.5)
async function l3tToResults() {
  const rows = MP.data.students || [];
  const marks = rows.map((r) => ({ r, k: l3tMark(r, l3tRow(r.student_id)) }));
  const done = marks.filter((x) => x.k.any).length;
  if (!done) { toast("No student has taken the test, answered or given a video yet.", "error"); return; }
  const prov = marks.filter((x) => x.k.provisional).length;
  const title = prompt("Name of the column of the mark on 20 in the Results:", "Mini-project final");
  if (title === null || !title.trim()) return;
  const part = prompt("It counts as (tp, project, exam, quiz, td, or free = its own % of the final mark):", "project");
  if (part === null) return;
  const comp = String(part).trim().toLowerCase();
  if (!["tp", "project", "exam", "quiz", "td", "free"].includes(comp)) { toast("Choose: tp, project, exam, quiz, td or free.", "error"); return; }
  if (!confirm(`${done} mark(s); ${rows.length - done} student(s) with nothing get « absent».${prov ? ` ${prov} video(s) not watched yet count in full.` : ""} The oral marks go to their own column « ${title.trim()} · oral ». Continue?`)) return;
  try {
    const g = await rpc("t_grading", { p_class: classId });
    const save = async (name, scale, comp2, list) => {
      const old = (g.items || []).find((i) => i.title === name);
      const id = await rpc("t_grade_item_save", { p_class: classId, p_id: old ? old.id : null, p_title: name, p_component: comp2, p_scale: scale, p_date: null });
      const AUTO = "mini-project lot 3", hand = {};
      // marks written by « → Results » (here, or of the checks only in v33.5) are replaced; marks typed by hand are kept
      if (old) (g.marks || []).forEach((x) => { if (x.item_id === old.id && x.reason !== AUTO && x.reason !== "mini-project, full check") hand[x.student_id] = true; });
      await rpc("t_grade_marks_save", { p_item: id, p_rows: list.filter((x) => !hand[x.student_id]), p_reason: AUTO });
      return Object.keys(hand).length;
    };
    const kept = await save(title.trim(), 20, comp, marks.map(({ r, k }) => k.any ? { student_id: r.student_id, status: "mark", mark: Math.min(20, k.on20) } : { student_id: r.student_id, status: "abs" }));
    const orals = (L3T.data.students || []).filter((x) => x.oral_mark != null);
    if (orals.length) {
      const top = Math.max(20, Math.ceil(Math.max(...orals.map((x) => Number(x.oral_mark)))));
      await save(title.trim() + " · oral", top, comp === "free" ? "free" : comp, orals.map((x) => ({ student_id: x.student_id, status: "mark", mark: Number(x.oral_mark) })));
    }
    toast(`Sent to the Results: « ${title.trim()} »${orals.length ? ` and « ${title.trim()} · oral » (${orals.length})` : ""}${kept ? `; ${kept} mark(s) corrected by hand kept` : ""}.`, "ok");
  } catch (e) { toast(e.message, "error"); }
}

function l3tExcel() {
  const head = ["Student number", "Last name", "First name", "Variant", ...L3_ALL.map((i) => `${i}. ${MP_LABELS[i] || ""}`), "Test attempts", "Check 14 attempts",
    ...[1, 2, 3, 4, 5, 6, 7].map((i) => `Q${i} answer`), ...[1, 2, 3, 4, 5, 6, 7].map((i) => `Q${i} expected`), "Questions right",
    "Video link", "Video check", ...L3_CRIT.map(([, l]) => "Video: " + l), "Drawn for the oral", "Oral mark", "Oral note",
    "Automatic", "Questions", "Video", "Mark on 20"];
  const rows = l3tRows().map((r) => {
    const lot = l3tRow(r.student_id), k = l3tMark(r, lot), best = l3tBest(lot), q = lot.questions || [], vm = lot.video_marks;
    return [r.matricule, r.last_name, r.first_name, r.variant ? "yes" : "",
      ...L3_ALL.map((i) => !l3tApplies(r, i) ? "n/a" : best[i] ? (best[i].ok ? "ok" : "failed") : ""), (lot.tests || []).length, (lot.reboots || []).length,
      ...[1, 2, 3, 4, 5, 6, 7].map((i) => { const x = q.find((y) => y.id === i); return x && x.given != null ? x.given : ""; }),
      ...[1, 2, 3, 4, 5, 6, 7].map((i) => { const x = q.find((y) => y.id === i); return x ? Number(x.answer) : ""; }), lot.answers_at ? k.right : "",
      lot.video_url || "", lot.video_check || "", ...L3_CRIT.map(([c]) => vm ? (vm[c] ? "yes" : "no") : ""),
      lot.oral_drawn ? "yes" : "", lot.oral_mark != null ? Number(lot.oral_mark) : "", lot.oral_note || "",
      k.any ? k.auto : "", k.any ? k.ques : "", k.any ? k.video : "", k.any ? k.on20 : "absent"];
  });
  const wb = XLSX.utils.book_new();
  const ws = XLSX.utils.aoa_to_sheet([head, ...rows]);
  XLSX.utils.book_append_sheet(wb, ws, "Lot 3");
  const cls = (classNames[classId] || "class").replace(/[^\w-]+/g, "_");
  XLSX.writeFile(wb, `MiniProject_lot3_${cls}_${new Date().toISOString().slice(0, 10)}.xlsx`);
}

(window.CP_FILES = window.CP_FILES || {})["remote_t.js"] = "33.4.9"; // file version, checked by common.js
// v33.4.7 (teacher console): remote quizzes. A prepared quiz answered at home, outside any session, until a deadline.
// - « Remote quiz » tab of the class: choose a prepared quiz, the deadline, the whole class or a group; notify the phones;
// - the list: open / closed, how many started and submitted; extend, close now, delete;
// - the results: counts per option (survey) or the right option (graded), one row per student, Excel export.
// Kept apart from the sessions: no attendance, no absence, not in the marks columns.

const RQ = { data: null, open: null, res: null };

if (typeof SPACE_TABS !== "undefined" && !SPACE_TABS.class.includes("remote")) SPACE_TABS.class.push("remote");
if (typeof TAB_LABEL !== "undefined") TAB_LABEL.remote = "Remote quiz";
document.addEventListener("cp-tab", (e) => { if (e.detail === "remote") rqLoad(); });
if (typeof selectClass === "function") {
  const rqSelectBefore = selectClass;
  // eslint-disable-next-line no-global-assign
  selectClass = async function (id) { await rqSelectBefore(id); RQ.open = null; if (activeTab === "remote") rqLoad(); };
}

const rqWhen = (t) => t ? new Date(t).toLocaleString([], { weekday: "short", day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" }) : "";
const rqLocal = (t) => { const d = new Date(t); return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16); };
const rqGroup = (g) => g ? g.replace(":", " ") : "Whole class";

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
        <label>Deadline <input type="datetime-local" id="rqUntil" value="${rqLocal(def)}"></label>
        <label>Who <select id="rqGroup"><option value="">Whole class</option>${(d.groups || []).map((g) => `<option value="${esc(g)}">${esc(rqGroup(g))}</option>`).join("")}</select></label>
      </div>
      <div class="rq-ticks"><label class="tick"><input type="checkbox" id="rqNotify" checked> Notify the phones (students who turned the notifications on)</label>
      <label class="tick"><input type="checkbox" id="rqShowMark"> Graded quiz: show the mark to the student once the quiz is closed</label></div>
      <div class="row-actions"><button id="rqCreate" class="btn">Send the quiz</button></div>`
      : `<p class="muted">No prepared quiz yet: prepare one first (Quizzes › Prepared quizzes), then come back.</p>`}
    </div>
    <div class="card">
      <h3 style="margin-top:0">Remote quizzes of this class</h3>
      ${(d.quizzes || []).length ? `<div class="mp-scroll"><table class="mp-table rq-table"><thead><tr><th>Quiz</th><th>Who</th><th>Deadline</th><th>Status</th><th>Started</th><th>Submitted</th><th></th></tr></thead><tbody>
        ${d.quizzes.map((q) => `<tr>
          <td><button class="lnk" data-rqres="${q.id}"><strong>${esc(q.title)}</strong></button><div class="muted small-t">${q.count} questions · ${q.graded ? "graded /" + Number(q.total_points) + (q.show_mark ? ", mark shown after" : ", mark hidden") : "survey"}</div></td>
          <td class="small-t">${esc(rqGroup(q.group))}</td>
          <td class="small-t">${esc(rqWhen(q.closed_at || q.closes_at))}</td>
          <td>${q.open ? `<span class="chip green">open</span>` : `<span class="chip">closed</span>`}</td>
          <td>${q.started} / ${q.eligible}</td>
          <td>${q.submitted} / ${q.eligible}</td>
          <td style="white-space:nowrap"><button class="btn sec sm" data-rqres="${q.id}">Results</button>
            <button class="btn sec sm" data-rqext="${q.id}">${q.open ? "Change deadline" : "Reopen"}</button>
            ${q.open ? `<button class="btn sec sm" data-rqclose="${q.id}">Close now</button>` : ""}
            <button class="btn sec sm" data-rqdel="${q.id}" title="Delete the quiz and its answers">✕</button></td></tr>`).join("")}
        </tbody></table></div>` : `<p class="muted">None yet.</p>`}
    </div>`;
  if ($("rqCreate")) $("rqCreate").onclick = rqCreate;
  box.querySelectorAll("[data-rqres]").forEach((b) => b.onclick = () => rqOpenResults(b.dataset.rqres));
  box.querySelectorAll("[data-rqext]").forEach((b) => b.onclick = () => rqExtend(b.dataset.rqext));
  box.querySelectorAll("[data-rqclose]").forEach((b) => b.onclick = () => rqClose(b.dataset.rqclose));
  box.querySelectorAll("[data-rqdel]").forEach((b) => b.onclick = () => rqDelete(b.dataset.rqdel));
}

async function rqCreate() {
  const tpl = $("rqTpl").value, until = $("rqUntil").value;
  if (!tpl) { toast("Choose a prepared quiz.", "error"); return; }
  if (!until) { toast("Choose the deadline.", "error"); return; }
  const btn = $("rqCreate"); btn.disabled = true;
  try {
    await rpc("t_rq_create", { p_class: classId, p_template: tpl, p_closes_at: new Date(until).toISOString(),
      p_group: $("rqGroup").value, p_show_mark: $("rqShowMark").checked, p_notify: $("rqNotify").checked });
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

function rqRenderResults() {
  const box = $("rqBox");
  const r = RQ.res, q = r.quiz, qs = r.questions || [], sts = r.students || [];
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
      body = `<p class="small-t muted">Number${qq.unit ? " (" + esc(qq.unit) + ")" : ""}: ${vals.length} answers${qq.survey ? "" : `, ${ok} right`}.</p>`;
    }
    return `<div class="rq-q"><div><strong>${i + 1}.</strong> ${esc(qq.text)} <span class="muted small-t">${qq.answers} answers${qq.survey ? " · survey" : ""}</span></div>${body}</div>`;
  }).join("");
  const graded = q.graded && Number(r.max) > 0;
  box.innerHTML = `
    <div class="card">
      <div class="row-actions" style="justify-content:space-between;align-items:center">
        <button class="btn sec sm" id="rqBack">← Remote quizzes</button>
        <span><button class="btn sec sm" id="rqReload">↻ Refresh</button> <button class="btn sec sm" id="rqExport">⬇ Excel</button></span></div>
      <h3>${esc(q.title)}</h3>
      <p class="small-t">${esc(rqGroup(q.group))} · ${q.open ? `<span class="chip green">open</span> until ${esc(rqWhen(q.closes_at))}` : `<span class="chip">closed</span> ${esc(rqWhen(q.closed_at || q.closes_at))}`}
        · ${q.graded ? `graded /${Number(q.total_points)}` : "survey"}</p>
      <div class="mp-kpis"><div><strong>${q.eligible}</strong><span>students</span></div><div><strong>${q.started}</strong><span>started</span></div><div><strong>${q.submitted}</strong><span>submitted</span></div>
        ${graded ? `<div><strong>${rqAvg(sts)}</strong><span>average /${Number(q.total_points)}</span></div>` : ""}</div>
      <div class="row-actions">
        <button class="btn sec sm" id="rqExt">${q.open ? "Change deadline" : "Reopen"}</button>
        ${q.open ? `<button class="btn sec sm" id="rqCl">Close now</button>` : ""}
        ${q.graded ? `<label class="tick" style="margin:0"><input type="checkbox" id="rqSm" ${q.show_mark ? "checked" : ""}> Show the mark to the students once closed</label>` : ""}
      </div>
    </div>
    <div class="card"><h3 style="margin-top:0">Questions</h3>${qHtml}</div>
    <div class="card"><h3 style="margin-top:0">Students</h3>
      <div class="mp-scroll"><table class="mp-table"><thead><tr><th>Student</th><th>Group</th><th>Answered</th><th>Submitted</th>${graded ? `<th>Mark /${Number(q.total_points)}</th>` : ""}<th></th></tr></thead><tbody>
      ${sts.map((s) => `<tr><td><strong>${esc(s.last_name)}</strong> ${esc(s.first_name)}<div class="muted small-t">${esc(s.matricule)}</div></td>
        <td class="small-t">${esc([s.td, s.tp].filter(Boolean).join(" · "))}</td>
        <td>${s.answered} / ${qs.length}</td>
        <td class="small-t">${s.submitted_at ? esc(rqWhen(s.submitted_at)) : s.answered ? `<span class="muted">not submitted</span>` : "—"}</td>
        ${graded ? `<td>${s.mark == null ? "—" : Number(s.mark).toFixed(2)}</td>` : ""}
        <td>${s.submitted_at && q.open ? `<button class="btn sec sm" data-rqreopen="${s.id}" title="He may change his answers again">Let him change</button>` : ""}</td></tr>`).join("")
        || `<tr><td colspan="6" class="muted">Nobody here.</td></tr>`}</tbody></table></div>
      <p class="muted small-t">« Answered » counts the answers saved, submitted or not. When the quiz closes, the answers saved count even if not submitted.</p>
    </div>`;
  $("rqBack").onclick = () => { RQ.open = null; rqLoad(); };
  $("rqReload").onclick = () => rqOpenResults(q.id);
  $("rqExport").onclick = rqExport;
  $("rqExt").onclick = () => rqExtend(q.id);
  if ($("rqCl")) $("rqCl").onclick = () => rqClose(q.id);
  if ($("rqSm")) $("rqSm").onchange = async (e) => {
    try { await rpc("t_rq_update", { p_id: q.id, p_closes_at: null, p_close: false, p_show_mark: e.target.checked }); toast("Saved.", "ok"); }
    catch (err) { toast(err.message, "error"); e.target.checked = !e.target.checked; }
  };
  box.querySelectorAll("[data-rqreopen]").forEach((b) => b.onclick = async () => {
    try { await rpc("t_rq_reopen_student", { p_id: q.id, p_student: b.dataset.rqreopen }); toast("He can change his answers again.", "ok"); rqOpenResults(q.id); }
    catch (e) { toast(e.message, "error"); }
  });
}

function rqAvg(sts) {
  const m = sts.filter((s) => s.mark != null).map((s) => Number(s.mark));
  return m.length ? (m.reduce((a, b) => a + b, 0) / m.length).toFixed(2) : "—";
}

function rqExport() {
  const r = RQ.res, q = r.quiz, qs = r.questions || [], sts = r.students || [];
  const graded = q.graded && Number(r.max) > 0;
  const wb = XLSX.utils.book_new();
  const head = ["Student number", "Last name", "First name", "TD", "TP", "Answered", "Submitted", ...(graded ? ["Score", "Mark /" + Number(q.total_points)] : []),
    ...qs.map((qq, i) => `Q${i + 1}${qq.ref ? " " + qq.ref : ""}`)];
  const rows = sts.map((s) => [s.matricule, s.last_name, s.first_name, s.td || "", s.tp || "", s.answered, s.submitted_at ? rqWhen(s.submitted_at) : "",
    ...(graded ? [s.score == null ? "" : Number(s.score), s.mark == null ? "" : Number(s.mark)] : []),
    ...qs.map((qq) => rqAnswerText(qq, s.choices[qq.id]))]);
  const ws = XLSX.utils.aoa_to_sheet([head, ...rows]);
  ws["!cols"] = head.map((h) => ({ wch: Math.max(8, Math.min(24, h.length + 2)) }));
  XLSX.utils.book_append_sheet(wb, ws, "Students");
  const sum = [["Question", "Text", "Option", "Answers", "Correct"]];
  qs.forEach((qq, i) => {
    if (qq.qtype === "choice") (qq.options || []).forEach((o, k) => sum.push([`Q${i + 1}`, k === 0 ? qq.text : "", `${LETTERS[k]}. ${o}`, (qq.counts || [])[k] || 0,
      qq.survey ? "" : (qq.correct || []).includes(k) ? "yes" : ""]));
    else sum.push([`Q${i + 1}`, qq.text, "number", qq.answers, ""]);
  });
  const ws2 = XLSX.utils.aoa_to_sheet(sum);
  ws2["!cols"] = [{ wch: 8 }, { wch: 60 }, { wch: 60 }, { wch: 9 }, { wch: 8 }];
  XLSX.utils.book_append_sheet(wb, ws2, "Summary");
  const cls = (classNames[classId] || "class").replace(/[^\w-]+/g, "_");
  const ttl = q.title.replace(/[^\w-]+/g, "_").slice(0, 40);
  XLSX.writeFile(wb, `RemoteQuiz_${cls}_${ttl}_${new Date().toISOString().slice(0, 10)}.xlsx`);
}

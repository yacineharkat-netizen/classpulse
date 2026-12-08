(window.CP_FILES = window.CP_FILES || {})["v3347.js"] = "33.5"; // file version, checked by common.js
// v33.4.7 / v33.4.9 (teacher console): the mini-project of a class (Edge & Cloud, lots 1 and 2).
// - « Mini-project » tab of the class: create it (title, subject, end of the 3 phases); every student gets his settings
//   (code XXXX-XXXX, threshold T, password of the « classpulse » MQTT account);
// - one row per student: settings, « without Azure » variant (date, reason), addresses typed by the student, last check,
//   checks 1-13 as dots (v33.4.9; grey dashed = does not apply to the variant); sort, filters (not passing, late, no address, variant);
// - « Run phase 1 check »: checks 1-5 for the whole class (queue, 3 at a time), then the list of those who do not pass;
//   v33.4.9: « Run full check »: checks 1-13 (kind phase2); the « Check » button of a row runs the full check;
//   Excel export. The checks are done by the Edge Function « miniproject-check » (common.js: mpInvoke).
// - the student panel (drawer) shows his mini-project line and the variant box.

const MP = { data: null, classId: null, filter: "", sort: "name", search: "", showPw: false, queue: null };
const MP_CHECKS = [1, 2, 3, 4, 5];                         // phase 1
const MP_ALL = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13];   // lot 2 (14, the reboot, comes with lot 3)
const MP_LABELS = { 1: "Broker reachable", 2: "Anonymous refused", 3: "classpulse account", 4: "Sensor alive", 5: "API format",
  6: "Challenge value", 7: "Statistics", 8: "Alert", 9: "TLS 8883", 10: "Rights (ACL)", 11: "Port 1883 closed", 12: "API in HTTPS", 13: "SSH closed" };
const MP_VM_ONLY = [9, 11, 12, 13];   // do not apply to the tunnel variant

if (typeof SPACE_TABS !== "undefined" && !SPACE_TABS.class.includes("miniproject")) SPACE_TABS.class.push("miniproject");
if (typeof TAB_LABEL !== "undefined") TAB_LABEL.miniproject = "Mini-project";
document.addEventListener("cp-tab", (e) => { if (e.detail === "miniproject") mpLoad(); });
// the tab follows the class chosen in the banner
if (typeof selectClass === "function") {
  const mpSelectBefore = selectClass;
  // eslint-disable-next-line no-global-assign
  selectClass = async function (id) { await mpSelectBefore(id); if (activeTab === "miniproject") mpLoad(); };
}

const mpDay = (t) => t ? new Date(t).toLocaleDateString([], { weekday: "short", day: "2-digit", month: "short", year: "numeric" }) : "";
const mpWhen = (t) => t ? new Date(t).toLocaleString([], { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" }) : "";
const mpDateIn = (t) => t ? new Date(new Date(t).getTime() - new Date(t).getTimezoneOffset() * 60000).toISOString().slice(0, 10) : "";
const mpDateOut = (v) => v ? new Date(v + "T23:59:00").toISOString() : null;   // the end of that day
function mpResult(run, id) { return run && run.results ? run.results.find((r) => r.id === id) : null; }
// passing = the 5 checks of phase 1 green on the last finished run
function mpPassing(row) { const r = row.last; return !!(r && r.status === "done" && MP_CHECKS.every((i) => (mpResult(r, i) || {}).ok)); }
// every check that applies to the student is green on his last finished run of checks 1-13
function mpFull(row) { const r = row.last; return !!(r && r.status === "done" && r.kind !== "phase1" && MP_ALL.every((i) => { const x = mpResult(r, i); return x && (x.ok || x.na); })); }
function mpScore(row) { const r = row.last; return r && r.results ? MP_CHECKS.filter((i) => (mpResult(r, i) || {}).ok).length : -1; }
function mpLate(row) { const m = MP.data && MP.data.miniproject; return !!(m && m.phase1_end && new Date(m.phase1_end) < new Date() && !mpPassing(row)); }
function mpDots(run) {
  if (!run) return `<span class="muted small-t">never checked</span>`;
  if (run.status === "running") return `<span class="mp-run">checking…</span>`;
  if (run.status === "error") return `<span class="chip red" title="${esc(run.error || "")}">error</span>`;
  const ids = run.kind === "phase1" ? MP_CHECKS : MP_ALL;
  return `<span class="mp-dots wide">${ids.map((i) => { const r = mpResult(run, i);
    return `<span class="mp-dot sm ${r && r.na ? "skip" : r ? (r.ok ? "ok" : "ko") : "na"}" title="${i}. ${esc(MP_LABELS[i])}: ${esc(r ? r.detail : "not reached")}">${i}</span>`; }).join("")}</span>`;
}
// the automatic mark of a run, on 20: points of the checks passed over the points of the checks that apply to the student
// (the tunnel variant has no TLS, port, HTTPS and SSH checks: the same ceiling of 20 for everybody). Checks 1-13 for now.
function mpMark(row, run) {
  const m = MP.data && MP.data.miniproject; if (!m || !run || run.status !== "done") return null;
  const pts = m.points || {};
  let got = 0, tot = 0;
  MP_ALL.forEach((i) => {
    if (row.variant && MP_VM_ONLY.includes(i)) return;
    const w = Number(pts[i] != null ? pts[i] : 1); tot += w;
    const r = mpResult(run, i); if (r && r.ok && !r.na) got += w;
  });
  return tot ? { got, tot, on20: Math.round(2000 * got / tot) / 100 } : null;
}
function mpAddr(row) {
  if (row.variant) return row.tunnel_broker ? `<span class="small-t">wss://${esc(row.tunnel_broker)}<br>${esc(row.tunnel_api)}</span>` : `<span class="muted small-t">no tunnel address</span>`;
  return row.broker_host ? `<span class="small-t">${esc(row.broker_host)}:${row.broker_port}<br>${esc(row.api_url)}</span>` : `<span class="muted small-t">—</span>`;
}

async function mpLoad() {
  const box = $("mpBox");
  if (!classId) { box.innerHTML = `<div class="card"><p class="muted">Choose a class first.</p></div>`; return; }
  if (isAssistant()) { box.innerHTML = `<div class="card"><p class="muted">Only the teacher of the class manages the mini-project.</p></div>`; return; }
  try { MP.data = await rpc("t_mp_get", { p_class: classId }); MP.classId = classId; }
  catch (e) { box.innerHTML = `<div class="card"><p class="muted">${esc(e.message)}</p></div>`; return; }
  mpRender();
}

function mpSettingsForm(m) {
  const docs = (MP.data.docs || []);
  return `<div class="form-grid mp-form">
      <label>Title <input id="mpTitle" maxlength="200" value="${esc(m ? m.title : "Mini-project · IoT chain on Azure")}"></label>
      <label>Subject (a document of this class) <select id="mpDoc"><option value="">— none —</option>${docs.map((d) =>
        `<option value="${d.id}" ${m && m.subject_doc_id === d.id ? "selected" : ""}>${esc(d.title)}${d.visible ? "" : " (hidden from the students)"}</option>`).join("")}</select></label>
      <label>or a link <input id="mpUrl" type="url" placeholder="https://…" value="${esc(m ? m.subject_url : "")}"></label>
      <label>End of phase 1 <input id="mpP1" type="date" value="${mpDateIn(m && m.phase1_end)}"></label>
      <label>End of phase 2 <input id="mpP2" type="date" value="${mpDateIn(m && m.phase2_end)}"></label>
      <label>End of phase 3 <input id="mpP3" type="date" value="${mpDateIn(m && m.phase3_end)}"></label>
    </div>
    <p class="muted small-t">The dates are optional and can change: the students see them on their mini-project page. A document of the class is shown to them only if it is visible.</p>`;
}
async function mpSave(isNew) {
  const btn = $("mpSaveBtn"); btn.disabled = true;
  try {
    const r = await rpc("t_mp_save", { p_class: classId, p_title: $("mpTitle").value, p_subject_doc: $("mpDoc").value || null, p_subject_url: $("mpUrl").value.trim(),
      p_phase1: mpDateOut($("mpP1").value), p_phase2: mpDateOut($("mpP2").value), p_phase3: mpDateOut($("mpP3").value) });
    toast(isNew ? `Mini-project created: settings made for ${r.generated} student(s).` : "Saved." + (r.generated ? ` Settings made for ${r.generated} new student(s).` : ""), "ok");
    await mpLoad();
  } catch (e) { toast(e.message, "error"); btn.disabled = false; }
}

function mpRows() {
  let list = (MP.data.students || []).slice();
  const q = MP.search.trim().toLowerCase();
  if (q) list = list.filter((r) => (r.last_name + " " + r.first_name + " " + r.matricule + " " + r.code).toLowerCase().includes(q));
  if (MP.filter === "failing") list = list.filter((r) => !mpPassing(r));
  if (MP.filter === "late") list = list.filter(mpLate);
  if (MP.filter === "noaddr") list = list.filter((r) => !r.has_target);
  if (MP.filter === "variant") list = list.filter((r) => r.variant);
  const name = (r) => (r.last_name + " " + r.first_name).toLowerCase();
  const sorters = {
    name: (a, b) => name(a).localeCompare(name(b)),
    group: (a, b) => String(a.tp_group || "").localeCompare(String(b.tp_group || "")) || name(a).localeCompare(name(b)),
    result: (a, b) => mpScore(a) - mpScore(b) || name(a).localeCompare(name(b)),
    last: (a, b) => String((b.last || {}).started_at || "").localeCompare(String((a.last || {}).started_at || "")),
  };
  return list.sort(sorters[MP.sort] || sorters.name);
}

function mpRender() {
  const box = $("mpBox"), d = MP.data, m = d.miniproject;
  if (!m) {
    box.innerHTML = `<div class="card"><h2>Mini-project of this class</h2>
      <p class="muted">Each student gets his personal settings at once: a code <strong>XXXX-XXXX</strong>, a threshold <strong>T</strong> between 30.0 and 40.0,
      and the password of the <strong>classpulse</strong> MQTT account. They see them on their phone (« Mini-project » card of their home page).</p>
      ${mpSettingsForm(null)}<div class="row" style="margin-top:8px"><button id="mpSaveBtn" class="btn gr sm">Create the mini-project</button></div></div>`;
    $("mpSaveBtn").onclick = () => mpSave(true);
    return;
  }
  const all = d.students || [];
  const n = { all: all.length, failing: all.filter((r) => !mpPassing(r)).length, late: all.filter(mpLate).length,
    noaddr: all.filter((r) => !r.has_target).length, variant: all.filter((r) => r.variant).length, passing: all.filter(mpPassing).length,
    full: all.filter(mpFull).length };
  const phases = [["Phase 1", m.phase1_end], ["Phase 2", m.phase2_end], ["Phase 3", m.phase3_end]].filter((x) => x[1])
    .map((x) => `${x[0]} ends ${esc(mpDay(x[1]))}`).join(" · ");
  const rows = mpRows();
  const th = (key, label) => `<th><button class="lnk mp-sort ${MP.sort === key ? "on" : ""}" data-mpsort="${key}">${label}${MP.sort === key ? " ▾" : ""}</button></th>`;
  box.innerHTML = `
    <div class="card"><div class="card-head wrap"><h2 style="margin:0">🧪 ${esc(m.title)}</h2><span class="grow"></span>
        <span class="muted small-t">${phases || "no date yet"}</span></div>
      <details id="mpSetDetails"><summary class="small-t">Settings of the mini-project</summary>${mpSettingsForm(m)}
        <div class="row" style="margin-top:6px"><button id="mpSaveBtn" class="btn gr sm">Save</button></div></details>
      <div class="mp-kpis"><div><span>Students</span><strong>${n.all}</strong></div><div><span>Checks 1-5 green</span><strong>${n.passing}</strong></div><div><span>All checks green</span><strong>${n.full}</strong></div>
        <div><span>No address yet</span><strong>${n.noaddr}</strong></div><div><span>Variant granted</span><strong>${n.variant}</strong></div></div>
    </div>
    <div class="card">
      <div class="card-head wrap" style="gap:8px">
        <input id="mpSearch" placeholder="Search a name, a number, a code" value="${esc(MP.search)}" style="max-width:240px">
        <span class="pills">${[["", "All", n.all], ["failing", "Not passing", n.failing], ["late", "Late", n.late], ["noaddr", "No address", n.noaddr], ["variant", "Variant", n.variant]]
          .map(([k, l, c]) => `<button class="pill ${MP.filter === k ? "on" : ""}" data-mpf="${k}">${l} (${c})</button>`).join("")}</span>
        <span class="grow"></span>
        <label class="tick small-t" style="margin:0"><input type="checkbox" id="mpShowPw" style="width:auto" ${MP.showPw ? "checked" : ""}> passwords</label>
        <button id="mpRunAll" class="btn gr sm" title="Checks 1-5 for every student with addresses">▶ Run phase 1 check</button>
        <button id="mpRunFull" class="btn gr sm" title="Checks 1-13 for every student with addresses (about 2 to 3 minutes each, 3 at a time)">▶ Run full check</button>
        <button id="mpToResults" class="btn sec sm" title="Put the mini-project marks (on 20) in the Results of the class, as a column that counts like a TP, a project… or with its own %">→ Results</button>
        <button id="mpExport" class="btn sec sm">⬇ Excel</button></div>
      <div id="mpQueue" class="${MP.queue ? "" : "hidden"} mp-queue"></div>
      <div class="mp-scroll"><table class="mp-table"><thead><tr>${th("name", "Student")}${th("group", "Group")}<th>Code · T</th><th>classpulse password</th>
          <th title="« Without Azure » variant granted (teacher only)">Variant</th><th>Addresses</th>${th("last", "Last check")}${th("result", "Checks")}<th></th></tr></thead>
        <tbody>${rows.map((r) => `<tr data-mpst="${r.student_id}" class="${mpLate(r) ? "mp-late" : ""}">
          <td><button class="lnk" data-mpopen="${r.student_id}"><strong>${esc(r.last_name)}</strong> ${esc(r.first_name)}</button><div class="muted small-t">${esc(r.matricule)}</div></td>
          <td class="small-t">${esc([r.td_group, r.tp_group].filter(Boolean).join(" · "))}</td>
          <td><code>${esc(r.code)}</code><div class="small-t">T = ${Number(r.threshold).toFixed(1)}</div></td>
          <td><code class="mp-pw">${MP.showPw ? esc(r.cp_password) : "••••••••"}</code></td>
          <td><label class="tick" style="margin:0" title="${r.variant ? esc("Granted " + mpDay(r.variant_at) + (r.variant_reason ? ": " + r.variant_reason : "")) : "Not granted"}">
            <input type="checkbox" data-mpvar="${r.student_id}" ${r.variant ? "checked" : ""} style="width:auto"> ${r.variant ? `<span class="muted small-t">${esc(mpDay(r.variant_at))}</span>` : ""}</label></td>
          <td>${mpAddr(r)}</td>
          <td class="small-t">${r.last ? esc(mpWhen(r.last.started_at)) + `<div class="muted">${r.last.kind === "self" ? "self-check" : r.last.kind === "phase1" ? "phase 1 (you)" : r.last.kind === "phase2" ? "full check (you)" : esc(r.last.kind)} · ${r.self_runs} self</div>` : "—"}</td>
          <td>${mpDots(r.last)}${(() => { const k = mpMark(r, r.last); return k ? `<div class="small-t muted" title="Points of the checks passed over the points that apply (provisional, checks 1-13)">${k.got} / ${k.tot} · ${k.on20} / 20</div>` : ""; })()}
            ${(() => { const k = mpMark(r, r.last_full); return `<div class="small-t" title="Mark of your last full check: the one sent to the Results">${k ? `<strong>Official: ${k.on20} / 20</strong> <span class="muted">${mpWhen(r.last_full.started_at)}</span>` : `<span class="muted">no full check by you</span>`}</div>`; })()}</td>
          <td style="white-space:nowrap"><button class="btn sec sm" data-mprun="${r.student_id}" ${r.has_target ? "" : "disabled"} title="Run the full check (1-13) now, about 2 to 3 minutes">Check</button>
            <button class="btn sec sm" data-mpregen="${r.student_id}" title="New code, threshold and password">Regenerate</button></td></tr>`).join("")
          || `<tr><td colspan="9" class="muted">Nobody here.</td></tr>`}</tbody></table></div>
      <p class="muted small-t">Dots: green = passed, red = failed (hover for the diagnosis), grey = not reached, grey dashed = does not apply (tunnel variant: TLS, port 1883, HTTPS, SSH).
        « Late »: phase 1 is over and checks 1-5 are not all green. Under the dots: points passed / points that apply, and the provisional mark on 20 (checks 1-13; the same ceiling of 20 for the variant).
        The variant box is seen by you only; with the variant, ClassPulse checks the tunnel addresses (MQTT over wss on 443) and shows the student his guide.</p>
    </div>`;
  if (MP.queue) mpQueueRender();
  $("mpSaveBtn").onclick = () => mpSave(false);
  $("mpSearch").oninput = (e) => { MP.search = e.target.value; const pos = e.target.selectionStart; mpRender(); const s = $("mpSearch"); s.focus(); s.setSelectionRange(pos, pos); };
  box.querySelectorAll("[data-mpf]").forEach((b) => b.onclick = () => { MP.filter = b.dataset.mpf; mpRender(); });
  box.querySelectorAll("[data-mpsort]").forEach((b) => b.onclick = () => { MP.sort = b.dataset.mpsort; mpRender(); });
  $("mpShowPw").onchange = (e) => { MP.showPw = e.target.checked; mpRender(); };
  box.querySelectorAll("[data-mpopen]").forEach((b) => b.onclick = () => window.openDrawer && window.openDrawer(b.dataset.mpopen));
  box.querySelectorAll("[data-mpvar]").forEach((b) => b.onchange = () => mpSetVariant(b.dataset.mpvar, b.checked, b));
  box.querySelectorAll("[data-mpregen]").forEach((b) => b.onclick = () => mpRegenerate(b.dataset.mpregen));
  box.querySelectorAll("[data-mprun]").forEach((b) => b.onclick = () => mpRunQueue([b.dataset.mprun], false, "phase2"));
  $("mpRunAll").onclick = () => {
    const ids = (MP.data.students || []).filter((r) => r.has_target).map((r) => r.student_id);
    const none = (MP.data.students || []).length - ids.length;
    if (!ids.length) { toast("No student has typed his addresses yet.", "error"); return; }
    if (!confirm(`Run checks 1-5 for ${ids.length} student(s)${none ? ` (${none} without address are listed as failing)` : ""}? About ${Math.ceil(ids.length / 3) * 1.5} minutes; keep this page open.`)) return;
    mpRunQueue(ids, true, "phase1");
  };
  $("mpRunFull").onclick = () => {
    const ids = (MP.data.students || []).filter((r) => r.has_target).map((r) => r.student_id);
    const none = (MP.data.students || []).length - ids.length;
    if (!ids.length) { toast("No student has typed his addresses yet.", "error"); return; }
    if (!confirm(`Run the full check (1-13) for ${ids.length} student(s)${none ? ` (${none} without address are listed as failing)` : ""}? About ${Math.ceil(ids.length / 3 * 2.5)} minutes (3 at a time); keep this page open.`)) return;
    mpRunQueue(ids, true, "phase2");
  };
  $("mpExport").onclick = mpExport;
  $("mpToResults").onclick = mpToResults;
}

// v33.4.9: the mini-project marks become a column of the Results (typed column), counted like a TP, a project… or as a « free » column
// with its own % of the final mark (set on the Final mark page).
// v33.5: the mark is the one of the last FULL check run by the teacher (never a self-check of the student), for the whole class (never only
// the filtered list); a mark corrected by hand in the Results is kept.
async function mpToResults() {
  const rows = (MP.data.students || []).slice();
  const done = rows.filter((r) => r.last_full);
  if (!done.length) { toast("No full check yet: run the full check first (the self-checks of the students do not count).", "error"); return; }
  const title = prompt("Name of the column in the Results:", "Mini-project");
  if (title === null || !title.trim()) return;
  const part = prompt("It counts as (tp, project, exam, quiz, td, or free = its own % of the final mark):", "tp");
  if (part === null) return;
  const comp = String(part).trim().toLowerCase();
  if (!["tp", "project", "exam", "quiz", "td", "free"].includes(comp)) { toast("Choose: tp, project, exam, quiz, td or free.", "error"); return; }
  const missing = rows.length - done.length;
  if (missing && !confirm(`${missing} of ${rows.length} student(s) have no full check run by you: they get 0 (absent), even if their self-check is good. Continue?`)) return;
  try {
    const g = await rpc("t_grading", { p_class: classId });
    const old = (g.items || []).find((i) => i.title === title.trim());
    const id = await rpc("t_grade_item_save", { p_class: classId, p_id: old ? old.id : null, p_title: title.trim(), p_component: comp, p_scale: 20, p_date: null });
    const AUTO = "mini-project, full check", hand = {};
    if (old) (g.marks || []).forEach((x) => { if (x.item_id === old.id && x.reason !== AUTO) hand[x.student_id] = true; });
    const out = rows.filter((r) => !hand[r.student_id]).map((r) => {
      const k = mpMark(r, r.last_full);
      return k ? { student_id: r.student_id, status: "mark", mark: k.on20 } : { student_id: r.student_id, status: "abs" };
    });
    await rpc("t_grade_marks_save", { p_item: id, p_rows: out, p_reason: AUTO });
    toast(`Column « ${title.trim()} » ${old ? "updated" : "created"} in the Results (${done.length} mark(s)${Object.keys(hand).length ? ", " + Object.keys(hand).length + " corrected by hand and kept" : ""}).${comp === "free" ? " Give it its % on the Final mark page." : ""}`, "ok");
  } catch (e) { toast(e.message, "error"); }
}

async function mpSetVariant(studentId, on, box) {
  const r = (MP.data.students || []).find((x) => x.student_id === studentId);
  const who = r ? `${r.last_name} ${r.first_name}` : "this student";
  let reason = "";
  if (on) {
    reason = prompt(`Grant the « without Azure » variant to ${who}? Reason (kept for you, e.g. « not eligible, screenshot of 28/11 »):`, "");
    if (reason === null) { box.checked = false; return; }
  } else if (!confirm(`Take the variant back from ${who}? ClassPulse will check his Azure VM addresses again.`)) { box.checked = true; return; }
  try { await rpc("t_mp_set_variant", { p_class: classId, p_student: studentId, p_on: on, p_reason: reason }); toast(on ? "Variant granted." : "Variant taken back.", "ok"); }
  catch (e) { toast(e.message, "error"); }
  await mpLoad();
  if (SH && SH.drawer === studentId) window.openDrawer(studentId);
}

async function mpRegenerate(studentId) {
  const r = (MP.data.students || []).find((x) => x.student_id === studentId);
  if (!confirm(`New code, threshold and password for ${r ? r.last_name + " " + r.first_name : "this student"}? The old ones stop working: he must change his configuration and restart his services.`)) return;
  try { const x = await rpc("t_mp_regenerate", { p_class: classId, p_student: studentId }); toast("New code: " + x.code, "ok"); }
  catch (e) { toast(e.message, "error"); }
  await mpLoad();
}

// ------------------------------------------------------------------ checks run by the teacher (queue, 3 at a time)
async function mpRunQueue(ids, whole, kind) {
  const phase1All = whole;
  if (MP.queue && MP.queue.running) { toast("A check is already running: wait for the end.", "error"); return; }
  const cls = classId;
  const Q = MP.queue = { running: true, all: !!phase1All, kind: kind || "phase1", total: ids.length, done: 0, items: ids.map((id) => ({ id, state: "waiting", run: null, error: "" })) };
  mpQueueRender();
  const worker = async () => {
    for (;;) {
      const it = Q.items.find((x) => x.state === "waiting");
      if (!it || MP.queue !== Q) return;
      it.state = "starting"; mpQueueRender();
      try {
        const r = await mpInvoke({ class_id: cls, student_id: it.id, kind: Q.kind });
        it.runId = r.run_id; it.state = "running"; mpQueueRender();
        const t0 = Date.now();
        while (Date.now() - t0 < 300000) {
          await new Promise((res) => setTimeout(res, 4000));
          const x = (await rpc("t_mp_runs", { p_class: cls, p_ids: [it.runId] }))[0];
          if (x && x.run && x.run.status !== "running") { it.run = x.run; break; }
        }
        it.state = it.run ? "done" : "error"; if (!it.run) it.error = "no result after 5 minutes";
      } catch (e) { it.state = "error"; it.error = e.message; }
      Q.done++; mpQueueRender();
    }
  };
  await Promise.all([worker(), worker(), worker()]);
  Q.running = false;
  if (MP.classId === cls && activeTab === "miniproject") { await mpLoad(); }
  mpQueueRender();
}
function mpQueueRender() {
  const box = $("mpQueue"); const Q = MP.queue;
  if (!box || !Q) return;
  box.classList.remove("hidden");
  const name = (id) => { const r = (MP.data.students || []).find((x) => x.student_id === id); return r ? `${r.last_name} ${r.first_name}` : id; };
  if (Q.running) {
    const now = Q.items.filter((x) => x.state === "running" || x.state === "starting").map((x) => esc(name(x.id)));
    box.innerHTML = `<div class="mp-progress"><div style="width:${Math.round(100 * Q.done / Q.total)}%"></div></div>
      <div class="small-t"><strong>${Q.done} / ${Q.total}</strong> checked${now.length ? " · now: " + now.join(", ") : ""}. Keep this page open.</div>`;
    return;
  }
  const full = Q.kind !== "phase1", wanted = full ? MP_ALL : MP_CHECKS;
  const applies = (id, i) => { const r = (MP.data.students || []).find((x) => x.student_id === id); return !(full && r && r.variant && MP_VM_ONLY.includes(i)); };
  const passes = (x) => x.state === "done" && x.run && wanted.every((i) => !applies(x.id, i) || (mpResult(x.run, i) || {}).ok);
  const failed = Q.items.filter((x) => !passes(x));
  const noaddr = Q.all ? (MP.data.students || []).filter((r) => !r.has_target) : [];
  box.innerHTML = `<div class="row" style="justify-content:space-between"><strong>${Q.all ? (full ? "Full check" : "Phase 1 check") : "Check"} finished: ${Q.total - failed.length} / ${Q.total} pass checks 1-${wanted.length}.</strong>
      <button class="btn sec sm" id="mpQueueClose">Close</button></div>
    ${failed.length || noaddr.length ? `<div class="small-t" style="margin-top:4px">Not passing:</div><ul class="mp-fail">${failed.map((x) =>
      `<li><strong>${esc(name(x.id))}</strong> — ${x.state === "error" ? esc(x.error) : wanted.filter((i) => applies(x.id, i) && !(mpResult(x.run, i) || {}).ok)
        .map((i) => `${i}. ${esc(MP_LABELS[i])}${mpResult(x.run, i) ? " (" + esc(mpResult(x.run, i).detail) + ")" : ""}`).join("; ")}</li>`).join("")}
      ${noaddr.map((r) => `<li><strong>${esc(r.last_name + " " + r.first_name)}</strong> — no address typed</li>`).join("")}</ul>` : ""}`;
  $("mpQueueClose").onclick = () => { MP.queue = null; box.classList.add("hidden"); };
}

// ------------------------------------------------------------------ Excel export
function mpExport() {
  const d = MP.data;
  const head = ["Student number", "Last name", "First name", "TD", "TP", "Code", "Threshold T", "Variant", "Variant granted", "Reason",
    "Broker", "API", "Last check", "Kind", "Self-checks", ...MP_ALL.map((i) => `${i}. ${MP_LABELS[i]}`), "Checks passed", "Points passed", "Points that apply",
    "Mark on 20 (checks 1-13, provisional)", "Late", "Diagnosis"];
  const rows = mpRows().map((r) => {
    const run = r.last && r.last.status === "done" ? r.last : null;
    const k = mpMark(r, run);
    return [r.matricule, r.last_name, r.first_name, r.td_group || "", r.tp_group || "", r.code, Number(r.threshold), r.variant ? "yes" : "", r.variant ? mpDay(r.variant_at) : "", r.variant_reason || "",
      r.variant ? (r.tunnel_broker ? "wss://" + r.tunnel_broker : "") : (r.broker_host ? r.broker_host + ":" + r.broker_port : ""), r.variant ? r.tunnel_api : r.api_url,
      r.last ? mpWhen(r.last.started_at) : "", r.last ? r.last.kind : "", r.self_runs,
      ...MP_ALL.map((i) => { const x = mpResult(run, i); return x ? (x.na ? "n/a" : x.ok ? "ok" : "failed") : ""; }),
      run ? MP_ALL.filter((i) => { const x = mpResult(run, i); return x && x.ok && !x.na; }).length : "",
      k ? k.got : "", k ? k.tot : "", k ? k.on20 : "", mpLate(r) ? "yes" : "",
      run ? run.results.filter((x) => !x.ok && !x.na).map((x) => `${x.id}: ${x.detail}`).join(" | ") : (r.last && r.last.error) || ""];
  });
  const wb = XLSX.utils.book_new();
  const ws = XLSX.utils.aoa_to_sheet([head, ...rows]);
  ws["!cols"] = head.map((h, i) => ({ wch: i === head.length - 1 ? 60 : Math.max(8, Math.min(30, h.length + 2)) }));
  XLSX.utils.book_append_sheet(wb, ws, "Mini-project");
  const cls = (classNames[classId] || "class").replace(/[^\w-]+/g, "_");
  XLSX.writeFile(wb, `MiniProject_${cls}_${new Date().toISOString().slice(0, 10)}.xlsx`);
}

// ------------------------------------------------------------------ the student panel: his mini-project line, the variant box
if (typeof window.openDrawer === "function") {
  const mpDrawerBefore = window.openDrawer;
  window.openDrawer = async function (id) {
    await mpDrawerBefore(id);
    if (!classId || isAssistant()) return;
    if (!MP.data || MP.classId !== classId) { try { MP.data = await rpc("t_mp_get", { p_class: classId }); MP.classId = classId; } catch (e) { return; } }
    if (!MP.data.miniproject) return;
    const r = (MP.data.students || []).find((x) => x.student_id === id);
    const d = $("drawer");
    if (!r || !d || d.classList.contains("hidden") || d.querySelector(".mp-drawer")) return;
    const sec = document.createElement("div");
    sec.className = "dr-section mp-drawer";
    sec.innerHTML = `<strong style="font-size:14px">🧪 Mini-project</strong>
      <div class="small-t">Code <code>${esc(r.code)}</code> · T = ${Number(r.threshold).toFixed(1)} · ${mpAddr(r)}</div>
      <div class="row" style="gap:8px;align-items:center">${mpDots(r.last)}<span class="muted small-t">${r.last ? esc(mpWhen(r.last.started_at)) : ""}</span></div>
      <label class="tick small-t" style="margin:4px 0 0"><input type="checkbox" id="mpDrVar" style="width:auto" ${r.variant ? "checked" : ""}> « Without Azure » variant granted
        ${r.variant ? `<span class="muted">(${esc(mpDay(r.variant_at))}${r.variant_reason ? ": " + esc(r.variant_reason) : ""})</span>` : ""}</label>`;
    const anchor = d.querySelector(".dr-danger");
    if (anchor) d.insertBefore(sec, anchor); else d.appendChild(sec);
    $("mpDrVar").onchange = (e) => mpSetVariant(id, e.target.checked, e.target);
  };
}

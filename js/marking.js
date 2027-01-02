(window.CP_FILES = window.CP_FILES || {})["marking.js"] = "33.5"; // file version, checked by common.js
// v45: « Marking scheme » page of a graded remote quiz (online and paper). The teacher gives each question its points
// in real marks (the same for every version, by position), the mark the quiz is out of, and whether a mark may go
// above it. The database recalculates every stored score and mark (t_rq_scheme_save) and keeps the state before,
// so the last save can be undone. « Preview » shows the effect first and changes nothing.

Object.assign(ERROR_MESSAGES, {
  BAD_POINTS: "Some points are not valid: use numbers from 0 to 1000.",
  BAD_OUT_OF: "The mark must be out of a number above 0.",
  NOT_GRADED: "This quiz is not graded: it has no marking scheme.",
  NOTHING_TO_UNDO: "There is no save to undo.",
  WRITTEN_OVER_MAX: "Some paper copies have a written mark above its maximum.",
});

const MS = { rq: new URLSearchParams(location.search).get("rq"), d: null, pts: [], written: {}, outOf: 20, cap: false, prev: null, busy: false };

function msNum(x) { return x == null || x === "" || isNaN(x) ? "—" : String(Math.round(Number(x) * 100) / 100); }
function msSum(a) { return a.reduce((s, x) => s + Number(x || 0), 0); }
function msPos() { return (MS.d && MS.d.positions) || []; }
function msBubbles() { return msSum(msPos().map((p, k) => (p.scorable ? MS.pts[k] : 0))); }
function msWrittenTotal() { return msSum(Object.values(MS.written)); }
function msTotal() { return msBubbles() + msWrittenTotal(); }

// ------------------------------------------------------------------ start
(async function msStart() {
  const v = $("view");
  if (!MS.rq) { v.innerHTML = `<div class="card"><p>Open this page from ClassPulse: Remote quizzes → results → <strong>⚖ Marking scheme</strong>.</p></div>`; return; }
  const s = await db.auth.getSession();
  if (!s || !s.data || !s.data.session) {
    v.innerHTML = `<div class="card"><p>Log in first on the <a href="teacher.html">teacher page</a>, then come back here.</p></div>`; return;
  }
  await msLoad();
})();

async function msLoad() {
  try { MS.d = await rpc("t_rq_scheme_get", { p_rq: MS.rq }); }
  catch (e) { $("view").innerHTML = `<div class="card"><p class="ms-pb">${esc(errorText(e))}</p></div>`; return; }
  const d = MS.d;
  MS.pts = msPos().map((p) => Number(p.points) || 0);
  MS.written = {};
  (d.written || []).forEach((w) => { MS.written[w.group] = Number(w.worth); });
  // Without a scheme the quiz is out of total_points for the bubbles and the written parts come on top.
  MS.outOf = d.scheme ? Number(d.quiz.total_points) : Math.round((Number(d.quiz.total_points) + msWrittenTotal()) * 100) / 100;
  MS.cap = d.scheme ? !!d.scheme.cap : false;
  MS.prev = null;
  msRender();
  if (d.quiz.graded) msPreview(true);
}

// ------------------------------------------------------------------ view
function msExercises() {
  const groups = [];
  msPos().forEach((p, k) => {
    const name = p.exercise ? "Exercise " + p.exercise : "Other questions";
    let g = groups.find((x) => x.name === name);
    if (!g) { g = { name, idx: [] }; groups.push(g); }
    g.idx.push(k);
  });
  return groups;
}

function msRender() {
  const d = MS.d, q = d.quiz, labels = d.labels || [];
  if (!q.graded) { $("view").innerHTML = `<div class="card"><h3 style="margin-top:0">${esc(q.title)}</h3><p>${esc(ERROR_MESSAGES.NOT_GRADED)}</p></div>`; return; }
  const multi = labels.length > 1;
  $("view").innerHTML = `
    <div class="card">
      <h3 style="margin-top:0">${esc(q.title)}</h3>
      <p class="small-t" style="margin-top:0">Give each question its points in marks. ${multi ? `Versions ${labels.map(esc).join(", ")} get the same points, question by question. ` : ""}When you save,
        ClassPulse recalculates the marks of every student (online answers, earlier attempts and paper copies). The question bank does not change.</p>
      ${q.open ? `<p class="small-t ms-pb">The quiz is still open: answers given after the save use the new scheme.</p>` : ""}
      <p class="small-t muted">${d.students} student${d.students === 1 ? "" : "s"} with answers · ${d.sheets} paper cop${d.sheets === 1 ? "y" : "ies"}
        · ${d.scheme ? `own scheme since ${esc(whenText(d.scheme.updated_at))}` : "points from the question bank"}</p>
    </div>
    <div class="card">
      <div class="row-actions" style="align-items:center;gap:14px;flex-wrap:wrap">
        <label>Mark out of <input type="number" id="msOut" class="ms-in" min="0.25" step="0.25" value="${msNum(MS.outOf)}"></label>
        <label><input type="checkbox" id="msCap" ${MS.cap ? "checked" : ""}> Cap at <span id="msCapTo">${msNum(MS.outOf)}</span>: nobody gets more</label>
      </div>
      <p style="margin:8px 0 0">Scheme total: <strong id="msTot">${msNum(msTotal())}</strong> points
        <span class="muted small-t" id="msTotDetail"></span>
        <button class="btn sec sm" id="msScale" style="margin-left:8px">Scale to <span id="msScaleTo">${msNum(MS.outOf)}</span></button></p>
      <p class="muted small-t" style="margin:4px 0 0">A total above ${msNum(MS.outOf)} gives extra points (${msNum(MS.outOf)} + what you add). Preview shows who would go above.</p>
    </div>
    <div class="card"><h3 style="margin-top:0">Questions</h3>
      ${msExercises().map((g, gi) => `
        <div class="ms-ex"><h4>${esc(g.name)}</h4>
          <label class="small-t">total <input type="number" class="ms-in" min="0" step="0.25" data-msex="${gi}" value="${msNum(msSum(g.idx.map((k) => (msPos()[k].scorable ? MS.pts[k] : 0))))}"></label></div>
        <div class="mp-scroll"><table class="mp-table"><thead><tr><th>#</th><th>${multi ? "Questions (" + labels.map(esc).join(" / ") + ")" : "Question"}</th><th>Points</th></tr></thead><tbody>
        ${g.idx.map((k) => { const p = msPos()[k];
          const refs = multi && p.refs ? labels.map((l) => esc(p.refs[l] || "—")).join(" / ") : esc(p.ref || "");
          return `<tr class="${p.scorable ? "" : "ms-off"}"><td>${p.i}</td>
            <td><strong>${refs}</strong><div class="muted small-t ms-txt">${esc(p.text || "")}</div></td>
            <td>${p.scorable ? `<input type="number" class="ms-in" min="0" step="0.25" data-msq="${k}" value="${msNum(MS.pts[k])}">` : `<span class="small-t">no mark</span>`}</td></tr>`; }).join("")}
        </tbody></table></div>`).join("")}
    </div>
    ${(d.written || []).length ? `<div class="card"><h3 style="margin-top:0">Written parts (paper)</h3>
      <p class="muted small-t" style="margin-top:0">You keep writing the marks on the copy as printed (0 … max). ClassPulse converts them to what the part counts for.</p>
      ${(d.written || []).map((w) => `<div class="row-actions" style="align-items:center;margin:4px 0">
        <strong style="min-width:140px">${esc(w.label || w.group)}</strong><span class="small-t">printed /${msNum(w.max)} · counts for</span>
        <input type="number" class="ms-in" min="0.25" step="0.25" data-msw="${esc(w.group)}" value="${msNum(MS.written[w.group])}"></div>`).join("")}
    </div>` : ""}
    <div class="card" id="msPrev"></div>
    <div class="card ms-sticky"><div class="row-actions" style="gap:8px;flex-wrap:wrap">
      <button class="btn sec" id="msPreviewBtn">👁 Preview</button>
      <button class="btn" id="msSave">💾 Save and recalculate</button>
      ${d.can_undo ? `<button class="btn sec" id="msUndo">↩ Undo last save</button>` : ""}
      ${d.scheme ? `<button class="btn sec sm" id="msBank" title="Remove this quiz's own scheme">Back to the bank points</button>` : ""}
      <a class="btn sec sm" href="paper.html?rq=${encodeURIComponent(MS.rq)}">📷 Paper copies</a>
    </div></div>`;
  msBind();
  msTotals();
  msRenderPreview();
}

function msTotals() {
  $("msTot").textContent = msNum(msTotal());
  const w = msWrittenTotal();
  $("msTotDetail").textContent = w ? `(questions ${msNum(msBubbles())} + written ${msNum(w)})` : "";
  ["msCapTo", "msScaleTo"].forEach((id) => { $(id).textContent = msNum(MS.outOf); });
  const gs = msExercises();
  document.querySelectorAll("[data-msex]").forEach((i) => {
    if (document.activeElement === i) return;
    const g = gs[Number(i.dataset.msex)];
    i.value = msNum(msSum(g.idx.map((k) => (msPos()[k].scorable ? MS.pts[k] : 0))));
  });
  if (MS.prev) { MS.prev.stale = true; msRenderPreview(); }
}

function msBind() {
  $("msOut").addEventListener("input", (e) => { const x = Number(e.target.value); if (x > 0) { MS.outOf = x; msTotals(); } });
  $("msCap").addEventListener("change", (e) => { MS.cap = e.target.checked; msTotals(); });
  document.querySelectorAll("[data-msq]").forEach((i) => i.addEventListener("input", () => {
    const x = Number(i.value); if (i.value !== "" && x >= 0) { MS.pts[Number(i.dataset.msq)] = x; msTotals(); }
  }));
  document.querySelectorAll("[data-msw]").forEach((i) => i.addEventListener("input", () => {
    const x = Number(i.value); if (x > 0) { MS.written[i.dataset.msw] = x; msTotals(); }
  }));
  // An exercise total shares the new total between its questions, keeping their proportions.
  document.querySelectorAll("[data-msex]").forEach((i) => i.addEventListener("change", () => {
    const x = Number(i.value); if (i.value === "" || !(x >= 0)) return;
    const g = msExercises()[Number(i.dataset.msex)], idx = g.idx.filter((k) => msPos()[k].scorable);
    msShare(idx, x);
    idx.forEach((k) => { const inp = document.querySelector(`[data-msq="${k}"]`); if (inp) inp.value = msNum(MS.pts[k]); });
    msTotals();
  }));
  $("msScale").addEventListener("click", () => {
    const idx = msPos().map((p, k) => k).filter((k) => msPos()[k].scorable), w = msWrittenTotal();
    const tot = msBubbles() + w;
    if (!(tot > 0)) return;
    const f = MS.outOf / tot;
    idx.forEach((k) => { MS.pts[k] = MS.pts[k] * f; });
    Object.keys(MS.written).forEach((g) => { MS.written[g] = MS.written[g] * f; });
    msRender();
  });
  $("msPreviewBtn").addEventListener("click", () => msPreview(false));
  $("msSave").addEventListener("click", msSave);
  if ($("msUndo")) $("msUndo").addEventListener("click", msUndo);
  if ($("msBank")) $("msBank").addEventListener("click", msBank);
}

function msShare(idx, total) {
  const cur = msSum(idx.map((k) => MS.pts[k]));
  idx.forEach((k) => { MS.pts[k] = cur > 0 ? MS.pts[k] * total / cur : total / idx.length; });
}

function msArgs(points) {
  return { p_rq: MS.rq, p_out_of: MS.outOf, p_cap: MS.cap, p_points: points === undefined ? MS.pts : points, p_written: MS.written };
}

function msBusy(on) { MS.busy = on; $("view").classList.toggle("ms-busy", on); }

// ------------------------------------------------------------------ preview
async function msPreview(quiet) {
  if (MS.busy) return;
  msBusy(true);
  try { MS.prev = await rpc("t_rq_scheme_preview", msArgs()); MS.prev.stale = false; }
  catch (e) { if (!quiet) toast(errorText(e), "error"); MS.prev = null; }
  msBusy(false);
  msRenderPreview();
}

function msRenderPreview() {
  const box = $("msPrev"); if (!box) return;
  const p = MS.prev;
  if (!p) { box.innerHTML = `<h3 style="margin-top:0">Preview</h3><p class="muted">Press « Preview » to see the marks with this scheme. Nothing is saved.</p>`; return; }
  const rows = (p.rows || []).slice().sort((a, b) => Number(b.after || 0) - Number(a.after || 0));
  const out = Number(p.out_of), room = Number(p.room), above = Number(p.above);
  box.innerHTML = `
    <h3 style="margin-top:0">Preview ${p.stale ? `<span class="chip late">changed since: press Preview again</span>` : ""}</h3>
    <div class="mp-kpis">
      <div><strong>${msNum(p.best_before)}</strong><span>best mark now</span></div>
      <div><strong>${msNum(p.best_raw)}</strong><span>best with this scheme${p.cap && Number(p.best_raw) > out ? `, capped at ${msNum(out)}` : ""}</span></div>
      <div><strong>${msNum(room)}</strong><span>points you can still add</span></div></div>
    <p class="small-t">${room > 0
      ? `<span class="ms-ok">You can add up to <strong>${msNum(room)}</strong> points: even if the best student gets them all, they stay at ${msNum(out)} / ${msNum(out)} or below.</span>`
      : above > 0
        ? (p.cap ? `${above} student${above === 1 ? "" : "s"} would go above ${msNum(out)}: with the cap they get ${msNum(out)}.`
                 : `<span class="ms-pb">${above} student${above === 1 ? "" : "s"} would go above ${msNum(out)} / ${msNum(out)}. Tick « Cap at ${msNum(out)} » to keep them at ${msNum(out)}, or lower the points.</span>`)
        : `The best student is at ${msNum(out)} / ${msNum(out)}: any point you add can put them above.`}</p>
    ${rows.length ? `<div class="mp-scroll"><table class="mp-table"><thead><tr><th>Student</th><th>Now</th><th>With this scheme</th></tr></thead><tbody>
      ${rows.map((r) => `<tr><td><strong>${esc(r.name || "—")}</strong>${r.sheet ? ` <span class="chip">paper</span>` : ""}<div class="muted small-t">${esc(r.matricule || "")}</div></td>
        <td>${msNum(r.before)}</td><td><strong>${msNum(r.after)}</strong>${Number(r.raw) > Number(r.after) ? ` <span class="muted small-t">(${msNum(r.raw)} before the cap)</span>` : ""}
        ${r.before != null && r.after != null && Number(r.after) !== Number(r.before) ? `<span class="small-t ${Number(r.after) > Number(r.before) ? "ms-ok" : "ms-pb"}"> ${Number(r.after) > Number(r.before) ? "+" : ""}${msNum(Number(r.after) - Number(r.before))}</span>` : ""}</td></tr>`).join("")}
      </tbody></table></div>` : `<p class="muted">No student has answered yet.</p>`}`;
}

// ------------------------------------------------------------------ save, undo
async function msSave() {
  if (MS.busy) return;
  const n = (MS.d.students || 0) + (MS.d.sheets || 0);
  if (!confirm(`Save this scheme (${msNum(msTotal())} points, mark out of ${msNum(MS.outOf)}${MS.cap ? ", capped" : ""})?\n` +
    `${n ? `The marks of ${n} cop${n === 1 ? "y" : "ies"} are recalculated now${MS.d.quiz.open ? " and the students see the new marks" : ""}. ` : ""}You can undo it.`)) return;
  msBusy(true);
  try {
    const r = await rpc("t_rq_scheme_save", msArgs());
    toast(`Saved: best mark ${msNum(r.best_after)} / ${msNum(r.out_of)}`, "ok");
  } catch (e) { toast(errorText(e), "error"); msBusy(false); return; }
  msBusy(false);
  await msLoad();
}

async function msUndo() {
  if (MS.busy || !confirm("Undo the last save? The scheme and the marks go back to how they were before it.")) return;
  msBusy(true);
  try { await rpc("t_rq_scheme_undo", { p_rq: MS.rq }); toast("Last save undone", "ok"); }
  catch (e) { toast(errorText(e), "error"); msBusy(false); return; }
  msBusy(false);
  await msLoad();
}

async function msBank() {
  // With the bank points the written parts come on top of « out of », at their printed max.
  const printed = msSum((MS.d.written || []).map((w) => Number(w.max)));
  const out = MS.outOf - printed > 0 ? Math.round((MS.outOf - printed) * 100) / 100 : MS.outOf;
  if (MS.busy || !confirm(`Remove this quiz's own scheme and use the points of the question bank again (questions out of ${msNum(out)}${printed ? ` + written /${msNum(printed)}` : ""})? You can undo it.`)) return;
  msBusy(true);
  try { await rpc("t_rq_scheme_save", Object.assign(msArgs(null), { p_out_of: out, p_written: {} })); toast("Back to the bank points", "ok"); }
  catch (e) { toast(errorText(e), "error"); msBusy(false); return; }
  msBusy(false);
  await msLoad();
}

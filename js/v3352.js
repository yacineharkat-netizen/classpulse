// ClassPulse v33.5.2 — (1) time limit of a self-paced test, on the teacher side; (2) « Student preview » of a prepared quiz.
(window.CP_FILES = window.CP_FILES || {})["v3352.js"] = "33.5"; // file version, checked by common.js
(function () {
  const GRACE_S = 120;   // same value as cfg_self_grace() on the server
  const mmss = (ms) => { const t = Math.max(0, Math.ceil(ms / 1000)); return Math.floor(t / 60) + ":" + String(t % 60).padStart(2, "0"); };

  // ---------------------------------------------------------------- (1) time limit, live panel of a self-paced test
  window.cpSelfTimeHtml = function (q) {
    if (q.pace !== "self") return "";
    const id = esc(q.id);
    if (q.remaining_ms == null) {
      return `<p class="cp-self-time">⏱ No time limit${q.phase === "self" ? "" : q.self_minutes ? " (" + q.self_minutes + " min, starts at « Open »)" : ""}.
        <button class="small secondary" data-cplimit="${id}">${q.phase === "self" ? "Set a time limit" : "Time limit…"}</button></p>`;
    }
    const end = Date.now() + Number(q.remaining_ms);
    const endAt = q.self_end_at ? Date.parse(q.self_end_at) : end;
    return `<p class="cp-self-time">⏱ Time left: <strong class="timer" data-cp-end="${end}" data-cp-endat="${endAt}">${mmss(q.remaining_ms)}</strong>
      <button class="small secondary" data-cpadd="60" data-cpq="${id}">+1 min</button>
      <button class="small secondary" data-cpadd="300" data-cpq="${id}">+5 min</button>
      <button class="small secondary" data-cplimit="${id}">Change…</button></p>`;
  };
  window.cpSelfFinishWarning = function (q) {
    if (!q || q.pace !== "self" || q.remaining_ms == null || q.phase !== "self") return "";
    if (Number(q.remaining_ms) > 0) return "The time is not over: " + mmss(q.remaining_ms) + " left.\n";
    const since = q.self_end_at ? (Date.now() - Date.parse(q.self_end_at)) / 1000 : GRACE_S;
    return since < GRACE_S ? `Answers typed before the end may still be arriving (slow network) for about ${Math.ceil(GRACE_S - since)} s.\nBetter wait, then finish.\n` : "";
  };
  setInterval(() => {
    document.querySelectorAll("[data-cp-end]").forEach((el) => {
      const left = Number(el.dataset.cpEnd) - Date.now();
      if (left > 0) { el.textContent = mmss(left); return; }
      const since = (Date.now() - Number(el.dataset.cpEndat)) / 1000;
      el.textContent = since < GRACE_S ? `over · late answers still accepted ${Math.ceil(GRACE_S - since)} s` : "over · click « Finish quiz »";
    });
  }, 1000);
  document.addEventListener("click", async (ev) => {
    const b = ev.target.closest("[data-cpadd],[data-cplimit]");
    if (!b) return;
    try {
      if (b.dataset.cpadd) {
        await rpc("t_quiz_add_time", { p_quiz: b.dataset.cpq, p_seconds: Number(b.dataset.cpadd) });
        toast("+" + Number(b.dataset.cpadd) / 60 + " min for everybody.", "ok");
      } else {
        const v = prompt("Time limit in minutes, counted from NOW for a running test (empty = no limit):", "30");
        if (v === null) return;
        const n = v.trim() === "" ? null : Number(v);
        if (n !== null && !(n >= 1 && n <= 300)) { toast("1 to 300 minutes, or empty.", "error"); return; }
        await rpc("t_quiz_set_time_limit", { p_quiz: b.dataset.cplimit, p_minutes: n });
        toast(n === null ? "No time limit any more." : "Time limit: " + n + " min.", "ok");
      }
      if (typeof refreshLive === "function") refreshLive();
    } catch (e) { toast(e.message, "error"); }
  });

  // ---------------------------------------------------------------- (2) student preview of a prepared quiz
  // Drawn here, in the teacher's page, with the student's styles. Nothing is sent to the server, nothing is saved.
  // Same rules as the server: order of the questions, options mixed, station data only, numeric tolerance, scoring.
  function cpStationText(text, board) {
  const n = Number(board), lines = String(text == null ? "" : text).split("\n");
  if (!board || !n) return text;
  const intro = (l) => /^\s*Vos données dépendent de votre numéro de variante/i.test(l);
  const one = /^\s*▸\s*V\s*(\d+)\s*:\s*(.*)$/, block = /^\s*Variantes?\s+(\d+(?:\s*(?:,|et|and)\s*\d+)*)\s*:\s*(.*)$/i;
  if (lines.some((l) => one.test(l))) {
    if (!lines.some((l) => { const m = l.match(one); return m && Number(m[1]) === n; })) return text;
    return lines.filter((l) => !intro(l)).map((l) => { const m = l.match(one); return !m ? l : Number(m[1]) === n ? `▸ Your data (station ${n}) : ${m[2]}` : null; }).filter((l) => l !== null).join("\n");
  }
  const has = (m) => m[1].split(/[^0-9]+/).map(Number).includes(n);
  if (!lines.some((l) => { const m = l.match(block); return m && has(m); })) return text;
  const out = []; let mode = "text";   // text | keep | skip (inside a block of several lines)
  lines.forEach((l, i) => {
    const m = l.match(block);
    if (m) {
      const mine = has(m);
      if (mine) out.push(`▸ Your data (station ${n}) : ${m[2]}`.trimEnd());
      mode = m[2].trim() ? "text" : mine ? "keep" : "skip";
      return;
    }
    if (i === lines.length - 1 || !l.trim()) mode = "text";   // the last line is the question; an empty line ends a block
    if (mode !== "skip" && l.trim() && !intro(l)) out.push(l);
  });
  return out.join("\n");
}

  const shuffled = (a) => { const r = a.slice(); for (let i = r.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [r[i], r[j]] = [r[j], r[i]]; } return r; };
  function numExpected(q, v) {
    const spec = q.num_spec || {};
    if (spec.min != null) return { ok: (x) => x >= Number(spec.min) && x <= Number(spec.max), text: spec.min + " to " + spec.max };
    const raw = spec.variants ? spec.variants[String(v == null ? 0 : v)] : spec.value;
    if (raw == null) return { ok: () => false, text: "? (no value for station " + v + ")" };
    const x = Number(raw), tol = Math.max(Number(q.tolerance) || 0, 0) / 100;
    return { ok: (y) => Math.abs(y - x) <= Math.max(tol * Math.abs(x), 1e-9), text: raw + (tol > 0 ? " (±" + Number(q.tolerance) + " %)" : "") };
  }
  function choiceScore(chosen, correct, points, mode) {
    if (!correct.length) return 0;
    const good = chosen.filter((c) => correct.includes(c)).length, bad = chosen.length - good;
    if (mode === "all") return good === correct.length && bad === 0 ? points : 0;
    return Math.round(Math.max(0, (good - bad) / correct.length) * points * 1000) / 1000;
  }

  let P = null;   // the preview in progress
  function build(t, bank) {
    const byId = Object.fromEntries(bank.map((q) => [q.id, q]));
    let ids = (t.question_ids || []).filter((id) => byId[id]);
    if (t.shuffle) ids = shuffled(ids);
    if (t.per_student_count) ids = shuffled(ids).slice(0, Math.min(t.per_student_count, ids.length));   // the server draws per student
    const items = ids.map((id, i) => {
      const q = byId[id], survey = q.qtype === "choice" && !(q.correct || []).length;
      const order = q.qtype === "choice" ? (survey ? (q.options || []).map((_, k) => k) : shuffled((q.options || []).map((_, k) => k))) : [];
      return { index: i, q, survey, order, multiple: survey ? false : t.show_answer_count && q.qtype === "choice" ? q.correct.length > 1 : undefined, answer: null };
    });
    const minutes = t.pace === "self" ? Number(t.self_minutes) || 0 : 0;
    P = { t, items, variant: t.ask_variant ? null : 0, end: minutes ? Date.now() + minutes * 60000 : null, marked: false, current: 0 };
  }
  function overlay() {
    let o = document.getElementById("cpPreview");
    if (o) return o;
    o = document.createElement("div");
    o.id = "cpPreview";
    o.style.cssText = "position:fixed;inset:0;z-index:9999;background:rgba(11,37,69,.72);display:flex;justify-content:center;align-items:flex-start;overflow:auto;padding:16px 8px";
    o.innerHTML = `<div style="width:100%;max-width:430px">
      <div style="display:flex;gap:6px;flex-wrap:wrap;align-items:center;background:#FFD27A;color:#1B2430;border-radius:10px 10px 0 0;padding:8px 10px;font-weight:700">
        👁 Student preview — nothing is saved
        <span style="flex:1"></span>
        <button class="small secondary" id="cpPrevNew" title="Another student: other order, other options order">New student</button>
        <button class="small secondary" id="cpPrevMark">See the mark</button>
        <button class="small" id="cpPrevClose">Close</button></div>
      <div id="cpPrevBody" class="student-page" style="background:var(--bg, #F4F7FB);border-radius:0 0 10px 10px;padding:10px;min-height:60vh"></div></div>`;
    document.body.appendChild(o);
    o.querySelector("#cpPrevClose").onclick = () => { o.remove(); P = null; };
    o.querySelector("#cpPrevNew").onclick = () => { const bank = P.bankRef; build(P.t, bank); P.bankRef = bank; draw(); };
    o.querySelector("#cpPrevMark").onclick = () => { P.marked = !P.marked; draw(); };
    o.addEventListener("click", onClick);
    o.addEventListener("input", onInput);
    return o;
  }
  const timeUp = () => P.end != null && Date.now() >= P.end;
  function timerHtml() {
    if (P.end == null) return "";
    const left = P.end - Date.now();
    return `<div class="self-timer ${left <= 0 ? "over" : left < 5 * 60000 ? "ending" : ""}" id="cpPrevTimer">${left > 0 ? "⏱ Time left: <strong>" + mmss(left) + "</strong><span>Every answer is saved by itself.</span>"
      : "⏱ <strong>Time is over.</strong><span>✔ All your answers reached the server. You may leave this page.</span>"}</div>
      <div class="muted" style="text-align:right;font-size:12px"><a href="#" id="cpPrevJump">preview: jump to 10 s before the end</a></div>`;
  }
  function itemHtml(it) {
    const q = it.q, t = P.t, v = P.variant, locked = timeUp() || P.marked;
    let h = `<div class="card"><div class="muted">Question ${it.index + 1}${it.answer != null ? " · <span style='color:#2E7D4F;font-weight:700'>✔ saved</span>" : ""}${q.qtype === "number" && t.ask_variant ? ` · <span class="board-tag">board ${v}</span>` : ""}</div>
      <div class="question-text">${esc(t.ask_variant && q.qtype === "number" ? cpStationText(q.text, v) : q.text)}</div>`;
    if (q.qtype === "number") {
      h += `<div class="row" style="gap:8px;align-items:center"><input class="cpPrevNum numAnswer" data-i="${it.index}" inputmode="decimal" value="${esc(it.raw || "")}" style="font-size:20px;max-width:180px" ${locked ? "disabled" : ""}>
        <span style="font-size:18px">${esc(q.unit || "")}</span></div>`;
    } else {
      const sel = it.answer || [];
      if (!it.survey) h += `<div class="answer-kind ${it.multiple === false ? "single" : "multi"}" style="display:inline-block;margin-bottom:6px">${it.multiple === false ? "Only one correct answer" : "One or more answers may be correct"}</div>`;
      h += it.order.map((o, pos) => `<div class="option ${sel.includes(pos) ? "selected" : ""} ${locked ? "disabled" : ""}" data-cpi="${it.index}" data-cppos="${pos}"><strong>${LETTERS[pos]}.</strong> ${esc(q.options[o])}</div>`).join("");
    }
    if (P.marked) {
      const s = score(it), pts = Number(q.points) || 1;
      const exp = q.qtype === "number" ? numExpected(q, v).text + " " + (q.unit || "") : it.survey ? "(survey)" : q.correct.map((c) => LETTERS[it.order.indexOf(c)]).sort().join(", ");
      h += `<div class="item-state" style="font-weight:700;color:${s >= pts ? "#1F6B3A" : s > 0 ? "#8A4B00" : "#B3261E"}">${s} / ${pts} · expected: ${esc(exp)}</div>`;
    } else h += `<div class="item-state">${it.answer != null ? "✔ saved" : "not answered yet"}</div>`;
    return h + "</div>";
  }
  function score(it) {
    const q = it.q, pts = Number(q.points) || 1;
    if (it.answer == null) return 0;
    if (q.qtype === "number") return numExpected(q, P.variant).ok(it.answer) ? pts : 0;
    return choiceScore(it.answer.map((p) => it.order[p]), q.correct || [], pts, P.t.scoring);
  }
  function draw() {
    const body = overlay().querySelector("#cpPrevBody"), t = P.t;
    const intro = `<div class="row" style="justify-content:space-between"><strong>${esc(t.title)}</strong></div>` +
      (t.lock_screen ? `<p class="muted" style="font-size:12px">On the phone: full screen, locked (leaving it is reported to you).</p>` : "");
    if (t.ask_variant && P.variant == null) {
      body.innerHTML = intro + `<div class="card"><strong>Number of your station</strong>
        <p class="muted">It is written on your lab station / your kit. It sets the values expected for your group. Several students may share a station.</p>
        <input id="cpPrevVariant" type="number" min="1" max="99" inputmode="numeric" style="font-size:22px">
        <button id="cpPrevVariantBtn" class="orange" style="width:100%;margin-top:10px">Confirm</button></div>`;
      return;
    }
    let html = intro;
    if (P.marked) {
      const got = P.items.reduce((a, it) => a + score(it), 0), max = P.items.reduce((a, it) => a + (it.survey ? 0 : Number(it.q.points) || 1), 0);
      html += `<div class="card submitted-banner">Mark (preview): ${max ? Math.round((got / max) * Number(t.total_points || 20) * 100) / 100 : 0} / ${Number(t.total_points || 20)}
        <div class="muted" style="font-weight:400">${got} of ${max} points. Shown to the student: ${{ end: "at the end", later: "after « Publish marks »", never: "never" }[t.mark_visibility] || "at the end"}; answers shown: ${{ each: "after each question", end: "at the end", never: "never" }[t.reveal_mode] || ""}.</div></div>`;
    }
    const sticky = timerHtml() + (t.ask_variant ? `<div class="board-banner">🔢 Your station: <strong>${P.variant}</strong> — use the values of station ${P.variant} only.
      <button class="small secondary" id="cpPrevStation" style="margin-top:6px">Change my station</button></div>` : "");
    if (sticky) html += `<div class="self-sticky">${sticky}</div>`;
    if (t.pace === "self") {
      const done = P.items.filter((it) => it.answer != null).length;
      html += `<div class="card"><strong>${t.kind === "tp" ? "Lab test" : "Test"} · at your own pace</strong><div class="muted">Answer in any order. Each answer is saved as soon as you choose it.
        ${t.graded ? "Marked out of " + Number(t.total_points) + "." : "Not graded."} Numbers: use a dot or a comma (2.5 or 2,5).</div></div>
        <p><strong>${done} / ${P.items.length}</strong> answers saved</p>` + P.items.map(itemHtml).join("");
    } else {
      const it = P.items[P.current];
      html += `<div class="muted">Question ${P.current + 1} / ${P.items.length} · ${t.time_override || it.q.time_limit || "?"} s on the phone</div>` + itemHtml(it) +
        `<div class="row" style="gap:6px"><button class="secondary" id="cpPrevPrev" ${P.current ? "" : "disabled"}>◀ Previous</button>
         <button class="secondary" id="cpPrevNext" ${P.current < P.items.length - 1 ? "" : "disabled"}>Next ▶</button></div>
         <p class="muted" style="font-size:12px">Live quiz: on the phone the questions come one by one, when you click « Next question ».</p>`;
    }
    body.innerHTML = html;
  }
  // same rule as the server (v33.5.2a): the station must exist in every question with per-station values
  function stations() {
    const vq = P.items.map((it) => it.q).filter((q) => q.qtype === "number" && q.num_spec && q.num_spec.variants);
    if (!vq.length) return [];
    return Object.keys(vq[0].num_spec.variants).filter((k) => /^\d+$/.test(k) && vq.every((q) => k in q.num_spec.variants)).map(Number).sort((a, b) => a - b);
  }
  function stationOk(v) {
    const ok = stations();
    if (!v || v < 1 || v > 99) { toast("Type the number of your station (1 to 99).", "error"); return false; }
    if (ok.length && !ok.includes(v)) { toast(`Station ${v} does not exist in this test: type the number written on your station (${ok[0]} to ${ok[ok.length - 1]}).`, "error"); return false; }
    return true;
  }
  function onClick(ev) {
    if (!P) return;
    const el = ev.target;
    if (el.id === "cpPrevVariantBtn") { const v = Number(document.getElementById("cpPrevVariant").value); if (stationOk(v)) { P.variant = v; draw(); } return; }
    if (el.id === "cpPrevStation") { const v = Number(prompt("Station number:", P.variant)); if (v && stationOk(v)) { P.variant = v; draw(); } return; }
    if (el.id === "cpPrevJump") { ev.preventDefault(); P.end = Date.now() + 10000; draw(); return; }
    if (el.id === "cpPrevPrev") { P.current--; draw(); return; }
    if (el.id === "cpPrevNext") { P.current++; draw(); return; }
    const o = el.closest("[data-cppos]");
    if (!o || o.classList.contains("disabled")) return;
    const it = P.items[Number(o.dataset.cpi)], pos = Number(o.dataset.cppos), cur = it.answer || [];
    it.answer = it.multiple === false ? [pos] : cur.includes(pos) ? cur.filter((p) => p !== pos) : cur.concat(pos);
    if (!it.answer.length) it.answer = null;
    draw();
  }
  function onInput(ev) {
    if (!P || !ev.target.classList.contains("cpPrevNum")) return;
    const it = P.items[Number(ev.target.dataset.i)], v = parseFloat(String(ev.target.value).trim().replace(",", "."));
    it.raw = ev.target.value; it.answer = ev.target.value.trim() === "" || isNaN(v) ? null : v;
    const st = ev.target.closest(".card").querySelector(".item-state"); if (st) st.textContent = it.answer != null ? "✔ saved" : "type a number (for example 2.5)";
  }
  setInterval(() => {
    if (!P || P.end == null) return;
    const el = document.getElementById("cpPrevTimer");
    if (!el) return;
    const wasUp = el.classList.contains("over");
    if (timeUp() !== wasUp) { if (document.activeElement) document.activeElement.blur(); draw(); return; }
    const left = P.end - Date.now();
    if (left > 0) { el.querySelector("strong").textContent = mmss(left); el.classList.toggle("ending", left < 5 * 60000); }
  }, 500);

  window.cpPreviewState = () => P;   // read by the tests
  window.cpStudentPreview = function (t, bank) {
    build(t, bank); P.bankRef = bank;
    draw();
  };
  // the form being edited (saved or not): preview of what the students will get
  const btn = document.getElementById("tplPreviewBtn");
  if (btn) btn.onclick = async () => {
    if (!tplPicked.length) { toast("Add questions to the quiz first.", "error"); return; }
    if (!allQuestions.length || !allQuestions[0].hasOwnProperty("num_spec")) allQuestions = await rpc("t_list_questions", { p_module: null, p_class: classId });
    window.cpStudentPreview({
      title: $("quizTitle").value.trim() || "Quiz", question_ids: tplPicked, shuffle: $("quizShuffle").checked, kind: $("quizKind").value,
      pace: $("quizPace").value, lock_screen: $("quizLock").checked, ask_variant: $("quizVariant").checked, graded: $("quizGraded").checked,
      mark_visibility: $("quizMarkVis").value, total_points: Number($("quizTotal").value) || 20, scoring: $("quizScoring").value,
      reveal_mode: $("quizReveal").value, time_override: $("quizTime").value ? Number($("quizTime").value) : null,
      per_student_count: $("quizPerStudent").checked ? Number($("quizPerStudentN").value) : null, show_answer_count: $("quizShowCount").checked,
      self_minutes: $("quizPace").value === "self" && $("quizSelfMin").value ? Number($("quizSelfMin").value) : null,
    }, allQuestions);
  };
})();

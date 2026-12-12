// ClassPulse v33.5.1 — "Close what was left open": tests, sessions and attendance of all my classes, in one click each.
(window.CP_FILES = window.CP_FILES || {})["v3351.js"] = "33.5"; // file version, checked by common.js
// A session in progress (today, not ended, end time not passed) is never touched: the server leaves it alone.
(function () {
  const LABELS = {
    quizzes: ["Close open tests", "test(s) still open"],
    sessions: ["End open sessions", "session(s) not ended"],
    attendance: ["Close open attendance", "attendance still open"],
  };
  const CONFIRM = {
    quizzes: "Close every test still open in your classes (sessions in progress now are not touched)?\nAnswers and marks are kept.",
    sessions: "End every session not ended in your classes (sessions in progress now are not touched)?\nTheir attendance, running tests and demos are closed too. Nothing is deleted.",
    attendance: "Close every attendance still open in your classes (sessions in progress now are not touched)?",
  };

  function host() {
    let box = document.getElementById("cleanupCard");
    if (box) return box;
    const anchor = document.getElementById("sessionsAlerts");
    if (!anchor) return null;
    box = document.createElement("div");
    box.id = "cleanupCard";
    box.className = "cleanup-card";
    box.style.cssText = "border:1px solid var(--line, #d9dee7);border-radius:10px;padding:10px 12px;margin:8px 0;";
    anchor.parentNode.insertBefore(box, anchor);
    return box;
  }

  async function refresh() {
    const box = host();
    if (!box) return;
    let counts;
    try { counts = await rpc("t_open_counts", {}); } catch (e) { box.innerHTML = ""; return; }
    const total = counts.quizzes + counts.sessions + counts.attendance;
    box.innerHTML = `<div class="card-head wrap" style="gap:8px;align-items:center">
        <strong>Left open in my classes</strong>
        <span class="muted small-t">${total === 0 ? "nothing: all clean" : "sessions in progress now are not counted"}</span>
        <span class="grow"></span>
        ${["quizzes", "sessions", "attendance"].map((k) =>
          `<button class="btn ${counts[k] ? "" : "sec"} sm" data-close="${k}" ${counts[k] ? "" : "disabled"}>${LABELS[k][0]} (${counts[k]})</button>`).join("")}
      </div>`;
    box.querySelectorAll("[data-close]").forEach((b) => b.addEventListener("click", () => closeAll(b.dataset.close, counts[b.dataset.close])));
  }

  async function closeAll(what, count) {
    if (!count) return;
    if (!confirm(`${CONFIRM[what]}\n\n${count} ${LABELS[what][1]}.`)) return;
    try {
      const r = await rpc("t_close_all", { p_what: what });
      toast(`${r.closed} ${LABELS[what][1].replace("still open", "closed").replace("not ended", "ended")}`, "ok");
    } catch (e) {
      toast(e.message || String(e), "error");
    }
    await refresh();
    if (typeof loadSessions === "function") { try { await loadSessions(); } catch (e) { /* the table refreshes later */ } }
  }

  // refresh when the Sessions tab is shown, and once at start
  document.addEventListener("click", (ev) => {
    const t = ev.target.closest && ev.target.closest('[data-tab="sessions"], [data-space="class"]');
    if (t) setTimeout(refresh, 300);
  });
  window.cpRefreshCleanup = refresh;
  setTimeout(refresh, 1500);
})();

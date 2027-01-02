(window.CP_FILES = window.CP_FILES || {})["v44_subtabs.js"] = "33.5"; // file version, checked by the page (same number as the other files)
// v44: sub-tabs inside the long pages of the Evaluation space (Mini-project, Remote quiz), like the pages of Results.
// The pages are still drawn by their own code (v3347.js, v336.js, remote_t.js); this file only sorts their cards into sub-tabs
// after each drawing: a card that is not in a sub-tab stays always visible (the head of the page).
(function () {
  const store = (k, v) => { try { if (v === undefined) return localStorage.getItem(k); localStorage.setItem(k, v); } catch (e) { /* private window */ } return null; };
  const h = (card) => ((card.querySelector("h2, h3") || {}).textContent || "").trim().toLowerCase();

  // each view: when it applies, and the sub-tab of each card (null = always visible)
  const VIEWS = {
    mpBox: [{
      key: "cp_sub_mp",
      when: (box) => !!box.querySelector("#mpSearch"),
      subs: [["checks", "Checks"], ["lot3", "Test, video and oral"]],
      of: (card) => (card.id === "l3tCard" ? "lot3" : card.querySelector("#mpSearch") ? "checks" : null),
    }],
    rqBox: [{
      key: "cp_sub_rq_list",
      when: (box) => !box.querySelector("#rqBack") && box.querySelectorAll(":scope > .card").length > 1,
      subs: [["sent", "Quizzes sent"], ["new", "New quiz"]],
      of: (card) => (h(card).startsWith("new remote quiz") ? "new" : h(card).startsWith("remote quizzes") ? "sent" : null),
    }, {
      key: "cp_sub_rq_res",
      when: (box) => !!box.querySelector("#rqBack"),
      subs: [["students", "Students"], ["questions", "Questions"], ["settings", "Settings"]],
      of: (card) => (card.querySelector("#rqBack") ? null : h(card) === "students" ? "students" : h(card) === "questions" ? "questions" : h(card) === "settings" ? "settings" : null),
    }],
  };

  function apply(box) {
    const view = (VIEWS[box.id] || []).find((v) => v.when(box));
    const old = box.querySelector(":scope > .cp-subbar");
    const cards = [...box.querySelectorAll(":scope > .card")];
    if (!view) { if (old) old.remove(); cards.forEach((c) => c.classList.remove("cp-sub-off")); return; }
    cards.forEach((c) => { c.dataset.cpsub = view.of(c) || ""; });
    const present = view.subs.filter(([id]) => cards.some((c) => c.dataset.cpsub === id));
    if (present.length < 2) { if (old) old.remove(); cards.forEach((c) => c.classList.remove("cp-sub-off")); return; }
    let cur = store(view.key);
    if (!present.some(([id]) => id === cur)) cur = present[0][0];
    let bar = old;
    if (!bar || bar.dataset.view !== view.key || bar.dataset.subs !== present.map((x) => x[0]).join(",")) {
      if (bar) bar.remove();
      bar = document.createElement("div");
      bar.className = "card-head wrap cp-subbar"; bar.dataset.view = view.key; bar.dataset.subs = present.map((x) => x[0]).join(",");
      bar.innerHTML = present.map(([id, label]) => `<button class="tabbtn" type="button" data-cpsub="${id}">${label}</button>`).join("");
      // the bar goes after the head of the page (the cards always visible), before the first card of a sub-tab
      const first = cards.find((c) => c.dataset.cpsub);
      box.insertBefore(bar, first || null);
      bar.querySelectorAll("[data-cpsub]").forEach((b) => b.onclick = () => { store(view.key, b.dataset.cpsub); show(box, b.dataset.cpsub); });
    } else {
      const first = cards.find((c) => c.dataset.cpsub);
      if (first && bar.nextElementSibling !== first) box.insertBefore(bar, first);
    }
    show(box, cur);
  }

  function show(box, cur) {
    box.querySelectorAll(":scope > .cp-subbar [data-cpsub]").forEach((b) => b.classList.toggle("on", b.dataset.cpsub === cur));
    box.querySelectorAll(":scope > .card").forEach((c) => c.classList.toggle("cp-sub-off", !!c.dataset.cpsub && c.dataset.cpsub !== cur));
    if (typeof navTitle === "function") navTitle();
  }

  Object.keys(VIEWS).forEach((id) => {
    const box = document.getElementById(id);
    if (!box) return;
    let busy = false;
    new MutationObserver(() => { if (busy) return; busy = true; try { apply(box); } finally { Promise.resolve().then(() => { busy = false; }); } })
      .observe(box, { childList: true });
    apply(box);
  });

  // the title « Evaluation › Mini-project › Checks »
  if (typeof navTitle === "function") {
    const base = navTitle;
    // eslint-disable-next-line no-global-assign
    navTitle = function () {
      base();
      if (typeof activeTab === "undefined" || (activeTab !== "miniproject" && activeTab !== "remote")) return;
      const b = document.querySelector(`#tab-${activeTab} .cp-subbar .tabbtn.on`);
      const sub = document.getElementById("crumbSub"), sep = document.getElementById("crumbSep2");
      if (sub && b) { sub.textContent = b.textContent; if (sep) sep.classList.remove("hidden"); }
    };
  }
})();

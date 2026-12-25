(window.CP_FILES = window.CP_FILES || {})["mp_lot3.js"] = "33.5"; // file version, checked by the page
// v37.1: questions_hidden (teacher moved the 7 questions to a separate timed quiz) hides the Questions block.
// v33.6 (lot 3): the end of the mini-project on the student page (loaded after miniproject.js, which it does not change).
// - « Demo video »: the student gives the link of his video (Google Drive or YouTube); ClassPulse checks that it is public;
// - « Graded test » (when the teacher has set its window): 2 attempts of checks 1-13 (each check counts its best result),
//   check 14 « data kept after a restart » in two steps (2 attempts), the 7 individual questions (answers can be changed until the end);
// - before the test: check 14 for practice (no mark), one every 10 minutes.
// No mark is shown here.

Object.assign(ERROR_MESSAGES, {
  MP_TEST_CLOSED: "The graded test is not open now.",
  MP_NO_ATTEMPT_LEFT: "You have used your 2 attempts.",
  MP_NOT_FOR_VARIANT: "Check 14 is not asked to the variant this year.",
  MP_NO_REBOOT: "Start check 14 (step 1) first.",
  MP_NO_VIDEO: "Save the link of your video first.",
  MP_TOO_SOON_VIDEO: "The link was checked a few seconds ago: wait a little.",
  MP_VIDEO_LINK: "Give a Google Drive or YouTube link that starts with https://",
  MP_CLOSED: "The mini-project is over.",
  MP_BAD_KIND: "Unknown request.",
});

let L3 = null, l3Poll = null, l3Again = null;

const l3Base = mpRender;
// eslint-disable-next-line no-global-assign
mpRender = function () {
  l3Base();
  const box = document.createElement("div"); box.id = "l3Box";
  $("view").appendChild(box);
  if (L3) l3Render(); else l3Load();
};

async function l3Load() {
  try { L3 = await rpc("s_mp_lot3", { p_device: mpToken }); } catch (e) { return; }
  if (!L3) return;
  mpClockGap = new Date(L3.now).getTime() - Date.now();
  l3Render();
  l3Follow();
}

const l3Now = () => Date.now() + mpClockGap;
const l3LastReboot = () => (L3.reboots || []).slice(-1)[0] || null;
const l3Busy = () => (L3.tests || []).some((r) => r.status === "running") || (L3.reboots || []).some((r) => r.status === "running");

function l3VideoCard() {
  const c = L3.video_check || "";
  const tag = (color, text) => `<span style="font-weight:600;color:${color}">${text}</span>`;
  const state = !L3.video_url ? "" : c === "public" ? tag("#2E7D4F", "✓ public")
    : c === "private" ? tag("#B83227", "✗ private: share it with « Anyone with the link »")
    : c === "not_found" ? tag("#B83227", "✗ not found")
    : c ? tag("#555", "not checked (" + esc(c.replace(/^error: /, "")) + ")") : tag("#555", "checking…");
  return `<div class="card s-card"><h2>🎬 Demo video</h2>
    <p class="mp-note">4 to 6 minutes, your screen and your voice. Follow this plan:</p>
    <ol class="small-t" style="margin:4px 0 8px 18px;padding:0">
      <li>your architecture in 30 seconds;</li>
      <li><code>docker ps</code> or <code>systemctl status</code>: the services that run;</li>
      <li>your API open in the browser, with your personal code visible;</li>
      <li>a live test: you publish a value and show it arrive in <code>recent</code>;</li>
      <li>the alert raised, then cleared;</li>
      <li>one security point you set up.</li></ol>
    <label>Link of the video (Google Drive or YouTube)<input id="l3Video" type="url" autocomplete="off" autocapitalize="off" spellcheck="false"
      placeholder="https://drive.google.com/file/d/…/view" value="${esc(L3.video_url || "")}"></label>
    <div class="row" style="gap:8px;align-items:center;flex-wrap:wrap"><button id="l3VideoSave" class="green">Save the link</button>
      ${L3.video_url ? `<button id="l3VideoCheck" class="secondary">Check the link</button>` : ""} ${state}</div>
    <p class="mp-note">On Google Drive: Share → General access → « Anyone with the link ». ${L3.video_at ? "Saved " + esc(mpTime(L3.video_at)) + "." : ""}</p></div>`;
}

function l3RebootBlock(graded) {
  const r = l3LastReboot();
  const left = L3.reboot_left;
  if (!L3.reboot_applies) return `<p class="mp-note">Check 14 is not asked to the variant.</p>`;
  const how = mpData.variant ? "restart your containers (<code>docker compose restart</code>) or your machine"
    : "restart your VM (<code>sudo reboot</code>, or Restart in the Azure portal)";
  const own = r && (graded ? r.kind === "reboot" : true);
  let html = `<h3 style="margin:10px 0 4px">14. Your data survive a restart${graded ? "" : " (practice, no mark)"}</h3>
    <p class="mp-note">Step 1: ClassPulse reads your API and publishes a message. Step 2: you ${how}; when it is back, you press « I have restarted ».
    ClassPulse then checks that <code>uptime_s</code> started again and that the message of step 1 is still in <code>recent</code>.</p>`;
  if (own && r.status === "running" && !r.polling_since) html += `<p class="mp-run">Step 1: ClassPulse reads your API and publishes its message (about 1 minute)…</p>`;
  else if (own && r.status === "waiting" && !r.polling_since) html += `<p><strong>Step 1 done.</strong> Now ${how}. Wait until your API answers again, then press the button (within 30 minutes).</p>
      <button id="l3RebootGo" class="s-big">I have restarted</button>`;
  else if (own && (r.status === "running" || r.status === "waiting") && r.polling_since) html += `<p class="mp-run">ClassPulse waits for your API (up to 5 minutes after you pressed the button)…</p>
      ${r.note ? `<p class="mp-note">Last reading: ${esc(r.note)}</p>` : ""}`;
  else {
    if (own && r.status === "done" && r.results && r.results[0]) {
      const x = r.results[0];
      html += `<p>${x.ok ? "✅" : "❌"} ${esc(x.detail || "")} <span class="mp-note">${esc(mpTime(r.started_at))}</span></p>`;
    }
    if (graded && left <= 0) html += `<p class="mp-note">You have used your 2 attempts of check 14.</p>`;
    else html += `<button id="l3Reboot" class="${graded ? "s-big" : "secondary"}">${graded ? `Start check 14 · attempt ${3 - left} of 2` : "Practice check 14"}</button>`;
  }
  return html;
}

function l3TestCard() {
  if (!L3.test_start) return "";
  const now = l3Now(), start = new Date(L3.test_start).getTime(), end = new Date(L3.test_end).getTime();
  const when = `from ${esc(mpTime(L3.test_start))} to ${esc(mpTime(L3.test_end))}`;
  if (now < start) {
    return `<div class="card s-card"><h2>📝 Graded test</h2><p>The graded test is open ${when}. You will have 2 attempts: each check counts its best result.
      ${L3.questions_hidden ? "" : "You will also answer 7 questions computed from your own settings."}</p>${l3RebootBlock(false)}</div>`;
  }
  const tests = L3.tests || [];
  const run = tests.filter((r) => r.status === "running")[0];
  const q = L3.questions || [], a = L3.answers || {};
  const open = now < end;
  return `<div class="card s-card"><h2>📝 Graded test</h2>
    <p class="mp-note">${open ? `Open ${when}.` : `Closed since ${esc(mpTime(L3.test_end))}.`} Checks 1 to 13: 2 attempts, each check counts its best result. Your sensor must be running.</p>
    ${tests.map((r, i) => `<details ${i === tests.length - 1 ? "open" : ""}><summary><strong>Attempt ${i + 1}</strong> · ${esc(mpTime(r.started_at))}${r.status === "error" ? " · failed on our side, not counted" : ""}</summary>${mpResultsHtml(r)}</details>`).join("")}
    ${open ? (run ? `<p class="mp-run">Attempt running (about 2 minutes)…</p>`
      : L3.test_left > 0 ? `<button id="l3Test" class="s-big">Start attempt ${3 - L3.test_left} of 2</button>` : `<p class="mp-note">You have used your 2 attempts.</p>`) : ""}
    ${open ? l3RebootBlock(true) : ""}
    ${L3.questions_hidden ? "" : `<h3 style="margin:12px 0 4px">Questions</h3>
    <p class="mp-note">Computed from your own settings. A comma or a point for decimals. ${open ? "You can change your answers until the end of the test." : ""}</p>`}
    ${q.map((x) => `<label class="small-t" style="display:block;margin-top:8px"><strong>${x.id}.</strong> ${esc(x.text)}
      <span style="display:flex;gap:6px;align-items:center"><input data-l3q="${x.id}" inputmode="decimal" autocomplete="off" style="max-width:180px"
        value="${esc(a[x.id] || "")}" ${open ? "" : "disabled"}> <span class="muted">${esc(x.unit)}</span></span></label>`).join("")}
    ${open && q.length ? `<button id="l3Answers" class="green" style="margin-top:10px">Save my answers</button>` : ""}
    ${L3.answers_at ? `<p class="mp-note">Answers saved ${esc(mpTime(L3.answers_at))}.</p>` : ""}
  </div>`;
}

function l3Render() {
  const box = $("l3Box"); if (!box || !L3) return;
  const keep = {}; box.querySelectorAll("[data-l3q]").forEach((i) => { keep[i.dataset.l3q] = i.value; });
  const v = $("l3Video") ? $("l3Video").value : null;
  const testCard = l3TestCard();
  const practice = !L3.test_start && (!L3.phase3_end || l3Now() < new Date(L3.phase3_end).getTime());
  box.innerHTML = l3VideoCard() + testCard + (practice && L3.reboot_applies !== false
    ? `<div class="card s-card"><h2>Check 14 · practice</h2>${l3RebootBlock(false)}</div>` : "");
  // typing is not lost when the card is drawn again
  box.querySelectorAll("[data-l3q]").forEach((i) => { if (keep[i.dataset.l3q] != null) i.value = keep[i.dataset.l3q]; });
  if (v !== null && $("l3Video")) $("l3Video").value = v;
  $("l3VideoSave").onclick = l3SaveVideo;
  if ($("l3VideoCheck")) $("l3VideoCheck").onclick = l3CheckVideo;
  if ($("l3Test")) $("l3Test").onclick = () => l3Start("test", "l3Test");
  if ($("l3Reboot")) $("l3Reboot").onclick = () => l3Start(L3.test_open ? "reboot" : "reboot_self", "l3Reboot");
  if ($("l3RebootGo")) $("l3RebootGo").onclick = () => l3Start("reboot_go", "l3RebootGo");
  if ($("l3Answers")) $("l3Answers").onclick = l3SaveAnswers;
}

async function l3SaveVideo() {
  const b = $("l3VideoSave"); b.disabled = true;
  try {
    const r = await rpc("s_mp_set_video", { p_device: mpToken, p_url: $("l3Video").value.trim() });
    toast(r.video_url ? "Link saved." : "Link removed.", "ok");
    if (r.video_url && r.video_url !== L3.video_url) { L3.video_url = r.video_url; L3.video_check = ""; await l3CheckVideo(true); }
    await l3Load();
  } catch (e) { toast(e.message, "error"); b.disabled = false; }
}
async function l3CheckVideo(quiet) {
  try { await mpInvoke({ device: mpToken, kind: "video" }); }
  catch (e) { if (quiet !== true) toast(e.message, "error"); return; }
  setTimeout(l3Load, 4000);
}

async function l3SaveAnswers() {
  const b = $("l3Answers"); b.disabled = true;
  const a = {}; document.querySelectorAll("[data-l3q]").forEach((i) => { if (i.value.trim()) a[i.dataset.l3q] = i.value.trim(); });
  try { await rpc("s_mp_answers", { p_device: mpToken, p_answers: a }); toast("Answers saved.", "ok"); await l3Load(); }
  catch (e) { toast(e.message, "error"); b.disabled = false; }
}

async function l3Start(kind, btn) {
  if (kind === "test" && !confirm(`Start attempt ${3 - L3.test_left} of 2 now? Your sensor, broker and API must be running.`)) return;
  if (kind === "reboot" && !confirm(`Start check 14, attempt ${3 - L3.reboot_left} of 2? After step 1 you will restart your machine.`)) return;
  if ($(btn)) $(btn).disabled = true;
  try { await mpInvoke({ device: mpToken, kind }); }
  catch (e) { toast(e.message, "error"); await l3Load(); return; }
  await l3Load();
}

// while something runs, the page reads it every 4 seconds; after « I have restarted », it asks again until a decision
function l3Follow() {
  clearTimeout(l3Poll); clearTimeout(l3Again);
  const r = l3LastReboot();
  if (r && r.status === "waiting" && r.polling_since) {
    const since = l3Now() - new Date(r.polling_since).getTime();
    if (since < 300000) { l3Again = setTimeout(() => mpInvoke({ device: mpToken, kind: "reboot_go" }).then(l3Load, l3Load), 3000); return; }
  }
  if (l3Busy()) l3Poll = setTimeout(async () => {
    const before = JSON.stringify([L3.tests, L3.reboots]);
    await l3Load();
    if (L3 && before !== JSON.stringify([L3.tests, L3.reboots]) && !l3Busy()) toast("Check finished.", "ok");
  }, 4000);
}

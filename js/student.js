// ClassPulse - student page.
(window.CP_FILES = window.CP_FILES || {})["student.js"] = "33.5"; // file version, checked by common.js
// Flow: session code -> (first time: registration) -> check-in with the rotating QR code
//       -> whatever the teacher pushes: waiting screen, link, quiz.

const params = new URLSearchParams(window.location.search);
let sessionCode = (params.get("s") || "").toUpperCase();
let attendanceCode = params.get("a");
let sessionInfo = null;     // {class_id, class_name, title}
let deviceToken = null;
let state = null;           // last state returned by s_state
let lastRendered = "";
let channel = null;
let localDeadline = 0;      // Date.now() value at which the current question closes
let selection = [];         // positions selected on screen for the current question
let selectionKey = "";      // quiz id + question index the selection belongs to
let armedQuiz = null;       // quiz id for which the student entered the guarded quiz screen
let sending = false;
let liveNumKey = "", liveNumDraft = "";   // number typed for the current question of a live quiz

// ------------------------------------------------------------------ helpers
function show(viewId) {
  $("viewLive").classList.toggle("hidden", viewId !== "viewLive");
}
function tokenKey() { return "cp_device_" + sessionInfo.class_id; }
function saveToken(token) {
  deviceToken = token;
  try { localStorage.setItem(tokenKey(), token); } catch (e) { /* private mode: token kept in memory only */ }
}
function dropAttendanceCodeFromUrl() {
  // The attendance code expires in seconds: do not keep it in the address bar.
  params.delete("a");
  const q = params.toString();
  history.replaceState(null, "", window.location.pathname + (q ? "?" + q : ""));
}

// ------------------------------------------------------------------ start
// ------------------------------------------------------------------ student space (documents, outside the sessions)
// Every class this phone is registered in keeps a token in localStorage ("cp_device_<class id>").
const DOC_KIND = { course: "Course", tp: "Lab", code: "Code", other: "Document" };
async function renderSpace() {
  const tokens = accountTokens().map((t) => t.token);
  const box = $("spaceBox");
  if (!tokens.length) {
    box.classList.toggle("hidden", !params.has("space"));
    $("spaceList").innerHTML = `<p class="muted">This device is not signed in.</p><a href="index.html"><button style="width:100%">Sign in or register</button></a>`;
    return;
  }
  const blocks = [];
  for (const token of tokens) {
    try {
      const sp = await rpc("s_space", { p_device: token });
      if (sp.docs.length === 0) continue;                 // a class with nothing to show is not listed
      blocks.push(`<div class="space-class"><h3>${esc(sp.class_name)}</h3>` + (
        sp.docs.map((d) => `<a class="space-doc" href="${esc(d.stored ? "doc.html?d=" + d.id + "&c=" + sp.class_id : new URL(d.url, location.href).href)}" ${d.stored ? "" : 'target="_blank" rel="noopener"'}>
          <span class="k ${esc(d.kind)}">${DOC_KIND[d.kind] || "Document"}</span><span>${esc(d.title)}</span></a>`).join("")) + `</div>`);
    } catch (e) { /* token of a deleted class: ignore */ }
  }
  $("spaceList").innerHTML = blocks.join("") || `<p class="muted">No document yet.</p>`;
  box.classList.remove("hidden");
}

async function start() {
  if (params.has("space")) $("spaceBox").open = true;
  renderSpace();
  setInterval(renderSpace, 60000);   // v25: a document made visible during the session appears without signing in again
  // old registration links (?reg=...) and a page opened without a session: everything starts from the home page
  if (params.has("checkin")) { startCheckinHome(); return; }
  if (params.get("reg") || (!sessionCode && !params.has("space"))) { location.replace("index.html"); return; }
  if (!sessionCode) return;
  try {
    sessionInfo = await rpc("s_session_info", { p_code: sessionCode });
  } catch (e) {
    toast(e.message, "error");
    setTimeout(() => location.replace("index.html"), 2500);
    return;
  }
  // remembered for the protected demos: they open only for a phone checked in this session
  try { localStorage.setItem("cp_last_session", sessionCode); } catch (e) { /* private mode */ }
  if ("serviceWorker" in navigator) navigator.serviceWorker.register("sw-demos.js", { scope: "./d/" }).catch(() => {});
  $("brand").textContent = sessionInfo.class_name;
  $("sessionLine").textContent = sessionInfo.title;
  try { deviceToken = localStorage.getItem(tokenKey()) || localStorage.getItem("cp_reader_" + sessionInfo.class_id); } catch (e) { deviceToken = null; }
  if (cpInAppBrowser()) cpOpenInBrowserBanner();   // v33.4.3
  // v22: there is one place to sign in or register, the home page. It sends the phone back here afterwards.
  if (!deviceToken) { goSignIn(); return; }
  if (params.get("checked")) { showCheckinResult(params.get("checked")); params.delete("checked"); dropAttendanceCodeFromUrl(); }
  await deviceGate();
}

// ------------------------------------------------------------------ class device (v24)
// The first device used in a session becomes the class device. Another device must be allowed by the teacher:
// for this session only, or as the new class device.
let gateTimer = null;
async function deviceGate() {
  let claim;
  try { claim = await rpc("s_claim_device", { p_token: deviceToken, p_kind: deviceKind() }); }
  catch (e) {
    if (e.code === "UNKNOWN_DEVICE") { forgetDevice(); return; }
    toast(e.message, "error"); return;
  }
  if (claim.linked) { promoteToken(sessionInfo.class_id); await afterIdentified(); return; }
  // not the class device: maybe already allowed for this session
  try { await rpc("s_state", { p_device: deviceToken, p_code: sessionCode }); await afterIdentified(); return; }
  catch (e) { if (e.code !== "UNKNOWN_DEVICE") { toast(e.message, "error"); return; } }
  gateLinkedAt = claim.device_linked_at || null;
  renderDeviceGate(claim.device_kind || "device", "none");
}
let gateLinkedAt = null;
// v25: day AND time the class device was linked, so that the student knows for sure which device it is
function linkedOn(t) {
  return t ? new Date(t).toLocaleString([], { weekday: "long", day: "2-digit", month: "long", year: "numeric", hour: "2-digit", minute: "2-digit" }) : "";
}
// v33.2: right after a device request, on the device that asks: « Tell me on this device when the teacher answers »
function offerDeviceNotif() {
  const ok = typeof CONFIG !== "undefined" && CONFIG.vapidPublicKey && "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;
  if (!ok || Notification.permission === "denied") return;
  const live = $("viewLive");
  const box = document.createElement("div");
  box.className = "card"; box.id = "devNotifBox";
  box.innerHTML = Notification.permission === "granted" ? `<p class="muted" id="devNotifTxt">🔔 Notifications on: you will be told on this device when the teacher answers.</p>`
    : `<p><strong>🔔 Be told on this device when the teacher answers?</strong></p><p class="muted">Useful if you close this page: a notification arrives (and a reminder tomorrow).</p>
       <button id="devNotifOn" class="green" style="width:100%">Turn on the notifications</button><p class="muted hidden" id="devNotifTxt"></p>`;
  live.appendChild(box);
  const sub = async () => {
    try {
      const reg = await navigator.serviceWorker.register("sw-push.js", { scope: "./" });
      await navigator.serviceWorker.ready;
      let s = await reg.pushManager.getSubscription();
      if (!s) {
        const b = CONFIG.vapidPublicKey, pad = "=".repeat((4 - (b.length % 4)) % 4), raw = atob((b + pad).replace(/-/g, "+").replace(/_/g, "/"));
        s = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: Uint8Array.from([...raw].map((c) => c.charCodeAt(0))) });
      }
      const j = s.toJSON();
      await rpc("s_push_subscribe", { p_device: deviceToken, p_endpoint: j.endpoint, p_p256dh: j.keys.p256dh, p_auth: j.keys.auth });
      return true;
    } catch (e) { return false; }
  };
  if (Notification.permission === "granted") { sub(); return; }
  $("devNotifOn").onclick = async () => {
    const perm = await Notification.requestPermission();
    const t = $("devNotifTxt"); t.classList.remove("hidden"); $("devNotifOn").classList.add("hidden");
    t.textContent = perm === "granted" && await sub() ? "🔔 Done: you will be told on this device." : "Notifications refused by the browser: keep this page open.";
  };
}
function renderDeviceGate(otherKind, status) {
  show("viewLive");
  $("presence").innerHTML = '<span class="badge no">Not your class device</span>';
  const live = $("viewLive");
  if (status === "pending") {
    live.innerHTML = bigStatus("⏳", "Waiting for the teacher", "Your request is on his screen. Keep this page open.") +
      `<button id="gateCancel" class="secondary" style="width:100%">Cancel and go back to the home page</button>`;
    $("gateCancel").onclick = () => { location.href = "index.html"; };
    return;
  }
  live.innerHTML = bigStatus("📵", "This device is not your class device",
      `Attendance and quizzes are done with your class device (your ${esc(otherKind)}${gateLinkedAt ? `, linked on <strong>${esc(linkedOn(gateLinkedAt))}</strong>` : ""}).` +
      (status === "refused" ? "<br><strong>Your last request was refused.</strong>" : "")) +
    `<div class="card"><p><strong>You do not have your class device today?</strong></p>
       <button id="gateSession" class="orange" style="width:100%">Ask to use this device for this session only</button>
       <p style="margin-top:14px"><strong>You changed your device?</strong></p>
       <button id="gateReplace" class="secondary" style="width:100%">Ask to make this device my class device</button>
       <p class="muted" style="margin-top:12px">The teacher (or the assistant) accepts on his screen. Your documents stay available on every device.</p></div>`;
  const ask = async (kind) => {
    try {
      await rpc("s_device_request", { p_token: deviceToken, p_code: sessionCode, p_kind: kind, p_device_kind: deviceKind() });
      renderDeviceGate(otherKind, "pending");
      offerDeviceNotif();   // v33.2
      clearInterval(gateTimer);
      gateTimer = setInterval(async () => {
        let st;
        try { st = await rpc("s_device_state", { p_token: deviceToken, p_code: sessionCode }); } catch (e) { return; }
        if (st.status === "pending") return;
        clearInterval(gateTimer);
        if (st.status === "accepted") {
          if (st.linked) promoteToken(sessionInfo.class_id);
          toast("The teacher allowed this device.", "ok");
          await afterIdentified();
        } else renderDeviceGate(otherKind, "refused");
      }, 3000);
    } catch (e) { toast(e.message, "error"); }
  };
  $("gateSession").onclick = () => ask("session");
  $("gateReplace").onclick = () => ask("replace");
}

async function afterIdentified() {
  if (attendanceCode) {
    try {
      const result = await rpc("s_checkin", { p_device: deviceToken, p_code: sessionCode, p_att_code: attendanceCode });
      showCheckinResult(result);
    } catch (e) {
      if (e.code === "UNKNOWN_DEVICE") { forgetDevice(); return; }
      toast(e.message, "error");
    }
    attendanceCode = null;
    dropAttendanceCodeFromUrl();
  }
  show("viewLive");
  channel = liveChannel(sessionCode, fetchState);
  await fetchState();
  pollLoop();
  setInterval(tick, 250);
}

function goSignIn() {
  const q = "s=" + sessionCode + (attendanceCode ? "&a=" + attendanceCode : "");
  location.replace("index.html?next=" + encodeURIComponent(q));
}

function forgetDevice() {
  try { localStorage.removeItem(tokenKey()); localStorage.removeItem("cp_reader_" + sessionInfo.class_id); } catch (e) { /* ignore */ }
  deviceToken = null;
  toast("This phone is not linked to your account anymore. Sign in again.", "error");
  setTimeout(goSignIn, 1500);
}

// Optional position check: sent after a successful check-in, never before (the code would expire).
let positionSent = false;
function sendPositionIfAsked(result) {
  const asked = (state && state.check_location) || (sessionInfo && sessionInfo.check_location);
  if (!asked || positionSent || !(result === "PRESENT" || result === "ALREADY_PRESENT") || !navigator.geolocation) return;
  positionSent = true;
  navigator.geolocation.getCurrentPosition(
    (pos) => rpc("s_report_position", { p_device: deviceToken, p_code: sessionCode,
      p_lat: pos.coords.latitude, p_lon: pos.coords.longitude, p_acc: pos.coords.accuracy }).catch(() => {}),
    () => toast("Position not shared: the teacher will see it in the attendance list.", "error"),
    { enableHighAccuracy: true, timeout: 20000, maximumAge: 60000 });
}

function showCheckinResult(result) {
  sendPositionIfAsked(result);
  const messages = {
    PRESENT: ["You are checked in. Welcome!", "ok"],
    ALREADY_PRESENT: ["You were already checked in.", "ok"],
    ATTENDANCE_CLOSED: ["Attendance is closed.", "error"],
    CODE_EXPIRED: ["This QR code has expired. Scan the one on the screen again.", "error"],
    DEVICE_ALREADY_USED: ["This phone already checked in another student in this session. The teacher has been told: ask him.", "error"],
    OTHER_GROUP: ["This session is for another group. The teacher has been told: wait, he can let you in.", "error"],
  };
  const m = messages[result] || [result, ""];
  toast(m[0], m[1]);
}

function pollLoop() {
  // Always poll every few seconds: the live channel (instant update) is not reliable on every network,
  // and a phone that misses "show the rules" would only see the quiz once the timer is already running.
  // v29: every 3 s during a quiz; every 10 s otherwise (the live channel already brings changes at once). Saves the
  // monthly traffic of the free database plan.
  const q = state && state.quiz;
  const inQuiz = q && ["lobby", "question", "reveal", "self"].includes(q.phase);
  // Only when the live channel is connected: it brings every change at once, polling is just a safety net.
  const live = channel && channel.connected;
  let delay = inQuiz || !live ? 3000 : (document.visibilityState === "hidden" ? 20000 : 10000);
  // v33.4.1: when the server does not answer, wait longer each time (never more than 30 s), with a random part so that
  // 80 phones do not all come back at the same second: an overloaded server gets the time to recover.
  if (pollFails) delay = Math.min(30000, Math.max(delay, 2000 * 2 ** pollFails)) * (0.75 + Math.random() / 2);
  setTimeout(async () => { await fetchState(true); pollLoop(); }, delay);
}

// ------------------------------------------------------------------ check-in from the home page (no session known yet)
// The phone scans the QR code of the screen, or types the attendance code: the session is found from the code.
function startCheckinHome() {
  if (!accountTokens().length) { location.replace("index.html"); return; }
  $("brand").textContent = "Check in";
  show("viewLive");
  renderCheckinHome();
}
function checkinBoxHtml(label) {
  return `<div class="checkin-choice"><button id="scanBtn" class="orange">📷 Scan the QR code</button>
        <button id="typeBtn" class="secondary">⌨ Type the code</button></div>
      <div id="scanBox" class="card scanner hidden"><video id="scanVideo" playsinline muted></video>
        <p class="muted" id="scanMsg">Point the camera at the QR code of the screen.</p><button id="scanStop" class="secondary" style="width:100%">Cancel</button></div>
      <div id="typeBox" class="card hidden"><label for="attInput">${label}</label>
        <input id="attInput" maxlength="6" autocomplete="off" style="text-transform:uppercase;font-size:22px;letter-spacing:4px">
        <button id="attBtn" style="margin-top:10px;width:100%">Check in</button></div>`;
}
function wireCheckinBox(onCancel) {
  $("scanBtn").onclick = startScan;
  $("scanStop").onclick = () => { stopScan(); onCancel(); };
  $("typeBtn").onclick = () => { $("typeBox").classList.remove("hidden"); $("attInput").focus(); };
  $("attBtn").onclick = () => checkinWith($("attInput").value);
}
function renderCheckinHome() {
  $("viewLive").innerHTML = bigStatus("📷", "Check in", "Scan the QR code shown by the teacher, or type the attendance code written under it.") +
    checkinBoxHtml("Attendance code given by the teacher");
  wireCheckinBox(renderCheckinHome);
}
// Finds the session from what was scanned or typed, then opens it (the check-in is done there).
async function checkinFromHome(text) {
  const raw = String(text || "").trim();
  const s = raw.match(/[?&]s=([A-Za-z0-9]+)/), a = raw.match(/[?&]a=([A-Za-z0-9]+)/);
  if (s) { location.href = "student.html?s=" + s[1].toUpperCase() + (a ? "&a=" + a[1].toUpperCase() : ""); return true; }
  const code = (a ? a[1] : raw).toUpperCase();
  if (!/^[A-Z0-9]{4,8}$/.test(code)) { toast("This is not a ClassPulse attendance code.", "error"); return false; }
  for (const t of accountTokens()) {
    try {
      const found = await rpc("s_find_session", { p_device: t.token, p_att_code: code });
      if (found) { location.href = "student.html?s=" + found.code + "&a=" + code; return true; }
    } catch (e) { /* next course */ }
  }
  toast("No open attendance of your courses has this code. Check the code on the screen.", "error");
  return false;
}

// ------------------------------------------------------------------ state
// v28.2: a banner when the phone has had no answer from the server for 7 s (it used to stay frozen without a word).
setInterval(() => {
  const b = $("netBanner");
  if (!b || !deviceToken || !sessionInfo) return;
  const lastOk = CP_NET.lastOk || 0, lost = Date.now() - lastOk > 7000 && (CP_NET.lastFail || 0) > lastOk - 1000;
  b.classList.toggle("hidden", !lost);
}, 1000);
// v28.2: an answer that could not reach the server is sent again while the question is still open.
function retryOnNetwork(e, again) {
  if (!e || !e.network) return false;
  if (state && state.quiz && state.quiz.phase === "question" && localDeadline + 3000 < Date.now()) return false;
  setTimeout(again, 1500);
  return true;
}
let pollFails = 0;   // v33.4.1: failed polls in a row (the next poll waits longer: 2, 4, 8 … 30 s)
let stateFullAt = 0;
async function fetchState(fromPoll) {
  if (!deviceToken) return;
  // v33.4.1: a regular poll outside a running quiz first asks one number (the version of the session); the whole
  // screen is loaded only when it changed, or every 30 s. On 11/11, 80 phones loaded everything every few seconds.
  const q0 = state && state.quiz, running = q0 && ["lobby", "question", "reveal", "self"].includes(q0.phase);
  // v33.7: during a self-paced test the questions do not change: the phone asks the small version number (which also
  // tells the teacher it is still connected) and reloads the whole test only when the teacher changed something,
  // or every 30 s to keep the timer right. Before, 100 phones reloaded the whole test (about 15 KB) every 3 s.
  const selfPaced = running && q0.phase === "self";
  if (fromPoll && state && (!running || selfPaced) && Date.now() - stateFullAt < 30000) {
    try {
      const v = selfPaced
        ? await rpc("s_poll", { p_device: deviceToken, p_code: sessionCode })
        : await rpc("s_state_version", { p_code: sessionCode });
      pollFails = 0;
      if (v != null && String(v) === String(state.version)) return;
    } catch (e) { pollFails++; return; }
  }
  try {
    state = await rpc("s_state", { p_device: deviceToken, p_code: sessionCode });
    pollFails = 0; stateFullAt = Date.now();
    selfTimerSync();   // v33.5.2
  } catch (e) {
    if (e.code === "UNKNOWN_DEVICE") { forgetDevice(); return; }
    pollFails++;
    return; // network hiccup: keep the last screen, retry at next poll
  }
  // v33.3: the quiz of another pass (another sub-group): a line, never the questions
  state.otherPass = state.quiz && state.quiz.other_pass ? state.quiz : null;
  if (state.otherPass) state.quiz = null;
  const q = state.quiz;
  if (q && q.phase === "question") localDeadline = Date.now() + q.remaining_ms;
  // After a leave, if the report could not be confirmed, send it again. v28: with the time of the leave, so that the
  // server ignores it when the first report did arrive (or the teacher unlocked the student since): no second lock.
  const pending = sessionStorage.getItem("cp_pending_leave");
  sessionStorage.removeItem("cp_pending_leave");
  if (pending && q && !q.locked) {
    const [pQuiz, pAt] = pending.split("@");
    if (q.quiz_id === pQuiz) sendLeave(pQuiz, "late_report@" + (pAt || Date.now()));
  }
  if (!q || q.phase === "finished" || q.quiz_id !== armedQuiz) disarm(q);
  // v28: a student who already read the rules of this quiz (back after a lock, a reload, a new sign-in)
  // goes straight to where the class is now. What was asked while he was away is missed.
  if (q && q.ready && !q.locked && armedQuiz !== q.quiz_id && ["lobby", "question", "reveal", "self"].includes(q.phase)) {
    armedQuiz = q.quiz_id;
    autoArmed = true;
    keepScreenOn();
  }
  render();
  updateFullscreenBar();
  // v33.3: the exercises of this session, under the live content (not during a quiz)
  if (window.stuV333) stuV333.live(deviceToken, String(state.version), state.activity === "quiz" && !!state.quiz && state.quiz.phase !== "finished", !!state.ex_open);
}

// v28: after an automatic return to the quiz the browser does not allow full screen without a tap: offer it.
let autoArmed = false;
function updateFullscreenBar() {
  let bar = document.getElementById("fsBar");
  const want = autoArmed && guardActive() && !document.fullscreenElement && document.documentElement.requestFullscreen;
  if (!want) { if (bar) bar.remove(); return; }
  if (!bar) {
    bar = document.createElement("button");
    bar.id = "fsBar"; bar.className = "fs-bar";
    bar.textContent = "⛶ Back to full screen";
    bar.onclick = async () => { try { await document.documentElement.requestFullscreen({ navigationUI: "hide" }); } catch (e) { /* refused */ } updateFullscreenBar(); };
    document.body.appendChild(bar);
  }
}

function render() {
  if (scanning) return;   // do not destroy the camera view
  const typingCode = document.activeElement && document.activeElement.id === "attInput";
  if (typingCode && state && !state.present && state.attendance_open) return;
  const typing = document.activeElement && document.activeElement.classList && document.activeElement.classList.contains("numAnswer");
  if (typing && state && state.quiz && state.quiz.pace === "self" && state.quiz.phase === "self") return;
  if (document.activeElement && document.activeElement.id === "liveNum" && state && state.quiz && state.quiz.phase === "question"
      && liveNumKey === state.quiz.quiz_id + ":" + state.quiz.index) { tick(); return; }
  const snapshot = JSON.stringify([state, selection, armedQuiz]).replace(/"remaining_ms":\d+/, "");
  if (snapshot === lastRendered) return;
  lastRendered = snapshot;

  $("homeLink").classList.toggle("hidden", state.activity === "quiz" && !!state.quiz);
  $("presence").innerHTML = state.present ? '<span class="badge ok">Present</span>' : '<span class="badge no">Not checked in</span>';
  const who = `<p class="muted">${esc(state.student.first_name)} ${esc(state.student.last_name)} · ${esc(state.student.matricule)}</p>`;
  const live = $("viewLive");

  // v33.4: a past session whose attendance the teacher left open (check-in from home): the check-in is still possible
  if (state.ended && !(state.attendance_open && !state.present)) {
    live.innerHTML = who + (state.present && state.attendance_open ? bigStatus("✅", "You are checked in", "This session is over; your check-in is recorded.")
      : bigStatus("⏹", "The session is over", "Thank you. Attendance and quizzes are closed."));
    return;
  }

  if (!state.present && state.attendance_open) {
    live.innerHTML = who + bigStatus("📷", "Check in", (state.att_window_s || 15) >= 3600 ? "Type the attendance code given by the teacher (or shown on your home page)." : `The code on the screen changes every ${state.att_window_s || 15} seconds.`) +
      checkinBoxHtml("Code shown under the QR code");
    wireCheckinBox(() => { lastRendered = ""; render(); });
    return;
  }

  if (state.activity === "quiz" && state.quiz) { renderQuiz(live, who); return; }
  if (state.activity === "quiz" && state.otherPass) {   // v33.3
    live.innerHTML = who + bigStatus("👥", esc(state.otherPass.message || "This quiz is for the group checking in now"),
      "You checked in during another pass of this session. Your own quiz results are in Progress.") + sharedLinksHtml();
    return;
  }
  if (state.activity === "quiz" && !state.present && !state.attendance_open) {
    live.innerHTML = who + bigStatus("⛔", "Quiz in progress", "Only students checked in during this session can take part.");
    return;
  }
  if (state.activity === "link" && state.link_url) {
    live.innerHTML = who + bigStatus("🔗", esc(state.link_label || "Open the link"), "") +
      `<a href="${esc(state.link_url)}" target="_blank" rel="noopener"><button style="width:100%;font-size:20px">Open</button></a>` + sharedLinksHtml();
    return;
  }
  if (state.present) {
    live.innerHTML = who + bigStatus("✅", "You are checked in", "Keep this page open. The next activity will appear here automatically.") + sharedLinksHtml();
  } else {
    live.innerHTML = who + bigStatus("⏳", "Waiting for the teacher", "Attendance is not open yet.");
  }
}

function bigStatus(icon, title, text) {
  return `<div class="big-status"><div class="icon">${icon}</div><div class="title">${title}</div><div class="muted">${text}</div></div>`;
}

// ------------------------------------------------------------------ check-in: in-page QR scanner or typed code
let scanning = false, scanStream = null;

async function checkinWith(text) {
  // Accepts the scanned address (".../student.html?s=ABC123&a=XYZ789") or the code alone.
  if (!sessionCode) return checkinFromHome(text);
  let code = String(text || "").trim();
  const m = code.match(/[?&]a=([A-Za-z0-9]+)/);
  if (m) code = m[1];
  code = code.toUpperCase();
  if (!/^[A-Z0-9]{4,8}$/.test(code)) { toast("This is not a ClassPulse attendance code.", "error"); return false; }
  try {
    const r = await rpc("s_checkin", { p_device: deviceToken, p_code: sessionCode, p_att_code: code });
    showCheckinResult(r);
    if (document.activeElement) document.activeElement.blur();
    lastRendered = "";
    await fetchState();
    return r === "PRESENT" || r === "ALREADY_PRESENT";
  } catch (e) { toast(e.message, "error"); return false; }
}

// jsQR (Apache-2.0) is only downloaded when the phone has no built-in QR decoder.
function loadJsQR() {
  if (window.jsQR) return Promise.resolve();
  return new Promise((ok, ko) => { const sc = document.createElement("script"); sc.src = "lib/jsQR.js"; sc.onload = ok; sc.onerror = ko; document.head.appendChild(sc); });
}

async function startScan() {
  if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
    toast("No camera access in this browser: use 'Type the code'.", "error"); return;
  }
  try {
    scanStream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: "environment" }, audio: false });
  } catch (e) { toast("Camera refused: use 'Type the code', or allow the camera for this site.", "error"); return; }
  scanning = true;
  $("scanBox").classList.remove("hidden");
  $("scanBtn").classList.add("hidden");
  const video = $("scanVideo");
  video.srcObject = scanStream;
  await video.play().catch(() => {});
  let detector = null;
  if ("BarcodeDetector" in window) { try { detector = new BarcodeDetector({ formats: ["qr_code"] }); } catch (e) { detector = null; } }
  if (!detector) { try { await loadJsQR(); } catch (e) { stopScan(); toast("Scanner not available: use 'Type the code'.", "error"); return; } }
  const canvas = document.createElement("canvas"), ctx = canvas.getContext("2d", { willReadFrequently: true });
  const loop = async () => {
    if (!scanning) return;
    let text = null;
    try {
      if (video.readyState >= 2) {
        if (detector) {
          const found = await detector.detect(video);
          if (found.length) text = found[0].rawValue;
        } else {
          canvas.width = video.videoWidth; canvas.height = video.videoHeight;
          ctx.drawImage(video, 0, 0);
          const img = ctx.getImageData(0, 0, canvas.width, canvas.height);
          const found = window.jsQR(img.data, img.width, img.height, { inversionAttempts: "dontInvert" });
          if (found) text = found.data;
        }
      }
    } catch (e) { /* next frame */ }
    if (text) {
      stopScan();
      const ok = await checkinWith(text);
      if (!ok) { if (sessionCode) { lastRendered = ""; render(); } else renderCheckinHome(); }
      return;
    }
    setTimeout(loop, 200);
  };
  loop();
}

function stopScan() {
  scanning = false;
  if (scanStream) { scanStream.getTracks().forEach((t) => t.stop()); scanStream = null; }
}

// ------------------------------------------------------------------ quiz
function rulesFor(q) {
  if (q.kind === "survey") {
    return `<li>This is a <strong>survey</strong>: there is no right or wrong answer and it is <strong>not graded</strong>.</li>
      <li>Answer honestly: the teacher only sees the totals for the class, to improve the course.</li>`;
  }
  const what = !q.graded || q.not_counted ? "This quiz is for practice: it is <strong>not counted</strong> in your marks."
    : q.kind === "test" ? "This is a graded test." : q.kind === "tp" ? "This is the test of the lab session (TP)." : "This quiz counts in your course mark.";
  const scoring = q.scoring === "all"
    ? `<li><strong>All or nothing:</strong> a question gives its points only if you tick exactly all the correct answers.</li>`
    : `<li><strong>Each wrong tick cancels one correct tick.</strong> With 3 correct answers, 1 correct tick gives one third of the points. A question never gives negative points; ticking everything gives 0.</li>`;
  return `<li>${what} Marked out of <strong>${Number(q.total_points)}</strong>${q.per_student ? "; each student has his own questions" : ""}.</li>
    <li><strong>A question may have one or more correct answers.</strong> Tick every answer you think is correct.</li>${scoring}`;
}

// Documents and links shared by the teacher during this session (kept after they were pushed).
// v25: the newest document is marked "new" until the student opens it; the list is the same above a lab test.
function seenKey() { return "cp_seen_links_" + sessionCode; }
function seenLinks() { try { return JSON.parse(localStorage.getItem(seenKey()) || "{}"); } catch (e) { return {}; } }
function markSeen(id, at) { const s = seenLinks(); s[id] = at; try { localStorage.setItem(seenKey(), JSON.stringify(s)); } catch (e) { /* ignore */ } }
function sharedLinksHtml(title) {
  const list = state.shared_links || [];
  if (!list.length) return "";
  const seen = seenLinks();
  return `<div class="card session-docs"><strong>${title || "Documents of this session"}</strong>` +
    list.map((l) => `<p><a href="${esc(l.url)}" target="_blank" rel="noopener" data-link="${l.id}" data-at="${esc(l.at || "")}">${esc(l.label || l.url)}</a>
      ${l.id && seen[l.id] !== l.at ? '<span class="badge new">new</span>' : ""}</p>`).join("") + `</div>`;
}
document.addEventListener("click", (e) => {
  const a = e.target.closest && e.target.closest("a[data-link]");
  if (a) { markSeen(a.dataset.link, a.dataset.at); setTimeout(() => { lastRendered = ""; render(); }, 300); }
});
// "3 (±2 %)" + "V" -> "3 V (±2 %)"
function withUnit(expected, unit) {
  if (!unit) return expected;
  return expected.includes(" (±") ? expected.replace(" (±", " " + unit + " (±") : expected + " " + unit;
}
// v33.4.9b (rewritten in v33.5): in a quiz with a station number, a numeric question shows only the data of the station of the student.
// Question texts may hold one line per station (« ▸ V3 : … ») or blocks shared by two stations (« Variantes 3 et 6 : … »).
// Station not found in the question: the full text. Reading comfort only: the server still sends the whole text.
function stationText(text, board) {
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
function renderQuiz(live, who) {
  const q = state.quiz;
  const head = `<div class="row" style="justify-content:space-between"><strong>${esc(q.title)}</strong>` +
    (q.index >= 0 && q.phase !== "finished" ? `<span class="muted">Question ${q.index + 1} / ${q.count}</span>` : "") + `</div>`;

  if (q.phase === "finished") {
    const markText = q.kind === "survey" ? "Thank you for your answers."
      : q.mark_hidden === "later" ? `Your mark will be shown later, when the teacher publishes the marks.`
      : q.mark_hidden === "never" ? `The teacher keeps the marks of this quiz: no mark is shown here.`
      : `${q.graded && !q.not_counted ? "Your mark" : "Your score (practice, not counted)"}: <strong style="font-size:26px">${q.total == null ? "-" : q.total} / ${Number(q.total_points)}</strong>`;
    let html = who + head + bigStatus("🏁", q.kind === "survey" ? "Survey finished" : "Quiz finished", markText) + sharedLinksHtml();
    if (q.review) {
      html += `<div class="protected">` + q.review.map((r, i) => `<div class="card"><div class="muted">Question ${i + 1} · ${r.score == null ? "no answer" : Number(r.score) + " / " + Number(r.points)}</div>
        <div class="question-text">${esc(q.ask_variant && r.qtype === "number" ? stationText(r.question, q.variant_used != null ? q.variant_used : q.variant) : r.question)}</div>` + (r.qtype === "number"
          ? `<div class="option ${Number(r.score) > 0 ? "correct" : "wrong"}">Your answer: <strong>${r.my_number == null ? "-" : Number(r.my_number)} ${esc(r.unit || "")}</strong></div>
             <div class="muted">Accepted: ${esc(withUnit(r.expected || "", r.unit || ""))}</div>`
          : "") + (r.options || []).map((o, pos) => {
          let cls = "option";
          if (r.correct && r.correct.includes(pos)) cls += " correct"; else if (r.mine && r.mine.includes(pos)) cls += " wrong";
          return `<div class="${cls}"><strong>${LETTERS[pos]}.</strong> ${esc(o)}</div>`;
        }).join("") + `</div>`).join("") + watermark() + `</div>`;
    }
    live.innerHTML = html;
    return;
  }
  if (q.locked) {
    live.innerHTML = who + head + `<div class="locked-screen"><div style="font-size:54px">🔒</div><h2>You are locked</h2>
      <p>You left the quiz screen. Your answers are frozen.</p><p><strong>Raise your hand: only the teacher can unlock you.</strong></p></div>`;
    return;
  }
  if (q.pace === "self" && (!q.lock_screen || armedQuiz === q.quiz_id)) { renderSelfPaced(live, who, head, q); return; }
  if (q.pace === "self") {
    // self-paced test with the screen lock: the rules first, then the questions
    live.innerHTML = who + head + `<div class="card">
      <div style="font-size:42px;text-align:center">📝</div><h2 style="text-align:center">Read the rules</h2>
      <ol class="rules">${rulesFor(q)}
        <li>You answer in any order, at your own pace, until the teacher closes the test.</li>
        <li><strong>Do not leave this screen</strong> (no other app, no other tab, no notification opened). If you leave, you are locked and only the teacher can unlock you.</li>
        <li>Your name and student number are printed on the questions: any photo or screenshot shows who took it.</li>
      </ol>
      <button id="enterBtn" class="orange" style="width:100%;font-size:19px">I have read the rules, I am ready</button></div>`;
    $("enterBtn").onclick = enterQuiz;
    return;
  }
  if (armedQuiz !== q.quiz_id) {
    // Rules first. In the "lobby" phase no timer runs: the teacher starts question 1 when students are ready.
    live.innerHTML = who + head + `<div class="card">
      <div style="font-size:42px;text-align:center">📝</div><h2 style="text-align:center">Read the rules</h2>
      ${q.phase === "question" || q.phase === "reveal" ? `<p class="far" style="text-align:center">The quiz has already started: tap the button below now to join the current question.</p>` : ""}
      <ol class="rules">${rulesFor(q)}
        <li>You can change your answer until the time of the question is over.</li>
        ${q.lock_screen ? `<li><strong>Do not leave this screen</strong> (no other app, no other tab, no notification opened). If you leave, you are locked and only the teacher can unlock you.</li>` : `<li>You may leave this screen during this quiz: nothing is locked.</li>`}
        <li>Your name and student number are printed on the questions: any photo or screenshot shows who took it.</li>
      </ol>
      <button id="enterBtn" class="orange" style="width:100%;font-size:19px">I have read the rules, I am ready</button></div>`;
    $("enterBtn").onclick = enterQuiz;
    return;
  }
  if (q.phase === "lobby") {
    live.innerHTML = who + head + bigStatus("✅", "You are ready", "The first question will appear when the teacher starts the quiz." + (q.lock_screen ? " Stay on this screen." : ""));
    return;
  }

  const key = q.quiz_id + ":" + q.index;
  if (selectionKey !== key) { selectionKey = key; selection = q.my_answer ? q.my_answer.slice() : []; }
  const reveal = q.phase === "reveal";
  if (q.qtype === "number") { renderLiveNumber(live, who, head, q, key, reveal); return; }
  const answered = q.my_answer && q.my_answer.length > 0;
  let html = who + head;
  if (!reveal) html += `<div class="row" style="justify-content:space-between"><span class="timer" id="timer"></span>` +
    `<span class="answer-kind ${q.multiple === false ? "single" : "multi"}">${q.survey ? "Survey: your opinion, not graded" : q.multiple === false ? "Only one correct answer" : q.multiple ? "Several correct answers: tick all" : "One or more answers may be correct"}</span></div><div class="progress"><div id="bar"></div></div>`;
  html += `<div class="protected"><div class="question-text">${esc(q.question)}</div>`;
  (q.options || []).forEach((opt, pos) => {
    let cls = "option";
    if (reveal && q.correct) {
      if (q.correct.includes(pos)) cls += " correct";
      else if (q.my_answer && q.my_answer.includes(pos)) cls += " wrong";
    } else if (reveal) {
      if (q.my_answer && q.my_answer.includes(pos)) cls += " selected";
    } else if (selection.includes(pos)) cls += " selected";
    html += `<button class="${cls}" data-pos="${pos}" ${reveal ? "disabled" : ""}><strong>${LETTERS[pos]}.</strong> ${esc(opt)}</button>`;
  });
  html += watermark() + `</div>`;
  if (reveal && q.survey) {
    html += `<div class="card" style="text-align:center"><strong>${answered ? "✔ Thank you, answer recorded" : "No answer"}</strong></div>`;
  } else if (reveal && q.reveal_mode === "each") {
    html += `<div class="card" style="text-align:center"><strong>${answered ? "Your score: " + Number(q.my_score) : "No answer"}</strong></div>`;
  } else if (reveal) {
    html += `<div class="card" style="text-align:center"><strong>${answered ? "✔ Answer recorded" : "No answer"}</strong><br>
      <span class="muted">${q.reveal_mode === "end" ? "The correct answers will be shown at the end of the quiz." : "The correct answers are not shown for this quiz."}</span></div>`;
  } else {
    // v26: no Send button: each tap is sent at once; what is ticked when the time is over is the answer.
    html += `<p class="send-state ${answered ? "ok" : ""}" id="sendState">${answered
      ? "✔ Saved: " + q.my_answer.map((p) => LETTERS[p]).join(", ") + ". Tap again to change it until the time is over."
      : "Tap your answer: it is saved at once."}</p>`;
  }
  live.innerHTML = html;
  if (!reveal) {
    live.querySelectorAll(".option").forEach((b) => b.onclick = () => toggleOption(Number(b.dataset.pos), q.multiple !== false));
    tick();
  }
}

// A question of a live quiz whose answer is a number: one field, the same timer, the answer can be changed until the time is over.
function renderLiveNumber(live, who, head, q, key, reveal) {
  const saved = q.my_number == null ? "" : String(Number(q.my_number));
  if (liveNumKey !== key) { liveNumKey = key; liveNumDraft = saved; }
  const answered = q.my_number != null;
  let html = who + head;
  if (!reveal) html += `<div class="row" style="justify-content:space-between"><span class="timer" id="timer"></span><span class="answer-kind single">Type a number</span></div>
    <div class="progress"><div id="bar"></div></div>`;
  html += `<div class="protected"><div class="question-text">${esc(q.question)}</div>`;
  if (reveal) {
    html += `<div class="option ${q.reveal_mode === "each" ? (Number(q.my_score) > 0 ? "correct" : "wrong") : "selected"}">Your answer: <strong>${answered ? saved : "-"} ${esc(q.unit || "")}</strong></div>` +
      (q.expected ? `<div class="muted">Accepted: ${esc(withUnit(q.expected, q.unit || ""))}</div>` : "");
  } else {
    html += `<div class="row" style="gap:8px;align-items:center"><input id="liveNum" inputmode="decimal" autocomplete="off" value="${esc(liveNumDraft)}" style="font-size:22px;max-width:200px">
      <button type="button" class="sign-btn small secondary" title="Change the sign (the phone keyboard may have no minus key)">±</button>
      <span style="font-size:18px">${esc(q.unit || "")}</span></div><p class="muted">Use a dot or a comma (2.5 or 2,5). ± changes the sign.</p>`;
  }
  html += watermark() + `</div>`;
  if (reveal && q.reveal_mode === "each") {
    html += `<div class="card" style="text-align:center"><strong>${answered ? "Your score: " + Number(q.my_score) : "No answer"}</strong></div>`;
  } else if (reveal) {
    html += `<div class="card" style="text-align:center"><strong>${answered ? "✔ Answer recorded" : "No answer"}</strong><br>
      <span class="muted">${q.reveal_mode === "end" ? "The correct answers will be shown at the end of the quiz." : "The correct answers are not shown for this quiz."}</span></div>`;
  } else {
    // v26: no Send button: the number is saved while typing (short pause), and once more just before the end of the time.
    html += `<p class="send-state ${answered ? "ok" : ""}" id="sendState">${answered
      ? `✔ Saved: ${esc(saved)} ${esc(q.unit || "")}. You can change it until the time is over.` : "Type your answer: it is saved automatically."}</p>`;
  }
  live.innerHTML = html;
  if (!reveal) {
    $("liveNum").oninput = () => {
      liveNumDraft = $("liveNum").value;
      clearTimeout(numTimer); numTimer = setTimeout(() => sendNumber(true), 700);
      if ($("sendState")) { $("sendState").textContent = "…"; $("sendState").classList.remove("ok"); }
    };
    $("liveNum").onkeydown = (e) => { if (e.key === "Enter") { e.preventDefault(); sendNumber(false); } };
    tick();
  }
}
let numTimer = null, numSentFor = "";
async function sendNumber(quiet) {
  if (sending) { clearTimeout(numTimer); numTimer = setTimeout(() => sendNumber(quiet), 300); return; }
  const v = parseFloat(String(liveNumDraft).trim().replace(",", "."));
  if (String(liveNumDraft).trim() === "" || isNaN(v)) { if (!quiet) toast("Type a number (for example 2.5).", "error"); return; }
  if (!state || !state.quiz) return;
  numSentFor = state.quiz.quiz_id + ":" + state.quiz.index + ":" + v;
  sending = true;
  try {
    await rpc("s_answer_number", { p_device: deviceToken, p_code: sessionCode, p_quiz: state.quiz.quiz_id, p_index: state.quiz.index, p_number: v });
    const el = $("sendState");
    if (el) { el.textContent = `✔ Saved: ${v} ${state.quiz.unit || ""}. You can change it until the time is over.`; el.classList.add("ok"); }
    if (!quiet && document.activeElement) document.activeElement.blur();
    lastRendered = "";
    await fetchState();
  } catch (e) {
    if (retryOnNetwork(e, () => { numSentFor = ""; sendNumber(true); })) {
      const el = $("sendState"); if (el) { el.textContent = "⏳ Not sent yet (network) — trying again…"; el.classList.remove("ok"); }
    } else {
      if (!quiet || !["TIME_OVER", "QUESTION_CLOSED"].includes(e.code)) toast(e.message, "error");
      lastRendered = ""; await fetchState();
    }
  } finally { sending = false; }
}

// ------------------------------------------------------------------ self-paced quiz (lab test)
// Every question at once; each answer is saved on its own and can be changed until the teacher closes the test.
// By default no full screen and no lock (during a lab, students go back and forth between the phone and their tools);
// the teacher can turn the lock on for a test (v23).
const drafts = {};            // quiz id + index -> unsaved value typed or ticked by the student
// v33.5.2: every answer stays on this phone (localStorage) until the server has it. Page reloaded, phone switched off,
// network cut: the answers not yet received are shown again and sent again. Removed only when the server says yes.
const PEND = "cp_pending";
function pendAll() { try { return JSON.parse(localStorage.getItem(PEND) || "{}"); } catch (e) { return {}; } }
function pendWrite(all) { try { localStorage.setItem(PEND, JSON.stringify(all)); } catch (e) { /* private window: kept in memory only */ } }
function pendId(quiz) { return quiz + "|" + deviceToken; }
function pendGet(quiz) { return pendAll()[pendId(quiz)] || {}; }
function pendPut(quiz, index, raw) {
  const all = pendAll(), k = pendId(quiz);
  (all[k] = all[k] || {})[index] = { raw, at: Date.now() };
  pendWrite(all);
}
function pendDrop(quiz, index, sentRaw) {   // index null: the whole test; sentRaw given: only if the value did not change since
  const all = pendAll(), k = pendId(quiz);
  if (!all[k]) return;
  if (index == null) delete all[k];
  else {
    const e = all[k][index];
    if (e && (sentRaw === undefined || JSON.stringify(e.raw) === sentRaw)) delete all[k][index];
    if (!Object.keys(all[k]).length) delete all[k];
  }
  pendWrite(all);
}
(function pendCleanOld() {   // entries older than 3 days are of no use any more
  const all = pendAll(), limit = Date.now() - 3 * 86400000;
  Object.keys(all).forEach((k) => { if (!Object.values(all[k]).some((e) => e.at > limit)) delete all[k]; });
  pendWrite(all);
})();
// v33.5.2: time limit of a self-paced test. The end is computed from the time left sent by the server
// (never from the clock of the phone, which may be wrong).
const selfEnd = {};           // quiz id -> performance.now() value at which the test ends
const selfInflight = {};      // quiz id + index -> true while an answer is on its way ("again": send again after)
let selfFlush = null;         // sends at once every answer not yet received (set by the last drawing of the test)
function selfTimerSync() {
  const q = state && state.quiz;
  if (!q || q.pace !== "self" || !q.quiz_id) return;
  if (q.remaining_ms == null) { delete selfEnd[q.quiz_id]; return; }
  selfEnd[q.quiz_id] = performance.now() - (Date.now() - stateFullAt) + Number(q.remaining_ms);
}
function selfLeft(quiz) { return selfEnd[quiz] == null ? null : selfEnd[quiz] - performance.now(); }
function selfTimeUp(quiz) { const l = selfLeft(quiz); return l != null && l <= 0; }
function mmss(ms) { const t = Math.max(0, Math.ceil(ms / 1000)); return Math.floor(t / 60) + ":" + String(t % 60).padStart(2, "0"); }
function selfBannerHtml(quiz) {
  const left = selfLeft(quiz), waiting = Object.keys(pendGet(quiz)).length;
  if (left == null) return "";
  if (left > 0) return `⏱ Time left: <strong>${mmss(left)}</strong>` +
    (waiting ? `<span>⏳ ${waiting} answer(s) kept on this phone, waiting for the network…</span>` : `<span>Every answer is saved by itself.</span>`);
  if (!waiting) return `⏱ <strong>Time is over.</strong><span>✔ All your answers reached the server. You may leave this page.</span>`;
  const late = -left > ((state && state.quiz && state.quiz.self_grace_s) || 120) * 1000;
  const list = Object.entries(pendGet(quiz)).map(([i, e]) => `Q${Number(i) + 1}: ${esc(Array.isArray(e.raw) ? e.raw.map((x) => LETTERS[x]).join(",") : e.raw)}`).join(" · ");
  return late ? `⏱ <strong>Time is over.</strong><span>⚠ ${waiting} answer(s) could not reach the server (network). Show this screen to the teacher: ${list}</span>`
    : `⏱ <strong>Time is over.</strong><span>⏳ Sending your last ${waiting} answer(s)… keep this page open.</span>`;
}
const selfLockedDone = {};
setInterval(() => {
  const el = document.getElementById("selfTimer");
  if (!el) return;
  const quiz = el.dataset.quiz;
  el.innerHTML = selfBannerHtml(quiz);
  const left = selfLeft(quiz);
  el.classList.toggle("ending", left != null && left > 0 && left < 5 * 60000);
  el.classList.toggle("over", left != null && left <= 0);
  if (left != null && left > 0) selfLockedDone[quiz] = false;   // time added by the teacher: the end can come again
  if (left != null && left <= 0 && !selfLockedDone[quiz]) {
    selfLockedDone[quiz] = true;
    if (document.activeElement && document.activeElement.blur) document.activeElement.blur();   // a number being typed leaves now
    document.querySelectorAll(".numAnswer").forEach((i) => { i.disabled = true; });
    document.querySelectorAll(".sign-btn, #stationChangeBtn").forEach((b) => b.remove());
    document.querySelectorAll(".option[data-pos]").forEach((b) => b.classList.add("disabled"));
    const sb = document.getElementById("submitCard"); if (sb) sb.remove();
    if (selfFlush) selfFlush();
    toast("Time is over: your answers are sent.", "ok");
  }
}, 500);
window.addEventListener("online", () => { if (selfFlush) selfFlush(); });
// v32.2: station change asked by the student (quiz id -> { to, status })
const stationPending = {}, stationAsked = {};
async function refreshStationPending(q) {
  try { const r = await rpc("s_station_pending", { p_device: deviceToken, p_code: sessionCode, p_quiz: q.quiz_id });
    const before = JSON.stringify(stationPending[q.quiz_id] || null);
    stationPending[q.quiz_id] = r;
    if (JSON.stringify(r || null) !== before) { lastRendered = ""; render(); }
    if (r && r.status === "pending") setTimeout(() => refreshStationPending(q), 8000);
  } catch (e) { /* older database */ }
}
function askStation(q, current) {
  const box = document.createElement("div");
  box.className = "card station-ask";
  box.innerHTML = `<strong>Change my station</strong><p class="muted" style="margin:4px 0 8px">Now on station ${current}. ${q.items && q.items.some((it) => it.answered)
      ? "You already answered: the teacher must accept the change (your numeric answers are then marked with the new station)." : "You have not answered yet: the change is immediate."}</p>
    <input id="stationNew" type="number" min="1" max="99" inputmode="numeric" style="font-size:22px">
    <div class="row" style="gap:8px;margin-top:8px"><button id="stationSend" class="orange">Send</button><button id="stationCancel" class="secondary">Cancel</button></div>`;
  $("stationChangeBtn").replaceWith(box);
  $("stationNew").focus();
  $("stationCancel").onclick = () => { lastRendered = ""; render(); };
  $("stationSend").onclick = async () => {
    const v = Number($("stationNew").value);
    if (!(v >= 1 && v <= 99)) { toast("A station number from 1 to 99.", "error"); return; }
    try {
      const r = await rpc("s_station_request", { p_device: deviceToken, p_code: sessionCode, p_quiz: q.quiz_id, p_station: v });
      if (r.changed) toast(`You are now on station ${v}.`, "ok");
      else { toast(`Request sent: station ${v}. The teacher accepts or refuses it.`, "ok"); stationPending[q.quiz_id] = { to: v, status: "pending" }; setTimeout(() => refreshStationPending(q), 8000); }
      lastRendered = ""; await fetchState();
    } catch (e) { toast(e.message, "error"); }
  };
}
function renderSelfPaced(live, who, head, q) {
  const key = (i) => q.quiz_id + ":" + i;
  const intro = `<div class="card"><strong>${q.kind === "tp" ? "Lab test" : "Test"} · at your own pace</strong>
    <div class="muted">Answer in any order. Each answer is saved as soon as you choose it (numbers: after a short pause). You can change it until you tap
    <em>Submit my answers</em> at the bottom, or until the teacher closes the test.
    ${q.graded ? "Marked out of " + Number(q.total_points) + "." : "Not graded."} Numbers: use a dot or a comma (2.5 or 2,5).</div></div>`;
  if (q.ask_variant && q.variant == null) {
    live.innerHTML = who + head + intro + `<div class="card"><strong>Number of your station</strong>
      <p class="muted">It is written on your lab station / your kit. It sets the values expected for your group. Several students may share a station.</p>
      <input id="variantInput" type="number" min="1" max="99" inputmode="numeric" style="font-size:22px">
      <button id="variantBtn" class="orange" style="width:100%;margin-top:10px">Confirm</button></div>`;
    $("variantBtn").onclick = async () => {
      const v = Number($("variantInput").value);
      if (!v) { toast("Type the number of your station.", "error"); return; }
      // v28.3: confirmation inside the page. A browser dialog (confirm) leaves the full screen: the student was locked.
      if (!(await askInPage($("variantBtn"), `Station number <strong>${v}</strong>? All your numeric answers will be checked with the values of station ${v}.`))) return;
      try { await rpc("s_set_variant", { p_device: deviceToken, p_code: sessionCode, p_quiz: q.quiz_id, p_variant: v }); await fetchState(); }
      catch (e) { toast(e.message, "error"); }
    };
    return;
  }
  const items = q.items || [];
  // v33.5.2: answers typed on this phone and not yet received by the server come back on the screen (page reloaded…)
  if (q.submitted_at) pendDrop(q.quiz_id, null);
  const pend = pendGet(q.quiz_id);
  Object.keys(pend).forEach((i) => { if (drafts[key(i)] === undefined) drafts[key(i)] = pend[i].raw; });
  const timeUp = selfTimeUp(q.quiz_id);
  const done = items.filter((it) => it.answered).length;
  // v25: the board number stays on the screen, above every numeric question: the values to use are those of THIS board
  const board = q.variant_used != null ? q.variant_used : q.variant;
  // v32.2: during the test the student may change his station (alone before his first answer, then by a request to the teacher)
  const stReq = stationPending[q.quiz_id];
  const boardBanner = q.ask_variant ? `<div class="board-banner">🔢 Your station: <strong>${board}</strong> — use the values of station ${board} only.
      ${stReq && stReq.status === "pending" ? `<span>Change to station ${stReq.to} asked: waiting for the teacher.</span>`
        : stReq && stReq.status === "refused" && stReq.to !== board ? `<span>Your request (station ${stReq.to}) was refused.</span>` : ""}
      ${q.submitted_at || timeUp ? "" : `<button id="stationChangeBtn" class="small secondary" style="margin-top:6px">Change my station</button>`}</div>` : "";
  const handed = !!q.submitted_at;
  const closed = handed || timeUp;
  const timerHtml = !handed && selfEnd[q.quiz_id] != null ? `<div class="self-timer" id="selfTimer" data-quiz="${q.quiz_id}">${selfBannerHtml(q.quiz_id)}</div>` : "";
  const handedBanner = handed ? `<div class="card submitted-banner">✔ Answers handed in at ${new Date(q.submitted_at).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}.
      They can no longer change. You may leave this page.</div>` : "";
  let html = who + head + (timerHtml || boardBanner ? `<div class="self-sticky">${timerHtml}${boardBanner}</div>` : "") + (!q.lock_screen ? sharedLinksHtml("Documents given by the teacher") : "") + intro + handedBanner +
    `<p><strong>${done} / ${items.length}</strong> answers saved</p><div class="protected">`;
  items.forEach((it) => {
    const k = key(it.index);
    html += `<div class="card" id="item${it.index}"><div class="muted">Question ${it.index + 1}${it.answered ? " · <span style='color:#2E7D4F;font-weight:700'>✔ saved</span>" : ""}${it.qtype === "number" && q.ask_variant ? ` · <span class="board-tag">board ${board}</span>` : ""}</div>
      <div class="question-text">${esc(q.ask_variant && it.qtype === "number" ? stationText(it.text, board) : it.text)}</div>`;
    if (it.qtype === "number") {
      const val = drafts[k] !== undefined ? drafts[k] : (it.my_number == null ? "" : String(Number(it.my_number)));
      html += `<div class="row" style="gap:8px;align-items:center"><input class="numAnswer" data-index="${it.index}" inputmode="decimal" value="${esc(val)}" style="font-size:20px;max-width:180px" ${closed ? "disabled" : ""}>
        ${closed ? "" : `<button type="button" class="sign-btn small secondary" title="Change the sign">±</button>`}
        <span style="font-size:18px">${esc(it.unit || "")}</span></div>`;
    } else {
      const sel = drafts[k] !== undefined ? drafts[k] : (it.my_answer || []);
      if (!it.survey) html += `<div class="answer-kind ${it.multiple === false ? "single" : "multi"}" style="display:inline-block;margin-bottom:6px">${it.multiple === false ? "Only one correct answer" : "One or more answers may be correct"}</div>`;
      html += (it.options || []).map((o, pos) => `<div class="option ${sel.includes(pos) ? "selected" : ""}" data-index="${it.index}" data-pos="${pos}"><strong>${LETTERS[pos]}.</strong> ${esc(o)}</div>`).join("");
    }
    html += `<div class="item-state" id="itemState${it.index}">${handed ? "" : pend[it.index] ? "⏳ kept on this phone, sending…" : it.answered ? "✔ saved" : "not answered yet"}</div></div>`;
  });
  html += watermark() + `</div>`;
  const waiting = !handed && outboxRead().some((x) => x.quiz === q.quiz_id);   // v33.2: handed in on this phone, still on its way
  if (!closed) html += `<div class="card" id="submitCard"><button id="submitQuizBtn" class="${waiting ? "sending" : "green"}" style="width:100%;font-size:19px" ${waiting ? "disabled" : ""}>${waiting ? "Saved on this phone ✓, sending…" : "Submit my answers"}</button>
      <p id="submitState" class="submit-state" role="status" aria-live="polite"></p>
      <p class="muted" style="margin:6px 0 0">When you submit, your answers are final. Until then they are saved anyway and the teacher receives them when he closes the test.</p></div>`;
  live.innerHTML = html;
  if ($("stationChangeBtn")) $("stationChangeBtn").onclick = () => askStation(q, board);
  if (q.ask_variant && !stationAsked[q.quiz_id]) { stationAsked[q.quiz_id] = true; refreshStationPending(q); }
  if (closed) live.querySelectorAll(".option[data-pos]").forEach((b) => b.classList.add("disabled"));
  if (handed) { selfFlush = null; return; }
  // v26: every change is saved at once (numbers: after a short pause, or when the field is left)
  const saveItem = async (it) => {
    const k = key(it.index), st = $("itemState" + it.index);
    if (selfInflight[k]) { selfInflight[k] = "again"; return; }   // v33.5.2: one sending at a time per question, the last value wins
    const args = { p_device: deviceToken, p_code: sessionCode, p_quiz: q.quiz_id, p_index: it.index, p_positions: null, p_number: null };
    if (it.qtype === "number") {
      const raw = drafts[k] !== undefined ? drafts[k] : (it.my_number == null ? "" : String(it.my_number));
      const v = parseFloat(String(raw).trim().replace(",", "."));
      if (String(raw).trim() === "" || isNaN(v)) { pendDrop(q.quiz_id, it.index); if (st) st.textContent = "type a number (for example 2.5)"; return; }
      args.p_number = v;
    } else {
      args.p_positions = drafts[k] !== undefined ? drafts[k] : (it.my_answer || []);
      if (!args.p_positions.length) { pendDrop(q.quiz_id, it.index); if (st) st.textContent = "nothing ticked: your last saved answer is kept"; return; }
    }
    const sentRaw = JSON.stringify(drafts[k] !== undefined ? drafts[k] : null);
    if (st) st.textContent = "saving…";
    selfInflight[k] = true;
    try {
      await rpc("s_answer_self", args);
      pendDrop(q.quiz_id, it.index, sentRaw);   // v33.5.2: received by the server
      const again = selfInflight[k] === "again"; delete selfInflight[k];
      if (again && JSON.stringify(drafts[k] !== undefined ? drafts[k] : null) !== sentRaw) { saveItem(it); return; }
      if (it.qtype !== "number") delete drafts[k];      // a number stays as the student typed it (2,5 not 2.5)
      if (st) st.textContent = "✔ saved";
      lastRendered = "";
      await fetchState();
    } catch (e) {
      delete selfInflight[k];
      if (e.network) {   // v33.4.1: tried again later and later (2, 4, 8 … 30 s), the answer stays ticked on the phone
        it.retries = (it.retries || 0) + 1;
        if (st) st.textContent = "⏳ not sent yet (network) — trying again…";
        setTimeout(() => { if (pendGet(q.quiz_id)[it.index]) saveItem(it); }, Math.min(30000, 2000 * 2 ** (it.retries - 1)) * (0.75 + Math.random() / 2)); return;
      }
      it.retries = 0;
      if (e.code === "LOCKED") { if (st) st.textContent = "🔒 not saved: you are locked — ask the teacher to unlock you"; toast("Locked: ask the teacher to unlock you. Your answers stay on this phone.", "error"); return; }
      if (["TIME_OVER", "QUIZ_CLOSED", "ALREADY_SUBMITTED", "QUIZ_NOT_FOUND"].includes(e.code)) {   // refused for good: no use keeping it
        pendDrop(q.quiz_id, it.index);
        if (st) st.textContent = e.code === "TIME_OVER" ? "not saved: it arrived after the end of the test" : "not saved: the test is closed";
        return;
      }
      if (st) st.textContent = "not saved: " + e.message; toast(e.message, "error");
    }
  };
  const numTimers = {};
  live.querySelectorAll(".numAnswer").forEach((inp) => {
    const it = items[Number(inp.dataset.index)];
    inp.oninput = () => {
      if (selfTimeUp(q.quiz_id)) return;
      drafts[key(inp.dataset.index)] = inp.value;
      if (inp.value.trim()) pendPut(q.quiz_id, it.index, inp.value); else pendDrop(q.quiz_id, it.index);   // v33.5.2
      const st = $("itemState" + it.index); if (st) st.textContent = "…";
      clearTimeout(numTimers[it.index]); numTimers[it.index] = setTimeout(() => saveItem(it), 900);
    };
    inp.onchange = () => { clearTimeout(numTimers[it.index]); if (pendGet(q.quiz_id)[it.index]) saveItem(it); };   // v33.5.2: only if not yet received
  });
  live.querySelectorAll(".option[data-pos]").forEach((b) => b.onclick = () => {
    if (closed || selfTimeUp(q.quiz_id)) return;
    const it = items[Number(b.dataset.index)], k = key(it.index), pos = Number(b.dataset.pos);
    const cur = drafts[k] !== undefined ? drafts[k] : (it.my_answer || []).slice();
    drafts[k] = it.multiple === false ? [pos] : (cur.includes(pos) ? cur.filter((p) => p !== pos) : cur.concat(pos));
    b.parentElement.querySelectorAll(".option").forEach((o) => o.classList.toggle("selected", drafts[k].includes(Number(o.dataset.pos))));
    if (drafts[k].length) pendPut(q.quiz_id, it.index, drafts[k]); else pendDrop(q.quiz_id, it.index);   // v33.5.2
    clearTimeout(numTimers["c" + it.index]); numTimers["c" + it.index] = setTimeout(() => saveItem(it), 250);
  });
  // v33.5.2: send at once everything not yet received (end of the time, network back, page reloaded)
  selfFlush = () => {
    Object.keys(numTimers).forEach((i) => clearTimeout(numTimers[i]));
    Object.keys(pendGet(q.quiz_id)).forEach((i) => { const it = items[Number(i)]; if (it) saveItem(it); });
  };
  if (Object.keys(pend).length && !selfLockedDone["resumed:" + q.quiz_id]) { selfLockedDone["resumed:" + q.quiz_id] = true; selfFlush(); }   // once per page load
  if (!$("submitQuizBtn")) return;
  $("submitQuizBtn").onclick = async () => {
    // v33.2: no waiting before the answer of the button: the count of the missing answers is read from the screen
    const missing = items.filter((it) => !it.answered && drafts[key(it.index)] === undefined).length;
    if (!(await askInPage($("submitQuizBtn"), (missing ? `<strong>${missing} question(s) not answered.</strong> ` : "") + "Submit your answers now? You will not be able to change them."))) return;
    const btn0 = $("submitQuizBtn"); btn0.disabled = true; btn0.textContent = "Saved on this phone ✓, sending…"; btn0.className = "sending";
    $("submitState").textContent = "You can close the page: the answers leave by themselves as soon as the network allows.";
    outboxPut(q, items, drafts, key);
    outboxFlush(true);
  };
}

// ------------------------------------------------------------------ v33.2: the answers handed in wait on the phone, then leave in the background
// One entry per test: the answers still in the boxes (numbers typed, choices ticked) and the « submit ». Sent again until the
// server says yes; a second sending is ignored by the server (the time of the first one is kept).
const OUTBOX = "cp_outbox";
function outboxRead() { try { return JSON.parse(localStorage.getItem(OUTBOX) || "[]"); } catch (e) { return []; } }
function outboxWrite(l) { try { localStorage.setItem(OUTBOX, JSON.stringify(l)); } catch (e) { /* private window: the sending is tried now only */ } }
function outboxPut(q, items, drafts, key) {
  const pending = items.filter((it) => drafts[key(it.index)] !== undefined).map((it) => {
    const raw = drafts[key(it.index)];
    if (it.qtype === "number") { const v = parseFloat(String(raw).trim().replace(/\s/g, "").replace(",", ".")); return isNaN(v) ? null : { index: it.index, number: v }; }
    return raw && raw.length ? { index: it.index, positions: raw } : null;
  }).filter(Boolean);
  const l = outboxRead().filter((x) => x.quiz !== q.quiz_id);
  l.push({ quiz: q.quiz_id, code: sessionCode, device: deviceToken, answers: pending, at: Date.now() });
  outboxWrite(l);
}
let outboxBusy = false;
async function outboxFlush(fromButton) {
  if (outboxBusy) return; outboxBusy = true;
  try {
    for (const e of outboxRead()) {
      let ok = true;
      for (const a of e.answers) {
        try { await rpc("s_answer_self", { p_device: e.device, p_code: e.code, p_quiz: e.quiz, p_index: a.index, p_positions: a.positions || null, p_number: a.number == null ? null : a.number }); a.done = true; }
        catch (err) { if (err.network) { ok = false; break; } a.done = true; }   // refused (closed, already submitted): no use trying again
      }
      if (!ok) continue;
      try {
        const r = await rpc("s_submit_quiz", { p_device: e.device, p_code: e.code, p_quiz: e.quiz });
        outboxWrite(outboxRead().filter((x) => x.quiz !== e.quiz));
        const at = new Date((r && r.submitted_at) || Date.now()).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
        const btn = $("submitQuizBtn");
        if (btn) { btn.textContent = "Sent ✓ " + at; btn.className = "sent"; }
        if ($("submitState")) $("submitState").textContent = "Received by the server at " + at + ". Your answers are final.";
        toast("Answers handed in (" + at + ").", "ok");
        setTimeout(async () => { lastRendered = ""; try { await fetchState(); } catch (err) { /* next poll */ } }, 1500);
      } catch (err) {
        if (err.network) continue;
        outboxWrite(outboxRead().filter((x) => x.quiz !== e.quiz));   // refused for good (test closed…): said once
        if (fromButton) { const btn = $("submitQuizBtn"); if (btn) { btn.disabled = false; btn.textContent = "Submit my answers"; btn.className = "green"; } }
        toast(err.message, "error");
      }
    }
  } finally { outboxBusy = false; }
  if (outboxRead().length) setTimeout(() => outboxFlush(false), 4000);
}
window.addEventListener("online", () => outboxFlush(false));
setTimeout(() => outboxFlush(false), 1500);   // answers handed in before the page was closed

function toggleOption(pos, multiple) {
  if (multiple) selection = selection.includes(pos) ? selection.filter((p) => p !== pos) : selection.concat(pos);
  else selection = [pos];
  render();
  // v26: sent at once (a short pause groups several quick taps on a multiple-answer question)
  clearTimeout(answerTimer);
  answerTimer = setTimeout(sendAnswer, 250);
}
let answerTimer = null;

async function sendAnswer() {
  if (sending) { clearTimeout(answerTimer); answerTimer = setTimeout(sendAnswer, 300); return; }
  if (selection.length === 0 || !state || !state.quiz) return;     // nothing ticked: the last saved answer stays
  const el = $("sendState");
  if (el) { el.textContent = "Saving…"; el.classList.remove("ok"); }
  sending = true;
  try {
    await rpc("s_answer", { p_device: deviceToken, p_code: sessionCode, p_quiz: state.quiz.quiz_id, p_index: state.quiz.index, p_positions: selection });
    lastRendered = "";
    await fetchState();
  } catch (e) {
    if (retryOnNetwork(e, sendAnswer)) {
      if (el) { el.textContent = "⏳ Not sent yet (network) — trying again…"; el.classList.remove("ok"); }
    } else {
      if (!["TIME_OVER", "QUESTION_CLOSED"].includes(e.code)) toast(e.message, "error");
      lastRendered = "";
      await fetchState();
    }
  } finally {
    sending = false;
  }
}

function tick() {
  if (!state || !state.quiz || state.quiz.phase !== "question") return;
  const left = localDeadline - Date.now();
  const t = $("timer");
  if (t) t.textContent = formatSeconds(left) + " s";
  const bar = $("bar");
  if (bar) bar.style.width = Math.max(0, Math.min(100, (left / Math.max(state.quiz.duration_ms || 1, 1)) * 100)) + "%";
  // v26: a number typed but not yet saved is sent just before the end of the time
  const q = state.quiz;
  if (q.qtype === "number" && left > 0 && left < 1500 && liveNumKey === q.quiz_id + ":" + q.index && String(liveNumDraft).trim() !== "") {
    const v = parseFloat(String(liveNumDraft).trim().replace(",", "."));
    if (!isNaN(v) && Number(q.my_number) !== v && numSentFor !== q.quiz_id + ":" + q.index + ":" + v) { clearTimeout(numTimer); sendNumber(true); }
  }
}

// Name and student number printed across the question: a screenshot or a photo shows who took it.
function watermark() {
  const tag = esc(`${state.student.last_name} ${state.student.first_name} · ${state.student.matricule}`);
  return `<div class="watermark" aria-hidden="true">${Array(14).fill(`<span>${tag}</span>`).join("")}</div>`;
}
// No text selection, no copy, no long-press menu on the quiz.
["copy", "cut", "contextmenu", "selectstart", "dragstart"].forEach((ev) =>
  document.addEventListener(ev, (e) => { if (e.target.closest && e.target.closest(".protected")) e.preventDefault(); }));

// ------------------------------------------------------------------ anti-leave guard
async function enterQuiz() {
  armedQuiz = state.quiz.quiz_id;
  autoArmed = false;
  rpc("s_quiz_ready", { p_device: deviceToken, p_code: sessionCode, p_quiz: armedQuiz }).catch(() => {});
  const el = document.documentElement;
  // Full screen exists on Android/desktop browsers, not on iPhone: we still guard with visibility.
  if (state.quiz.lock_screen && el.requestFullscreen) { try { await el.requestFullscreen({ navigationUI: "hide" }); } catch (e) { /* refused: ignore */ } }
  await keepScreenOn();
  lastRendered = "";
  render();
}

// Keep the screen on during the quiz: a phone going to sleep would count as leaving the screen.
let wakeLock = null;
async function keepScreenOn() {
  try { if ("wakeLock" in navigator) wakeLock = await navigator.wakeLock.request("screen"); } catch (e) { wakeLock = null; }
}

function disarm(q) {
  if (armedQuiz && (!q || q.phase === "finished" || q.quiz_id !== armedQuiz)) {
    armedQuiz = null;
    autoArmed = false;
    selectionKey = ""; selection = [];   // a reset quiz keeps its id: start again with nothing ticked
    if (wakeLock) { wakeLock.release().catch(() => {}); wakeLock = null; }
    if (document.fullscreenElement && document.exitFullscreen) document.exitFullscreen().catch(() => {});
  }
}

function guardActive() {
  return armedQuiz && state && state.quiz && state.quiz.quiz_id === armedQuiz && state.quiz.lock_screen &&
    (state.quiz.phase === "question" || state.quiz.phase === "reveal" || state.quiz.phase === "self") && !state.quiz.locked;
}

function sendLeave(quizId, kind) {
  // keepalive: the request is still sent while the browser puts the page in background.
  return fetch(CONFIG.supabaseUrl + "/rest/v1/rpc/s_report_leave", {
    method: "POST", keepalive: true,
    headers: { "Content-Type": "application/json", apikey: CONFIG.supabaseAnonKey, Authorization: "Bearer " + CONFIG.supabaseAnonKey },
    body: JSON.stringify({ p_device: deviceToken, p_code: sessionCode, p_quiz: quizId, p_kind: kind }),
  }).then((r) => { if (r.ok) sessionStorage.removeItem("cp_pending_leave"); }).catch(() => {});
}
function reportLeave(kind) {
  const quizId = state.quiz.quiz_id;
  sessionStorage.setItem("cp_pending_leave", quizId + "@" + Date.now());
  sendLeave(quizId, kind);
  state.quiz.locked = true;
  autoArmed = false;
  lastRendered = "";
  render();
  updateFullscreenBar();
}

// v33.4.1: tolerance of the lock. Leaving the page shorter than the tolerance of the quiz (15 s by default: a screen that
// goes to sleep, a notification) only warns; longer, or the 3rd short leave, locks. Tolerance 0 = locked at once.
// (A web page cannot tell a screen going to sleep from another app: the browser says « hidden » in both cases.)
let hiddenAt = 0, shortLeaves = 0;
document.addEventListener("visibilitychange", () => {
  if (document.visibilityState === "hidden" && guardActive()) {
    const grace = Number(state.quiz.lock_grace_s == null ? 15 : state.quiz.lock_grace_s);
    if (grace <= 0) reportLeave("left_screen"); else hiddenAt = Date.now();
  }
  if (document.visibilityState === "visible") {
    if (hiddenAt && guardActive()) {
      const away = (Date.now() - hiddenAt) / 1000, grace = Number(state.quiz.lock_grace_s == null ? 15 : state.quiz.lock_grace_s);
      if (away >= grace) reportLeave("left_screen");
      else if (away >= 1) {
        shortLeaves++;
        if (shortLeaves >= 3) reportLeave("left_screen");
        else toast(`You left the test for ${Math.round(away)} s (${shortLeaves}/2). Over ${grace} s, or a 3rd time, the test locks.`, "error");
      }
    }
    hiddenAt = 0;
    if (armedQuiz) keepScreenOn();
    fetchState();
  }
});
// Computer keyboards: the PrintScreen key counts as leaving the quiz (a phone screenshot cannot be detected by a web page).
function onPrintScreen(e) { if (e.key === "PrintScreen" && guardActive()) reportLeave("printscreen"); }
document.addEventListener("keyup", onPrintScreen);
document.addEventListener("keydown", onPrintScreen);
document.addEventListener("fullscreenchange", () => {
  if (!document.fullscreenElement && guardActive() && !autoArmed) reportLeave("exit_fullscreen");
  if (document.fullscreenElement) autoArmed = false;
  updateFullscreenBar();
});

// v28: the minus sign. On an iPhone the decimal keyboard has no minus key: the ± button changes the sign of the field next to it.
document.addEventListener("click", (e) => {
  const b = e.target.closest && e.target.closest(".sign-btn");
  if (!b) return;
  const inp = b.parentElement.querySelector("input");
  if (!inp || inp.disabled) return;
  const v = inp.value.trim();
  inp.value = v.startsWith("-") ? v.slice(1) : "-" + v;
  inp.dispatchEvent(new Event("input", { bubbles: true }));
  inp.dispatchEvent(new Event("change", { bubbles: true }));
  inp.focus();
});

start();

// v28.3: a question asked inside the page (Confirm / Cancel) instead of the browser dialog, which leaves the full
// screen and so locked the student during a locked quiz. Resolves true or false.
function askInPage(anchor, html) {
  return new Promise((resolve) => {
    const old = document.getElementById("askBox");
    if (old) old.remove();
    const box = document.createElement("div");
    box.id = "askBox"; box.className = "card ask-box";
    box.innerHTML = `<p style="margin:0 0 10px">${html}</p><div class="row" style="flex-wrap:nowrap">
      <button class="green" id="askYes" style="flex:1">Confirm</button><button class="secondary" id="askNo" style="flex:1">Cancel</button></div>`;
    anchor.insertAdjacentElement("afterend", box);
    anchor.classList.add("hidden");
    const done = (v) => { box.remove(); anchor.classList.remove("hidden"); resolve(v); };
    box.querySelector("#askYes").onclick = () => done(true);
    box.querySelector("#askNo").onclick = () => done(false);
    box.scrollIntoView({ behavior: "smooth", block: "center" });
  });
}

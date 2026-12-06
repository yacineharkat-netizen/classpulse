(window.CP_FILES = window.CP_FILES || {})["miniproject.js"] = "33.4.8"; // file version, checked by common.js
// v33.4.7 / v33.4.8: the mini-project page of a student (phone first).
// - his personal settings: code, threshold T, password of the « classpulse » account (hidden, Show / Copy);
// - the dates of the phases and the subject, when the teacher gave them;
// - the addresses he types: broker (DNS name or IP) and API URL; with the variant: the two tunnel addresses;
// - « Run self-check »: checks 1 to 13 by the verifier (one every 10 minutes), one line per check with a short diagnosis
//   (v33.4.8: the tunnel variant does not see the checks of a VM: TLS certificate, closed ports, HTTPS, SSH);
// - v33.4.8: with the variant granted, a « Guide of the variant » card (text kept in the database, shown to these students only).
// No mark is shown here.

const mpParams = new URLSearchParams(location.search);
let mpClass = mpParams.get("c"), mpToken = null, mpData = null, mpTick = null, mpPoll = null, mpShowPw = false, mpClockGap = 0;

function mpTokenOf(cls) {
  try { return localStorage.getItem("cp_device_" + cls) || localStorage.getItem("cp_reader_" + cls); } catch (e) { return null; }
}
const mpDay = (t) => new Date(t).toLocaleDateString([], { weekday: "long", day: "numeric", month: "long" });
const mpTime = (t) => new Date(t).toLocaleString([], { weekday: "short", day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" });

async function mpStart() {
  // the class of the link, or the first class of this phone that has a mini-project
  if (mpClass) mpToken = mpTokenOf(mpClass);
  if (!mpToken) {
    for (const t of accountTokens()) {
      try { const d = await rpc("s_mp", { p_device: t.token }); if (d) { mpClass = t.classId; mpToken = t.token; break; } } catch (e) { /* next */ }
    }
  }
  if (!mpToken) { $("view").innerHTML = `<div class="card"><p>This device is not signed in for this course.</p><a href="index.html"><button>Sign in</button></a></div>`; return; }
  await mpRefresh();
}

async function mpRefresh() {
  try { mpData = await rpc("s_mp", { p_device: mpToken }); }
  catch (e) { $("view").innerHTML = `<div class="card"><p>${esc(e.message)}</p></div>`; return; }
  if (!mpData) { $("view").innerHTML = `<div class="card"><p class="muted">No mini-project in this course yet.</p></div>`; return; }
  mpClockGap = new Date(mpData.now).getTime() - Date.now();
  mpRender();
  if (mpData.last && mpData.last.status === "running") mpWatch();
}

function mpCopy(text, what) {
  const done = () => toast(what + " copied.", "ok");
  if (navigator.clipboard && window.isSecureContext) navigator.clipboard.writeText(text).then(done, () => mpCopyOld(text, done));
  else mpCopyOld(text, done);
}
function mpCopyOld(text, done) {
  const t = document.createElement("textarea"); t.value = text; t.style.position = "fixed"; t.style.opacity = "0";
  document.body.appendChild(t); t.select();
  try { document.execCommand("copy"); done(); } catch (e) { toast("Copy it by hand.", "error"); }
  t.remove();
}

// the checks shown on this page, by level (the numbers are those of the subject)
const MP_LEVELS = [
  ["Level 1 · the base", { 1: "The broker answers", 2: "A connection without password is refused", 3: "The classpulse account is accepted",
    4: "Sensor alive (2 messages, your code, seq increasing)", 5: "The API answers in the right format",
    6: "Challenge: a value published by ClassPulse shows in last and recent (within 60 s)", 7: "The statistics are exactly those of recent" }],
  ["Level 2 · the full chain", { 8: "Alert: T + 5 raises it, a normal value clears it", 9: "MQTT over TLS on 8883 with a valid certificate",
    10: "Rights: the classpulse account sees nothing outside your topic tree (20 s of listening)" }],
  ["Level 3 · closing the doors", { 11: "Port 1883 is closed: only TLS answers", 12: "The API is in HTTPS with a valid certificate", 13: "SSH is not open to the whole Internet" }],
];
const MP_VM_ONLY = [9, 11, 12, 13];   // checks of a VM: they are not shown to the tunnel variant

function mpResultsHtml(run) {
  if (!run) return `<p class="mp-note">No self-check yet.</p>`;
  if (run.status === "running") return `<p><strong>⏳ Checking…</strong> ClassPulse connects to your broker, waits for 2 messages of your sensor, then reads and challenges your API. About 2 to 3 minutes.</p>`;
  if (run.status === "error") return `<p class="mp-note">The last check did not finish (${esc(run.error || "error")}). Run it again.</p>`;
  const byId = {}; (run.results || []).forEach((r) => { byId[r.id] = r; });
  const variant = !!(mpData && mpData.variant);
  const levels = MP_LEVELS.map(([title, labels]) => [title, Object.keys(labels).map(Number).filter((k) => !(variant && MP_VM_ONLY.includes(k))).map((k) => [k, labels[k]])]).filter((l) => l[1].length);
  const shown = levels.reduce((n, l) => n + l[1].length, 0);
  const upTo = Math.min(mpData.max_check, 13);
  const asked = levels.reduce((n, l) => n + l[1].filter((x) => x[0] <= upTo).length, 0);
  const ok = (run.results || []).filter((r) => r.ok && !r.na && !(variant && MP_VM_ONLY.includes(r.id))).length;
  return `<p class="mp-note">${esc(mpTime(run.started_at))} · ${ok} / ${Math.min(asked, shown)} checks passed</p>` +
    (run.error ? `<p class="mp-note">${esc(run.error)}</p>` : "") +
    levels.map(([title, list]) => `<div class="mp-level">${esc(title)}</div>` + list.map(([k, label]) => { const r = byId[k];
      return `<div class="mp-check"><span class="mp-dot ${r ? (r.ok ? "ok" : "ko") : "na"}">${k}</span>
        <div><strong>${esc(label)}</strong><div class="d">${r ? esc(r.detail) : "not reached (an earlier check stopped the run)"}</div></div></div>`; }).join("")).join("");
}

// the guide of the variant: HTML kept in the database; only a small set of tags is kept
function mpSafeGuide(html) {
  const ok = new Set(["H3", "H4", "P", "UL", "OL", "LI", "TABLE", "THEAD", "TBODY", "TR", "TH", "TD", "PRE", "CODE", "STRONG", "EM", "BR"]);
  const doc = new DOMParser().parseFromString("<body>" + String(html || "") + "</body>", "text/html");
  const out = document.createElement("div");
  const copy = (src, dst) => {
    src.childNodes.forEach((n) => {
      if (n.nodeType === 3) dst.appendChild(document.createTextNode(n.nodeValue));
      else if (n.nodeType === 1 && ok.has(n.tagName)) { const e = document.createElement(n.tagName); copy(n, e); dst.appendChild(e); }
      else if (n.nodeType === 1) copy(n, dst);   // an unknown tag: its text is kept, the tag is not
    });
  };
  copy(doc.body, out);
  return out.innerHTML;
}

function mpRender() {
  const d = mpData;
  const phases = [["Phase 1 · set-up", d.phase1_end], ["Phase 2 · full chain and security", d.phase2_end], ["Phase 3 · graded test", d.phase3_end]].filter((x) => x[1]);
  const sub = d.subject ? (d.subject.stored ? "doc.html?d=" + d.subject.id + "&c=" + d.class_id : d.subject.url) : "";
  $("view").innerHTML = `
    <div class="card s-card"><h2>🧪 ${esc(d.title)}</h2>
      ${sub ? `<a href="${esc(sub)}" ${d.subject.stored ? "" : 'target="_blank" rel="noopener"'}>📄 ${esc(d.subject.title || "Subject")}</a>` : ""}
      ${phases.length ? `<div>${phases.map((p) => `<div class="small-t"><strong>${esc(p[0])}</strong>: until ${esc(mpDay(p[1]))}</div>`).join("")}</div>` : ""}
    </div>
    <div class="card s-card"><h2>My settings</h2>
      <div class="mp-set">
        <div><div class="lbl">Personal code</div><div class="line"><span class="mp-val" id="mpCode">${esc(d.code)}</span><button class="secondary" id="mpCopyCode">Copy</button></div></div>
        <div><div class="lbl">Alert threshold T</div><div class="line"><span class="mp-val">${Number(d.threshold).toFixed(1)}</span></div></div>
        <div><div class="lbl">Password of the <strong>classpulse</strong> account (on your broker)</div>
          <div class="line"><span class="mp-val" id="mpPw">${mpShowPw ? esc(d.cp_password) : "••••••••••••••••"}</span>
            <button class="secondary" id="mpPwShow">${mpShowPw ? "Hide" : "Show"}</button><button class="secondary" id="mpCopyPw">Copy</button></div></div>
        <div><div class="lbl">Topic of your measures</div><div class="line"><code>usthb/ec/${esc(d.matricule)}/telemetry</code></div></div>
      </div>
      <p class="mp-note">Put these values in your configuration file (not in the code), then restart your services.</p>
    </div>
    <div class="card s-card"><h2>My addresses</h2>
      ${d.variant ? `
        <label>Address of the broker tunnel (without https://)<input id="mpTb" autocomplete="off" autocapitalize="off" spellcheck="false" placeholder="xxxx-xxxx.trycloudflare.com" value="${esc(d.tunnel_broker)}"></label>
        <label>URL of the API tunnel<input id="mpTa" type="url" autocomplete="off" autocapitalize="off" spellcheck="false" placeholder="https://yyyy-yyyy.trycloudflare.com/api/status" value="${esc(d.tunnel_api)}"></label>
        <p class="mp-note">ClassPulse connects to your broker through the tunnel in MQTT over WebSocket (wss, port 443). The tunnel addresses change when the tunnels restart: type them again each time.</p>`
      : `
        <label>Address of your broker (DNS name or public IP of your VM)<input id="mpBh" autocomplete="off" autocapitalize="off" spellcheck="false" placeholder="myvm.denmarkeast.cloudapp.azure.com" value="${esc(d.broker_host)}"></label>
        <label>Port of the broker<select id="mpBp"><option value="1883" ${d.broker_port === 1883 ? "selected" : ""}>1883 (MQTT)</option><option value="8883" ${d.broker_port === 8883 ? "selected" : ""}>8883 (MQTT over TLS)</option></select></label>
        <label>URL of your API<input id="mpAu" type="url" autocomplete="off" autocapitalize="off" spellcheck="false" placeholder="http://myvm.denmarkeast.cloudapp.azure.com/api/status" value="${esc(d.api_url)}"></label>`}
      <button id="mpSaveAddr" class="green">Save my addresses</button>
      ${d.addresses_at ? `<p class="mp-note">Saved ${esc(mpTime(d.addresses_at))}.</p>` : ""}
    </div>
    ${d.variant && d.variant_guide ? `<div class="card s-card"><details id="mpGuide"><summary><strong>📘 Guide of the variant</strong> <span class="mp-note">(tap to open)</span></summary>
      <div class="mp-guide">${mpSafeGuide(d.variant_guide)}</div></details></div>` : ""}
    <div class="card s-card"><h2>Self-check</h2>
      <p class="mp-note">ClassPulse checks your chain from the Internet, as it will in the test. You can run it at any time, even before you have finished: the checks you have not reached yet stay red. Your sensor must be running. One self-check every 10 minutes.${d.variant ? " Your machine must be on and connected, and the tunnel addresses above up to date." : ""}</p>
      <button id="mpRun" class="s-big">Run self-check</button>
      <div id="mpWait" class="mp-note"></div>
      <div id="mpResults">${mpResultsHtml(d.last)}</div>
    </div>`;
  $("mpCopyCode").onclick = () => mpCopy(d.code, "Code");
  $("mpCopyPw").onclick = () => mpCopy(d.cp_password, "Password");
  $("mpPwShow").onclick = () => { mpShowPw = !mpShowPw; $("mpPw").textContent = mpShowPw ? d.cp_password : "••••••••••••••••"; $("mpPwShow").textContent = mpShowPw ? "Hide" : "Show"; };
  $("mpSaveAddr").onclick = mpSaveAddresses;
  $("mpRun").onclick = mpRunSelf;
  mpButtonState();
}

async function mpSaveAddresses() {
  const b = $("mpSaveAddr"); b.disabled = true;
  const v = (id) => ($(id) ? $(id).value.trim() : "");
  try {
    const r = await rpc("s_mp_set_addresses", { p_device: mpToken, p_broker_host: mpData.variant ? mpData.broker_host : v("mpBh"),
      p_broker_port: mpData.variant ? mpData.broker_port : Number(v("mpBp") || 1883), p_api_url: mpData.variant ? mpData.api_url : v("mpAu"),
      p_tunnel_broker: v("mpTb"), p_tunnel_api: v("mpTa") });
    toast("Addresses saved.", "ok");
    Object.assign(mpData, r, { addresses_at: new Date().toISOString(), has_target: mpData.variant ? !!(r.tunnel_broker && r.tunnel_api) : !!(r.broker_host && r.api_url) });
    if (!mpData.variant) mpData.broker_port = Number(v("mpBp") || 1883);
    mpRender();
  } catch (e) { toast(e.message, "error"); b.disabled = false; }
}

function mpButtonState() {
  const b = $("mpRun"), w = $("mpWait"); if (!b) return;
  clearInterval(mpTick);
  const running = mpData.last && mpData.last.status === "running";
  const upd = () => {
    const left = mpData.next_at ? new Date(mpData.next_at).getTime() - (Date.now() + mpClockGap) : 0;
    if (running) { b.disabled = true; w.textContent = ""; return; }
    if (!mpData.has_target) { b.disabled = true; w.textContent = "Save your addresses first."; return; }
    if (left > 0) { b.disabled = true; const m = Math.floor(left / 60000), s = Math.floor(left / 1000) % 60; w.textContent = `Next self-check possible in ${m} min ${String(s).padStart(2, "0")} s.`; return; }
    b.disabled = false; w.textContent = ""; clearInterval(mpTick);
  };
  upd(); mpTick = setInterval(upd, 1000);
}

async function mpRunSelf() {
  const b = $("mpRun"); b.disabled = true;
  try {
    await mpInvoke({ device: mpToken });
    mpData.last = { status: "running" };
    mpData.next_at = new Date(Date.now() + mpClockGap + 600000).toISOString();
    $("mpResults").innerHTML = mpResultsHtml(mpData.last);
    mpButtonState();
    mpWatch();
  } catch (e) { toast(e.message, "error"); await mpRefresh(); }
}

// the checks go on on the server: their result is read every 4 seconds
function mpWatch() {
  clearTimeout(mpPoll);
  const t0 = Date.now();
  const step = async () => {
    try {
      const d = await rpc("s_mp", { p_device: mpToken });
      if (d && d.last && d.last.status !== "running") {
        mpData = d; mpClockGap = new Date(d.now).getTime() - Date.now();
        $("mpResults").innerHTML = mpResultsHtml(d.last); mpButtonState();
        toast("Self-check finished.", "ok");
        return;
      }
    } catch (e) { /* network: try again */ }
    if (Date.now() - t0 < 300000) mpPoll = setTimeout(step, 4000);
  };
  mpPoll = setTimeout(step, 4000);
}

mpStart();

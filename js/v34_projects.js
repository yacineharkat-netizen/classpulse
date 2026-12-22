// ClassPulse v34: the Supervision tab uses the shared project space (js/project_space.js),
// adds the supervision settings (Overleaf template, Google Drive script, GitHub) and fixes the invitation of an existing account.
(window.CP_FILES = window.CP_FILES || {})["v34_projects.js"] = "33.5"; // file version, checked by the page

// ------------------------------------------------------------------ one project: the shared space replaces the old tabs
async function openProject(id, tab) {
  projId = id;
  $("projListCard").classList.add("hidden");
  const card = $("projCard");
  card.classList.remove("hidden", "card");
  if (!$("psMount")) card.innerHTML = `<div id="psMount"></div>`;
  await psMount($("psMount"), { classId: id, device: null, tab: { settings: "team", files: "docs", milestones: "deliverables" }[tab] || tab || "thread",
    onBack: () => { $("projCard").classList.add("hidden"); loadProjects(); } });
  window.scrollTo(0, 0);
}
async function reloadProject() { if (projId) await psLoad(); }

// ------------------------------------------------------------------ supervision settings (teacher only)
let supSettings = null;
function v34SettingsInit() {
  const bar = $("projNewBtn") && $("projNewBtn").parentElement;
  if (!bar || $("supSetBtn")) return;
  bar.insertAdjacentHTML("beforeend", ` <button id="supSetBtn" class="secondary hidden">⚙ Settings</button>`);
  $("projForm").insertAdjacentHTML("beforebegin", `<div id="supSetCard" class="card hidden" style="background:#F8FAFC"></div>`);
  $("supSetBtn").onclick = async () => {
    const box = $("supSetCard");
    if (!box.classList.contains("hidden")) { box.classList.add("hidden"); return; }
    try { supSettings = await rpc("t_sup_settings"); } catch (e) { toast(e.message, "error"); return; }
    v34SettingsRender(); box.classList.remove("hidden");
  };
  // new project: Drive folder and GitHub repository in one go
  $("projCreateBtn").insertAdjacentHTML("beforebegin", `<span id="projAutoBox"></span>`);
  $("projNewBtn").addEventListener("click", v34AutoBoxes);
  $("projCreateBtn").onclick = v34CreateProject;
}
async function v34AutoBoxes() {
  try { supSettings = supSettings || await rpc("t_sup_settings"); } catch (e) { return; }
  $("projAutoBox").innerHTML = (supSettings.script_url ? `<label class="tick" style="margin:0 10px 0 0"><input type="checkbox" id="projAutoDrive" checked style="width:auto"> create the Drive folder</label>` : "") +
    (supSettings.github_token_set && supSettings.github_org ? `<label class="tick" style="margin:0 10px 0 0"><input type="checkbox" id="projAutoGit" style="width:auto"> create the GitHub repository</label>` : "");
}
async function v34CreateProject() {
  let id;
  try {
    id = await rpc("t_project_create", { p_title: $("projTitle").value, p_year: $("projYear").value, p_ptype: $("projType").value,
      p_level: $("projLevel").value, p_proposal: $("projFromProp").value || null });
  } catch (e) { toast(e.message, "error"); return; }
  const wantDrive = $("projAutoDrive") && $("projAutoDrive").checked, wantGit = $("projAutoGit") && $("projAutoGit").checked;
  $("projForm").classList.add("hidden"); $("projTitle").value = "";
  $("supervisionTab").classList.remove("hidden");
  await openProject(id, "team");
  PS.classId = id;
  if (wantDrive) { try { await psDrive("folder", {}); toast("Drive folder created.", "ok"); } catch (e) { toast("Drive: " + e.message, "error"); } }
  if (wantGit) { try { const r = await psDrive("github", { name: psRepoName(PS.proj) }); toast("Repository created: " + r.url, "ok"); } catch (e) { toast("GitHub: " + e.message, "error"); } }
  if (wantDrive || wantGit) await psLoad();
  toast("Project space created. Add the team (👥 Team).", "ok");
}

function v34SettingsRender() {
  const s = supSettings;
  $("supSetCard").innerHTML = `<div class="row" style="justify-content:space-between"><h3 style="margin:0">⚙ Supervision settings</h3><button id="supSetClose" class="small secondary">✕</button></div>
    <h4>📝 Overleaf report template</h4>
    <input id="supOverleaf" type="url" placeholder="https://www.overleaf.com/read/…  (Share → link « view only »)" value="${esc(s.overleaf_template || "")}">
    <p class="muted" style="margin:2px 0 0">Shown to every team in 🔗 Links, with the steps to copy it.</p>

    <h4>📁 Google Drive (documents of the projects)</h4>
    <ol class="ps-steps">
      <li>On a computer, sign in to the Google account that will keep the files, then open <a href="https://script.google.com/home/projects/create" target="_blank" rel="noopener">a new Apps Script project</a>.</li>
      <li><button id="supScriptBtn" class="small">Show my script</button> → copy it all, paste it in place of the code there, then Save.</li>
      <li>Choose the function <em>setup</em> → Run → accept the authorisations.</li>
      <li>Deploy → New deployment → type « Web app » → Execute as: Me → Who has access: Anyone → Deploy. Copy the Web app address (…/exec) here:</li></ol>
    <div id="supScriptBox" class="hidden"><textarea id="supScriptText" rows="8" readonly style="font-family:monospace;font-size:11px"></textarea>
      <button id="supScriptCopy" class="small">Copy</button> <span class="muted">This script holds your private key: do not share it.</span></div>
    <input id="supScriptUrl" type="url" placeholder="https://script.google.com/.../exec" value="${esc(s.script_url || "")}" style="margin-top:6px">
    <div class="row" style="gap:6px;margin-top:6px">
      <label style="margin:0">Main folder <input id="supRoot" type="text" value="${esc(s.drive_root || "ClassPulse projects")}" style="max-width:220px"></label>
      <label class="tick" style="margin:0"><input type="checkbox" id="supShare" ${s.share_team ? "checked" : ""} style="width:auto"> share each project folder with its students (editors)</label></div>
    <p class="muted" style="margin:2px 0 0">The same script keeps the database awake (one call per day) and saves a copy of it in « ClassPulse backups » every Sunday (8 kept).</p>

    <h4>🐙 GitHub</h4>
    <input id="supOrg" type="text" placeholder="organisation, e.g. YH-Projects" value="${esc(s.github_org || "")}">
    <p class="muted" style="margin:4px 0 2px">Token: ${s.github_token_set ? '<span class="badge ok">saved</span> (type a new one to replace it, or « - » to delete it)' : '<span class="badge no">not set</span>'}.
      Create a « fine-grained » token on <a href="https://github.com/settings/personal-access-tokens/new" target="_blank" rel="noopener">GitHub</a>:
      resource owner = the organisation, permission « Administration: read and write ». It is kept in the Supabase vault and never shown again.</p>
    <input id="supToken" type="password" autocomplete="new-password" placeholder="github_pat_…">
    <button id="supSave" class="green" style="width:100%;margin-top:10px">Save the settings</button>`;
  $("supSetClose").onclick = () => $("supSetCard").classList.add("hidden");
  $("supScriptBtn").onclick = async () => {
    let text;
    try { const r = await fetch("apps_script/classpulse_drive.gs.txt?v=34.0", { cache: "no-store" }); text = await r.text(); if (!r.ok) throw new Error("HTTP " + r.status); }
    catch (e) { toast("The script file was not found on the site (apps_script/classpulse_drive.gs.txt).", "error"); return; }
    $("supScriptText").value = text.replace("__CLASSPULSE_SECRET__", s.script_secret).replace("__SUPABASE_URL__", CONFIG.supabaseUrl.replace(/\/$/, ""))
      .replace("__SUPABASE_KEY__", CONFIG.supabaseAnonKey).replace("__DRIVE_ROOT__", ($("supRoot").value || "ClassPulse projects").replace(/'/g, ""));
    $("supScriptBox").classList.remove("hidden");
  };
  $("supScriptCopy").onclick = async () => {
    try { await navigator.clipboard.writeText($("supScriptText").value); toast("Copied.", "ok"); } catch (e) { $("supScriptText").select(); document.execCommand("copy"); toast("Copied.", "ok"); }
  };
  $("supSave").onclick = async () => {
    try {
      await rpc("t_sup_settings_save", { p_data: { overleaf_template: $("supOverleaf").value, script_url: $("supScriptUrl").value, drive_root: $("supRoot").value,
        share_team: $("supShare").checked, github_org: $("supOrg").value } });
      const tk = $("supToken").value.trim();
      if (tk) await rpc("t_sup_github_token", { p_token: tk === "-" ? "" : tk });
      $("supToken").value = "";
      supSettings = await rpc("t_sup_settings"); v34SettingsRender(); toast("Settings saved.", "ok");
    } catch (e) { toast(e.message, "error"); }
  };
}

// ------------------------------------------------------------------ invitation code: an account that already exists
// Supabase answers a sign-up on an existing e-mail with a user that has no identity and no session: the old code then said
// « open the confirmation e-mail », which never came. Now: sign in with the usual password, or a clear message.
if ($("invBtn")) $("invBtn").onclick = async () => {
  const email = $("invEmail").value.trim(), password = $("invPassword").value, code = $("invCode").value.trim().toUpperCase();
  const note = (t) => { $("invNote").textContent = t; $("invNote").classList.remove("hidden"); };
  if (!email || !password || code.length < 6) { toast("Your e-mail, your password and the code.", "error"); return; }
  $("invBtn").disabled = true;
  try {
    let session = null;
    const first = await db.auth.signInWithPassword({ email, password });
    if (!first.error) session = first.data.session;
    else {
      if (password.length < 8) { note("No account with this e-mail and password. A new account needs a password of 8 characters or more."); return; }
      const up = await db.auth.signUp({ email, password });
      const exists = (up.error && /already|registered|exists/i.test(up.error.message)) || (up.data && up.data.user && Array.isArray(up.data.user.identities) && !up.data.user.identities.length);
      if (exists) { note("This e-mail already has a ClassPulse account, with another password. Type your usual password (or ask the supervisor to add your e-mail directly to the project: no code needed)."); return; }
      if (up.error) { toast(up.error.message, "error"); return; }
      session = up.data.session;
      if (!session) { note("Account created. Open the confirmation e-mail sent to " + email + ", then come back here and click this button again (same e-mail, password and code)."); return; }
    }
    const r = await rpc("t_claim_invite", { p_code: code });
    $("loginView").classList.add("hidden");
    await showApp();
    toast(r && r.kind === "project" ? "Welcome: the project « " + r.class_name + " » is in your 🎓 Supervision tab." : "Welcome: you are now assistant of this class.", "ok");
  } catch (e) { toast(e.message, "error"); }
  finally { $("invBtn").disabled = false; }
};

v34SettingsInit();
// the settings button is for teachers only (an assistant or a co-supervisor never sees it)
const v34InitSupervision = initSupervision;
initSupervision = async function () {
  await v34InitSupervision();
  if ($("supSetBtn")) $("supSetBtn").classList.toggle("hidden", !meIsTeacher);
  v35OpenFromLink();
};
// v35: a tap on a notification of a project opens teacher.html?project=<id>&tab=thread|journal -> straight into that project
let v35LinkDone = false;
function v35OpenFromLink() {
  if (v35LinkDone) return;
  const q = new URLSearchParams(location.search), id = q.get("project");
  if (!id || !/^[0-9a-f-]{36}$/i.test(id)) return;
  v35LinkDone = true;
  const tab = ["thread", "journal", "deliverables", "docs"].includes(q.get("tab")) ? q.get("tab") : "thread";
  try { history.replaceState(null, "", location.pathname); } catch (e) { /* keep the address */ }
  showTab("supervision");
  openProject(id, tab).catch((e) => toast(e.message, "error"));
}

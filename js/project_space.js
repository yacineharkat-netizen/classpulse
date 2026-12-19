// ClassPulse v34: the space of a supervised project, the same for the team (project.html) and the supervisors (teacher.html).
// Tabs: thread, deliverables, meetings, documents (Google Drive), links (GitHub, Drive, Overleaf), team, journal, report.
// Everything goes through the pj_* functions of the database; documents go to the supervisor's Drive through the
// Edge Function « project-drive », never into the database.
(window.CP_FILES = window.CP_FILES || {})["project_space.js"] = "33.5"; // file version, checked by the page

Object.assign(ERROR_MESSAGES, {
  READ_ONLY: "You can read this project but not change it. Ask the supervisor for full access.",
  NOT_IN_PROJECT: "You are no longer in the team of this project.",
  BAD_LINK: "Give a full address that starts with https://",
  BAD_ROLE: "Unknown role.",
  BAD_EMAIL: "Check the e-mail address.",
  THAT_IS_YOU: "This is your own account: you already have every right on this project.",
  STAFF_ONLY: "Only a supervisor can do this.",
  NOT_YOURS: "Only the person who added it (or the supervisor) can delete it.",
  DRIVE_NOT_SET: "The supervisor has not connected Google Drive yet (Supervision settings).",
  GITHUB_NOT_SET: "GitHub is not set up yet (Supervision settings: organisation and token).",
  GITHUB_REPO_EXISTS: "A repository with this name already exists in the organisation.",
  GITHUB_ERROR: "GitHub refused the request. Check the token and the organisation.",
  BAD_TICKET: "The request expired. Try again.",
  BAD_SCRIPT_URL: "The script address must look like https://script.google.com/.../exec",
  BAD_OVERLEAF_LINK: "The Overleaf address must start with https://www.overleaf.com/",
  BAD_GITHUB_ORG: "Invalid GitHub organisation name.",
  BAD_GITHUB_TOKEN: "This GitHub token is not valid (it starts with github_pat_ or ghp_).",
  TOO_MANY_REQUESTS: "Too many requests in one hour. Try again later.",
  BAD_SECRET: "The Google script does not have the right secret: copy the script again from the settings.",
  OUTSIDE_ROOT: "This Drive file is outside the ClassPulse folder.",
  DRIVE_SCRIPT_ERROR: "The Google script did not answer correctly. Check that it is deployed for « Anyone ».",
  BAD_ACTION: "Unknown action.",
  NOT_FOUND: "Not found (deleted meanwhile?). Reload the page.",
  FILE_TOO_BIG: "This file is bigger than 20 MB: put it on Drive yourself and add its link in Links.",
});

const PS_TABS = [["thread", "💬", "Thread"], ["deliverables", "🏁", "Deliverables"], ["meetings", "🗓", "Meetings"], ["docs", "📂", "Documents"],
  ["links", "🔗", "Links"], ["team", "👥", "Team"], ["journal", "📜", "Journal"], ["report", "📄", "Report"]];
const PS_ROLES = { co_supervisor: "co-supervisor", partner: "partner", assistant: "assistant", jury: "jury", guest: "guest" };
const PS_STATE = { todo: ["to do", "closed"], handed: ["handed in: to review", "orange"], to_fix: ["to fix", "no"], validated: ["validated", "ok"] };
const PS_DOC_KIND = { submission: ["version to review", "orange"], reference: ["reference", "info"], doc: ["document", "closed"] };
const PS_LINK_KIND = { github: "🐙 GitHub", drive: "📁 Drive", overleaf: "📝 Overleaf", other: "🔗 Link" };
const PS_MAX_MB = 20;

const PS = { el: null, classId: null, device: null, proj: null, me: null, tab: "thread", drafts: {}, editing: null, onBack: null, busy: false };

// ------------------------------------------------------------------ entry point
async function psMount(el, opts) {
  PS.el = el; PS.classId = opts.classId; PS.device = opts.device || null; PS.onBack = opts.onBack || null;
  PS.tab = opts.tab || PS.tab || "thread"; PS.editing = null;
  await psLoad();
}
async function psLoad() {
  try {
    const r = await rpc("pj_space", { p_device: PS.device, p_class: PS.classId });
    PS.proj = r.project; PS.me = r.me; psRender();
  } catch (e) {
    PS.el.innerHTML = `<div class="card"><p>${esc(e.message)}</p>${PS.onBack ? `<button id="psBackErr" class="secondary">← Back</button>` : ""}</div>`;
    if (PS.onBack) $("psBackErr").onclick = PS.onBack;
  }
}
const psStaff = () => PS.me && PS.me.kind !== "student";
const psOwner = () => PS.me && PS.me.is_owner;
const psWrite = () => PS.me && PS.me.can_write;
async function psCall(fn, args, okText) {
  if (PS.busy) return false;
  PS.busy = true;
  try { await rpc(fn, args); if (okText) toast(okText, "ok"); await psLoad(); return true; }
  catch (e) { toast(e.message, "error"); return false; }
  finally { PS.busy = false; }
}
// device first for the functions open to the whole project
const psArgs = (more) => Object.assign({ p_device: PS.device, p_class: PS.classId }, more || {});
const nl2br = (t) => esc(t || "").replace(/\n/g, "<br>");
const linkify = (t) => nl2br(t).replace(/(https?:\/\/[^\s<]+)/g, '<a href="$1" target="_blank" rel="noopener">$1</a>');

// ------------------------------------------------------------------ spell check (FR / EN), kept in this browser
function psSpellLang() { try { return localStorage.getItem("cp_spell_lang") || "fr"; } catch (e) { return "fr"; } }
function psSpellAttrs() { return `spellcheck="true" lang="${psSpellLang()}" autocapitalize="sentences"`; }
function psSpellToggle() {
  return `<span class="ps-spell">✓ spelling <button class="small ${psSpellLang() === "fr" ? "" : "secondary"}" data-spell="fr">FR</button><button class="small ${psSpellLang() === "en" ? "" : "secondary"}" data-spell="en">EN</button></span>`;
}
function psBindSpell(box) {
  box.querySelectorAll("[data-spell]").forEach((b) => b.onclick = () => {
    try { localStorage.setItem("cp_spell_lang", b.dataset.spell); } catch (e) { /* private mode */ }
    PS.el.querySelectorAll("textarea, input[type=text], input:not([type])").forEach((t) => { t.lang = b.dataset.spell; t.spellcheck = true; });
    box.querySelectorAll("[data-spell]").forEach((x) => x.classList.toggle("secondary", x.dataset.spell !== b.dataset.spell));
  });
}

// ------------------------------------------------------------------ the page
function psRender() {
  const p = PS.proj, me = PS.me;
  const next = p.deliverables.find((m) => m.state !== "validated");
  const quick = [];
  p.links.filter((l) => l.kind !== "other").forEach((l) => quick.push(`<a class="ps-chip" href="${esc(l.url)}" target="_blank" rel="noopener">${PS_LINK_KIND[l.kind] || "🔗"}${l.label && l.label !== "Repository" ? " · " + esc(l.label) : ""}</a>`));
  if (p.drive_url && !p.links.some((l) => l.url === p.drive_url)) quick.push(`<a class="ps-chip" href="${esc(p.drive_url)}" target="_blank" rel="noopener">📁 Project folder</a>`);
  if (p.github && !p.links.some((l) => l.url === p.github)) quick.push(`<a class="ps-chip" href="${esc(p.github)}" target="_blank" rel="noopener">🐙 GitHub</a>`);
  const staffLine = p.staff.length ? " · " + p.staff.map((s) => `${esc(s.email.split("@")[0])} <span class="muted">(${esc((s.roles || []).map((r) => PS_ROLES[r] || r).join(", ") || "co-supervisor")})</span>`).join(", ") : "";
  PS.el.innerHTML = `<div class="card ps">
    <div class="row" style="justify-content:space-between;gap:6px">
      ${PS.onBack ? `<button id="psBack" class="small secondary">← Projects</button>` : "<span></span>"}
      <span>${me.can_write ? "" : '<span class="badge closed">read only</span> '}<button id="psReload" class="small secondary" title="Reload">↻</button></span></div>
    <h2 style="margin:6px 0 2px">🎓 ${esc(p.title)}</h2>
    <div class="muted">${esc(PROJECT_TYPE[p.ptype] || "Project")}${p.level ? " · " + esc(p.level) : ""} · ${esc(p.year || "")} ·
      <span class="badge ${p.status === "in_progress" ? "open" : "closed"}">${esc(PROJECT_STATUS[p.status] || "in progress")}</span></div>
    <div style="margin-top:4px">Supervisor: <strong>${esc(p.teacher || "")}</strong>${staffLine}<br>
      Team: ${p.team.length ? p.team.map((s) => esc(s.name) + (me.kind === "student" && s.id === me.id ? " (you)" : "")).join(", ") : '<span class="muted">nobody yet</span>'}</div>
    ${next ? `<div style="margin-top:4px">Next: <strong>${esc(next.title)}</strong>${next.due ? ` <span class="${next.late ? "late" : "muted"}">${next.late ? "⚠ " : ""}${esc(dayText(next.due))}</span>` : ""} <span class="badge ${PS_STATE[next.state][1]}">${PS_STATE[next.state][0]}</span></div>` : ""}
    ${quick.length ? `<div class="ps-chips">${quick.join("")}</div>` : ""}
    <div class="sub-tabs ps-tabs">${PS_TABS.map(([k, i, l]) => `<button data-pstab="${k}" class="${PS.tab === k ? "active" : ""}">${i} ${l}${psBadge(k)}</button>`).join("")}</div>
    <div id="psBox"></div></div>`;
  if (PS.onBack) $("psBack").onclick = PS.onBack;
  $("psReload").onclick = psLoad;
  PS.el.querySelectorAll("[data-pstab]").forEach((b) => b.onclick = () => { PS.tab = b.dataset.pstab; PS.editing = null; psRender(); });
  ({ thread: psThread, deliverables: psDeliverables, meetings: psMeetings, docs: psDocs, links: psLinks, team: psTeam, journal: psJournal, report: psReport })[PS.tab]();
  psBindSpell(PS.el);
}
function psBadge(tab) {
  const p = PS.proj;
  if (tab === "deliverables") {
    const n = psStaff() ? p.deliverables.filter((m) => m.state === "handed").length : p.deliverables.filter((m) => m.state === "to_fix").length;
    return n ? ` <span class="badge orange">${n}</span>` : "";
  }
  return "";
}

// ------------------------------------------------------------------ thread
function psThread() {
  const box = $("psBox");
  box.innerHTML = `<div id="psPosts" class="proj-posts">${projectPostsHtml(PS.proj.posts, "data-oldfile")}</div>
    ${psWrite() ? `<textarea id="psPostBody" rows="3" maxlength="4000" placeholder="A message to the whole project" style="margin-top:8px" ${psSpellAttrs()}></textarea>
    <div class="row" style="justify-content:space-between;margin-top:6px">${psSpellToggle()}<button id="psPostBtn" class="green">Send</button></div>` : ""}`;
  box.querySelectorAll("[data-oldfile]").forEach((a) => a.onclick = (e) => { e.preventDefault(); psOldFileGet(Number(a.dataset.oldfile)); });
  $("psPosts").scrollTop = $("psPosts").scrollHeight;
  if (!psWrite()) return;
  $("psPostBody").value = PS.drafts.post || "";
  $("psPostBody").oninput = () => { PS.drafts.post = $("psPostBody").value; };
  $("psPostBtn").onclick = async () => { if (await psCall("pj_post", psArgs({ p_body: $("psPostBody").value }))) PS.drafts.post = ""; };
}

// ------------------------------------------------------------------ deliverables
function psDeliverables() {
  const p = PS.proj, staff = psStaff(), w = psWrite();
  const rows = p.deliverables.map((m) => {
    if (PS.editing === "d" + m.id) return psDeliverableForm(m);
    const st = PS_STATE[m.state];
    return `<div class="ms-row ps-dl ${m.state === "validated" ? "ok" : m.late ? "late-row" : ""}">
      <div><strong>${esc(m.title)}</strong> <span class="badge ${st[1]}">${st[0]}</span>
        ${m.due ? ` <span class="${m.late ? "late" : "muted"}">${m.late ? "⚠ " : ""}${esc(dayText(m.due))}</span>` : ""}</div>
      ${m.link ? `<div>🔗 <a href="${esc(m.link)}" target="_blank" rel="noopener">${esc(m.link.replace(/^https?:\/\//, "").slice(0, 70))}</a></div>` : ""}
      ${m.note ? `<div class="muted">${nl2br(m.note)}</div>` : ""}
      ${m.handed_by && m.state !== "todo" ? `<div class="muted">handed in by ${esc(m.handed_by)}${m.done_at ? " · " + esc(whenText(m.done_at)) : ""}</div>` : ""}
      ${m.feedback ? `<div class="file-comment">💬 ${nl2br(m.feedback)}</div>` : ""}
      ${w ? `<div class="row" style="gap:6px;margin-top:4px">
        ${m.state !== "validated" ? `<button class="small ${m.state === "handed" ? "secondary" : "green"}" data-dhand="${m.id}">${m.state === "handed" ? "Change what I handed in" : "📥 Hand in"}</button>` : ""}
        ${m.state === "handed" ? `<button class="small secondary" data-dunhand="${m.id}">Take back</button>` : ""}
        ${staff && m.state !== "validated" ? `<button class="small green" data-dreview="validate" data-id="${m.id}">✔ Validate</button><button class="small" data-dreview="fix" data-id="${m.id}">✏ To fix</button>` : ""}
        ${staff && m.state === "validated" ? `<button class="small secondary" data-dreview="reopen" data-id="${m.id}">Reopen</button>` : ""}
        <button class="small secondary" data-dedit="${m.id}">✏</button>
        ${staff || m.state !== "validated" ? `<button class="small red" data-ddel="${m.id}">✕</button>` : ""}</div>` : ""}
      ${PS.editing === "h" + m.id ? psHandForm(m) : ""}${PS.editing === "f" + m.id ? psFixForm(m) : ""}</div>`;
  }).join("");
  $("psBox").innerHTML = (rows || `<p class="muted">No deliverable yet.${staff && w ? " « Add the usual steps » gives a list to adapt." : ""}</p>`) +
    (w ? (PS.editing === "dnew" ? psDeliverableForm(null) : `<div class="row" style="margin-top:8px;gap:6px"><button id="psDlNew">＋ Add a deliverable</button>
      ${staff && !p.deliverables.length ? `<button id="psDlTpl" class="secondary">Add the usual steps</button>` : ""}</div>`) : "") +
    `<p class="muted" style="margin:8px 0 0">The team hands in each deliverable (a link to the file, Overleaf or GitHub, and a note); the supervisor validates it or asks for a fix.</p>`;
  const box = $("psBox");
  if ($("psDlNew")) $("psDlNew").onclick = () => { PS.editing = "dnew"; psRender(); };
  if ($("psDlTpl")) $("psDlTpl").onclick = () => psCall("pj_deliverables_template", { p_class: PS.classId }, "Steps added: set their dates (✏).");
  box.querySelectorAll("[data-dedit]").forEach((b) => b.onclick = () => { PS.editing = "d" + b.dataset.dedit; psRender(); });
  box.querySelectorAll("[data-dhand]").forEach((b) => b.onclick = () => { PS.editing = "h" + b.dataset.dhand; psRender(); });
  box.querySelectorAll("[data-ddel]").forEach((b) => b.onclick = () => { if (confirm("Delete this deliverable?")) psCall("pj_deliverable_delete", psArgs({ p_id: Number(b.dataset.ddel) })); });
  box.querySelectorAll("[data-dunhand]").forEach((b) => b.onclick = () => psCall("pj_deliverable_hand", psArgs({ p_id: Number(b.dataset.dunhand), p_done: false, p_link: null, p_note: null })));
  box.querySelectorAll("[data-dreview]").forEach((b) => b.onclick = () => {
    if (b.dataset.dreview === "fix") { PS.editing = "f" + b.dataset.id; psRender(); return; }
    psCall("pj_deliverable_review", { p_class: PS.classId, p_id: Number(b.dataset.id), p_action: b.dataset.dreview, p_feedback: null });
  });
  const cancel = box.querySelector("[data-cancel]"); if (cancel) cancel.onclick = () => { PS.editing = null; psRender(); };
  const save = $("psDlSave");
  if (save) save.onclick = async () => {
    const id = save.dataset.id ? Number(save.dataset.id) : null;
    if (await psCall("pj_deliverable_save", psArgs({ p_id: id, p_title: $("psDlTitle").value, p_due: $("psDlDue").value || null }))) { PS.editing = null; psRender(); }
  };
  const hand = $("psHandSave");
  if (hand) hand.onclick = async () => {
    const link = $("psHandLink").value.trim();
    if (link && !/^https?:\/\//i.test(link)) { toast(ERROR_MESSAGES.BAD_LINK, "error"); return; }
    if (await psCall("pj_deliverable_hand", psArgs({ p_id: Number(hand.dataset.id), p_done: true, p_link: link, p_note: $("psHandNote").value }), "Handed in: the supervisor sees it in Deliverables.")) { PS.editing = null; psRender(); }
  };
  const fix = $("psFixSave");
  if (fix) fix.onclick = async () => {
    if (await psCall("pj_deliverable_review", { p_class: PS.classId, p_id: Number(fix.dataset.id), p_action: "fix", p_feedback: $("psFixText").value })) { PS.editing = null; psRender(); }
  };
}
function psDeliverableForm(m) {
  return `<div class="card ps-form"><input id="psDlTitle" type="text" maxlength="200" placeholder="Deliverable, e.g. Chapter 2, Prototype, Final report" value="${esc(m ? m.title : "")}" ${psSpellAttrs()}>
    <label style="margin-top:6px">Due date (optional) <input type="date" id="psDlDue" value="${esc(m && m.due ? m.due : "")}" style="width:auto"></label>
    <div class="row" style="margin-top:6px;gap:6px"><button id="psDlSave" class="green" data-id="${m ? m.id : ""}">Save</button><button class="secondary" data-cancel>Cancel</button></div></div>`;
}
function psHandForm(m) {
  return `<div class="card ps-form"><input id="psHandLink" type="url" inputmode="url" placeholder="Link (Drive, Overleaf, GitHub…), optional" value="${esc(m.link || "")}">
    <textarea id="psHandNote" rows="2" maxlength="2000" placeholder="A note for the supervisor (optional)" style="margin-top:6px" ${psSpellAttrs()}>${esc(m.note || "")}</textarea>
    <p class="muted" style="margin:4px 0 0">A file? Upload it in 📂 Documents, then paste its link here.</p>
    <div class="row" style="margin-top:6px;gap:6px"><button id="psHandSave" class="green" data-id="${m.id}">📥 Hand in</button><button class="secondary" data-cancel>Cancel</button></div></div>`;
}
function psFixForm(m) {
  return `<div class="card ps-form"><textarea id="psFixText" rows="3" maxlength="4000" placeholder="What must be fixed" ${psSpellAttrs()}>${esc(m.feedback || "")}</textarea>
    <div class="row" style="margin-top:6px;gap:6px"><button id="psFixSave" data-id="${m.id}">Ask for a fix</button><button class="secondary" data-cancel>Cancel</button></div></div>`;
}

// ------------------------------------------------------------------ meetings
function psMeetings() {
  const p = PS.proj, w = psWrite();
  const g = PS.editing && PS.editing.startsWith("m") ? p.meetings.find((x) => "m" + x.id === PS.editing) : null;
  const form = w ? psMeetingForm(g) : "";
  const list = p.meetings.length ? p.meetings.map((m) => `<div class="meeting ${g && g.id === m.id ? "ps-editing" : ""}">
      <div class="row" style="justify-content:space-between"><strong>🗓 ${esc(dayText(m.day))}</strong>
        ${w ? `<span><button class="small secondary" data-mtedit="${m.id}">✏</button> <button class="small red" data-mtdel="${m.id}">✕</button></span>` : ""}</div>
      ${m.attendees ? `<div class="muted">Present: ${esc(m.attendees)}</div>` : ""}
      ${m.notes ? `<div class="mt-part">${linkify(m.notes)}</div>` : ""}
      ${m.decisions ? `<div class="mt-part"><strong>Decisions:</strong><br>${linkify(m.decisions)}</div>` : ""}
      ${m.next_tasks ? `<div class="mt-part"><strong>Next tasks:</strong><br>${linkify(m.next_tasks)}</div>` : ""}</div>`).join("")
    : `<p class="muted">No meeting yet.</p>`;
  $("psBox").innerHTML = form + list;
  const box = $("psBox");
  box.querySelectorAll("[data-mtedit]").forEach((b) => b.onclick = () => { PS.editing = "m" + b.dataset.mtedit; psRender(); $("psMtDay").scrollIntoView({ block: "center" }); });
  box.querySelectorAll("[data-mtdel]").forEach((b) => b.onclick = () => { if (confirm("Delete these minutes?")) psCall("pj_meeting_delete", psArgs({ p_id: Number(b.dataset.mtdel) })); });
  if (!w) return;
  // the people present: one tap each, plus a free field for guests
  box.querySelectorAll("[data-who]").forEach((c) => c.onchange = psMeetingWho);
  const cancel = box.querySelector("[data-cancel]"); if (cancel) cancel.onclick = () => { PS.editing = null; PS.drafts.meeting = null; psRender(); };
  ["psMtNotes", "psMtDecisions", "psMtNext", "psMtOthers"].forEach((id) => { $(id).oninput = () => { PS.drafts.meeting = psMeetingValues(); }; });
  $("psMtSave").onclick = async () => {
    const v = psMeetingValues();
    if (await psCall("pj_meeting_save", psArgs({ p_id: g ? g.id : null, p_day: v.day || null, p_attendees: v.who, p_notes: v.notes, p_decisions: v.decisions, p_next: v.next }), "Minutes saved: everybody in the project can read them.")) {
      PS.editing = null; PS.drafts.meeting = null; psRender();
    }
  };
}
function psPeople() {
  const p = PS.proj;
  return [p.teacher].concat(p.staff.map((s) => s.email.split("@")[0])).concat(p.team.map((s) => s.name)).filter(Boolean);
}
function psMeetingForm(g) {
  const d = (!g && PS.drafts.meeting) || null;
  const v = g ? { day: g.day, who: g.attendees, notes: g.notes, decisions: g.decisions, next: g.next_tasks } : d || { day: new Date().toISOString().slice(0, 10), who: "", notes: "", decisions: "", next: "" };
  const people = psPeople(), present = (v.who || "").split(",").map((x) => x.trim()).filter(Boolean);
  const others = present.filter((x) => !people.includes(x)).join(", ");
  return `<div class="card ps-form">
    <div class="row" style="justify-content:space-between"><strong>${g ? "✏ Edit the minutes" : "＋ New meeting"}</strong>${psSpellToggle()}</div>
    <label style="margin-top:6px">Date <input type="date" id="psMtDay" value="${esc(v.day || "")}" style="width:auto"></label>
    <div class="ps-who">Present: ${people.map((n) => `<label class="ps-tick"><input type="checkbox" data-who="${esc(n)}" ${present.includes(n) ? "checked" : ""}> ${esc(n)}</label>`).join("")}</div>
    <input id="psMtOthers" type="text" placeholder="others present (optional)" value="${esc(others)}" ${psSpellAttrs()}>
    <textarea id="psMtNotes" rows="3" placeholder="What was shown or discussed" style="margin-top:6px" ${psSpellAttrs()}>${esc(v.notes || "")}</textarea>
    <textarea id="psMtDecisions" rows="2" placeholder="Decisions" style="margin-top:6px" ${psSpellAttrs()}>${esc(v.decisions || "")}</textarea>
    <textarea id="psMtNext" rows="2" placeholder="Next tasks: who, what, by when" style="margin-top:6px" ${psSpellAttrs()}>${esc(v.next || "")}</textarea>
    <p class="muted" style="margin:4px 0 0">Every field is optional.</p>
    <div class="row" style="margin-top:6px;gap:6px"><button id="psMtSave" class="green">Save the minutes</button>${g || d ? `<button class="secondary" data-cancel>Cancel</button>` : ""}</div></div>`;
}
function psMeetingWho() { PS.drafts.meeting = psMeetingValues(); }
function psMeetingValues() {
  const who = Array.from(PS.el.querySelectorAll("[data-who]:checked")).map((c) => c.dataset.who);
  const others = ($("psMtOthers").value || "").split(",").map((x) => x.trim()).filter(Boolean);
  return { day: $("psMtDay").value, who: who.concat(others).join(", "), notes: $("psMtNotes").value, decisions: $("psMtDecisions").value, next: $("psMtNext").value };
}

// ------------------------------------------------------------------ documents (Google Drive of the supervisor)
async function psDrive(action, params, payload) {
  const ticket = await rpc("pj_ticket", psArgs({ p_action: action, p_params: params || {} }));
  let r;
  try {
    r = await fetch(CONFIG.supabaseUrl.replace(/\/$/, "") + "/functions/v1/project-drive", {
      method: "POST", headers: { "Content-Type": "application/json", apikey: CONFIG.supabaseAnonKey, Authorization: "Bearer " + CONFIG.supabaseAnonKey },
      body: JSON.stringify(Object.assign({ ticket }, payload || {})),
    });
  } catch (e) { throw new Error(ERROR_MESSAGES.NETWORK); }
  const j = await r.json().catch(() => null);
  if (!j || !j.ok) throw new Error(errorText({ message: (j && j.error) || "HTTP " + r.status }));
  return j;
}
function psDocs() {
  const p = PS.proj, w = psWrite(), staff = psStaff();
  let html = "";
  if (!p.drive_on) {
    html += `<p class="muted">Documents are kept in the supervisor's Google Drive, not in ClassPulse. ${psOwner() ? "Connect Drive in ⚙ Supervision settings (list of projects)." : "The supervisor has not connected it yet: meanwhile, add links in 🔗 Links."}</p>`;
  } else if (w) {
    html += `<div class="card ps-form"><input type="file" id="psDocFile">
      <select id="psDocKind" style="margin-top:6px">${staff ? `<option value="reference">reference (paper, datasheet, template)</option><option value="doc">document</option><option value="submission">version to review</option>`
        : `<option value="submission">a version for the supervisor to review</option><option value="doc">a document for the team</option><option value="reference">a reference (paper, datasheet)</option>`}</select>
      <input id="psDocNote" type="text" maxlength="300" placeholder="note, e.g. chapter 2, version 3" style="margin-top:6px" ${psSpellAttrs()}>
      <button id="psDocBtn" style="width:100%;margin-top:6px">⬆ Upload to the project folder</button>
      <p class="muted" style="margin:6px 0 0">Up to ${PS_MAX_MB} MB. The file goes to the project folder in Google Drive${p.drive_url ? ` (<a href="${esc(p.drive_url)}" target="_blank" rel="noopener">open the folder</a>)` : ""}.</p></div>`;
  }
  html += p.docs.length ? p.docs.map((d) => `<div class="file-row">
      <div><a href="#" data-docget="${d.id}">📄 ${esc(d.name)}</a> <span class="badge ${(PS_DOC_KIND[d.kind] || PS_DOC_KIND.doc)[1]}">${(PS_DOC_KIND[d.kind] || PS_DOC_KIND.doc)[0]}</span>
        ${d.url ? `<a class="small" href="${esc(d.url)}" target="_blank" rel="noopener" title="Open in Drive">↗ Drive</a>` : ""}</div>
      <div class="muted">${esc(sizeText(d.size || 0))} · ${esc(d.by || "")} · ${esc(whenText(d.at))}${d.note ? " · " + esc(d.note) : ""}</div>
      ${d.comment ? `<div class="file-comment">💬 ${nl2br(d.comment)} <span class="muted">${esc(whenText(d.comment_at))}</span></div>` : ""}
      ${PS.editing === "c" + d.id ? `<div class="card ps-form"><textarea id="psComText" rows="3" maxlength="4000" ${psSpellAttrs()}>${esc(d.comment || "")}</textarea>
        <div class="row" style="margin-top:6px;gap:6px"><button id="psComSave" data-id="${d.id}">Save the comment</button><button class="secondary" data-cancel>Cancel</button></div></div>` : ""}
      ${w ? `<div class="row" style="gap:6px;margin-top:4px">${staff ? `<button class="small secondary" data-doccom="${d.id}">💬 ${d.comment ? "Change the comment" : "Comment"}</button>` : ""}
        ${staff || d.mine ? `<button class="small red" data-docdel="${d.id}">Delete</button>` : ""}</div>` : ""}</div>`).join("")
    : (p.drive_on ? `<p class="muted">No document yet.</p>` : "");
  if (p.old_files.length) {
    const left = p.old_files.filter((f) => !f.moved);
    html += `<h3 style="margin-top:14px">Older files (kept in ClassPulse)</h3>
      ${psOwner() && p.drive_on && left.length ? `<p class="muted">These files take room in the database. <button id="psMoveAll" class="small">Move the ${left.length} file(s) to Drive</button></p>` : ""}` +
      p.old_files.map((f) => `<div class="file-row"><a href="#" data-oldfile="${f.id}">📎 ${esc(f.name)}</a> <span class="muted">${esc(sizeText(f.size || 0))} · ${esc(f.by)} · ${esc(whenText(f.at))}</span>
        ${f.moved ? ' <span class="badge ok">copied to Drive</span>' : psOwner() && p.drive_on ? ` <button class="small secondary" data-move="${f.id}">→ Drive</button>` : ""}</div>`).join("");
  }
  $("psBox").innerHTML = html;
  const box = $("psBox");
  box.querySelectorAll("[data-oldfile]").forEach((a) => a.onclick = (e) => { e.preventDefault(); psOldFileGet(Number(a.dataset.oldfile)); });
  box.querySelectorAll("[data-docget]").forEach((a) => a.onclick = async (e) => {
    e.preventDefault(); toast("Downloading…");
    try {
      const f = await psDrive("get", { doc: Number(a.dataset.docget) });
      if (f.data) saveBase64(f.name, f.mime, f.data); else if (f.url) window.open(f.url, "_blank", "noopener");
    } catch (x) { toast(x.message, "error"); }
  });
  box.querySelectorAll("[data-doccom]").forEach((b) => b.onclick = () => { PS.editing = "c" + b.dataset.doccom; psRender(); });
  const cancel = box.querySelector("[data-cancel]"); if (cancel) cancel.onclick = () => { PS.editing = null; psRender(); };
  if ($("psComSave")) $("psComSave").onclick = async () => {
    if (await psCall("pj_doc_comment", { p_class: PS.classId, p_id: Number($("psComSave").dataset.id), p_comment: $("psComText").value })) { PS.editing = null; psRender(); }
  };
  box.querySelectorAll("[data-docdel]").forEach((b) => b.onclick = async () => {
    if (!confirm("Delete this document? It goes to the Drive trash of the supervisor.")) return;
    try { await psDrive("trash", { doc: Number(b.dataset.docdel) }); toast("Deleted.", "ok"); await psLoad(); } catch (x) { toast(x.message, "error"); }
  });
  box.querySelectorAll("[data-move]").forEach((b) => b.onclick = () => psMove([Number(b.dataset.move)]));
  if ($("psMoveAll")) $("psMoveAll").onclick = () => psMove(p.old_files.filter((f) => !f.moved).map((f) => f.id));
  if ($("psDocBtn")) $("psDocBtn").onclick = async () => {
    const file = $("psDocFile").files[0];
    if (!file) { toast("Choose a file first.", "error"); return; }
    if (file.size > PS_MAX_MB * 1024 * 1024) { toast(ERROR_MESSAGES.FILE_TOO_BIG, "error"); return; }
    $("psDocBtn").disabled = true; $("psDocBtn").textContent = "Uploading…";
    try {
      await psDrive("upload", {}, { name: file.name, mime: file.type, data: await fileToBase64(file), kind: $("psDocKind").value, note: $("psDocNote").value });
      toast("Document added: everybody sees it in the thread.", "ok"); await psLoad();
    } catch (x) { toast(x.message, "error"); $("psDocBtn").disabled = false; $("psDocBtn").textContent = "⬆ Upload to the project folder"; }
  };
}
async function psMove(ids) {
  let done = 0;
  for (const id of ids) {
    toast(`Moving to Drive: ${done + 1} / ${ids.length}…`);
    try { await psDrive("migrate", { file: id }); done++; } catch (x) { toast(x.message, "error"); break; }
  }
  if (done) toast(`${done} file(s) copied to Drive. They can now be deleted from ClassPulse (old Files list).`, "ok");
  await psLoad();
}
async function psOldFileGet(id) {
  toast("Downloading…");
  try {
    const f = PS.device ? await rpc("s_project_file_get", { p_device: PS.device, p_id: id }) : await rpc("t_project_file_get", { p_id: id });
    saveBase64(f.name, f.mime, f.data);
  } catch (e) { toast(e.message, "error"); }
}

// ------------------------------------------------------------------ links
function psLinks() {
  const p = PS.proj, w = psWrite();
  let html = "";
  if (p.overleaf_template) {
    html += `<div class="card ps-form">📝 <strong>Report template (Overleaf)</strong>
      <ol class="ps-steps"><li><a href="${esc(p.overleaf_template)}" target="_blank" rel="noopener">Open the template</a> (sign in to Overleaf).</li>
      <li>Menu → <em>Copy project</em>: your team gets its own copy.</li><li>Share your copy with the supervisor (Share → his e-mail).</li>
      <li>Paste the link of your copy below, type « Overleaf ».</li></ol></div>`;
  }
  if (psOwner()) {
    const hasGit = p.links.some((l) => l.kind === "github");
    html += `<div class="row" style="gap:6px;margin-bottom:8px">
      ${p.github_on && !hasGit ? `<button id="psMkRepo" class="small">🐙 Create the GitHub repository</button>` : ""}
      ${p.drive_on ? `<button id="psMkFolder" class="small secondary">📁 ${p.drive_ready ? "Share the Drive folder with the team again" : "Create the Drive folder"}</button>` : ""}</div>`;
  }
  const groups = ["github", "overleaf", "drive", "other"].map((k) => [k, p.links.filter((l) => l.kind === k)]).filter(([, l]) => l.length);
  html += groups.length ? groups.map(([k, ls]) => `<h3 style="margin:10px 0 4px">${PS_LINK_KIND[k]}</h3>` + ls.map((l) => `<div class="file-row">
      <a href="${esc(l.url)}" target="_blank" rel="noopener">${esc(l.label || l.url.replace(/^https?:\/\//, "").slice(0, 60))}</a>
      <span class="muted">· ${esc(l.by || "")}</span>
      ${k === "github" ? ` <button class="small secondary" data-gh="${l.id}">Last commits</button><div id="psGh${l.id}"></div>` : ""}
      ${w ? ` <button class="small red" data-ldel="${l.id}">✕</button>` : ""}</div>`).join("")).join("")
    : `<p class="muted">No link yet.</p>`;
  if (w) {
    html += `<div class="card ps-form" style="margin-top:10px"><strong>＋ Add a link</strong>
      <select id="psLnKind" style="margin-top:6px"><option value="github">GitHub</option><option value="overleaf">Overleaf</option><option value="drive">Drive / Docs</option><option value="other">Other</option></select>
      <input id="psLnUrl" type="url" inputmode="url" placeholder="https://…" style="margin-top:6px">
      <input id="psLnLabel" type="text" maxlength="100" placeholder="label (optional), e.g. Report, Dataset" style="margin-top:6px">
      <button id="psLnSave" style="width:100%;margin-top:6px">Add</button></div>`;
  }
  $("psBox").innerHTML = html;
  const box = $("psBox");
  box.querySelectorAll("[data-gh]").forEach((b) => b.onclick = async () => {
    const l = p.links.find((x) => x.id === Number(b.dataset.gh)), out = $("psGh" + l.id);
    out.innerHTML = '<span class="muted">…</span>'; out.innerHTML = githubHtml(await githubCommits(l.url));
  });
  box.querySelectorAll("[data-ldel]").forEach((b) => b.onclick = () => { if (confirm("Delete this link?")) psCall("pj_link_delete", psArgs({ p_id: Number(b.dataset.ldel) })); });
  if ($("psLnUrl")) {
    $("psLnUrl").oninput = () => {
      const u = $("psLnUrl").value;
      if (/github\.com/i.test(u)) $("psLnKind").value = "github"; else if (/overleaf\.com/i.test(u)) $("psLnKind").value = "overleaf"; else if (/google\.com/i.test(u)) $("psLnKind").value = "drive";
    };
    $("psLnSave").onclick = async () => {
      const u = $("psLnUrl").value.trim();
      if (!/^https?:\/\/\S+$/i.test(u)) { toast(ERROR_MESSAGES.BAD_LINK, "error"); return; }
      await psCall("pj_link_save", psArgs({ p_id: null, p_kind: $("psLnKind").value, p_label: $("psLnLabel").value, p_url: u }), "Link added.");
    };
  }
  if ($("psMkRepo")) $("psMkRepo").onclick = async () => {
    const name = prompt("Name of the private repository (letters, digits, - and _):", psRepoName(p));
    if (name === null) return;
    $("psMkRepo").disabled = true; toast("Creating the repository…");
    try { const r = await psDrive("github", { name: name.trim() }); toast("Repository created: " + r.url, "ok"); await psLoad(); }
    catch (x) { toast(x.message, "error"); $("psMkRepo").disabled = false; }
  };
  if ($("psMkFolder")) $("psMkFolder").onclick = async () => {
    $("psMkFolder").disabled = true; toast("Drive…");
    try {
      const r = await psDrive("folder", {});
      toast(r.notShared && r.notShared.length ? "Folder ready. Not shared with: " + r.notShared.join(", ") + " (Drive refused these addresses)." : "Folder ready and shared with the team.", r.notShared && r.notShared.length ? "error" : "ok");
      await psLoad();
    } catch (x) { toast(x.message, "error"); $("psMkFolder").disabled = false; }
  };
}
function psRepoName(p) {
  const y = String(p.year || "").match(/\d{4}/);
  const base = String(p.title || "project").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 60);
  return (y ? "pfe" + y[0] + "-" : "") + (base || "project");
}

// ------------------------------------------------------------------ team, people with a role, and the project itself
function psTeam() {
  const p = PS.proj, owner = psOwner(), staff = psStaff(), w = psWrite();
  let html = `<h3 style="margin-top:0">Students</h3>` + (p.team.length ? p.team.map((s) => `<div class="file-row"><strong>${esc(s.name)}</strong>
      ${staff ? `<span class="muted">· ${esc(s.matricule || "")}${s.email ? " · " + esc(s.email) : ""}</span>
        ${s.registered ? '<span class="badge ok">project opened</span>' : s.has_account ? '<span class="badge info">sees it at his next sign-in</span>' : '<span class="badge no">not registered yet</span>'}` : ""}
      ${owner ? ` <button class="small red" data-mrm="${s.id}">Remove</button>` : ""}</div>`).join("") : `<p class="muted">Nobody yet.</p>`);
  if (owner) {
    html += `<div class="card ps-form"><strong>＋ Add a student</strong>
      <input id="psMMat" type="text" inputmode="numeric" placeholder="student number" style="margin-top:6px">
      <input id="psMLast" type="text" placeholder="last name (empty: taken from my classes)" style="margin-top:6px">
      <input id="psMFirst" type="text" placeholder="first name" style="margin-top:6px">
      <button id="psMAdd" style="width:100%;margin-top:6px">Add to the team</button>
      <p class="muted" style="margin:4px 0 0">Each student signs in with his own student number and PIN: he can then add and change everything in the project.</p></div>`;
  }
  html += `<h3>Supervisors and other people</h3><div class="file-row"><strong>${esc(p.teacher || "")}</strong> <span class="badge info">supervisor</span></div>` +
    p.staff.map((s) => `<div class="file-row"><strong>${esc(s.email)}</strong> ${(s.roles || []).map((r) => `<span class="badge info">${esc(PS_ROLES[r] || r)}</span>`).join(" ")}
      <span class="badge ${s.access === "full" ? "ok" : "closed"}">${s.access === "full" ? "full access" : "read only"}</span>
      ${owner ? ` <button class="small secondary" data-sedit="${esc(s.user_id)}">✏</button> <button class="small red" data-srm="${esc(s.user_id)}">✕</button>` : ""}
      ${PS.editing === "s" + s.user_id ? psStaffForm(s) : ""}</div>`).join("");
  if (owner) {
    html += PS.editing === "snew" ? psStaffForm(null) : `<button id="psSNew" style="margin-top:6px">＋ Add a person (co-supervisor, partner…)</button>`;
    html += `<div id="psInvites"></div>`;
  }
  // the project itself
  if (w) {
    html += `<h3>Project</h3><div class="card ps-form">` + (staff ? `
      <input id="psITitle" type="text" maxlength="200" placeholder="Title" value="${esc(p.title)}" ${psSpellAttrs()}>
      <div class="row" style="gap:6px;margin-top:6px">
        <select id="psIType" style="width:auto">${Object.entries(PROJECT_TYPE).map(([k, v]) => `<option value="${k}" ${p.ptype === k ? "selected" : ""}>${esc(v)}</option>`).join("")}</select>
        <input id="psILevel" type="text" placeholder="level, e.g. 5th year ATT" value="${esc(p.level || "")}" style="max-width:200px">
        <input id="psIYear" type="text" placeholder="2026-2027" value="${esc(p.year || "")}" style="max-width:120px"></div>
      <div class="row" style="gap:6px;margin-top:6px">
        <select id="psIStatus" style="width:auto">${Object.entries(PROJECT_STATUS).map(([k, v]) => `<option value="${k}" ${p.status === k ? "selected" : ""}>${esc(v)}</option>`).join("")}</select>
        <label style="margin:0">report due <input type="date" id="psISubmit" value="${esc(p.submit_date || "")}" style="width:auto"></label>
        <label style="margin:0">defense <input type="date" id="psIDefense" value="${esc(p.defense_date || "")}" style="width:auto"></label></div>` : "") + `
      <textarea id="psIDesc" rows="4" maxlength="6000" placeholder="Description, objectives" style="margin-top:6px" ${psSpellAttrs()}>${esc(p.description || "")}</textarea>
      <div class="row" style="justify-content:space-between;margin-top:6px">${psSpellToggle()}<button id="psISave" class="green">Save</button></div></div>`;
  } else if (p.description) html += `<h3>Project</h3><p style="white-space:pre-line">${esc(p.description)}</p>`;
  $("psBox").innerHTML = html;
  const box = $("psBox");
  box.querySelectorAll("[data-mrm]").forEach((b) => b.onclick = () => {
    if (confirm("Remove this student from the team? His messages, documents and the journal keep his name.")) psCall("pj_member_remove", { p_class: PS.classId, p_student: b.dataset.mrm }, "Removed from the team.");
  });
  if ($("psMAdd")) $("psMAdd").onclick = async () => {
    try {
      const r = await rpc("pj_member_add", { p_class: PS.classId, p_matricule: $("psMMat").value, p_last_name: $("psMLast").value, p_first_name: $("psMFirst").value });
      toast(`${r.name} added${r.registered ? ": he sees the project at his next sign-in." : ": he registers once on ClassPulse with his student number."}`, "ok"); await psLoad();
    } catch (e) { toast(e.message, "error"); }
  };
  if ($("psSNew")) $("psSNew").onclick = () => { PS.editing = "snew"; psRender(); };
  box.querySelectorAll("[data-sedit]").forEach((b) => b.onclick = () => { PS.editing = "s" + b.dataset.sedit; psRender(); });
  box.querySelectorAll("[data-srm]").forEach((b) => b.onclick = () => { if (confirm("Remove this person from the project?")) psCall("pj_staff_remove", { p_class: PS.classId, p_user: b.dataset.srm }); });
  const cancel = box.querySelector("[data-cancel]"); if (cancel) cancel.onclick = () => { PS.editing = null; psRender(); };
  if ($("psSSave")) $("psSSave").onclick = async () => {
    const roles = Array.from(box.querySelectorAll("[data-role]:checked")).map((c) => c.dataset.role), access = $("psSAccess").value, uid = $("psSSave").dataset.user;
    if (uid) { if (await psCall("pj_staff_set", { p_class: PS.classId, p_user: uid, p_roles: roles, p_access: access }, "Saved.")) { PS.editing = null; psRender(); } return; }
    try {
      const r = await rpc("pj_staff_add", { p_class: PS.classId, p_email: $("psSEmail").value, p_roles: roles, p_access: access });
      PS.editing = null; await psLoad();
      if (r.added) toast(r.email + " added: he finds the project in his 🎓 Supervision tab.", "ok");
      else psShowInvite(r);
    } catch (e) { toast(e.message, "error"); }
  };
  if (owner) psInvites();
  if ($("psISave")) $("psISave").onclick = () => {
    const d = { description: $("psIDesc").value };
    if (staff) Object.assign(d, { title: $("psITitle").value, ptype: $("psIType").value, level: $("psILevel").value, year: $("psIYear").value,
      status: $("psIStatus").value, submit_date: $("psISubmit").value, defense_date: $("psIDefense").value });
    psCall("pj_info_save", psArgs({ p_data: d }), "Saved.");
  };
}
function psStaffForm(s) {
  const roles = s ? s.roles || [] : ["co_supervisor"];
  return `<div class="card ps-form">${s ? "" : `<input id="psSEmail" type="email" inputmode="email" placeholder="e-mail of his ClassPulse account (or of the account he will create)">`}
    <div class="ps-who" style="margin-top:6px">Roles: ${Object.entries(PS_ROLES).map(([k, v]) => `<label class="ps-tick"><input type="checkbox" data-role="${k}" ${roles.includes(k) ? "checked" : ""}> ${esc(v)}</label>`).join("")}</div>
    <select id="psSAccess" style="margin-top:6px"><option value="full" ${!s || s.access === "full" ? "selected" : ""}>full access: like me in this project</option>
      <option value="read" ${s && s.access === "read" ? "selected" : ""}>read only</option></select>
    <div class="row" style="margin-top:6px;gap:6px"><button id="psSSave" class="green" data-user="${s ? esc(s.user_id) : ""}">${s ? "Save" : "Add"}</button><button class="secondary" data-cancel>Cancel</button></div>
    ${s ? "" : `<p class="muted" style="margin:4px 0 0">An existing account is added at once. Otherwise you get a code to send him.</p>`}</div>`;
}
function psShowInvite(r) {
  const link = siteUrl("teacher.html");
  const box = $("psInvites");
  if (!box) return;
  box.insertAdjacentHTML("afterbegin", `<div class="card ps-form">No ClassPulse account with ${esc(r.email)} yet. Code <strong class="code-pill">${esc(r.code)}</strong> (valid 14 days). Send him:
    « Open ${esc(link)} → « I have an invitation code » → your e-mail, a password and this code. »</div>`);
}
async function psInvites() {
  try {
    const l = await rpc("pj_staff_invites", { p_class: PS.classId });
    if (!l.length || !$("psInvites")) return;
    $("psInvites").insertAdjacentHTML("beforeend", `<p class="muted" style="margin:8px 0 2px">Codes not used yet:</p>` +
      l.map((i) => `<div class="muted"><span class="code-pill">${esc(i.code)}</span> ${esc((i.roles || []).map((r) => PS_ROLES[r] || r).join(", "))} · ${i.access === "full" ? "full access" : "read only"} · until ${esc(dayText(i.expires_at))}</div>`).join(""));
  } catch (e) { /* not the owner */ }
}

// ------------------------------------------------------------------ journal: who changed what
const PS_ACTION = {
  "meeting.insert": "added the minutes", "meeting.update": "changed the minutes", "meeting.delete": "deleted the minutes",
  "deliverable.insert": "added the deliverable", "deliverable.update": "changed the deliverable", "deliverable.delete": "deleted the deliverable",
  "deliverable.hand": "handed in", "deliverable.unhand": "took back", "deliverable.validate": "validated", "deliverable.fix": "asked for a fix on",
  "deliverable.reopen": "reopened",
  "link.insert": "added the link", "link.update": "changed the link", "link.delete": "deleted the link",
  "document.insert": "added the document", "document.update": "changed the document", "document.delete": "deleted the document", "document.comment": "commented",
  "project.update": "changed the project:", "member.insert": "added to the team:", "member.delete": "removed from the team:",
  "staff.insert": "gave access to", "staff.update": "changed the access of", "staff.delete": "removed the access of",
};
function psJournal() {
  const log = PS.proj.log;
  const who = Array.from(new Set(log.map((g) => g.who))).sort();
  const sel = PS.drafts.journalWho || "";
  const shown = sel ? log.filter((g) => g.who === sel) : log;
  $("psBox").innerHTML = (log.length ? `<select id="psJWho" style="width:auto;margin-bottom:6px"><option value="">everybody</option>${who.map((w) => `<option ${w === sel ? "selected" : ""}>${esc(w)}</option>`).join("")}</select>` : "") +
    (shown.length ? `<div class="ps-log">${shown.map((g) => `<div><span class="muted">${esc(whenText(g.at))}</span> <strong>${esc(g.who)}</strong> ${esc(PS_ACTION[g.action] || g.action)} ${esc(g.detail || "")}</div>`).join("")}</div>`
      : `<p class="muted">Nothing yet. Every change to the deliverables, meetings, documents, links, team and project is written here.</p>`) +
    `<p class="muted" style="margin:6px 0 0">Messages of the thread are not repeated here.</p>`;
  if ($("psJWho")) $("psJWho").onchange = () => { PS.drafts.journalWho = $("psJWho").value; psJournal(); };
}

// ------------------------------------------------------------------ report (printable, then « Save as PDF »)
function psReport() {
  const p = PS.proj, today = new Date().toISOString().slice(0, 10);
  const from = PS.drafts.reportFrom || (p.meetings.length ? p.meetings[p.meetings.length - 1].day : today);
  $("psBox").innerHTML = `<div class="card ps-form"><strong>📄 Progress report</strong>
    <div class="ps-who" style="margin-top:6px">${[["summary", "summary and team"], ["deliverables", "deliverables"], ["meetings", "meetings"], ["docs", "documents and links"], ["journal", "journal"]]
      .map(([k, l]) => `<label class="ps-tick"><input type="checkbox" data-rsec="${k}" ${k === "journal" ? "" : "checked"}> ${l}</label>`).join("")}</div>
    <div class="row" style="gap:6px;margin-top:6px"><label style="margin:0">from <input type="date" id="psRFrom" value="${esc(from)}" style="width:auto"></label>
      <label style="margin:0">to <input type="date" id="psRTo" value="${esc(today)}" style="width:auto"></label></div>
    <p class="muted" style="margin:4px 0 0">The dates filter the meetings and the journal. Then use « Print » → « Save as PDF ».</p>
    <button id="psRGo" class="green" style="width:100%;margin-top:6px">Open the report</button></div>`;
  $("psRGo").onclick = () => {
    const secs = Array.from(PS.el.querySelectorAll("[data-rsec]:checked")).map((c) => c.dataset.rsec);
    PS.drafts.reportFrom = $("psRFrom").value;
    const w = window.open("", "_blank");
    if (!w) { toast("Allow pop-ups for this site, then try again.", "error"); return; }
    w.document.write(psReportHtml(p, secs, $("psRFrom").value, $("psRTo").value)); w.document.close();
  };
}
function psReportHtml(p, secs, from, to) {
  const inRange = (d) => (!from || String(d).slice(0, 10) >= from) && (!to || String(d).slice(0, 10) <= to);
  const part = [];
  if (secs.includes("summary")) {
    part.push(`<h2>Project</h2><table><tr><th>Type</th><td>${esc(PROJECT_TYPE[p.ptype] || "Project")}${p.level ? " · " + esc(p.level) : ""} · ${esc(p.year || "")}</td></tr>
      <tr><th>Status</th><td>${esc(PROJECT_STATUS[p.status] || "")}</td></tr><tr><th>Supervisor</th><td>${esc(p.teacher || "")}</td></tr>
      ${p.staff.length ? `<tr><th>Other people</th><td>${p.staff.map((s) => esc(s.email) + " (" + esc((s.roles || []).map((r) => PS_ROLES[r] || r).join(", ")) + ")").join("<br>")}</td></tr>` : ""}
      <tr><th>Team</th><td>${p.team.map((s) => esc(s.name) + (s.matricule ? " · " + esc(s.matricule) : "")).join("<br>")}</td></tr>
      ${p.submit_date ? `<tr><th>Report due</th><td>${esc(dayText(p.submit_date))}</td></tr>` : ""}${p.defense_date ? `<tr><th>Defense</th><td>${esc(dayText(p.defense_date))}</td></tr>` : ""}</table>
      ${p.description ? `<p style="white-space:pre-line">${esc(p.description)}</p>` : ""}`);
  }
  if (secs.includes("deliverables")) {
    const n = p.deliverables.length, ok = p.deliverables.filter((m) => m.state === "validated").length;
    part.push(`<h2>Deliverables (${ok} / ${n} validated)</h2>` + (n ? `<table><tr><th>Deliverable</th><th>Due</th><th>State</th><th>Feedback</th></tr>` +
      p.deliverables.map((m) => `<tr><td>${esc(m.title)}${m.link ? `<br><small>${esc(m.link)}</small>` : ""}</td><td>${esc(m.due ? dayText(m.due) : "")}${m.late ? " ⚠" : ""}</td>
        <td>${PS_STATE[m.state][0]}</td><td>${nl2br(m.feedback)}</td></tr>`).join("") + `</table>` : "<p>None.</p>"));
  }
  if (secs.includes("meetings")) {
    const ms = p.meetings.filter((m) => inRange(m.day)).slice().reverse();
    part.push(`<h2>Meetings (${ms.length})</h2>` + (ms.length ? ms.map((m) => `<h3>${esc(dayText(m.day))}</h3>${m.attendees ? `<p><em>Present: ${esc(m.attendees)}</em></p>` : ""}
      ${m.notes ? `<p>${nl2br(m.notes)}</p>` : ""}${m.decisions ? `<p><strong>Decisions:</strong><br>${nl2br(m.decisions)}</p>` : ""}${m.next_tasks ? `<p><strong>Next tasks:</strong><br>${nl2br(m.next_tasks)}</p>` : ""}`).join("") : "<p>None in this period.</p>"));
  }
  if (secs.includes("docs")) {
    part.push(`<h2>Documents and links</h2><ul>` + p.docs.map((d) => `<li>${esc(d.name)} · ${esc((PS_DOC_KIND[d.kind] || PS_DOC_KIND.doc)[0])} · ${esc(d.by || "")} · ${esc(dayText(d.at))}</li>`).join("") +
      p.links.map((l) => `<li>${esc(PS_LINK_KIND[l.kind] || "Link")}: ${esc(l.label ? l.label + " · " : "")}${esc(l.url)}</li>`).join("") + `</ul>`);
  }
  if (secs.includes("journal")) {
    const lg = p.log.filter((g) => inRange(g.at));
    part.push(`<h2>Journal (${lg.length})</h2>` + (lg.length ? `<table>${lg.map((g) => `<tr><td>${esc(whenText(g.at))}</td><td>${esc(g.who)}</td><td>${esc(PS_ACTION[g.action] || g.action)} ${esc(g.detail || "")}</td></tr>`).join("")}</table>` : "<p>Nothing in this period.</p>"));
  }
  return `<!DOCTYPE html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${esc(p.title)} · report</title>
    <style>body{font-family:Arial,sans-serif;font-size:12pt;color:#111;max-width:800px;margin:20px auto;padding:0 14px}h1{font-size:18pt;margin-bottom:2px}
    h2{font-size:14pt;border-bottom:1px solid #999;margin-top:22px}h3{font-size:12pt;margin:12px 0 4px}table{border-collapse:collapse;width:100%}
    th,td{border:1px solid #bbb;padding:4px 6px;text-align:left;vertical-align:top}th{background:#eef2f6;width:22%}small{color:#555;word-break:break-all}
    .bar{margin:10px 0}@media print{.bar{display:none}body{margin:0}}</style></head><body>
    <div class="bar"><button onclick="window.print()">🖨 Print / Save as PDF</button></div>
    <h1>${esc(p.title)}</h1><div>Progress report · ${esc(from ? dayText(from) : "")} → ${esc(to ? dayText(to) : "")} · made ${esc(dayText(new Date().toISOString()))}</div>
    ${part.join("")}</body></html>`;
}

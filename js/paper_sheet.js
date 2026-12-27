(window.CP_FILES = window.CP_FILES || {})["paper_sheet.js"] = "33.5"; // file version, checked by the page
// ClassPulse v43: the paper answer sheet of a remote quiz, made from its questions (« Print paper sheet »).
// The same code makes the printed sheet and its layout (where each bubble is, in mm), so the two always match.
// The layout is what paper.html reads the photos with (format cps-1, as the sheets made by the exam builder).
//
//   CPSheet.spec(q)            how a question goes on paper: a row of numbered circles, digit columns, or not possible
//   CPSheet.build(o)           layout of one version: { layout, problems }
//   CPSheet.sheetHtml(lay, o)  the printed pages of that layout (absolute positions in mm)
//   CPSheet.subjectHtml(v, o)  the questions of one version, to print before the answer sheet (optional)
(function (root) {
  "use strict";
  const PAGE_W = 210, PAGE_H = 297;
  const CORNERS = { tl: [17, 17, 9], tr: [193, 17, 9], bl: [17, 280, 9], br: [193, 280, 9] };
  const X0 = 27, X1 = 183, Y_END = 271;
  const QR = [162, 21, 18, 18];
  const BD = 3.97;            // bubble diameter
  const ROW_DX = 6.35;        // between two circles of a row
  const COL_DX = 5.82;        // between two digit columns
  const DIG_DY = 4.5;         // between two digits of a column
  const ROW_H = 6.4;
  const DIG_H = 9 + 10 * DIG_DY + 3;   // label + write boxes + 10 digits + space
  const MARK_W = 6.35, MARK_DX = 8.2;
  const HALF = (X1 - X0) / 2;

  const TXT = {
    fr: {
      sheet: "Feuille-réponse", page: "page", version: "version", last: "Nom", first: "Prénom", ver: "Version (lettre du sujet)",
      mat: (n) => `Matricule : écrivez vos ${n} chiffres, un par case, puis noircissez chaque chiffre dans sa colonne.`,
      how1: "Noircissez le rond en entier, au stylo. Pas de croix, pas de coche, pas de rond à moitié rempli.",
      how2: "Nombre : un chiffre par case, en partant de la droite (cases vides à gauche), puis noircissez chaque chiffre. Après la virgule, remplissez toutes les cases (ex. 3,50).",
      teacher: "Réservé au correcteur", unit: "unité", choice: "Une ou plusieurs réponses : noircissez le numéro de chaque bonne réponse.",
      numAns: (u, d) => `Réponse : un nombre${u ? " en " + u : ""}${d ? ", avec " + d + " chiffre" + (d > 1 ? "s" : "") + " après la virgule" : ", entier"}.`,
      pickAns: (n) => `Réponse : un nombre entier de 1 à ${n}.`, pts: (p) => `${fmt(p)} pt${p > 1 ? "s" : ""}`, q: "Q",
    },
    en: {
      sheet: "Answer sheet", page: "page", version: "version", last: "Last name", first: "First name", ver: "Version (letter of the paper)",
      mat: (n) => `Student number: write your ${n} digits, one per box, then fill each digit in its column.`,
      how1: "Fill the whole circle, with a pen. No cross, no tick, no half-filled circle.",
      how2: "Number: one digit per box, starting from the right (empty boxes on the left), then fill each digit. After the decimal point, fill every box (e.g. 3.50).",
      teacher: "For the teacher", unit: "unit", choice: "One or more answers: fill the number of each right answer.",
      numAns: (u, d) => `Answer: a number${u ? " in " + u : ""}${d ? ", with " + d + " digit" + (d > 1 ? "s" : "") + " after the decimal point" : ", whole"}.`,
      pickAns: (n) => `Answer: a whole number from 1 to ${n}.`, pts: (p) => `${fmt(p)} pt${p > 1 ? "s" : ""}`, q: "Q",
    },
  };

  function fmt(x) { return String(Math.round(Number(x) * 100) / 100); }
  function r2(x) { return Math.round(x * 100) / 100; }
  function esc(s) { return String(s == null ? "" : s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c])); }

  // ---------------------------------------------------------------- how a question goes on paper
  // { kind: "row", n, answer: "positions" | "number" } | { kind: "digits", cols, dec } | { kind: "none", why }
  function decimalsFor(x, tolAbs) {
    for (let k = 0; k <= 3; k++) if (Math.abs(Math.round(x * 10 ** k) / 10 ** k - x) <= tolAbs + 1e-9) return { k, exact: true };
    return { k: 3, exact: false };
  }
  function spec(q) {
    if (q.qtype === "choice") {
      const n = (q.options || []).length;
      if (n < 2 || n > 12) return { kind: "none", why: "choices" };
      return { kind: "row", n, answer: "positions" };
    }
    if (q.qtype !== "number") return { kind: "none", why: "type" };
    const s = q.num_spec || {};
    let x, dec, exact = true;
    if (s.min != null && s.max != null) {
      const lo = Number(s.min), hi = Number(s.max);
      if (!(hi >= lo) || lo < 0) return { kind: "none", why: lo < 0 ? "negative" : "no_answer" };
      x = hi; dec = 3; exact = false;
      for (let k = 0; k <= 3; k++) if (Math.ceil(lo * 10 ** k - 1e-9) <= Math.floor(hi * 10 ** k + 1e-9)) { dec = k; exact = true; break; }
    } else {
      x = s.variants ? Number(s.variants["0"]) : Number(s.value);
      if (s.value == null && !s.variants) return { kind: "none", why: "no_answer" };
      if (!isFinite(x)) return { kind: "none", why: "no_answer" };
      if (x < 0) return { kind: "none", why: "negative" };
      const tol = Math.max(0, Number(q.tolerance) || 0) / 100 * Math.abs(x);
      const d = decimalsFor(x, tol); dec = d.k; exact = d.exact;
      const pick = Number(s.pick);
      if (dec === 0 && Number.isInteger(pick) && pick >= 2 && pick <= 22 && x >= 1 && x <= pick) return { kind: "row", n: pick, answer: "number" };
    }
    const intLen = String(Math.trunc(x)).length;
    const want = Number(s.cols);
    let ic = dec === 0 ? Math.max(intLen, Number.isInteger(want) && want >= 1 && want <= 12 ? want : 6) : Math.max(intLen, 3);
    if (ic + dec > 12) ic = Math.max(intLen, 12 - dec);
    if (ic + dec > 12) return { kind: "none", why: "too_long" };
    return { kind: "digits", cols: ic + dec, dec, exact };
  }

  // A mark the teacher writes on the copy: one row of circles 0 … max, or two rows added up (whole points + fractions).
  function glyph(v) {
    const w = Math.floor(v + 1e-9), f = Math.round((v - w) * 100);
    const fr = { 0: "", 25: "¼", 50: "½", 75: "¾" }[f];
    if (fr == null) return fmt(v);
    return (w || !fr ? String(w) : "") + fr;
  }
  function markRows(max, step) {
    const n = Math.round(max / step);
    const all = []; for (let i = 0; i <= n; i++) all.push(r2(i * step));
    if (all.length <= 13 || step >= 1) return [all.map(glyph)];
    const units = []; for (let i = 0; i <= Math.floor(max + 1e-9); i++) units.push(String(i));
    const fr = []; for (let v = 0; v < 1 - 1e-9; v += step) fr.push(v ? glyph(r2(v)) : "0");
    return [units, fr];
  }

  // ---------------------------------------------------------------- the layout
  // o: { title, code, version, versions: ["A","B"], questions: [{id, qtype, options, num_spec, tolerance, unit, points}],
  //      marks: [{label, max, step}], matCols, lang }
  function build(o) {
    const T = TXT[o.lang] || TXT.fr;
    const pages = [], items = [], multi = [], problems = [];
    let page = null, main = null, zone = null;
    const matCols = Math.max(4, Math.min(16, o.matCols || 12));
    const texts = [];   // what is written on each page: { page, x, y, s, size, bold, w }
    const boxes = [];   // write boxes: { page, x, y, w, h }
    const lines = [];   // lines: { page, x, y, w }

    function addText(t) { texts.push(Object.assign({ page: page.page }, t)); }
    function bub(g, l, x, yy, w) { page.bubbles.push({ g, l: String(l), x: r2(x), y: r2(yy), w: r2(w || BD), h: BD }); }
    // The student number: the same on every page (so that the pages of one copy go together).
    // The questions start in the free space at its right (the « zone »), then go on below it.
    function matricule(prefix, y0) {
      addText({ x: X0, y: y0, s: T.mat(matCols), size: 2.9 });
      for (let c = 0; c < matCols; c++) {
        const cx = X0 + 3.2 + c * COL_DX;
        boxes.push({ page: page.page, x: cx - 2.4, y: y0 + 4.5, w: 4.8, h: 5 });
        for (let d = 0; d <= 9; d++) bub(prefix + "_c" + c, d, cx, y0 + 13.5 + d * DIG_DY);
      }
      const end = y0 + 13.5 + 9 * DIG_DY + 5;
      main = { x0: X0, x1: X1, y: end + 2, top: end + 2, yEnd: Y_END, shelf: null, slot: null };
      const zx = X0 + 3.2 + (matCols - 1) * COL_DX + BD / 2 + 6;
      zone = X1 - zx >= 40 ? { x0: zx, x1: X1, y: y0 + 4, top: y0 + 4, yEnd: end + 2, shelf: null, slot: null } : null;
    }
    function newPage() {
      page = { page: pages.length + 1, corners: CORNERS, qr: QR.slice(), bubbles: [] };
      pages.push(page);
      if (page.page === 1) {
        addText({ x: X0, y: 25, s: (o.title || T.sheet), size: 4.6, bold: true, w: 128 });
        addText({ x: X0, y: 31.5, s: `${T.sheet} · ${T.version} ${o.version} · ${T.page} 1/{N}`, size: 3, w: 128, pageof: true });
        addText({ x: X0, y: 38, s: T.last + " :", size: 3.4 }); lines.push({ page: 1, x: X0 + 22, y: 41.5, w: 105 });
        addText({ x: X0, y: 45, s: T.first + " :", size: 3.4 }); lines.push({ page: 1, x: X0 + 22, y: 48.5, w: 105 });
        let yy = 50.5;
        if ((o.versions || []).length > 1) {
          addText({ x: X0, y: yy + 0.5, s: T.ver + " :", size: 3.2 });
          o.versions.forEach((v, i) => bub("ver", v, X0 + 52 + i * ROW_DX, yy + 2.6));
          yy += 7;
        } else yy += 1.5;
        addText({ x: X0, y: yy, s: T.how1, size: 2.7, w: X1 - X0 });
        addText({ x: X0, y: yy + 3.6, s: T.how2, size: 2.7, w: X1 - X0 });
        matricule("mat", yy + 12);
      } else {
        addText({ x: X0, y: 25, s: `${o.title || T.sheet} · ${T.version} ${o.version} · ${T.page} ${page.page}/{N}`, size: 3.4, bold: true, w: 128, pageof: true });
        addText({ x: X0, y: 32, s: T.last + " :", size: 3.4 }); lines.push({ page: page.page, x: X0 + 22, y: 35.5, w: 105 });
        matricule("mat" + page.page, 41);
      }
    }
    // A region (the zone at the right of the student number, or the main part of the page) is filled line by line:
    // a row of circles takes a line (two short rows share one), digit blocks stand side by side on a « shelf ».
    const half = (R) => (R.x1 - R.x0) / 2;
    const below = (R) => (R.shelf ? R.shelf.y + DIG_H : R.y);
    function closeShelf(R) { if (R.shelf) { R.y = R.shelf.y + DIG_H; R.shelf = null; } }
    function fits(R, kind, w) {
      if (kind === "row") return (!R.shelf && R.slot && w <= half(R) - 2) || (w <= R.x1 - R.x0 && below(R) + ROW_H <= R.yEnd);
      return (R.shelf && R.shelf.x + w <= R.x1 + 1) || (w <= R.x1 - R.x0 && below(R) + (below(R) > R.top ? 1.5 : 0) + DIG_H <= R.yEnd);
    }
    function put(R, kind, w) {
      if (kind === "row") {
        if (!R.shelf && R.slot && w <= half(R) - 2) { const at = { x: R.x0 + half(R), y: R.slot.y }; R.slot = null; return at; }
        closeShelf(R);
        const at = { x: R.x0, y: R.y };
        R.y += ROW_H; R.slot = w <= half(R) - 2 ? { y: at.y } : null;
        return at;
      }
      if (!(R.shelf && R.shelf.x + w <= R.x1 + 1)) {
        closeShelf(R);
        if (R.y > R.top) R.y += 1.5;
        R.slot = null; R.shelf = { y: R.y, x: R.x0 };
      }
      const at = { x: R.shelf.x, y: R.shelf.y };
      R.shelf.x += w;
      return at;
    }
    function place(kind, w) {
      for (let tries = 0; tries < 3; tries++) {
        if (zone) {
          if (fits(zone, kind, w)) return put(zone, kind, w);
          main.y = Math.max(main.y, below(zone) + 1.5); zone = null;   // the zone is closed: the order stays top to bottom
        }
        if (fits(main, kind, w)) return put(main, kind, w);
        newPage();
      }
      return put(main, kind, w);
    }
    const labelW = (s) => Math.max(11, s.length * 1.9 + 3);

    newPage();
    (o.questions || []).forEach((q, i) => {
      const key = T.q + (i + 1), g = "q" + (i + 1), sp = spec(q);
      if (sp.kind === "none") { problems.push({ key, qid: q.id, why: sp.why }); return; }
      if (sp.kind === "digits" && !sp.exact) problems.push({ key, qid: q.id, why: "not_exact" });
      const lab = key + (q.unit ? " (" + q.unit + ")" : "");
      if (sp.kind === "row" || sp.cols === 1) {
        // a row of circles: the numbers 1..n of the choices, or the digits 0-9 of a one-digit answer
        const one = sp.kind !== "row", s = one ? lab : key, off = labelW(s), n = one ? 10 : sp.n;
        const at = place("row", off + n * ROW_DX);
        addText({ x: at.x, y: at.y + ROW_H / 2 - 1.8, s, size: 3.2, bold: true, w: off - 1 });
        for (let k = 0; k < n; k++) bub(one ? g + "_c0" : g, one ? k : k + 1, at.x + off + k * ROW_DX + BD / 2, at.y + ROW_H / 2);
        if (one) items.push({ kind: "digits", prefix: g, key, page: page.page, cols: 1, dec: 0, qid: q.id });
        else {
          if (sp.answer === "positions") multi.push(g);
          items.push({ kind: "row", group: g, key, page: page.page, n: sp.n, answer: sp.answer, qid: q.id });
        }
        return;
      }
      const w = Math.max(16, sp.cols * COL_DX + (sp.dec ? 2.6 : 0) + 3, labelW(lab) - 2);
      const at = place("digits", w);
      addText({ x: at.x, y: at.y, s: lab, size: 3.2, bold: true, w: w - 1 });
      for (let c = 0; c < sp.cols; c++) {
        const cx = at.x + 2.4 + c * COL_DX + (sp.dec && c >= sp.cols - sp.dec ? 2.6 : 0);
        boxes.push({ page: page.page, x: cx - 2.4, y: at.y + 4.5, w: 4.8, h: 5 });
        for (let d = 0; d <= 9; d++) bub(g + "_c" + c, d, cx, at.y + 13 + d * DIG_DY);
      }
      if (sp.dec) addText({ x: at.x + (sp.cols - sp.dec) * COL_DX - 0.2, y: at.y + 5.2, s: o.lang === "en" ? "." : ",", size: 5, bold: true });
      items.push({ kind: "digits", prefix: g, key, page: page.page, cols: sp.cols, dec: sp.dec, qid: q.id });
    });
    if (zone) { main.y = Math.max(main.y, below(zone) + 1.5); zone = null; }
    closeShelf(main);
    let y = main.y;
    function ensure(h) { if (y + h > Y_END) { newPage(); y = main.y; zone = null; } }
    // the marks of the teacher, in one box at the end
    const marks = (o.marks || []).filter((m) => Number(m.max) > 0);
    if (marks.length) {
      const rowsOf = marks.map((m) => markRows(Number(m.max), [0.25, 0.5, 1].includes(Number(m.step)) ? Number(m.step) : 0.25));
      const h = 7 + rowsOf.reduce((a, r) => a + r.length * 6.4 + 1, 0);
      y += 2; ensure(h);
      const y0 = y;
      boxes.push({ page: page.page, x: X0 - 2, y: y0, w: X1 - X0 + 4, h, frame: true });
      addText({ x: X0, y: y0 + 1.5, s: T.teacher, size: 3.2, bold: true });
      let yy = y0 + 8;
      marks.forEach((m, i) => {
        const base = "w" + (i + 1) + "_mark", rows = rowsOf[i];
        addText({ x: X0, y: yy + 1.2, s: String(m.label || "Mark " + (i + 1)).slice(0, 40) + " /" + fmt(m.max), size: 3, w: 46 });
        rows.forEach((labels, ri) => {
          const g = rows.length === 1 ? base : base + (ri === 0 ? "_u" : "_f");
          labels.forEach((l, k) => bub(g, l, X0 + 50 + k * MARK_DX + MARK_W / 2, yy + 3, MARK_W));
          yy += 6.4;
        });
        yy += 1;
        const it = { kind: "written", group: base, label: String(m.label || "Mark " + (i + 1)).slice(0, 40), page: page.page, max: Number(m.max) };
        if (rows.length > 1) it.parts = [base + "_f", base + "_u"];
        items.push(it);
      });
      y = y0 + h;
    }
    const n = pages.length;
    texts.forEach((t) => { if (t.pageof) t.s = t.s.replace("{N}", n); });
    const layout = { format: "cps-1", code: o.code, version: o.version, paper: "A4", made_by: "classpulse-v43", mat_cols: matCols,
      items, multi, pages, draw: { texts, boxes, lines } };
    return { layout, problems };
  }

  // A short code for the sheet: the quiz and a hash of where the bubbles are, so that a new sheet gets a new code.
  function sheetCode(rq, layouts) {
    let h = 2166136261;
    const s = JSON.stringify(layouts.map((l) => [l.version, l.items.map((i) => [i.key || i.group, i.qid || "", i.cols || i.n || i.max]),
      l.pages.map((p) => p.bubbles.length)]));
    for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619) >>> 0; }
    return "CP" + String(rq || "").replace(/-/g, "").slice(0, 6).toUpperCase() + h.toString(36).toUpperCase().slice(0, 4);
  }

  // ---------------------------------------------------------------- the printed pages
  function qrSvg(text) {
    if (!root.qrcode) return "";
    const q = root.qrcode(0, "M"); q.addData(text); q.make();
    const n = q.getModuleCount();
    let d = "";
    for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) if (q.isDark(r, c)) d += `M${c} ${r}h1v1h-1z`;
    return `<svg viewBox="0 0 ${n} ${n}" width="${QR[2]}mm" height="${QR[3]}mm" shape-rendering="crispEdges" style="display:block"><path d="${d}" fill="#000"/></svg>`;
  }
  const CSS = `
@page cps { size: A4; margin: 0; }
.cps-page { page: cps; position: relative; width: ${PAGE_W}mm; height: ${PAGE_H}mm; overflow: hidden; background: #fff; color: #000;
  font-family: Arial, Helvetica, sans-serif; break-after: page; page-break-after: always; box-sizing: border-box; }
.cps-page:last-child { break-after: auto; page-break-after: auto; }
.cps-page * { box-sizing: border-box; }
.cps-mk { position: absolute; background: #000; }
.cps-b { position: absolute; border: 0.32mm solid #000; border-radius: 50%; text-align: center; font-size: 2.35mm; color: #000; }
.cps-b.w { border-radius: 2mm; }
.cps-t { position: absolute; line-height: 1.15; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.cps-t.wrap { white-space: normal; }
.cps-box { position: absolute; border: 0.3mm solid #000; }
.cps-box.frame { border-width: 0.4mm; border-style: dashed; }
.cps-line { position: absolute; border-bottom: 0.3mm solid #000; height: 0; }
.cps-qr { position: absolute; }
.cps-qrl { position: absolute; font-size: 2.3mm; text-align: center; }
@media print { .cps-noprint { display: none !important; } }`;
  function sheetHtml(lay, o) {
    o = o || {};
    const T = TXT[o.lang] || TXT.fr;
    const d = lay.draw || { texts: [], boxes: [], lines: [] };
    return lay.pages.map((p) => {
      const out = [`<div class="cps-page" data-page="${p.page}" data-version="${esc(lay.version)}">`];
      for (const [, c] of Object.entries(p.corners)) out.push(`<div class="cps-mk" style="left:${c[0] - c[2] / 2}mm;top:${c[1] - c[2] / 2}mm;width:${c[2]}mm;height:${c[2]}mm"></div>`);
      out.push(`<div class="cps-qr" style="left:${p.qr[0]}mm;top:${p.qr[1]}mm">${qrSvg(`CPS|${lay.code}|${lay.version}|${p.page}`)}</div>`);
      out.push(`<div class="cps-qrl" style="left:${p.qr[0] - 3}mm;top:${p.qr[1] + p.qr[3] + 0.6}mm;width:${p.qr[2] + 6}mm">${esc(T.page)} ${p.page} · ${esc(lay.version)}</div>`);
      d.boxes.filter((b) => b.page === p.page).forEach((b) => out.push(`<div class="cps-box${b.frame ? " frame" : ""}" style="left:${r2(b.x)}mm;top:${r2(b.y)}mm;width:${r2(b.w)}mm;height:${r2(b.h)}mm"></div>`));
      d.lines.filter((l) => l.page === p.page).forEach((l) => out.push(`<div class="cps-line" style="left:${r2(l.x)}mm;top:${r2(l.y)}mm;width:${r2(l.w)}mm"></div>`));
      d.texts.filter((t) => t.page === p.page).forEach((t) => out.push(`<div class="cps-t${t.w && t.size < 3 ? " wrap" : ""}" style="left:${r2(t.x)}mm;top:${r2(t.y)}mm;font-size:${t.size}mm;${t.bold ? "font-weight:bold;" : ""}${t.w ? `width:${r2(t.w)}mm;` : ""}">${esc(t.s)}</div>`));
      p.bubbles.forEach((b) => out.push(`<div class="cps-b${b.w > BD + 0.1 ? " w" : ""}" style="left:${r2(b.x - b.w / 2)}mm;top:${r2(b.y - b.h / 2)}mm;width:${b.w}mm;height:${b.h}mm;line-height:${r2(b.h - 0.64)}mm">${esc(b.l)}</div>`));
      out.push("</div>");
      return out.join("");
    }).join("");
  }

  // The questions of one version (for a teacher who prints the subject from ClassPulse too).
  const SUBJECT_CSS = `
.cps-subject { font-family: Arial, Helvetica, sans-serif; color: #000; font-size: 10.5pt; line-height: 1.35; break-after: page; page-break-after: always; }
.cps-subject h2 { font-size: 13pt; margin: 0 0 6px; }
.cps-subject .ctx { border: 1px solid #000; padding: 6px 8px; margin: 6px 0 10px; }
.cps-subject .q { margin: 8px 0; break-inside: avoid; page-break-inside: avoid; }
.cps-subject .q b.k { margin-right: 4px; }
.cps-subject .q .pt { font-size: 9pt; color: #333; }
.cps-subject ol { margin: 3px 0 0; padding-left: 28px; }
.cps-subject .hint { font-size: 9pt; font-style: italic; }
@page { size: A4; margin: 14mm; }`;
  function subjectHtml(v, o) {
    o = o || {};
    const T = TXT[o.lang] || TXT.fr;
    const out = [`<div class="cps-subject"><h2>${esc(o.title || "")} · ${esc(T.version)} ${esc(v.label)}</h2>`];
    if (v.context_html && o.context !== false) out.push(`<div class="ctx">${v.context_html}</div>`);
    if ((v.questions || []).some((q) => q.qtype === "choice")) out.push(`<p class="hint">${esc(T.choice)}</p>`);
    (v.questions || []).forEach((q, i) => {
      const sp = spec(q);
      const text = esc(q.text || "").replace(/\n/g, "<br>");
      let more = "";
      if (q.qtype === "choice") more = `<ol>${(q.options || []).map((x) => `<li>${esc(typeof x === "string" ? x : (x && (x.text || x.label)) || "")}</li>`).join("")}</ol>`;
      else if (sp.kind === "digits") more = `<div class="hint">${esc(T.numAns(q.unit, sp.dec))}</div>`;
      else if (sp.kind === "row") more = `<div class="hint">${esc(T.pickAns(sp.n))}</div>`;
      out.push(`<div class="q"><b class="k">${T.q}${i + 1}</b> <span class="pt">(${esc(T.pts(Number(q.points) || 0))})</span> ${text}${more}</div>`);
    });
    out.push("</div>");
    return out.join("");
  }

  root.CPSheet = { spec, build, sheetHtml, subjectHtml, sheetCode, markRows, glyph, CSS, SUBJECT_CSS, TXT };
})(typeof window !== "undefined" ? window : globalThis);

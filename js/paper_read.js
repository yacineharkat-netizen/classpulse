(window.CP_FILES = window.CP_FILES || {})["paper_read.js"] = "33.5"; // file version, checked by common.js
// v42: reading a photo of a paper answer sheet (no AI). Pure functions on the pixels, so they also run in a test.
// The sheet has a black square in each corner and a QR code « CPS|<exam code>|<version>|<page> ». The layout of the sheet
// (made by the exam builder: centre and size of every bubble in mm, and of the 4 squares) is loaded per version.
// Steps: grey levels -> QR -> the 4 corner squares -> perspective (homography) -> darkness of every bubble -> decisions.
(function (root) {
  "use strict";

  function grey(img) {
    const n = img.width * img.height, g = new Uint8Array(n), d = img.data;
    for (let i = 0, j = 0; i < n; i++, j += 4) g[i] = (d[j] * 77 + d[j + 1] * 150 + d[j + 2] * 29) >> 8;
    return g;
  }

  // Sum table, for the local mean of any rectangle in constant time.
  function integral(g, w, h) {
    const s = new Float64Array((w + 1) * (h + 1));
    for (let y = 0; y < h; y++) {
      let row = 0;
      for (let x = 0; x < w; x++) { row += g[y * w + x]; s[(y + 1) * (w + 1) + x + 1] = s[y * (w + 1) + x + 1] + row; }
    }
    return s;
  }
  function boxMean(s, w, h, x0, y0, x1, y1) {
    x0 = Math.max(0, x0); y0 = Math.max(0, y0); x1 = Math.min(w, x1); y1 = Math.min(h, y1);
    const W = w + 1, a = (x1 - x0) * (y1 - y0);
    if (a <= 0) return 255;
    return (s[y1 * W + x1] - s[y0 * W + x1] - s[y1 * W + x0] + s[y0 * W + x0]) / a;
  }

  // Dark pixels (darker than their neighbourhood), then the connected blobs; the 4 corner squares are big, full and square.
  function findCorners(g, w, h) {
    const s = integral(g, w, h), R = Math.max(8, Math.round(Math.min(w, h) / 12));
    const dark = new Uint8Array(w * h);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const m = boxMean(s, w, h, x - R, y - R, x + R, y + R);
      if (g[y * w + x] < Math.min(m * 0.72, 150)) dark[y * w + x] = 1;
    }
    const lab = new Int32Array(w * h), stack = new Int32Array(w * h), blobs = [];
    let next = 0;
    for (let i = 0; i < w * h; i++) {
      if (!dark[i] || lab[i]) continue;
      next++; let top = 0, area = 0, minx = w, maxx = 0, miny = h, maxy = 0, sx = 0, sy = 0;
      stack[top++] = i; lab[i] = next;
      while (top) {
        const p = stack[--top], x = p % w, y = (p - x) / w;
        area++; sx += x; sy += y;
        if (x < minx) minx = x; if (x > maxx) maxx = x; if (y < miny) miny = y; if (y > maxy) maxy = y;
        if (x > 0 && dark[p - 1] && !lab[p - 1]) { lab[p - 1] = next; stack[top++] = p - 1; }
        if (x < w - 1 && dark[p + 1] && !lab[p + 1]) { lab[p + 1] = next; stack[top++] = p + 1; }
        if (y > 0 && dark[p - w] && !lab[p - w]) { lab[p - w] = next; stack[top++] = p - w; }
        if (y < h - 1 && dark[p + w] && !lab[p + w]) { lab[p + w] = next; stack[top++] = p + w; }
      }
      const bw = maxx - minx + 1, bh = maxy - miny + 1;
      const side = Math.min(w, h);
      if (bw < side / 80 || bh < side / 80 || bw > side / 6 || bh > side / 6) continue;
      const fill = area / (bw * bh), asp = bw / bh;
      if (fill < 0.72 || asp < 0.6 || asp > 1.65) continue;
      blobs.push({ x: sx / area, y: sy / area, area, bw, bh, fill });
    }
    if (blobs.length < 4) return null;
    // The four biggest compact blobs, one near each corner of the picture.
    blobs.sort((a, b) => b.area - a.area);
    const big = blobs.slice(0, 14), want = { tl: [0, 0], tr: [w, 0], bl: [0, h], br: [w, h] }, out = {};
    let best = null;
    // try each blob of a similar size as the largest ones; pick, for each corner, the closest such blob
    const ref = big.slice(0, 4).reduce((a, b) => a + b.area, 0) / Math.min(4, big.length);
    const same = big.filter((b) => b.area > ref * 0.45 && b.area < ref * 2.2);
    for (const k of Object.keys(want)) {
      let pick = null, dmin = Infinity;
      for (const b of same) { const d = Math.hypot(b.x - want[k][0], b.y - want[k][1]); if (d < dmin) { dmin = d; pick = b; } }
      if (!pick) return null;
      out[k] = pick;
    }
    const used = new Set(Object.values(out));
    if (used.size < 4) return null;
    best = out;
    // the 4 points must make a convex shape with tl, tr, br, bl in this order
    const P = [best.tl, best.tr, best.br, best.bl];
    let sign = 0;
    for (let i = 0; i < 4; i++) {
      const a = P[i], b = P[(i + 1) % 4], c = P[(i + 2) % 4];
      const z = (b.x - a.x) * (c.y - b.y) - (b.y - a.y) * (c.x - b.x);
      if (!sign) sign = Math.sign(z); else if (Math.sign(z) !== sign) return null;
    }
    return best;
  }

  // Homography from 4 points (mm on the sheet) to 4 points (pixels).
  function homography(src, dst) {
    const A = [], B = [];
    for (let i = 0; i < 4; i++) {
      const [x, y] = src[i], [u, v] = dst[i];
      A.push([x, y, 1, 0, 0, 0, -u * x, -u * y]); B.push(u);
      A.push([0, 0, 0, x, y, 1, -v * x, -v * y]); B.push(v);
    }
    const n = 8;
    for (let c = 0; c < n; c++) {
      let p = c; for (let r = c + 1; r < n; r++) if (Math.abs(A[r][c]) > Math.abs(A[p][c])) p = r;
      [A[c], A[p]] = [A[p], A[c]]; [B[c], B[p]] = [B[p], B[c]];
      for (let r = 0; r < n; r++) {
        if (r === c || !A[c][c]) continue;
        const f = A[r][c] / A[c][c];
        for (let k = c; k < n; k++) A[r][k] -= f * A[c][k];
        B[r] -= f * B[c];
      }
    }
    const hh = B.map((b, i) => b / A[i][i]);
    return (x, y) => { const d = hh[6] * x + hh[7] * y + 1; return [(hh[0] * x + hh[1] * y + hh[2]) / d, (hh[3] * x + hh[4] * y + hh[5]) / d]; };
  }

  function readQR(img) {
    const q = root.jsQR ? root.jsQR(img.data, img.width, img.height, { inversionAttempts: "dontInvert" }) : null;
    if (!q || !q.data) return null;
    const m = /^CPS\|([^|]+)\|([A-Z])\|(\d+)$/.exec(q.data.trim());
    const L = q.location, loc = L ? { x: (L.topLeftCorner.x + L.bottomRightCorner.x) / 2, y: (L.topLeftCorner.y + L.bottomRightCorner.y) / 2 } : null;
    return m ? { code: m[1], version: m[2], page: Number(m[3]), text: q.data, loc } : { text: q.data, loc };
  }

  // Darkness of one bubble: 0 white paper, 1 full black. Mean of a small disc in the middle, against the paper around.
  function darkness(g, w, h, cx, cy, r) {
    const ri = Math.max(1.5, r * 0.5);
    let best = 0, bx = cx, by = cy;
    const step = Math.max(1, r * 0.15);
    for (let dy = -r * 0.3; dy <= r * 0.3 + 1e-9; dy += step) for (let dx = -r * 0.3; dx <= r * 0.3 + 1e-9; dx += step) {
      const v = discMean(g, w, h, cx + dx, cy + dy, ri);
      if (255 - v > best) { best = 255 - v; bx = cx + dx; by = cy + dy; }
    }
    const paper = ringPaper(g, w, h, cx, cy, r);
    const inner = 255 - best;
    return { f: Math.max(0, Math.min(1, (paper - inner) / Math.max(40, paper))), x: bx, y: by };
  }
  function discMean(g, w, h, cx, cy, r) {
    let s = 0, n = 0;
    const x0 = Math.floor(cx - r), x1 = Math.ceil(cx + r), y0 = Math.floor(cy - r), y1 = Math.ceil(cy + r);
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
      if (x < 0 || y < 0 || x >= w || y >= h) continue;
      if ((x - cx) * (x - cx) + (y - cy) * (y - cy) > r * r) continue;
      s += g[y * w + x]; n++;
    }
    return n ? s / n : 255;
  }
  // The paper around: the light pixels of a square 3 radii wide (80th percentile).
  function ringPaper(g, w, h, cx, cy, r) {
    const R = r * 1.8, vals = [];
    for (let y = Math.floor(cy - R); y <= cy + R; y += 1) for (let x = Math.floor(cx - R); x <= cx + R; x += 1) {
      if (x < 0 || y < 0 || x >= w || y >= h) continue;
      const d2 = (x - cx) * (x - cx) + (y - cy) * (y - cy);
      if (d2 < r * r * 1.25) continue;
      vals.push(g[y * w + x]);
    }
    if (!vals.length) return 255;
    vals.sort((a, b) => a - b);
    return vals[Math.floor(vals.length * 0.8)];
  }

  // A straight, enlarged copy of a part of the sheet (rect in mm), with a white margin: helps the QR reader on small photos.
  function crop(g, w, h, H, rect, pxmm, margin) {
    const [rx, ry, rw, rh] = rect, W = Math.round((rw + 2 * margin) * pxmm), Hh = Math.round((rh + 2 * margin) * pxmm);
    const data = new Uint8ClampedArray(W * Hh * 4);
    for (let j = 0; j < Hh; j++) for (let i = 0; i < W; i++) {
      const mx = rx - margin + (i + 0.5) / pxmm, my = ry - margin + (j + 0.5) / pxmm;
      let v = 255;
      if (mx >= rx - 0.3 && mx <= rx + rw + 0.3 && my >= ry - 0.3 && my <= ry + rh + 0.3) {
        const [x, y] = H(mx, my);
        const x0 = Math.floor(x), y0 = Math.floor(y), fx = x - x0, fy = y - y0;
        if (x0 >= 0 && y0 >= 0 && x0 + 1 < w && y0 + 1 < h) {
          const a = g[y0 * w + x0], b = g[y0 * w + x0 + 1], c = g[(y0 + 1) * w + x0], d = g[(y0 + 1) * w + x0 + 1];
          v = (a * (1 - fx) + b * fx) * (1 - fy) + (c * (1 - fx) + d * fx) * fy;
        }
      }
      const k = (j * W + i) * 4;
      data[k] = data[k + 1] = data[k + 2] = v; data[k + 3] = 255;
    }
    return { data, width: W, height: Hh };
  }

  const ORDER = ["tl", "tr", "br", "bl"];
  // Corners of the paper, from the corners found in the picture and a turn s (0..3, quarter turns) of the sheet.
  function turned(corners, s) {
    const o = {};
    ORDER.forEach((k, i) => { o[k] = corners[ORDER[(i + s) % 4]]; });
    return o;
  }
  function homFor(page, pc) {
    const C = page.corners;
    return homography([C.tl, C.tr, C.br, C.bl].map((c) => [c[0], c[1]]), [pc.tl, pc.tr, pc.br, pc.bl].map((c) => [c.x, c.y]));
  }

  // Read one photo. layouts: { "<code>|<version>": layout }. hint: { code, version, page } if the QR cannot be read.
  function read(img, layouts, hint) {
    const w = img.width, h = img.height, g = grey(img), warn = [];
    const all = Object.values(layouts);
    const corners = findCorners(g, w, h);
    let qr = readQR(img), s = 0;
    if (!corners) return { ok: false, error: "CORNERS_NOT_FOUND", qr, warn };
    if (qr && qr.code && qr.loc) {
      // the QR is printed near the top right square: the corner of the picture closest to it says how the sheet is turned
      let best = 0, dmin = Infinity;
      ORDER.forEach((k, i) => { const d = Math.hypot(corners[k].x - qr.loc.x, corners[k].y - qr.loc.y); if (d < dmin) { dmin = d; best = i; } });
      s = (best - 1 + 4) % 4;
    }
    if (!qr || !qr.code) {
      // second try: the place of the QR on the sheet, straightened and enlarged, for each way the sheet may be turned
      const rects = [];
      all.forEach((l) => l.pages.forEach((p) => { if (p.qr && !rects.some((r) => r.q.join() === p.qr.join())) rects.push({ q: p.qr, page: p }); }));
      search: for (let t = 0; t < 4; t++) for (const r of rects) {
        const H = homFor(r.page, turned(corners, t));
        for (const pxmm of [6, 8, 10, 12, 16, 5]) {
          const q = readQR(crop(g, w, h, H, r.q, pxmm, 4));
          if (q && q.code) { qr = q; s = t; warn.push("QR_FROM_CROP"); break search; }
        }
      }
    }
    if (qr && !qr.code) warn.push("QR_OTHER");
    if (!qr) warn.push("QR_NOT_READ");
    let code = qr && qr.code, version = qr && qr.version, pageNo = qr && qr.page;
    if (!code && hint) { code = hint.code; version = hint.version; pageNo = hint.page; }
    let lay = layouts[code + "|" + version];
    if (!lay && version) lay = all.find((l) => l.version === version);
    if (!lay) return { ok: false, error: version ? "NO_LAYOUT" : "VERSION_UNKNOWN", qr, warn, corners };
    const page = pageNo ? lay.pages.find((p) => p.page === pageNo) : null;
    if (!page) return { ok: false, error: "PAGE_UNKNOWN", qr, warn, corners };
    const pc = turned(corners, s), C = page.corners, H = homFor(page, pc);
    if (s) warn.push("TURNED_" + s * 90);
    // pixels per mm, from the distance of the squares
    const ppm = (Math.hypot(pc.tr.x - pc.tl.x, pc.tr.y - pc.tl.y) / (C.tr[0] - C.tl[0])
               + Math.hypot(pc.bl.x - pc.tl.x, pc.bl.y - pc.tl.y) / (C.bl[1] - C.tl[1])) / 2;
    const bubbles = page.bubbles.map((b) => {
      const [x, y] = H(b.x, b.y), r = (Math.min(b.w, b.h) / 2) * ppm;
      const d = darkness(g, w, h, x, y, r);
      return { g: b.g, l: b.l, x: d.x, y: d.y, r, f: d.f };
    });
    const groups = decide(bubbles, lay);
    if (ppm < 4) warn.push("LOW_RESOLUTION");
    return { ok: true, code, version, page: page.page, qr, warn, corners: pc, ppm, bubbles, groups };
  }

  // Groups: the chosen bubbles. Single answer groups (a digit column, a row of numbered circles, the version, a mark of the
  // teacher) keep the darkest one if it is clearly darker than the others; the QCM rows (8 choices) keep all the dark ones.
  function decide(bubbles, lay) {
    const fs = bubbles.map((b) => b.f).sort((a, b) => a - b);
    const base = fs[Math.floor(fs.length * 0.5)] || 0;
    const on = Math.max(0.4, base + 0.3), doubt = Math.max(0.28, base + 0.18);
    const by = {};
    bubbles.forEach((b, i) => { (by[b.g] = by[b.g] || []).push(i); });
    const out = {};
    for (const [gname, idx] of Object.entries(by)) {
      const multi = isMulti(gname, idx.length, lay);
      const f = idx.map((i) => bubbles[i].f);
      let chosen = [], state = "ok";
      if (multi) {
        chosen = idx.filter((i) => bubbles[i].f >= on);
        if (idx.some((i) => bubbles[i].f >= doubt && bubbles[i].f < on)) state = "doubt";
        if (!chosen.length && state === "ok") state = "blank";
      } else {
        const order = idx.slice().sort((a, b) => bubbles[b].f - bubbles[a].f);
        const f1 = bubbles[order[0]].f, f2 = order[1] != null ? bubbles[order[1]].f : 0;
        if (f1 < doubt) state = "blank";
        else if (f1 >= on && f2 >= on) { state = "double"; chosen = order.filter((i) => bubbles[i].f >= on); }
        else if (f1 >= on && f1 - f2 > 0.15) chosen = [order[0]];
        else { state = "doubt"; chosen = [order[0]]; }
      }
      out[gname] = { idx, chosen, state, labels: chosen.map((i) => bubbles[i].l), fmax: Math.max(...f) };
    }
    return out;
  }
  // v43: a sheet made by ClassPulse lists its several-answers groups (lay.multi); the mock exam sheets: QCM rows of 8
  function isMulti(g, n, lay) { return lay && Array.isArray(lay.multi) ? lay.multi.includes(g) : /^e\d+q\d+$/.test(g) && n === 8; }

  // Answers of the questions, from the groups of one or more pages and the layout items.
  //   items[]: { kind: "row" | "digits" | "written", key / group / prefix, cols }
  // Returns { answers: { key: { positions:[...] } | { number: n } | null }, written: { group: value }, matricule, version, problems: [] }
  function answers(lay, groups) {
    const res = { answers: {}, written: {}, problems: [] };
    const st = (g) => groups[g];
    for (const it of lay.items) {
      if (it.kind === "written") {
        // one row of circles (0, ¼, ½ … max), or several rows added up (it.parts: e.g. whole points + quarters)
        const xs = (it.parts || [it.group]).map(st).filter(Boolean);
        if (!xs.length) continue;
        const bad = xs.find((x) => x.state !== "ok" && x.state !== "blank");
        if (bad) res.problems.push({ key: it.group, what: bad.state });
        else if (xs.every((x) => x.state === "blank")) res.problems.push({ key: it.group, what: "blank" });
        let v = 0, ok = !bad;
        xs.forEach((x) => { if (x.labels.length === 1) { const n = valueOf(x.labels[0]); if (n == null) ok = false; else v += n; } else if (x.labels.length > 1) ok = false; });
        v = Math.round(v * 100) / 100;
        res.written[it.group] = ok && xs.some((x) => x.labels.length === 1) ? v : null;
        if (res.written[it.group] != null && it.max != null && v > Number(it.max)) res.problems.push({ key: it.group, what: "over" });
      } else if (it.kind === "row") {
        const x = st(it.group);
        if (!x) continue;
        if (x.state !== "ok" && x.state !== "blank") res.problems.push({ key: it.key, what: x.state });
        const many = it.answer ? it.answer === "positions" : isMulti(it.group, x.idx.length, lay);
        if (many) res.answers[it.key] = x.labels.length ? { positions: x.labels.map((l) => Number(l) - 1) } : null;
        else res.answers[it.key] = x.labels.length === 1 ? { number: Number(x.labels[0]) } : null;
      } else if (it.kind === "digits") {
        const r = digits(groups, it.prefix, it.cols, it.dec || 0);
        if (r.problem) res.problems.push({ key: it.key, what: r.problem });
        res.answers[it.key] = r.value == null ? null : { number: r.value };
      }
    }
    // the student number of each page: mat (page 1), mat2, mat3 …
    const mc = Math.max(12, Number(lay.mat_cols) || 0);
    const ms = ["mat", "mat2", "mat3", "mat4", "mat5", "mat6"].map((p) => digits(groups, p, mc).text).filter(Boolean);
    res.matricule = ms[0] || "";
    res.matricule2 = ms[1] || "";
    if (ms.some((m) => m !== ms[0])) res.problems.push({ key: "matricule", what: "differ" });
    if (groups.ver) res.version_bubble = groups.ver.labels.length === 1 ? groups.ver.labels[0] : "";
    return res;
  }
  // A number in digit columns: blank columns on the left are fine; a blank inside, two digits or a doubt are problems.
  // v43: dec = how many of the last columns are after the decimal point.
  // A blank column after the decimal point counts as 0 (3,5 written as 3,5_ is 3.50); a blank before a filled one is a "gap".
  function digits(groups, prefix, n, dec) {
    dec = dec || 0;
    let text = "", seen = false, problem = "", any = false, filled = false;
    for (let c = 0; c < n; c++) {
      const x = groups[prefix + "_c" + c];
      if (!x) continue;
      any = true;
      const frac = dec && c >= n - dec;
      if (x.state === "blank") {
        if (frac) {
          for (let k = c + 1; k < n; k++) { const y = groups[prefix + "_c" + k]; if (y && y.state !== "blank") { problem = problem || "gap"; break; } }
          text += "0"; continue;
        }
        if (seen) problem = problem || "gap";
        continue;
      }
      if (x.state === "double") problem = problem || "double";
      if (x.state === "doubt") problem = problem || "doubt";
      seen = true; filled = true; text += x.labels[0];
    }
    if (!any) return { value: null, text: "" };
    if (!filled) return { value: null, text: "" };
    if (dec) {
      const ip = text.slice(0, text.length - dec) || "0";
      const t = String(Number(ip)) + "." + text.slice(-dec);
      return { value: Number(t), text: t, problem };
    }
    return { value: Number(text), text, problem };
  }
  function valueOf(label) {
    const t = String(label).trim().replace("½", ".5").replace("¼", ".25").replace("¾", ".75").replace(",", ".");
    const v = Number(t.startsWith(".") ? "0" + t : t);
    return isNaN(v) ? null : v;
  }

  root.CPPaper = { read, answers, decide, digits, valueOf, findCorners, homography, grey, isMulti, crop };
})(typeof window !== "undefined" ? window : globalThis);

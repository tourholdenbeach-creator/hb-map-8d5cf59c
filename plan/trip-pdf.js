/* Tiny client-side PDF writer for the trip itinerary (Keith, Dec 15 2026).
   Used when the browser cannot print (Facebook, Instagram and other in-app browsers): "Download PDF".
   No library and no server: builds a Letter page PDF (standard Helvetica fonts) from the same text as the print sheet,
   with a branded header band and a QR code to the share link. window.HBTripPdf.build(model) -> Uint8Array. */
(function () {
  "use strict";
  var PW = 612, PH = 792, M = 54, CW = PW - 2 * M;
  var TEAL = [0.024, 0.306, 0.361], GOLD = [0.91, 0.72, 0.29], BLACK = [0, 0, 0], GREY = [0.28, 0.28, 0.28], INK = [0.043, 0.239, 0.322];
  var WIN = { "\u2018": 0x91, "\u2019": 0x92, "\u201c": 0x93, "\u201d": 0x94, "\u2022": 0x95, "\u2013": 0x96, "\u2014": 0x97, "\u2026": 0x85, "\u00b7": 0xb7 };
  function enc(s) {
    var o = ""; s = String(s == null ? "" : s);
    for (var i = 0; i < s.length; i++) {
      var c = s.charAt(i), n = s.charCodeAt(i);
      if (WIN[c]) o += String.fromCharCode(WIN[c]); else if (n < 32) o += " "; else if (n <= 255) o += c; else o += "?";
    }
    return o;
  }
  function pdfStr(s) { return enc(s).replace(/([\\()])/g, "\\$1"); }
  /* Standard Helvetica / Helvetica-Bold character widths (1/1000 em), ASCII 32..126 */
  var WR = [278, 278, 355, 556, 556, 889, 667, 191, 333, 333, 389, 584, 278, 333, 278, 278, 556, 556, 556, 556, 556, 556, 556, 556, 556, 556, 278, 278, 584, 584, 584, 556, 1015, 667, 667, 722, 722, 667, 611, 778, 722, 278, 500, 667, 556, 833, 722, 778, 667, 778, 722, 667, 611, 722, 667, 944, 667, 667, 611, 278, 278, 278, 469, 556, 333, 556, 556, 500, 556, 556, 278, 556, 556, 222, 222, 500, 222, 833, 556, 556, 556, 556, 333, 500, 278, 556, 500, 722, 500, 500, 500, 334, 260, 334, 584];
  var WB = [278, 333, 474, 556, 556, 889, 722, 238, 333, 333, 389, 584, 278, 333, 278, 278, 556, 556, 556, 556, 556, 556, 556, 556, 556, 556, 333, 333, 584, 584, 584, 611, 975, 722, 722, 722, 722, 667, 611, 778, 722, 278, 556, 722, 611, 833, 722, 778, 667, 778, 722, 667, 611, 722, 667, 944, 667, 667, 611, 333, 278, 333, 584, 556, 333, 556, 611, 556, 611, 556, 333, 611, 611, 278, 278, 556, 278, 889, 611, 611, 611, 611, 389, 556, 333, 611, 556, 778, 556, 556, 500, 389, 280, 389, 584];
  function wordW(s, size, bold) {
    var t = bold ? WB : WR, w = 0;
    for (var i = 0; i < s.length; i++) { var n = s.charCodeAt(i); w += (n >= 32 && n <= 126) ? t[n - 32] : (n === 0x97 || n === 0x2014 ? 1000 : 556); }
    return w * size / 1000;
  }
  /* runs: [{t, b}] -> lines of [{w, b}] words */
  function layout(runs, size, maxW, firstIndent) {
    var words = [];
    runs.forEach(function (r) { String(r.t || "").split(/\s+/).forEach(function (w) { if (w) words.push({ w: w, b: !!r.b }); }); });
    var lines = [], cur = [], curW = 0, space = size * 0.278, lim = maxW - (firstIndent || 0);
    words.forEach(function (wd) {
      var ww = wordW(wd.w, size, wd.b);
      if (cur.length && curW + space + ww > lim) { lines.push(cur); cur = []; curW = 0; lim = maxW; }
      curW += (cur.length ? space : 0) + ww; cur.push(wd);
    });
    if (cur.length) lines.push(cur);
    return lines;
  }
  function rgb(c, stroke) { return c[0] + " " + c[1] + " " + c[2] + (stroke ? " RG" : " rg"); }
  function f2(n) { return (Math.round(n * 100) / 100).toString(); }

  function build(model) {
    var pages = [], ops = null, y = 0;
    function newPage() { ops = []; pages.push(ops); y = M; }
    function need(h) { if (y + h > PH - M) newPage(); }
    function rect(x, top, w, h, col) { ops.push(rgb(col) + " " + f2(x) + " " + f2(PH - top - h) + " " + f2(w) + " " + f2(h) + " re f"); }
    function text(s, x, top, size, bold, col) {
      ops.push("BT /" + (bold ? "F2" : "F1") + " " + size + " Tf " + rgb(col) + " " + f2(x) + " " + f2(PH - top - size * 0.8) + " Td (" + pdfStr(s) + ") Tj ET");
    }
    function para(runs, size, col, x0, maxW, lead, firstIndent) {
      var lines = layout(runs, size, maxW, firstIndent);
      lines.forEach(function (ln, li) {
        need(lead);
        var x = x0 + (li === 0 ? (firstIndent || 0) : 0);
        ln.forEach(function (wd) { text(wd.w, x, y, size, wd.b, col); x += wordW(wd.w, size, wd.b) + size * 0.278; });
        y += lead;
      });
      return lines.length;
    }
    newPage();
    /* Brand band */
    rect(M, y, CW, 48, TEAL); rect(M, y + 48, CW, 3, GOLD);
    text("The Holden Beach Family Map", M + 14, y + 9, 17, true, [1, 0.98, 0.94]);
    text("A Map for Every Generation", M + 14, y + 31, 10.5, false, [1, 0.98, 0.94]);
    y += 66;
    para([{ t: model.title || "Holden Beach trip itinerary", b: true }], 19, INK, M, CW, 24);
    if (model.subtitle) para([{ t: model.subtitle }], 10.5, GREY, M, CW, 15);
    y += 4;
    (model.blocks || []).forEach(function (b) {
      if (b.k === "h") {
        need(40); y += 8;
        text(b.t, M, y, 13, true, TEAL); y += 17; rect(M, y, CW, 1.2, TEAL); y += 6;
      } else if (b.k === "cat") {
        need(34); y += 3; text(b.t, M, y, 11, true, BLACK); y += 15;
      } else if (b.k === "item") {
        var head = [{ t: b.name, b: true }]; if (b.dist) head.push({ t: "  " + b.dist, b: true });
        var hl = layout(head, 10.5, CW - 8).length, sl = b.sub ? layout([{ t: b.sub }], 9, CW - 8).length : 0;
        need(hl * 13 + sl * 11.5 + 4);
        para(head, 10.5, BLACK, M + 8, CW - 8, 13);
        if (b.sub) para([{ t: b.sub }], 9, GREY, M + 8, CW - 8, 11.5);
        y += 3;
      } else if (b.k === "line") {
        need(16); para(b.runs, 10.5, BLACK, M, CW, 14); y += 2;
      }
    });
    /* QR code to the share link */
    if (model.qrUrl && typeof window.qrcode === "function") {
      try {
        window.qrcode.stringToBytes = window.qrcode.stringToBytesFuncs["UTF-8"];
        var qr = window.qrcode(0, "M"); qr.addData(model.qrUrl); qr.make();
        var n = qr.getModuleCount(), size = 94, cell = size / (n + 4);
        need(size + 24); y += 14; rect(M, y, CW, 1.2, TEAL); y += 10;
        rect(M, y, size, size, [1, 1, 1]);
        for (var r = 0; r < n; r++) for (var c = 0; c < n; c++) if (qr.isDark(r, c)) rect(M + (c + 2) * cell, y + (r + 2) * cell, cell + 0.15, cell + 0.15, BLACK);
        text("Scan to open this itinerary on your phone", M + size + 16, y + 30, 12, true, INK);
        text("holdenbeachfamilymap.com/plan", M + size + 16, y + 50, 10, false, BLACK);
        y += size;
      } catch (e) { /* PDF without a QR code */ }
    }
    /* Assemble */
    var out = "%PDF-1.4\n%\u00e2\u00e3\u00cf\u00d3\n", offs = [], objs = [];
    var kids = pages.map(function (_, i) { return (6 + 2 * i) + " 0 R"; }).join(" ");
    objs[1] = "<< /Type /Catalog /Pages 2 0 R >>";
    objs[2] = "<< /Type /Pages /Kids [" + kids + "] /Count " + pages.length + " >>";
    objs[3] = "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>";
    objs[4] = "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>";
    pages.forEach(function (p, i) {
      var s = p.join("\n");
      objs[5 + 2 * i] = "<< /Length " + s.length + " >>\nstream\n" + s + "\nendstream";
      objs[6 + 2 * i] = "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 " + PW + " " + PH + "] /Resources << /Font << /F1 3 0 R /F2 4 0 R >> >> /Contents " + (5 + 2 * i) + " 0 R >>";
    });
    for (var i = 1; i < objs.length; i++) { offs[i] = out.length; out += i + " 0 obj\n" + objs[i] + "\nendobj\n"; }
    var xr = out.length;
    out += "xref\n0 " + objs.length + "\n0000000000 65535 f \n";
    for (i = 1; i < objs.length; i++) out += ("0000000000" + offs[i]).slice(-10) + " 00000 n \n";
    out += "trailer\n<< /Size " + objs.length + " /Root 1 0 R >>\nstartxref\n" + xr + "\n%%EOF\n";
    var bytes = new Uint8Array(out.length);
    for (i = 0; i < out.length; i++) bytes[i] = out.charCodeAt(i) & 255;
    return bytes;
  }
  window.HBTripPdf = { build: build };
})();

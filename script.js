/* Nikolai Prosjanykov portfolio: interactions
   1. Loader (first visit per session) and hero entrance
   2. Regression canvas, cursor spotlight, count-up figures
   3. Work filters, expandable rows, rebuilt P&L dashboard
   4. Animated data pipeline
   5. SQL console on a synthetic dataset (AlaSQL, loaded on demand)
   6. Small things: nav state, photo swap, copy email, toast */

(function () {
  "use strict";

  var reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  var finePointer = window.matchMedia("(hover: hover) and (pointer: fine)").matches;
  var $ = function (s, r) { return (r || document).querySelector(s); };
  var $$ = function (s, r) { return Array.prototype.slice.call((r || document).querySelectorAll(s)); };
  var clamp01 = function (v) { return v < 0 ? 0 : v > 1 ? 1 : v; };
  var easeInOut = function (t) { return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2; };
  var easeOut = function (t) { return 1 - Math.pow(1 - t, 4); };
  var lerp = function (a, b, t) { return a + (b - a) * t; };
  var cssVar = function (n, fb) { var v = getComputedStyle(document.documentElement).getPropertyValue(n).trim(); return v || fb; };
  var fmt = function (n) { return Math.round(n).toLocaleString("en-US"); };
  var rng = function (s) { return function () { s = (s * 1664525 + 1013904223) % 4294967296; return s / 4294967296; }; };

  /* =====================================================
     Toast
     ===================================================== */
  var toastEl = $("#toast"), toastTimer = 0;
  var toast = function (msg) {
    if (!toastEl) return;
    toastEl.textContent = msg;
    toastEl.classList.add("on");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { toastEl.classList.remove("on"); }, 2600);
  };

  /* =====================================================
     1. Loader + hero entrance
     ===================================================== */
  var hero = $(".hero");
  var loader = $("#loader");
  var seen = false;
  try { seen = sessionStorage.getItem("np-loaded") === "1"; } catch (e) { seen = false; }
  var showLoader = loader && !seen && !reduceMotion;

  var introStarted = false;
  var startIntro = function () {
    if (introStarted) return;
    introStarted = true;
    var typed = $("#typed");
    var text = typed ? typed.getAttribute("data-text") : "";
    var reveal = function () {
      if (hero) hero.classList.remove("intro");
      setTimeout(function () { if (window.__fitStart) window.__fitStart(); }, reduceMotion ? 0 : 180);
    };
    if (!typed || reduceMotion) { reveal(); return; }
    typed.textContent = "";
    var i = 0;
    var step = function () {
      i += 2;
      typed.textContent = text.slice(0, i);
      if (i < text.length) setTimeout(step, 22);
      else setTimeout(reveal, 140);
    };
    setTimeout(step, 120);
  };

  if (showLoader) {
    loader.classList.add("active");
    var pctEl = $("#loader-pct"), barEl = $("#loader-bar");
    var target = 0.15, shown = 0, t0 = performance.now(), done = false;
    var finish = function () {
      if (done) return;
      done = true;
      try { sessionStorage.setItem("np-loaded", "1"); } catch (e) { /* private mode */ }
      target = 1;
      if (pctEl) pctEl.textContent = "100%";
      if (barEl) barEl.style.transform = "scaleX(1)";
      setTimeout(function () {
        loader.classList.add("leaving");
        setTimeout(startIntro, 220);
        setTimeout(function () { loader.classList.remove("active"); loader.setAttribute("aria-hidden", "true"); }, 700);
      }, 160);
    };
    var tick = function () {
      if (done) return;
      shown = lerp(shown, target, 0.12);
      if (pctEl) pctEl.textContent = Math.round(shown * 100) + "%";
      if (barEl) barEl.style.transform = "scaleX(" + shown.toFixed(3) + ")";
      var elapsed = performance.now() - t0;
      if ((target >= 1 && elapsed > 950) || elapsed > 2800) { finish(); return; }
      requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
    if (document.readyState !== "loading") target = 0.4;
    if (document.fonts && document.fonts.ready) document.fonts.ready.then(function () { target = Math.max(target, 0.75); });
    if (document.readyState === "complete") target = 1;
    else window.addEventListener("load", function () { target = 1; });
    var skip = function () { if (!done) finish(); };
    $("#loader-skip").addEventListener("click", skip);
    loader.addEventListener("click", function (e) { if (e.target === loader) skip(); });
    document.addEventListener("keydown", function (e) { if (e.key === "Escape") skip(); });
  } else {
    if (loader) loader.classList.remove("active");
    if (document.fonts && document.fonts.ready) document.fonts.ready.then(function () { setTimeout(startIntro, 60); });
    else startIntro();
    setTimeout(startIntro, 900);
  }

  /* =====================================================
     2a. Regression canvas
     ===================================================== */
  (function fitFigure() {
    var canvas = $("#fit");
    if (!canvas || !canvas.getContext) return;
    var ctx = canvas.getContext("2d");
    var N = 144, COLS = 6;
    var W = 0, H = 0, P = null;
    var pts = [], prev = null, fit = null;
    var mode = "intro", start = 0, running = false, finished = false, started = false;
    var hover = null, seed = 20241, colors = {};

    var readColors = function () {
      colors = {
        ink: cssVar("--ink", "#E8EEF4"), muted: cssVar("--muted", "#8494AA"),
        rule: cssVar("--rule-2", "#2C4466"), red: cssVar("--red", "#FF6B5E"),
        mint: cssVar("--mint", "#5CE1C6"), paper: cssVar("--bg-3", "#14243B")
      };
    };
    var gauss = function (r) { var u = 0; while (u === 0) u = r(); return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * r()); };
    var sample = function (s) {
      var r = rng(s);
      var slope = 0.42 + r() * 0.36, icpt = 0.1 + r() * 0.12, noise = 0.055 + r() * 0.035, out = [];
      for (var i = 0; i < N; i++) {
        var x = 0.03 + r() * 0.94;
        var y = Math.min(0.97, Math.max(0.03, icpt + slope * x + gauss(r) * noise));
        out.push({ x: x, y: y, w: 8 + r() * 16 });
      }
      return out;
    };
    var computeFit = function (d) {
      var n = d.length, sx = 0, sy = 0, sxx = 0, sxy = 0, i;
      for (i = 0; i < n; i++) { sx += d[i].x; sy += d[i].y; sxx += d[i].x * d[i].x; sxy += d[i].x * d[i].y; }
      var b = (n * sxy - sx * sy) / (n * sxx - sx * sx), a = (sy - b * sx) / n, my = sy / n, ssT = 0, ssR = 0;
      for (i = 0; i < n; i++) { var e = d[i].y - (a + b * d[i].x); ssR += e * e; ssT += (d[i].y - my) * (d[i].y - my); }
      return { a: a, b: b, r2: 1 - ssR / ssT };
    };
    var layout = function () {
      var rect = canvas.getBoundingClientRect();
      var dpr = Math.min(2, window.devicePixelRatio || 1);
      W = rect.width; H = rect.height;
      canvas.width = Math.round(W * dpr); canvas.height = Math.round(H * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      var pad = W < 420 ? 14 : 22;
      P = { l: pad + 18, r: W - pad, t: pad + 30, b: H - pad - 18 };
    };
    var sx = function (x) { return P.l + x * (P.r - P.l); };
    var sy = function (y) { return P.b - y * (P.b - P.t); };
    var ledgerPos = function (i, w) {
      var c = i % COLS, row = Math.floor(i / COLS), rows = Math.ceil(N / COLS);
      var colW = (P.r - P.l) / COLS, rowH = (P.b - P.t) / rows;
      return { x: P.l + (c + 1) * colW - 10 - w / 2, y: P.t + (row + 0.5) * rowH };
    };
    var pill = function (cx, cy, w, h) {
      var r = Math.min(w, h) / 2;
      ctx.beginPath();
      if (ctx.roundRect) ctx.roundRect(cx - w / 2, cy - h / 2, w, h, r); else ctx.rect(cx - w / 2, cy - h / 2, w, h);
      ctx.fill();
    };
    var draw = function (el) {
      ctx.clearRect(0, 0, W, H);
      var intro = mode === "intro", pr = W < 420 ? 2.6 : 3.2, done = true;
      var ledgerA = intro ? 1 - easeInOut(clamp01((el - 0.4) / 1.2)) : 0;
      var axisA = intro ? easeInOut(clamp01((el - 0.7) / 1.0)) : 1;
      if (ledgerA > 0) {
        ctx.globalAlpha = ledgerA; ctx.strokeStyle = colors.rule; ctx.lineWidth = 1;
        var colW = (P.r - P.l) / COLS;
        for (var c = 1; c < COLS; c++) { var x = Math.round(P.l + c * colW) + 0.5; ctx.beginPath(); ctx.moveTo(x, P.t - 14); ctx.lineTo(x, P.b + 8); ctx.stroke(); }
        ctx.strokeStyle = colors.red; ctx.beginPath(); ctx.moveTo(P.l - 8.5, P.t - 14); ctx.lineTo(P.l - 8.5, P.b + 8); ctx.stroke();
      }
      if (axisA > 0) {
        ctx.globalAlpha = axisA; ctx.strokeStyle = colors.muted; ctx.lineWidth = 1;
        ctx.beginPath(); ctx.moveTo(P.l - 0.5, P.t - 6); ctx.lineTo(P.l - 0.5, P.b + 0.5); ctx.lineTo(P.r, P.b + 0.5); ctx.stroke();
        ctx.fillStyle = colors.muted; ctx.font = "500 12px Archivo, sans-serif";
        ctx.textAlign = "right"; ctx.fillText("x", P.r, P.b + 16);
        ctx.textAlign = "left"; ctx.fillText("y", P.l - 16, P.t - 2);
        ctx.strokeStyle = colors.rule; ctx.globalAlpha = axisA * 0.6;
        for (var g = 1; g < 4; g++) { var gy = Math.round(sy(g / 4)) + 0.5; ctx.beginPath(); ctx.moveTo(P.l, gy); ctx.lineTo(P.r, gy); ctx.stroke(); }
      }
      ctx.globalAlpha = 1;
      for (var i = 0; i < N; i++) {
        var p = pts[i];
        var delay = intro ? (i / N) * 0.75 : (i / N) * 0.3, dur = intro ? 1.05 : 0.8;
        var k = easeInOut(clamp01((el - delay) / dur));
        if (k < 1) done = false;
        var tx = sx(p.x), ty = sy(p.y), fx, fy, fw, fh;
        if (intro) { var lp = ledgerPos(i, p.w); fx = lp.x; fy = lp.y; fw = p.w; fh = 2.4; }
        else { fx = sx(prev[i].x); fy = sy(prev[i].y); fw = pr * 2; fh = pr * 2; }
        var isHover = hover === i && finished;
        ctx.fillStyle = isHover ? colors.red : colors.ink;
        ctx.globalAlpha = isHover ? 1 : 0.8;
        pill(lerp(fx, tx, k), lerp(fy, ty, k), lerp(fw, pr * 2, k), lerp(fh, pr * 2, k));
      }
      ctx.globalAlpha = 1;
      var lt = easeInOut(clamp01((el - (intro ? 1.85 : 1.0)) / 0.75));
      if (lt < 1) done = false;
      if (lt > 0 && fit) {
        var x1 = lt;
        ctx.strokeStyle = colors.mint; ctx.lineWidth = 2.2;
        ctx.beginPath(); ctx.moveTo(sx(0), sy(fit.a)); ctx.lineTo(sx(x1), sy(fit.a + fit.b * x1)); ctx.stroke();
        ctx.globalAlpha = lt; ctx.fillStyle = colors.ink; ctx.textAlign = "left";
        var fs = W < 420 ? 12 : 13.5;
        ctx.font = "600 " + fs + "px Archivo, sans-serif";
        var eq = "ŷ = " + fit.b.toFixed(2) + "x + " + fit.a.toFixed(2);
        ctx.fillText(eq, P.l + 8, P.t - 10);
        var eqW = ctx.measureText(eq).width;
        ctx.fillStyle = colors.muted; ctx.font = "500 " + fs + "px Archivo, sans-serif";
        ctx.fillText("R² " + fit.r2.toFixed(2) + "   n " + N, P.l + 8 + eqW + 16, P.t - 10);
        ctx.globalAlpha = 1;
      }
      if (finished && hover !== null && fit) {
        var hp = pts[hover], yhat = fit.a + fit.b * hp.x;
        var px = sx(hp.x), py = sy(hp.y), ly = sy(yhat);
        ctx.strokeStyle = colors.red; ctx.lineWidth = 1.25; ctx.setLineDash([3, 3]);
        ctx.beginPath(); ctx.moveTo(px, py); ctx.lineTo(px, ly); ctx.stroke(); ctx.setLineDash([]);
        ctx.beginPath(); ctx.arc(px, py, pr + 4, 0, Math.PI * 2); ctx.stroke();
        var res = hp.y - yhat;
        var label = "residual " + (res >= 0 ? "+" : "−") + Math.abs(res).toFixed(3);
        ctx.font = "600 12.5px Archivo, sans-serif";
        var lw = ctx.measureText(label).width + 14;
        var lx = px + 12 + lw > P.r ? px - 12 - lw : px + 12;
        var lyy = Math.max(P.t, Math.min(P.b - 22, (py + ly) / 2 - 11));
        ctx.fillStyle = colors.paper; ctx.fillRect(lx, lyy, lw, 22);
        ctx.strokeStyle = colors.rule; ctx.lineWidth = 1; ctx.strokeRect(lx + 0.5, lyy + 0.5, lw - 1, 21);
        ctx.fillStyle = colors.ink; ctx.textAlign = "left"; ctx.fillText(label, lx + 7, lyy + 15);
      }
      return done;
    };
    var tick = function (now) {
      var done = draw((now - start) / 1000);
      if (!done) requestAnimationFrame(tick); else { running = false; finished = true; }
    };
    var play = function (m) {
      mode = m; finished = false; hover = null;
      if (reduceMotion) { finished = true; draw(99); return; }
      start = performance.now();
      if (!running) { running = true; requestAnimationFrame(tick); }
    };
    readColors(); layout();
    pts = sample(seed); fit = computeFit(pts);
    ctx.clearRect(0, 0, W, H);
    window.__fitStart = function () { if (started) return; started = true; play("intro"); };
    if (window.ResizeObserver) new ResizeObserver(function () { layout(); if (finished) draw(99); }).observe(canvas);
    var pick = function (cx, cy) {
      var rect = canvas.getBoundingClientRect(), mx = cx - rect.left, my = cy - rect.top, best = null, bestD = 26 * 26;
      for (var i = 0; i < N; i++) { var dx = sx(pts[i].x) - mx, dy = sy(pts[i].y) - my, d = dx * dx + dy * dy; if (d < bestD) { bestD = d; best = i; } }
      return best;
    };
    canvas.addEventListener("pointermove", function (e) { if (!finished) return; var h = pick(e.clientX, e.clientY); if (h !== hover) { hover = h; draw(99); } });
    canvas.addEventListener("pointerdown", function (e) { if (!finished) return; hover = pick(e.clientX, e.clientY); draw(99); });
    canvas.addEventListener("pointerleave", function () { if (hover !== null && finished) { hover = null; draw(99); } });
    $("#resample").addEventListener("click", function () {
      if (!started) return;
      prev = pts.map(function (p) { return { x: p.x, y: p.y }; });
      seed = (seed * 7 + 13) % 100000 + 1;
      pts = sample(seed); fit = computeFit(pts);
      play("resample");
    });
  })();

  /* =====================================================
     2b. Cursor spotlight (spring-ish follow)
     ===================================================== */
  (function spotlight() {
    var el = $("#spotlight");
    if (!el || !finePointer || reduceMotion) return;
    var x = 0, y = 0, tx = 0, ty = 0, running = false, first = true;
    var loop = function () {
      x = lerp(x, tx, 0.14); y = lerp(y, ty, 0.14);
      el.style.transform = "translate3d(" + x.toFixed(1) + "px," + y.toFixed(1) + "px,0)";
      if (Math.abs(x - tx) + Math.abs(y - ty) > 0.5) requestAnimationFrame(loop); else running = false;
    };
    document.addEventListener("pointermove", function (e) {
      if ((e.pointerType && e.pointerType !== "mouse") || (e.clientX === 0 && e.clientY === 0)) return;
      tx = e.clientX; ty = e.clientY;
      if (first) { first = false; x = tx; y = ty; el.style.transform = "translate3d(" + x + "px," + y + "px,0)"; }
      el.classList.add("on");
      if (!running) { running = true; requestAnimationFrame(loop); }
    }, { passive: true });
    document.addEventListener("pointerleave", function () { el.classList.remove("on"); });
  })();

  /* =====================================================
     2c. Count-up figures
     ===================================================== */
  (function countUp() {
    var els = $$("[data-count]");
    if (!els.length || reduceMotion || !("IntersectionObserver" in window)) return;
    var run = function (el) {
      var end = +el.getAttribute("data-count"), suf = el.getAttribute("data-suffix") || "", t0 = performance.now();
      var f = function (now) {
        var k = easeOut(clamp01((now - t0) / 1100));
        el.textContent = Math.round(end * k) + suf;
        if (k < 1) requestAnimationFrame(f);
      };
      requestAnimationFrame(f);
    };
    var io = new IntersectionObserver(function (entries) {
      entries.forEach(function (en) {
        if (en.isIntersecting) { io.unobserve(en.target); var el = en.target; setTimeout(function () { run(el); }, introStarted ? 0 : 1400); }
      });
    }, { threshold: 0.6 });
    els.forEach(function (el) { io.observe(el); });
  })();

  /* =====================================================
     3a. Work filters
     ===================================================== */
  (function filters() {
    var btns = $$(".filter"), entries = $$(".entry"), empty = $("#filter-empty");
    btns.forEach(function (b) {
      b.addEventListener("click", function () {
        var f = b.getAttribute("data-filter"), shown = 0;
        btns.forEach(function (o) { var on = o === b; o.classList.toggle("is-on", on); o.setAttribute("aria-pressed", String(on)); });
        entries.forEach(function (en) {
          var match = f === "all" || (" " + en.getAttribute("data-tags") + " ").indexOf(" " + f + " ") > -1;
          en.classList.toggle("dim", !match);
          if (match) shown++;
        });
        if (empty) empty.hidden = shown > 0;
      });
    });
  })();

  /* =====================================================
     3b. Expandable rows
     ===================================================== */
  var openPanel = function (btn, open) {
    var panel = document.getElementById(btn.getAttribute("aria-controls"));
    btn.setAttribute("aria-expanded", String(open));
    if (!panel) return;
    panel.classList.toggle("open", open);
    if (open) { panel.removeAttribute("inert"); if (panel.querySelector("#fin-dash")) finDash.render(true); }
    else { panel.setAttribute("inert", ""); var v = panel.querySelector("video"); if (v && !v.paused) v.pause(); }
  };
  $$(".entry-toggle").forEach(function (btn) {
    btn.addEventListener("click", function () { openPanel(btn, btn.getAttribute("aria-expanded") !== "true"); });
  });

  /* =====================================================
     3c. Rebuilt P&L dashboard
     ===================================================== */
  var finDash = (function () {
    var root = $("#fin-dash");
    var noop = { render: function () {} };
    if (!root) return noop;
    var FY = {
      FY22: { revenue: 198270, cost: 62650, gm: 135620, rd: 24512, sm: 21825, ga: 5900, oi: 83383, other: 333, pretax: 83716, tax: 10978, ni: 72738 },
      FY21: { revenue: 168088, cost: 52232, gm: 115856, rd: 20716, sm: 20117, ga: 5107, oi: 69916, other: 1186, pretax: 71102, tax: 9831, ni: 61271 }
    };
    var TREND = {
      years: ["FY16", "FY17", "FY18", "FY19", "FY20", "FY21", "FY22"],
      revenue: [90000, 100000, 110000, 130000, 140000, 168088, 198270],
      gm: [60000, 60000, 70000, 80000, 100000, 115856, 135620],
      ni: [20000, 30000, 20000, 40000, 40000, 61271, 72738]
    };
    var cur = "FY22", shownVals = null, animId = 0, drawnTrend = false;
    var steps = function (d) {
      return [
        { k: "Revenue", a: 0, b: d.revenue, type: "total" },
        { k: "Cost of revenue", a: d.revenue, b: d.gm, type: "down" },
        { k: "Gross margin", a: 0, b: d.gm, type: "sub" },
        { k: "R&D", a: d.gm, b: d.gm - d.rd, type: "down" },
        { k: "Sales and marketing", a: d.gm - d.rd, b: d.gm - d.rd - d.sm, type: "down" },
        { k: "G&A", a: d.gm - d.rd - d.sm, b: d.oi, type: "down" },
        { k: "Operating income", a: 0, b: d.oi, type: "sub" },
        { k: "Other income", a: d.oi, b: d.pretax, type: "up" },
        { k: "Income tax", a: d.pretax, b: d.ni, type: "down" },
        { k: "Net income", a: 0, b: d.ni, type: "total" }
      ];
    };
    var wfEl = $("#waterfall"), trEl = $("#trend");
    var NS = "http://www.w3.org/2000/svg";
    var drawWaterfall = function (vals) {
      var W = wfEl.clientWidth, H = wfEl.clientHeight;
      if (!W || !H) return;
      var narrow = W < 420, labW = narrow ? 112 : 136, valW = 64, top = 6, rowH = (H - top - 6) / vals.length;
      var max = 200000, x = function (v) { return labW + (v / max) * (W - labW - valW); };
      var mint = cssVar("--mint"), red = cssVar("--red"), rule = cssVar("--rule-2");
      var s = '<svg viewBox="0 0 ' + W + " " + H + '" aria-label="Waterfall from revenue to net income for ' + cur + '">';
      s += '<line x1="' + labW + '" x2="' + labW + '" y1="0" y2="' + H + '" stroke="' + rule + '"/>';
      vals.forEach(function (st, i) {
        var y = top + i * rowH, bh = Math.max(8, rowH * 0.56), by = y + (rowH - bh) / 2;
        var x0 = x(Math.min(st.a, st.b)), x1 = x(Math.max(st.a, st.b));
        var col = st.type === "down" ? red : mint, op = st.type === "sub" ? 0.75 : st.type === "total" ? 1 : 0.85;
        if (st.type === "up") op = 0.6;
        var delta = Math.abs(st.b - st.a);
        s += '<text x="0" y="' + (y + rowH / 2 + 4) + '"' + (st.type !== "down" && st.type !== "up" ? ' style="fill:var(--ink);font-weight:650"' : "") + ">" + st.k + "</text>";
        s += '<rect x="' + x0.toFixed(1) + '" y="' + by.toFixed(1) + '" width="' + Math.max(1.5, x1 - x0).toFixed(1) + '" height="' + bh.toFixed(1) + '" rx="2" fill="' + col + '" fill-opacity="' + op + '"/>';
        if (i < vals.length - 1 && st.type !== "total" ) {
          var nx = x(st.b);
          s += '<line x1="' + nx.toFixed(1) + '" x2="' + nx.toFixed(1) + '" y1="' + (by + bh).toFixed(1) + '" y2="' + (by + rowH).toFixed(1) + '" stroke="' + rule + '" stroke-dasharray="2 2"/>';
        }
        var sign = st.type === "down" ? "−" : st.type === "up" ? "+" : "";
        s += '<text x="' + (x1 + 6).toFixed(1) + '" y="' + (y + rowH / 2 + 4) + '">' + sign + fmt(delta) + "</text>";
      });
      s += "</svg>";
      wfEl.innerHTML = s;
    };
    var tip = document.createElement("div"); tip.className = "fig-tip"; trEl.appendChild(tip);
    var drawTrend = function (animate) {
      var W = trEl.clientWidth, H = trEl.clientHeight;
      if (!W || !H) return;
      var l = 44, r = 6, t = 8, b = 26, n = TREND.years.length, gw = (W - l - r) / n, bw = Math.min(14, (gw - 10) / 3);
      var max = 200000, y = function (v) { return t + (H - t - b) * (1 - v / max); };
      var rule = cssVar("--rule"), cols = [cssVar("--mint"), "#3E8FB0", cssVar("--gold")];
      var s = '<svg viewBox="0 0 ' + W + " " + H + '" aria-label="Revenue, gross margin and net income, FY16 to FY22">';
      [0, 50000, 100000, 150000, 200000].forEach(function (v) {
        s += '<line x1="' + l + '" x2="' + (W - r) + '" y1="' + y(v).toFixed(1) + '" y2="' + y(v).toFixed(1) + '" stroke="' + rule + '"/>';
        s += '<text x="' + (l - 8) + '" y="' + (y(v) + 4).toFixed(1) + '" text-anchor="end">' + (v / 1000) + "K</text>";
      });
      TREND.years.forEach(function (yr, i) {
        var gx = l + i * gw + (gw - bw * 3 - 4) / 2;
        ["revenue", "gm", "ni"].forEach(function (k, j) {
          var v = TREND[k][i], yy = y(v);
          s += '<rect class="gbar" style="' + (animate ? "animation-delay:" + (i * 45 + j * 15) + "ms" : "animation:none") + '" x="' + (gx + j * (bw + 2)).toFixed(1) + '" y="' + yy.toFixed(1) + '" width="' + bw.toFixed(1) + '" height="' + (y(0) - yy).toFixed(1) + '" rx="1.5" fill="' + cols[j] + '"/>';
        });
        s += '<text x="' + (l + i * gw + gw / 2).toFixed(1) + '" y="' + (H - 6) + '" text-anchor="middle"' + (yr === cur ? ' style="fill:var(--ink);font-weight:700"' : "") + ">" + yr + "</text>";
        s += '<rect class="hit" data-i="' + i + '" x="' + (l + i * gw).toFixed(1) + '" y="' + t + '" width="' + gw.toFixed(1) + '" height="' + (H - t - b) + '" fill="transparent"/>';
      });
      s += "</svg>";
      var old = trEl.querySelector("svg"); if (old) old.remove();
      trEl.insertAdjacentHTML("afterbegin", s);
      $$(".hit", trEl).forEach(function (h) {
        var show = function () {
          var i = +h.getAttribute("data-i"), approx = i < 5 ? "about " : "";
          tip.innerHTML = "";
          var lines = [TREND.years[i], "Revenue " + approx + fmt(TREND.revenue[i]), "Gross margin " + approx + fmt(TREND.gm[i]), "Net income " + approx + fmt(TREND.ni[i])];
          lines.forEach(function (ln, k) { var d = document.createElement("div"); d.textContent = ln; if (k === 0) d.style.fontWeight = "700"; tip.appendChild(d); });
          var cx = l + i * gw + gw / 2;
          tip.style.left = Math.min(Math.max(0, cx - 80), W - 170) + "px";
          tip.style.top = "0px";
          tip.classList.add("on");
        };
        h.addEventListener("pointerenter", show);
        h.addEventListener("pointerdown", show);
        h.addEventListener("pointerleave", function () { tip.classList.remove("on"); });
      });
    };
    var setKpis = function () {
      var d = FY[cur], p = cur === "FY22" ? FY.FY21 : null;
      [["revenue", "revenue"], ["gm", "gm"], ["ni", "ni"]].forEach(function (pair) {
        var vEl = $('[data-k="' + pair[0] + '"]', root), dEl = $('[data-d="' + pair[0] + '"]', root);
        var from = parseInt(vEl.textContent.replace(/,/g, ""), 10) || 0, to = d[pair[1]], t0 = performance.now();
        var f = function (now) {
          var k = reduceMotion ? 1 : easeInOut(clamp01((now - t0) / 450));
          vEl.textContent = fmt(lerp(from, to, k));
          if (k < 1) requestAnimationFrame(f);
        };
        requestAnimationFrame(f);
        if (p) { var ch = (to / p[pair[1]] - 1) * 100; dEl.textContent = (ch >= 0 ? "+" : "−") + Math.abs(ch).toFixed(2) + "% vs FY21"; dEl.classList.remove("na"); }
        else { dEl.textContent = "No exact FY20 figure in the report"; dEl.classList.add("na"); }
      });
    };
    var morphTo = function (fy) {
      var from = shownVals || steps(FY[fy]), to = steps(FY[fy]);
      cur = fy; setKpis(); drawTrend(false);
      cancelAnimationFrame(animId);
      if (reduceMotion || !shownVals) { shownVals = to; drawWaterfall(to); return; }
      var t0 = performance.now();
      var f = function (now) {
        var k = easeInOut(clamp01((now - t0) / 450));
        shownVals = to.map(function (st, i) { return { k: st.k, type: st.type, a: lerp(from[i].a, st.a, k), b: lerp(from[i].b, st.b, k) }; });
        drawWaterfall(shownVals);
        if (k < 1) animId = requestAnimationFrame(f);
      };
      animId = requestAnimationFrame(f);
    };
    var seg = $(".seg", root);
    $$(".seg-btn", root).forEach(function (b, i) {
      b.addEventListener("click", function () {
        if (b.classList.contains("is-on")) return;
        $$(".seg-btn", root).forEach(function (o) { var on = o === b; o.classList.toggle("is-on", on); o.setAttribute("aria-pressed", String(on)); });
        seg.setAttribute("data-pos", String(i));
        morphTo(b.getAttribute("data-fy"));
      });
    });
    if (window.ResizeObserver) {
      var ro = new ResizeObserver(function () { if (shownVals) drawWaterfall(shownVals); if (drawnTrend) drawTrend(false); });
      ro.observe(wfEl); ro.observe(trEl);
    }
    return {
      render: function () {
        setTimeout(function () {
          if (!shownVals) { shownVals = steps(FY[cur]); }
          drawWaterfall(shownVals);
          drawTrend(!drawnTrend && !reduceMotion); drawnTrend = true;
        }, 60);
      }
    };
  })();

  /* =====================================================
     4. Data pipeline
     ===================================================== */
  (function pipeline() {
    var stage = $("#pipe-stage"), svg = $("#pipe-svg"), detail = $("#pipe-detail");
    if (!stage || !svg) return;
    var NS = "http://www.w3.org/2000/svg";
    var ST = [
      { label: "Sources", cap: "ERP exports, PDFs, Excel", body: "Fixed-width AS400 reports, scanned exemption certificates, Excel workpapers and state rate files. Messy, inconsistent and never in the shape a report needs.", tools: ["AS400 reports", "Scanned PDFs", "Excel workpapers", "State rate files"],
        icon: "M-9 -11h12l6 6v16h-18z M3 -11v6h6 M-5 1h10 M-5 6h7" },
      { label: "Ingest", cap: "Parse and extract", body: "Python parsers split fixed-width text into typed columns, and Document AI OCR pulls fields out of certificate scans. Every load keeps a row count so nothing disappears quietly.", tools: ["Python", "PySpark", "pandas", "Google Cloud Document AI", "Power Automate"],
        icon: "M-6 -8l-6 8 6 8 M6 -8l6 8-6 8 M2 -11l-4 22" },
      { label: "Validate", cap: "Tie out to the GL", body: "Totals must tie to the general ledger before anything moves on. Rates are checked three ways, and records with a missing jurisdiction or an expired certificate go to the exception queue with a reason attached.", tools: ["SQL", "pandas", "Three-way rate check", "GL tie-outs"],
        icon: "M-11 0a11 11 0 1 0 22 0a11 11 0 1 0 -22 0 M-5 0l3.5 3.5 7 -7" },
      { label: "Store", cap: "Tables you can query", body: "Clean records land in relational tables with stable keys, so the same question gets the same answer next month.", tools: ["Parquet lake", "MySQL", "AWS RDS", "AWS S3"],
        icon: "M-10 -7a10 4 0 1 0 20 0a10 4 0 1 0 -20 0 M-10 -7v14a10 4 0 0 0 20 0v-14 M-10 0a10 4 0 0 0 20 0" },
      { label: "Serve", cap: "Reports and returns", body: "Dashboards, filed returns and import files for downstream systems, each traceable to the rows that produced it.", tools: ["Power BI", "Tableau", "Excel returns", "Avalara imports"],
        icon: "M-11 10h22 M-8 10v-8 M-2 10v-14 M4 10v-5 M10 10v-11" }
    ];
    var sel = 2, geo = null, packets = [], pool = [], gPk = null, rows = 0, exc = 0, paused = false, visible = false, lastSpawn = 0, lastT = 0, raf = 0;
    var rowsEl = $("#ps-rows"), excEl = $("#ps-exc"), pauseBtn = $("#pipe-pause");
    var r = rng(7);

    var renderDetail = function () {
      var s = ST[sel];
      detail.innerHTML = "";
      var a = document.createElement("div");
      var st = document.createElement("p"); st.className = "pd-step"; st.textContent = "Station " + (sel + 1) + " of 5";
      var h = document.createElement("h3"); h.textContent = s.label;
      a.appendChild(st); a.appendChild(h);
      var b = document.createElement("p"); b.textContent = s.body;
      var c = document.createElement("div"); c.className = "pd-tools";
      s.tools.forEach(function (t) { var sp = document.createElement("span"); sp.className = "tag"; sp.textContent = t; c.appendChild(sp); });
      [a, b, c].forEach(function (el) { if (!reduceMotion) el.classList.add("pd-anim"); detail.appendChild(el); });
    };

    var build = function () {
      var W = stage.clientWidth, H = stage.clientHeight;
      if (!W || !H) return;
      var vertical = W < 640;
      var n = ST.length, R = vertical ? 24 : Math.min(36, W / 26), pos = [], tray, branch;
      if (!vertical) {
        var pad = Math.max(R + 20, W * 0.07), y = H * 0.44;
        for (var i = 0; i < n; i++) pos.push({ x: pad + i * (W - 2 * pad) / (n - 1), y: y });
        var vx = pos[2].x;
        tray = { x: vx - 84, y: H - 44, w: 168, h: 34 };
        branch = [{ x: vx, y: y + R }, { x: vx, y: tray.y }];
      } else {
        var top = 42, bot = H - 60, x0 = 34;
        for (var j = 0; j < n; j++) pos.push({ x: x0, y: top + j * (bot - top) / (n - 1) });
        var v = pos[2], gap = (bot - top) / (n - 1);
        tray = { x: W - 150, y: v.y + gap * 0.42, w: 146, h: 32 };
        branch = [{ x: v.x + R * 0.72, y: v.y + R * 0.72 }, { x: tray.x, y: tray.y + tray.h / 2 }];
      }
      geo = { W: W, H: H, vertical: vertical, R: R, pos: pos, tray: tray, branch: branch };
      svg.setAttribute("viewBox", "0 0 " + W + " " + H);
      var s = "";
      s += '<line class="track" x1="' + pos[0].x + '" y1="' + pos[0].y + '" x2="' + pos[n - 1].x + '" y2="' + pos[n - 1].y + '"/>';
      s += '<line class="track-exc" x1="' + branch[0].x + '" y1="' + branch[0].y + '" x2="' + branch[1].x + '" y2="' + branch[1].y + '"/>';
      s += '<rect class="tray" x="' + tray.x + '" y="' + tray.y + '" width="' + tray.w + '" height="' + tray.h + '" rx="6"/>';
      s += '<text class="tray-label" x="' + (tray.x + tray.w / 2) + '" y="' + (tray.y + tray.h / 2 + 4.5) + '">Exception queue</text>';
      s += '<g id="pk-layer"></g>';
      pos.forEach(function (p, i) {
        var sc = (R / 36).toFixed(3);
        s += '<g class="st' + (i === sel ? " sel" : "") + '" data-i="' + i + '" tabindex="0" role="button" aria-label="' + ST[i].label + ': ' + ST[i].cap + '" aria-pressed="' + (i === sel) + '">';
        s += '<circle class="st-ring" cx="' + p.x + '" cy="' + p.y + '" r="' + R + '"/>';
        s += '<path class="st-icon" transform="translate(' + p.x + " " + p.y + ") scale(" + (vertical ? 0.85 : sc) + ')" d="' + ST[i].icon + '"/>';
        if (!vertical) {
          s += '<text class="st-label" x="' + p.x + '" y="' + (p.y - R - 30) + '">' + ST[i].label + "</text>";
          s += '<text class="st-cap" x="' + p.x + '" y="' + (p.y - R - 12) + '">' + ST[i].cap + "</text>";
        } else {
          s += '<text class="st-label" style="text-anchor:start" x="' + (p.x + R + 14) + '" y="' + (p.y - 2) + '">' + ST[i].label + "</text>";
          s += '<text class="st-cap" style="text-anchor:start" x="' + (p.x + R + 14) + '" y="' + (p.y + 15) + '">' + ST[i].cap + "</text>";
        }
        s += "</g>";
      });
      svg.innerHTML = s;
      gPk = svg.querySelector("#pk-layer");
      pool = [];
      packets.forEach(function (pk) { pk.el = null; });
      $$(".st", svg).forEach(function (g) {
        var choose = function () {
          sel = +g.getAttribute("data-i");
          $$(".st", svg).forEach(function (o) { var on = o === g; o.classList.toggle("sel", on); o.setAttribute("aria-pressed", String(on)); });
          renderDetail();
        };
        g.addEventListener("click", choose);
        g.addEventListener("keydown", function (e) { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); choose(); } });
      });
      drawPackets();
    };

    var pointAt = function (pk) {
      var a = geo.pos[0], b = geo.pos[geo.pos.length - 1];
      if (pk.phase === 0) return { x: lerp(a.x, b.x, pk.t), y: lerp(a.y, b.y, pk.t) };
      return { x: lerp(geo.branch[0].x, geo.branch[1].x, pk.t), y: lerp(geo.branch[0].y, geo.branch[1].y, pk.t) };
    };
    var drawPackets = function () {
      if (!gPk || !geo) return;
      packets.forEach(function (pk) {
        if (!pk.el) { pk.el = document.createElementNS(NS, "circle"); pk.el.setAttribute("r", geo.vertical ? 3.6 : 4.2); gPk.appendChild(pk.el); }
        pk.el.setAttribute("class", "pk" + (pk.bad && (pk.phase === 1 || pk.t > 0.47) ? " bad" : ""));
        var p = pointAt(pk);
        pk.el.setAttribute("cx", p.x.toFixed(1)); pk.el.setAttribute("cy", p.y.toFixed(1));
        pk.el.setAttribute("opacity", pk.fade == null ? 1 : pk.fade.toFixed(2));
      });
    };
    var VAL_T = 0.5;
    var step = function (dt) {
      var speed = 1 / 4.2;
      packets.forEach(function (pk) {
        if (pk.phase === 0) {
          pk.t += dt * speed;
          if (pk.bad && pk.t >= VAL_T) { pk.phase = 1; pk.t = 0; }
          else if (pk.t >= 1) { pk.dead = true; rows++; }
        } else {
          pk.t += dt * 1.1;
          if (pk.t >= 1) { pk.t = 1; pk.fade = (pk.fade == null ? 1 : pk.fade) - dt * 3; if (pk.fade <= 0) { pk.dead = true; exc++; } }
        }
      });
      packets = packets.filter(function (pk) { if (pk.dead && pk.el) pk.el.remove(); return !pk.dead; });
    };
    var spawn = function () { packets.push({ t: 0, phase: 0, bad: r() < 0.09 }); };
    var loop = function (now) {
      if (!visible || paused) { raf = 0; return; }
      var dt = Math.min(0.05, (now - (lastT || now)) / 1000); lastT = now;
      if (now - lastSpawn > 380 + r() * 260) { spawn(); lastSpawn = now; }
      step(dt); drawPackets();
      rowsEl.textContent = rows.toLocaleString("en-US"); excEl.textContent = exc.toLocaleString("en-US");
      raf = requestAnimationFrame(loop);
    };
    var kick = function () { if (!raf && visible && !paused && !reduceMotion) { lastT = 0; raf = requestAnimationFrame(loop); } };

    renderDetail();
    build();
    if (!reduceMotion) {
      for (var w = 0; w < 300; w++) { if (w % 14 === 0) spawn(); step(1 / 30); }
      drawPackets(); rowsEl.textContent = rows; excEl.textContent = exc;
    }
    if (reduceMotion) {
      for (var k = 0; k < 600; k++) { if (k % 12 === 0) spawn(); step(1 / 30); }
      drawPackets(); rowsEl.textContent = rows; excEl.textContent = exc;
      if (pauseBtn) pauseBtn.hidden = true;
    }
    if (window.ResizeObserver) new ResizeObserver(function () { build(); }).observe(stage);
    if ("IntersectionObserver" in window) {
      new IntersectionObserver(function (en) { visible = en[0].isIntersecting; kick(); }, { threshold: 0.15 }).observe(stage);
    } else { visible = true; kick(); }
    document.addEventListener("visibilitychange", function () { if (document.hidden) { visible = false; } else { visible = true; kick(); } });
    if (pauseBtn) pauseBtn.addEventListener("click", function () {
      paused = !paused;
      pauseBtn.setAttribute("aria-pressed", String(paused));
      pauseBtn.textContent = paused ? "Resume flow" : "Pause flow";
      kick();
    });
  })();

  /* =====================================================
     5. SQL console
     ===================================================== */
  (function sqlConsole() {
    var input = $("#sql-input"), runBtn = $("#sql-run"), status = $("#sql-status"), table = $("#sql-result"), chart = $("#sql-chart");
    var presetsEl = $("#presets"), schemaEl = $("#schema");
    if (!input) return;
    var PRESETS = [
      { id: "bystate", t: "Tax by state", d: "Taxable sales and tax collected per state", q: "SELECT s.state,\n       COUNT(*) AS invoices,\n       ROUND(SUM(i.taxable), 2) AS taxable_sales,\n       ROUND(SUM(i.tax), 2) AS tax\nFROM invoices i\nJOIN stores s ON i.store_id = s.store_id\nGROUP BY s.state\nORDER BY tax DESC" },
      { id: "ratecheck", t: "Three-way rate check", d: "Jurisdictions where the implied rate disagrees with the rate table", bad: true, q: "SELECT i.jurisdiction,\n       r.rate AS table_rate,\n       ROUND(SUM(i.tax) / SUM(i.taxable), 5) AS implied_rate,\n       ROUND((SUM(i.tax) / SUM(i.taxable) - r.rate) * 100, 3) AS gap_pct_points\nFROM invoices i\nJOIN rates r ON i.jurisdiction = r.jurisdiction\nWHERE i.taxable > 0\nGROUP BY i.jurisdiction, r.rate\nHAVING ABS(SUM(i.tax) / SUM(i.taxable) - r.rate) > 0.0001" },
      { id: "unassigned", t: "Unassigned sales", d: "Invoices coded state-only, with no local jurisdiction", bad: true, q: "SELECT s.state,\n       COUNT(*) AS invoices,\n       ROUND(SUM(i.taxable), 2) AS taxable_sales\nFROM invoices i\nJOIN stores s ON i.store_id = s.store_id\nWHERE i.jurisdiction IS NULL\nGROUP BY s.state\nORDER BY taxable_sales DESC" },
      { id: "monthly", t: "Monthly gross sales", d: "Six months of gross sales", q: "SELECT month,\n       COUNT(*) AS invoices,\n       ROUND(SUM(gross), 2) AS gross_sales\nFROM invoices\nGROUP BY month\nORDER BY month" },
      { id: "mix", t: "Category mix", d: "Gross sales and taxable share by category", q: "SELECT category,\n       ROUND(SUM(gross), 2) AS gross_sales,\n       ROUND(SUM(taxable) / SUM(gross) * 100, 1) AS pct_taxable\nFROM invoices\nGROUP BY category\nORDER BY gross_sales DESC" }
    ];
    var SCHEMA = { invoices: ["invoice_id", "month", "store_id", "jurisdiction", "category", "gross", "taxable", "tax"], stores: ["store_id", "city", "state"], rates: ["jurisdiction", "state", "rate"] };
    var current = PRESETS[0];

    PRESETS.forEach(function (p) {
      var b = document.createElement("button"); b.type = "button"; b.className = "preset"; b.setAttribute("data-id", p.id);
      var t = document.createElement("b"); t.textContent = p.t; var d = document.createElement("span"); d.textContent = p.d;
      b.appendChild(t); b.appendChild(d);
      b.addEventListener("click", function () { choose(p.id, true); });
      presetsEl.appendChild(b);
    });
    Object.keys(SCHEMA).forEach(function (tn) {
      var h = document.createElement("div"); h.className = "tbl"; h.textContent = tn; schemaEl.appendChild(h);
      SCHEMA[tn].forEach(function (c) {
        var b = document.createElement("button"); b.type = "button"; b.textContent = c; b.title = "Insert " + c;
        b.addEventListener("click", function () {
          var s = input.selectionStart, e = input.selectionEnd, v = input.value;
          input.value = v.slice(0, s) + c + v.slice(e); input.focus(); input.selectionStart = input.selectionEnd = s + c.length;
        });
        schemaEl.appendChild(b);
      });
    });
    var markPreset = function (id) { $$(".preset", presetsEl).forEach(function (b) { b.classList.toggle("is-on", b.getAttribute("data-id") === id); }); };
    var choose = function (id, run) {
      var p = PRESETS.filter(function (x) { return x.id === id; })[0]; if (!p) return;
      current = p; input.value = p.q; markPreset(id);
      if (run) execute();
    };
    input.value = current.q; markPreset(current.id);

    /* Synthetic dataset */
    var buildData = function () {
      var R = rng(424242);
      var stores = [
        { store_id: 1, city: "Green Bay", state: "WI" }, { store_id: 2, city: "Kansas City", state: "MO" },
        { store_id: 3, city: "Springfield", state: "MO" }, { store_id: 4, city: "Tulsa", state: "OK" },
        { store_id: 5, city: "Little Rock", state: "AR" }, { store_id: 6, city: "Denver", state: "CO" },
        { store_id: 7, city: "Des Moines", state: "IA" }, { store_id: 8, city: "Fargo", state: "ND" }
      ];
      var base = { WI: 0.05, MO: 0.04225, OK: 0.045, AR: 0.065, CO: 0.029, IA: 0.06, ND: 0.05 };
      var J = {
        1: [["BROWN COUNTY", 0.005], ["OUTAGAMIE COUNTY", 0.005], ["KEWAUNEE COUNTY", 0.005]],
        2: [["KANSAS CITY", 0.04625], ["INDEPENDENCE", 0.04125], ["LIBERTY", 0.04375]],
        3: [["SPRINGFIELD", 0.03875], ["NIXA", 0.035], ["OZARK", 0.03625]],
        4: [["TULSA", 0.0402], ["BROKEN ARROW", 0.0442], ["SAND SPRINGS", 0.0412]],
        5: [["LITTLE ROCK", 0.0263], ["NORTH LITTLE ROCK", 0.0325], ["CONWAY", 0.0275]],
        6: [["DENVER", 0.0525], ["AURORA", 0.0555], ["LAKEWOOD", 0.0475]],
        7: [["DES MOINES", 0.01], ["ANKENY", 0.01], ["URBANDALE", 0.01]],
        8: [["FARGO", 0.025], ["WEST FARGO", 0.025], ["MOORHEAD ND", 0.02]]
      };
      var rates = [], rateOf = {};
      stores.forEach(function (s) {
        J[s.store_id].forEach(function (j) {
          var rt = +(base[s.state] + j[1]).toFixed(5);
          rates.push({ jurisdiction: j[0], state: s.state, rate: rt }); rateOf[j[0]] = rt;
        });
      });
      var erpErr = { "BROKEN ARROW": -0.0025, "AURORA": 0.001 };
      var cats = [["TIRES", 0.5], ["LABOR", 0.2], ["PARTS", 0.15], ["RETREAD", 0.1], ["TIRE FEE", 0.05]];
      var months = ["2026-01", "2026-02", "2026-03", "2026-04", "2026-05", "2026-06"];
      var inv = [];
      for (var i = 0; i < 2400; i++) {
        var s = stores[Math.floor(R() * stores.length)];
        var js = J[s.store_id], jur = R() < 0.018 ? null : js[Math.floor(R() * js.length)][0];
        var u = R(), acc = 0, cat = "TIRES";
        for (var c = 0; c < cats.length; c++) { acc += cats[c][1]; if (u <= acc) { cat = cats[c][0]; break; } }
        var gross = +(Math.exp(4.6 + R() * 2.8) + 20).toFixed(2);
        if (cat === "TIRE FEE") gross = +(4 * (1 + Math.floor(R() * 6))).toFixed(2);
        var exempt = R() < 0.07;
        var taxable = cat === "LABOR" || cat === "TIRE FEE" || exempt ? 0 : gross;
        var rt = jur ? rateOf[jur] + (erpErr[jur] || 0) : base[s.state];
        inv.push({ invoice_id: 100000 + i, month: months[Math.floor(R() * 6)], store_id: s.store_id, jurisdiction: jur, category: cat, gross: gross, taxable: taxable, tax: +(taxable * rt).toFixed(2) });
      }
      return { stores: stores, rates: rates, invoices: inv };
    };

    var ready = false, loading = false, queued = false;
    var setStatus = function (msg, cls) { status.textContent = msg; status.className = "sql-status" + (cls ? " " + cls : ""); };
    var load = function () {
      if (ready || loading) return;
      loading = true;
      setStatus("Loading the SQL engine…");
      var sc = document.createElement("script");
      sc.src = "vendor/alasql.min.js"; sc.async = true;
      sc.onload = function () {
        try {
          var d = buildData(), A = window.alasql;
          A("CREATE TABLE stores (store_id INT, city STRING, state STRING)");
          A("CREATE TABLE rates (jurisdiction STRING, state STRING, rate NUMBER)");
          A("CREATE TABLE invoices (invoice_id INT, month STRING, store_id INT, jurisdiction STRING, category STRING, gross NUMBER, taxable NUMBER, tax NUMBER)");
          A.tables.stores.data = d.stores; A.tables.rates.data = d.rates; A.tables.invoices.data = d.invoices;
          ready = true;
          setStatus("Ready. 2,400 invoices, 8 stores and 24 jurisdictions loaded.", "ok");
          execute();
        } catch (e) { setStatus("The SQL engine loaded but the sample data failed to build. Reload the page to try again.", "err"); }
      };
      sc.onerror = function () { loading = false; setStatus("The SQL engine could not load. Check your connection and select Run query to try again.", "err"); };
      document.body.appendChild(sc);
    };

    var isNum = function (v) { return typeof v === "number" && isFinite(v); };
    var cellText = function (v) {
      if (v === null || v === undefined) return "NULL";
      if (isNum(v)) {
        if (Number.isInteger(v)) return v.toLocaleString("en-US");
        if (Math.abs(v) < 1) return v.toFixed(5).replace(/0+$/, "").replace(/\.$/, "");
        return v.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
      }
      return String(v);
    };
    var render = function (res, ms) {
      table.innerHTML = ""; chart.innerHTML = "";
      if (!Array.isArray(res)) { setStatus("Statement ran in " + ms + " ms.", "ok"); return; }
      if (!res.length) { setStatus("The query ran in " + ms + " ms and returned no rows.", "ok"); return; }
      var cols = Object.keys(res[0]);
      var numCols = cols.filter(function (c) { return res.every(function (r) { return r[c] === null || r[c] === undefined || isNum(r[c]); }) && res.some(function (r) { return isNum(r[c]); }); });
      var thead = document.createElement("thead"), tr = document.createElement("tr");
      cols.forEach(function (c) { var th = document.createElement("th"); th.textContent = c; if (numCols.indexOf(c) > -1) th.className = "n"; tr.appendChild(th); });
      thead.appendChild(tr); table.appendChild(thead);
      var tb = document.createElement("tbody"), lim = Math.min(res.length, 200);
      for (var i = 0; i < lim; i++) {
        var row = document.createElement("tr");
        if (!reduceMotion && i < 12) row.style.animationDelay = (i * 22) + "ms";
        cols.forEach(function (c) {
          var td = document.createElement("td"), v = res[i][c];
          td.textContent = cellText(v);
          if (v === null || v === undefined) td.className = "null"; else if (numCols.indexOf(c) > -1) td.className = "n";
          row.appendChild(td);
        });
        tb.appendChild(row);
      }
      table.appendChild(tb);
      var more = res.length > lim ? " Showing the first " + lim + "." : "";
      setStatus(res.length.toLocaleString("en-US") + (res.length === 1 ? " row" : " rows") + " in " + ms + " ms." + more, "ok");
      var labelCol = cols.filter(function (c) { return numCols.indexOf(c) === -1; })[0] || cols[0];
      var valCol = numCols.filter(function (c) { return c !== labelCol; }).slice(-1)[0];
      if (valCol && res.length >= 2 && res.length <= 24) {
        var max = Math.max.apply(null, res.map(function (r) { return Math.abs(r[valCol] || 0); })) || 1;
        res.forEach(function (r, i) {
          var row = document.createElement("div"); row.className = "bar-row" + (current && current.bad && input.value === current.q ? " bad" : "");
          var l = document.createElement("span"); l.className = "bl"; l.textContent = cellText(r[labelCol]);
          var t = document.createElement("span"); t.className = "bt";
          var f = document.createElement("span"); f.className = "bf"; f.style.width = (Math.abs(r[valCol] || 0) / max * 100).toFixed(1) + "%";
          if (!reduceMotion) f.style.animationDelay = Math.round(40 * Math.sqrt(i) * 1.6) + "ms";
          t.appendChild(f);
          var v = document.createElement("span"); v.className = "bv"; v.textContent = cellText(r[valCol]);
          row.appendChild(l); row.appendChild(t); row.appendChild(v); chart.appendChild(row);
        });
        var cap = document.createElement("p"); cap.className = "hint"; cap.style.display = "block"; cap.textContent = "Chart of " + valCol + " by " + labelCol; chart.appendChild(cap);
      }
    };
    var execute = function () {
      if (!ready) { queued = true; load(); return; }
      var q = input.value.trim();
      if (!q) { setStatus("Write a query first, or pick one from Saved queries.", "err"); return; }
      if (/^\s*(drop|delete|update|insert|alter|create|attach|detach|use|source|require)\b/i.test(q)) {
        setStatus("This console is read-only. Use a SELECT query.", "err"); return;
      }
      var t0 = performance.now();
      try {
        var res = window.alasql(q);
        render(res, Math.max(1, Math.round(performance.now() - t0)));
      } catch (e) {
        table.innerHTML = ""; chart.innerHTML = "";
        var m = String(e && e.message || e).split("\n")[0];
        setStatus("Query failed: " + m + " Tables are invoices, stores and rates.", "err");
      }
    };
    runBtn.addEventListener("click", execute);
    input.addEventListener("keydown", function (e) { if ((e.ctrlKey || e.metaKey) && e.key === "Enter") { e.preventDefault(); execute(); } });
    input.addEventListener("input", function () { markPreset(input.value === current.q ? current.id : ""); });
    $$("[data-preset]").forEach(function (a) {
      a.addEventListener("click", function () { choose(a.getAttribute("data-preset"), true); });
    });
    if ("IntersectionObserver" in window) {
      var io = new IntersectionObserver(function (en) { if (en[0].isIntersecting) { io.disconnect(); load(); } }, { rootMargin: "600px 0px" });
      io.observe($("#sql"));
    } else load();
  })();

  /* =====================================================
     6. Small things
     ===================================================== */
  var header = $(".site-header");
  var heroName = $("#hero-name");
  var onScroll = function () {
    if (!header) return;
    header.classList.toggle("scrolled", window.scrollY > 8);
    var past = heroName ? heroName.getBoundingClientRect().bottom < 64 : window.scrollY > 300;
    header.classList.toggle("past-hero", past);
  };
  window.addEventListener("scroll", onScroll, { passive: true }); onScroll();

  if ("IntersectionObserver" in window) {
    var links = $$(".site-nav a[href^='#']");
    var map = {}; links.forEach(function (a) { map[a.getAttribute("href").slice(1)] = a; });
    var navIo = new IntersectionObserver(function (en) {
      en.forEach(function (e) {
        if (e.isIntersecting && map[e.target.id]) { links.forEach(function (a) { a.classList.remove("current"); }); map[e.target.id].classList.add("current"); }
      });
    }, { rootMargin: "-45% 0px -50% 0px" });
    Object.keys(map).forEach(function (id) { var s = document.getElementById(id); if (s) navIo.observe(s); });
  }

  var navToggle = $(".nav-toggle"), nav = $("#site-nav");
  if (navToggle && nav) {
    navToggle.addEventListener("click", function () {
      var open = navToggle.getAttribute("aria-expanded") === "true";
      navToggle.setAttribute("aria-expanded", String(!open)); navToggle.textContent = open ? "Menu" : "Close"; nav.classList.toggle("open", !open);
    });
    $$("a", nav).forEach(function (a) { a.addEventListener("click", function () { nav.classList.remove("open"); navToggle.setAttribute("aria-expanded", "false"); navToggle.textContent = "Menu"; }); });
  }

  var swap = $(".photo-swap");
  if (swap) swap.addEventListener("click", function () { swap.setAttribute("aria-pressed", String(swap.getAttribute("aria-pressed") !== "true")); });

  var copyBtn = $("#copy-mail");
  if (copyBtn) copyBtn.addEventListener("click", function () {
    var addr = "nikola.prosja@gmail.com";
    var ok = function () { toast("Email copied"); };
    var fail = function () { toast("Copy didn't work here. The address is " + addr); };
    try { if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(addr).then(ok, fail); else fail(); } catch (e) { fail(); }
  });

  var year = $("#year"); if (year) year.textContent = String(new Date().getFullYear());
})();

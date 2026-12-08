/* Nikolai Prosjanykov portfolio: interactions
   1. Hero figure: ledger entries reflow into a scatter and a least-squares fit is drawn.
   2. Expandable work ledger.
   3. Photo swap, header state, mobile nav. */

(function () {
  "use strict";

  var reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

  /* ---------------- Hero figure ---------------- */
  var canvas = document.getElementById("fit");
  if (canvas && canvas.getContext) {
    var ctx = canvas.getContext("2d");
    var N = 144, COLS = 6;
    var W = 0, H = 0, P = null;
    var pts = [], prev = null, fit = null;
    var mode = "intro", start = 0, running = false, finished = false;
    var hover = null, seed = 20241;
    var colors = {};

    var readColors = function () {
      var cs = getComputedStyle(document.documentElement);
      colors = {
        ink: cs.getPropertyValue("--ink").trim() || "#14233A",
        muted: cs.getPropertyValue("--muted").trim() || "#56657A",
        rule: cs.getPropertyValue("--rule").trim() || "#B9CDBC",
        red: cs.getPropertyValue("--red").trim() || "#B3261E",
        paper: cs.getPropertyValue("--paper-2").trim() || "#F6F8F3"
      };
    };

    var rng = function (s) {
      return function () {
        s = (s * 1664525 + 1013904223) % 4294967296;
        return s / 4294967296;
      };
    };
    var gauss = function (r) {
      var u = 0; while (u === 0) u = r();
      return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * r());
    };
    var clamp = function (v) { return v < 0 ? 0 : v > 1 ? 1 : v; };
    var ease = function (t) { return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2; };
    var lerp = function (a, b, t) { return a + (b - a) * t; };

    var sample = function (s) {
      var r = rng(s);
      var slope = 0.42 + r() * 0.36, icpt = 0.1 + r() * 0.12, noise = 0.055 + r() * 0.035;
      var out = [];
      for (var i = 0; i < N; i++) {
        var x = 0.03 + r() * 0.94;
        var y = icpt + slope * x + gauss(r) * noise;
        y = Math.min(0.97, Math.max(0.03, y));
        out.push({ x: x, y: y, w: 8 + r() * 16 });
      }
      return out;
    };

    var computeFit = function (d) {
      var n = d.length, sx = 0, sy = 0, sxx = 0, sxy = 0, i;
      for (i = 0; i < n; i++) { sx += d[i].x; sy += d[i].y; sxx += d[i].x * d[i].x; sxy += d[i].x * d[i].y; }
      var b = (n * sxy - sx * sy) / (n * sxx - sx * sx);
      var a = (sy - b * sx) / n;
      var my = sy / n, ssTot = 0, ssRes = 0;
      for (i = 0; i < n; i++) {
        var e = d[i].y - (a + b * d[i].x);
        ssRes += e * e; ssTot += (d[i].y - my) * (d[i].y - my);
      }
      return { a: a, b: b, r2: 1 - ssRes / ssTot };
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
      if (ctx.roundRect) ctx.roundRect(cx - w / 2, cy - h / 2, w, h, r);
      else ctx.rect(cx - w / 2, cy - h / 2, w, h);
      ctx.fill();
    };

    var draw = function (el) {
      ctx.clearRect(0, 0, W, H);
      var intro = mode === "intro";
      var pr = W < 420 ? 2.6 : 3.2; // point radius
      var done = true;

      // Ledger column rules fade out as the axes come in
      var ledgerA = intro ? 1 - ease(clamp((el - 0.4) / 1.2)) : 0;
      var axisA = intro ? ease(clamp((el - 0.7) / 1.0)) : 1;
      if (ledgerA > 0) {
        ctx.globalAlpha = ledgerA;
        ctx.strokeStyle = colors.rule; ctx.lineWidth = 1;
        var colW = (P.r - P.l) / COLS;
        for (var c = 1; c < COLS; c++) {
          var x = Math.round(P.l + c * colW) + 0.5;
          ctx.beginPath(); ctx.moveTo(x, P.t - 14); ctx.lineTo(x, P.b + 8); ctx.stroke();
        }
        ctx.strokeStyle = colors.red;
        ctx.beginPath(); ctx.moveTo(P.l - 8.5, P.t - 14); ctx.lineTo(P.l - 8.5, P.b + 8); ctx.stroke();
      }
      if (axisA > 0) {
        ctx.globalAlpha = axisA;
        ctx.strokeStyle = colors.muted; ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(P.l - 0.5, P.t - 6); ctx.lineTo(P.l - 0.5, P.b + 0.5); ctx.lineTo(P.r, P.b + 0.5);
        ctx.stroke();
        ctx.fillStyle = colors.muted;
        ctx.font = "500 12px Archivo, sans-serif";
        ctx.textAlign = "right"; ctx.fillText("x", P.r, P.b + 16);
        ctx.textAlign = "left"; ctx.fillText("y", P.l - 16, P.t - 2);
        // light gridlines
        ctx.strokeStyle = colors.rule; ctx.globalAlpha = axisA * 0.5;
        for (var g = 1; g < 4; g++) {
          var gy = Math.round(sy(g / 4)) + 0.5;
          ctx.beginPath(); ctx.moveTo(P.l, gy); ctx.lineTo(P.r, gy); ctx.stroke();
        }
      }
      ctx.globalAlpha = 1;

      // Points
      ctx.fillStyle = colors.ink;
      for (var i = 0; i < N; i++) {
        var p = pts[i];
        var delay = intro ? (i / N) * 0.75 : (i / N) * 0.3;
        var dur = intro ? 1.05 : 0.8;
        var k = ease(clamp((el - delay) / dur));
        if (k < 1) done = false;
        var tx = sx(p.x), ty = sy(p.y), fx, fy, fw, fh;
        if (intro) {
          var lp = ledgerPos(i, p.w);
          fx = lp.x; fy = lp.y; fw = p.w; fh = 2.4;
        } else {
          fx = sx(prev[i].x); fy = sy(prev[i].y); fw = pr * 2; fh = pr * 2;
        }
        var isHover = hover === i && finished;
        ctx.fillStyle = isHover ? colors.red : colors.ink;
        ctx.globalAlpha = isHover ? 1 : 0.82;
        pill(lerp(fx, tx, k), lerp(fy, ty, k), lerp(fw, pr * 2, k), lerp(fh, pr * 2, k));
      }
      ctx.globalAlpha = 1;

      // Fit line
      var lineDelay = intro ? 1.85 : 1.0;
      var lt = ease(clamp((el - lineDelay) / 0.75));
      if (lt < 1) done = false;
      if (lt > 0 && fit) {
        var x0 = 0, x1 = lerp(0, 1, lt);
        ctx.strokeStyle = colors.red; ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(sx(x0), sy(fit.a + fit.b * x0));
        ctx.lineTo(sx(x1), sy(fit.a + fit.b * x1));
        ctx.stroke();

        ctx.globalAlpha = lt;
        ctx.fillStyle = colors.ink;
        ctx.textAlign = "left";
        ctx.font = "600 " + (W < 420 ? 12 : 13.5) + "px Archivo, sans-serif";
        var eq = "ŷ = " + fit.b.toFixed(2) + "x + " + fit.a.toFixed(2);
        ctx.fillText(eq, P.l + 8, P.t - 10);
        var eqW = ctx.measureText(eq).width;
        ctx.fillStyle = colors.muted;
        ctx.font = "500 " + (W < 420 ? 12 : 13.5) + "px Archivo, sans-serif";
        ctx.fillText("R² " + fit.r2.toFixed(2) + "   n " + N, P.l + 8 + eqW + 16, P.t - 10);
        ctx.globalAlpha = 1;
      }

      // Residual on hover
      if (finished && hover !== null && fit) {
        var hp = pts[hover];
        var yhat = fit.a + fit.b * hp.x;
        var px = sx(hp.x), py = sy(hp.y), ly = sy(yhat);
        ctx.strokeStyle = colors.red; ctx.lineWidth = 1.25;
        ctx.setLineDash([3, 3]);
        ctx.beginPath(); ctx.moveTo(px, py); ctx.lineTo(px, ly); ctx.stroke();
        ctx.setLineDash([]);
        ctx.beginPath(); ctx.arc(px, py, pr + 4, 0, Math.PI * 2);
        ctx.strokeStyle = colors.red; ctx.stroke();
        var res = hp.y - yhat;
        var label = "residual " + (res >= 0 ? "+" : "−") + Math.abs(res).toFixed(3);
        ctx.font = "600 12.5px Archivo, sans-serif";
        var lw = ctx.measureText(label).width + 14;
        var lx = px + 12 + lw > P.r ? px - 12 - lw : px + 12;
        var lyy = Math.max(P.t, Math.min(P.b - 22, (py + ly) / 2 - 11));
        ctx.fillStyle = colors.paper; ctx.globalAlpha = 0.94;
        ctx.fillRect(lx, lyy, lw, 22);
        ctx.globalAlpha = 1;
        ctx.strokeStyle = colors.rule; ctx.lineWidth = 1;
        ctx.strokeRect(lx + 0.5, lyy + 0.5, lw - 1, 21);
        ctx.fillStyle = colors.ink; ctx.textAlign = "left";
        ctx.fillText(label, lx + 7, lyy + 15);
      }
      return done;
    };

    var tick = function (now) {
      var el = (now - start) / 1000;
      var done = draw(el);
      if (!done) { requestAnimationFrame(tick); }
      else { running = false; finished = true; }
    };

    var play = function (m) {
      mode = m;
      finished = false; hover = null;
      if (reduceMotion) { finished = true; draw(99); return; }
      start = performance.now();
      if (!running) { running = true; requestAnimationFrame(tick); }
    };

    var redrawStatic = function () { if (finished) draw(99); };

    readColors();
    layout();
    pts = sample(seed);
    fit = computeFit(pts);

    var begin = function () { play("intro"); };
    if (document.fonts && document.fonts.ready) {
      document.fonts.ready.then(function () { setTimeout(begin, 250); });
    } else {
      setTimeout(begin, 400);
    }

    if (window.ResizeObserver) {
      new ResizeObserver(function () { layout(); if (finished) draw(99); }).observe(canvas);
    } else {
      window.addEventListener("resize", function () { layout(); redrawStatic(); });
    }

    var scheme = window.matchMedia("(prefers-color-scheme: dark)");
    var onScheme = function () { readColors(); redrawStatic(); };
    if (scheme.addEventListener) scheme.addEventListener("change", onScheme);
    else if (scheme.addListener) scheme.addListener(onScheme);

    var pick = function (clientX, clientY) {
      var rect = canvas.getBoundingClientRect();
      var mx = clientX - rect.left, my = clientY - rect.top;
      var best = null, bestD = 24 * 24;
      for (var i = 0; i < N; i++) {
        var dx = sx(pts[i].x) - mx, dy = sy(pts[i].y) - my, d = dx * dx + dy * dy;
        if (d < bestD) { bestD = d; best = i; }
      }
      return best;
    };
    canvas.addEventListener("pointermove", function (e) {
      if (!finished) return;
      var h = pick(e.clientX, e.clientY);
      if (h !== hover) { hover = h; draw(99); }
    });
    canvas.addEventListener("pointerdown", function (e) {
      if (!finished) return;
      hover = pick(e.clientX, e.clientY); draw(99);
    });
    canvas.addEventListener("pointerleave", function () {
      if (hover !== null && finished) { hover = null; draw(99); }
    });

    var resample = document.getElementById("resample");
    if (resample) {
      resample.addEventListener("click", function () {
        prev = pts.map(function (p) { return { x: p.x, y: p.y }; });
        seed = (seed * 7 + 13) % 100000 + 1;
        pts = sample(seed);
        fit = computeFit(pts);
        play("resample");
      });
    }
  }

  /* ---------------- Work ledger ---------------- */
  var toggles = document.querySelectorAll(".entry-toggle");
  Array.prototype.forEach.call(toggles, function (btn) {
    btn.addEventListener("click", function () {
      var open = btn.getAttribute("aria-expanded") === "true";
      var panel = document.getElementById(btn.getAttribute("aria-controls"));
      btn.setAttribute("aria-expanded", String(!open));
      if (!panel) return;
      panel.classList.toggle("open", !open);
      if (open) {
        panel.setAttribute("inert", "");
        var v = panel.querySelector("video");
        if (v && !v.paused) v.pause();
      } else {
        panel.removeAttribute("inert");
      }
    });
  });

  /* ---------------- Photo swap ---------------- */
  var swap = document.querySelector(".photo-swap");
  if (swap) {
    swap.addEventListener("click", function () {
      var on = swap.getAttribute("aria-pressed") === "true";
      swap.setAttribute("aria-pressed", String(!on));
    });
  }

  /* ---------------- Header + nav ---------------- */
  var header = document.querySelector(".site-header");
  var onScroll = function () {
    if (header) header.classList.toggle("scrolled", window.scrollY > 8);
  };
  window.addEventListener("scroll", onScroll, { passive: true });
  onScroll();

  var navToggle = document.querySelector(".nav-toggle");
  var nav = document.getElementById("site-nav");
  if (navToggle && nav) {
    navToggle.addEventListener("click", function () {
      var open = navToggle.getAttribute("aria-expanded") === "true";
      navToggle.setAttribute("aria-expanded", String(!open));
      navToggle.textContent = open ? "Menu" : "Close";
      nav.classList.toggle("open", !open);
    });
    Array.prototype.forEach.call(nav.querySelectorAll("a"), function (a) {
      a.addEventListener("click", function () {
        if (nav.classList.contains("open")) {
          nav.classList.remove("open");
          navToggle.setAttribute("aria-expanded", "false");
          navToggle.textContent = "Menu";
        }
      });
    });
  }

  var year = document.getElementById("year");
  if (year) year.textContent = String(new Date().getFullYear());
})();

/* EcoSort AI — interactions, motion, detector UI */
(function () {
  "use strict";
  var reduce = window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  var $ = function (s, r) { return (r || document).querySelector(s); };
  var $$ = function (s, r) { return Array.prototype.slice.call((r || document).querySelectorAll(s)); };

  /* ============ page load ============ */
  window.addEventListener("load", function () {
    document.body.classList.add("loaded");
    var v = $("#heroVisual"); if (v) v.classList.add("in");
  });

  /* ============ navbar ============ */
  var nav = $("#nav");
  var onScroll = function () {
    if (nav) nav.classList.toggle("scrolled", window.scrollY > 24);
    var y = window.scrollY + 140, cur = "";
    $$("section[id]").forEach(function (s) { if (s.offsetTop <= y) cur = s.id; });
    $$(".navlink").forEach(function (a) {
      var on = a.getAttribute("href") === "#" + cur;
      a.style.color = on ? "var(--forest)" : "";
      a.style.fontWeight = on ? "700" : "";
    });
  };
  window.addEventListener("scroll", onScroll, { passive: true });
  onScroll();

  var burger = $("#burger"), panel = $("#mobilePanel");
  if (burger && panel) {
    burger.addEventListener("click", function () {
      burger.classList.toggle("open");
      panel.classList.toggle("open");
      burger.setAttribute("aria-expanded", panel.classList.contains("open") ? "true" : "false");
    });
    $$("a", panel).forEach(function (a) {
      a.addEventListener("click", function () { burger.classList.remove("open"); panel.classList.remove("open"); });
    });
  }

  /* ============ floating particles ============ */
  var cvs = $("#particles");
  if (cvs && !reduce) {
    var ctx = cvs.getContext("2d"), parts = [], w = 0, h = 0, dpr = Math.min(window.devicePixelRatio || 1, 2);
    function size() {
      var r = cvs.getBoundingClientRect();
      w = r.width; h = r.height;
      cvs.width = w * dpr; cvs.height = h * dpr;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      var n = Math.max(18, Math.min(58, Math.round(w / 26)));
      parts = [];
      for (var i = 0; i < n; i++) {
        parts.push({
          x: Math.random() * w, y: Math.random() * h,
          r: Math.random() * 2.1 + 0.6,
          vx: (Math.random() - .5) * .16, vy: -(Math.random() * .24 + .05),
          a: Math.random() * .45 + .12
        });
      }
    }
    function tick() {
      ctx.clearRect(0, 0, w, h);
      for (var i = 0; i < parts.length; i++) {
        var p = parts[i];
        p.x += p.vx; p.y += p.vy;
        if (p.y < -10) { p.y = h + 8; p.x = Math.random() * w; }
        if (p.x < -10) p.x = w + 8; if (p.x > w + 10) p.x = -8;
        ctx.beginPath();
        ctx.fillStyle = "rgba(16,185,129," + p.a + ")";
        ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2);
        ctx.fill();
      }
      requestAnimationFrame(tick);
    }
    size(); tick();
    window.addEventListener("resize", size);
  }

  /* ============ scroll reveal / stagger / counters / bars ============ */
  var io = new IntersectionObserver(function (entries) {
    entries.forEach(function (e) {
      if (!e.isIntersecting) return;
      var el = e.target;
      io.unobserve(el);
      var d = parseFloat(el.getAttribute("data-delay") || "0");
      setTimeout(function () {
        el.classList.add("in");
        if (el.hasAttribute("data-count")) countUp(el);
        if (el.hasAttribute("data-bar")) el.style.width = el.getAttribute("data-bar") + "%";
      }, d);
    });
  }, { threshold: 0.16, rootMargin: "0px 0px -8% 0px" });

  $$(".reveal, .reveal-scale, .img-reveal, .step-line, [data-count], [data-bar]").forEach(function (el, i) {
    if (el.hasAttribute("data-stagger-index")) el.setAttribute("data-delay", el.getAttribute("data-stagger-index") * 90);
    io.observe(el);
  });

  function countUp(el) {
    var target = parseFloat(el.getAttribute("data-count"));
    var dec = parseInt(el.getAttribute("data-decimals") || "0", 10);
    var suffix = el.getAttribute("data-suffix") || "";
    var group = el.hasAttribute("data-group");
    if (reduce) { el.textContent = fmt(target); return; }
    var dur = 1600, t0 = performance.now();
    function fmt(v) {
      var s = v.toFixed(dec);
      if (group) s = Number(s).toLocaleString("en-US", { minimumFractionDigits: dec, maximumFractionDigits: dec });
      return s + suffix;
    }
    (function frame(now) {
      var p = Math.min(1, (now - t0) / dur);
      var e = 1 - Math.pow(1 - p, 3);
      el.textContent = fmt(target * e);
      if (p < 1) requestAnimationFrame(frame);
      else el.textContent = fmt(target);
    })(t0);
  }

  /* ============ GSAP hero timeline ============ */
  if (window.gsap && !reduce) {
    var tl = gsap.timeline({ defaults: { ease: "power3.out" } });
    tl.from("[data-hero]", { y: 26, opacity: 0, duration: .95, stagger: .11, delay: .12 });
    if (window.ScrollTrigger) {
      gsap.registerPlugin(ScrollTrigger);
      gsap.utils.toArray("[data-parallax]").forEach(function (el) {
        gsap.to(el, {
          yPercent: parseFloat(el.getAttribute("data-parallax")) || -8,
          ease: "none",
          scrollTrigger: { trigger: el, start: "top bottom", end: "bottom top", scrub: true }
        });
      });
    }
  }

  /* ============ guide cards: pointer glow ============ */
  $$(".guide-card").forEach(function (c) {
    c.addEventListener("pointermove", function (ev) {
      var r = c.getBoundingClientRect();
      c.style.setProperty("--mx", (ev.clientX - r.left) + "px");
      c.style.setProperty("--my", (ev.clientY - r.top) + "px");
    });
  });

  /* ============ AI DETECTOR ============ */
  var D = {
    zone: $("#dropzone"), input: $("#fileInput"), camera: $("#cameraInput"),
    states: { empty: $("#stateEmpty"), selected: $("#stateSelected"), analyzing: $("#stateAnalyzing"), result: $("#stateResult"), error: $("#stateError") },
    preview: $("#previewImg"), scanPreview: $("#scanImg"),
    fileMeta: $("#fileMeta"), analyzeBtn: $("#analyzeBtn"),
    stages: $$("#stageList li"), progress: $("#progressBar"), progressPct: $("#progressPct"),
    outCat: $("#outCategory"), outBin: $("#outBin"), outConf: $("#outConfidence"),
    ring: $("#ringValue"), breakdown: $("#breakdown"), errMsg: $("#errorMessage"),
    apiHint: $("#apiHint")
  };
  var currentFile = null, objectUrl = null, stageTimers = [];

  function show(name) {
    Object.keys(D.states).forEach(function (k) {
      if (D.states[k]) D.states[k].classList.toggle("active", k === name);
    });
  }
  function clearTimers() { stageTimers.forEach(clearTimeout); stageTimers = []; }

  function setFile(file) {
    try { window.EcoSortAPI.validateFile(file); }
    catch (err) { fail(err.message); return; }
    currentFile = file;
    if (objectUrl) URL.revokeObjectURL(objectUrl);
    objectUrl = URL.createObjectURL(file);
    if (D.preview) D.preview.src = objectUrl;
    if (D.scanPreview) D.scanPreview.src = objectUrl;
    if (D.fileMeta) D.fileMeta.textContent = file.name + " · " + (file.size / 1024 < 1024
      ? Math.round(file.size / 1024) + " KB"
      : (file.size / 1048576).toFixed(1) + " MB");
    show("selected");
  }

  function reset() {
    clearTimers();
    currentFile = null;
    if (objectUrl) { URL.revokeObjectURL(objectUrl); objectUrl = null; }
    if (D.input) D.input.value = "";
    if (D.camera) D.camera.value = "";
    show("empty");
  }

  function fail(msg) {
    clearTimers();
    if (D.errMsg) D.errMsg.textContent = msg;
    show("error");
  }

  if (D.zone) {
    ["dragenter", "dragover"].forEach(function (t) {
      D.zone.addEventListener(t, function (e) { e.preventDefault(); D.zone.classList.add("drag"); });
    });
    ["dragleave", "drop"].forEach(function (t) {
      D.zone.addEventListener(t, function (e) { e.preventDefault(); D.zone.classList.remove("drag"); });
    });
    D.zone.addEventListener("drop", function (e) {
      var f = e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files[0];
      if (f) setFile(f);
    });
  }
  $$("[data-pick]").forEach(function (b) { b.addEventListener("click", function () { D.input && D.input.click(); }); });
  $$("[data-camera]").forEach(function (b) { b.addEventListener("click", function () { (D.camera || D.input).click(); }); });
  $$("[data-remove]").forEach(function (b) { b.addEventListener("click", reset); });
  if (D.input) D.input.addEventListener("change", function (e) { if (e.target.files[0]) setFile(e.target.files[0]); });
  if (D.camera) D.camera.addEventListener("change", function (e) { if (e.target.files[0]) setFile(e.target.files[0]); });

  function runStages() {
    var labels = D.stages;
    labels.forEach(function (l) { l.classList.remove("on", "done"); });
    var pct = 0;
    function setP(v) {
      pct = v;
      if (D.progress) D.progress.style.width = v + "%";
      if (D.progressPct) D.progressPct.textContent = Math.round(v) + "%";
    }
    setP(6);
    labels.forEach(function (l, i) {
      stageTimers.push(setTimeout(function () {
        labels.forEach(function (x, j) { if (j < i) { x.classList.add("done"); x.classList.remove("on"); } });
        l.classList.add("on");
        setP(18 + i * 26);
      }, i * 1100));
    });
    // creep toward 92% while the network call is still in flight
    var creep = setInterval(function () {
      if (pct < 92) setP(Math.min(92, pct + 1.4));
    }, 260);
    stageTimers.push(creep);
    return {
      finish: function () {
        clearInterval(creep);
        labels.forEach(function (l) { l.classList.add("done"); l.classList.remove("on"); });
        setP(100);
      }
    };
  }

  function renderResult(res) {
    if (D.outCat) D.outCat.textContent = res.category;
    if (D.outBin) D.outBin.textContent = res.recommendedBin;
    var conf = typeof res.confidence === "number" ? res.confidence : null;
    var pctVal = conf === null ? null : (conf <= 1 ? conf * 100 : conf);
    if (D.outConf) D.outConf.textContent = pctVal === null ? "—" : Math.round(pctVal) + "%";
    if (D.ring) {
      var C = 2 * Math.PI * 54;
      D.ring.style.strokeDasharray = C;
      D.ring.style.strokeDashoffset = C;
      requestAnimationFrame(function () {
        D.ring.style.strokeDashoffset = C * (1 - (pctVal === null ? 0 : pctVal / 100));
      });
    }
    if (D.breakdown) {
      D.breakdown.innerHTML = "";
      res.ranked.forEach(function (r, i) {
        var v = (r.score <= 1 ? r.score * 100 : r.score);
        var row = document.createElement("div");
        row.className = "space-y-1.5";
        row.innerHTML =
          '<div class="flex items-baseline justify-between gap-3">' +
            '<span class="text-[14px] font-semibold" style="color:var(--ink)">' + r.label + '</span>' +
            '<span class="text-[13px] tabular-nums" style="color:var(--muted)">' + v.toFixed(1) + '%</span>' +
          '</div><div class="bar-track"><div class="bar-fill"></div></div>';
        D.breakdown.appendChild(row);
        var fill = row.querySelector(".bar-fill");
        setTimeout(function () { fill.style.width = Math.max(1.5, v) + "%"; }, 120 + i * 110);
      });
    }
    show("result");
  }

  var busy = false;   // guards against duplicate submissions
  if (D.analyzeBtn) {
    D.analyzeBtn.addEventListener("click", function () {
      if (!currentFile || busy) return;
      busy = true;
      D.analyzeBtn.disabled = true;
      D.analyzeBtn.setAttribute("aria-busy", "true");
      show("analyzing");
      var stages = runStages();
      var started = Date.now();

      var release = function () {
        busy = false;
        D.analyzeBtn.disabled = false;
        D.analyzeBtn.removeAttribute("aria-busy");
      };

      window.EcoSortAPI.predict(currentFile).then(function (res) {
        // hold the scan long enough to read, then paint the REAL response
        var wait = Math.max(0, 2600 - (Date.now() - started));
        setTimeout(function () {
          stages.finish();
          setTimeout(function () { renderResult(res); release(); }, 420);
        }, wait);
      }).catch(function (err) {
        clearTimers();
        release();
        fail(err.message || "The AI service could not process that image.");
      });
    });
  }
  $$("[data-retry]").forEach(function (b) {
    b.addEventListener("click", function () { currentFile ? show("selected") : show("empty"); });
  });
  $$("[data-again]").forEach(function (b) { b.addEventListener("click", reset); });

  /* surface real backend status via GET /health — never a fake prediction */
  if (D.apiHint) {
    if (!window.EcoSortAPI.isConfigured()) {
      D.apiHint.textContent = "AI service not connected — set API_BASE_URL in /assets/config.js (or VITE_API_URL).";
    } else {
      D.apiHint.textContent = "Checking AI service at " + window.EcoSortAPI.predictUrl() + " …";
      window.EcoSortAPI.health().then(function (h) {
        var ok = h && h.status === "ok" && h.model === "loaded";
        D.apiHint.textContent = ok
          ? "AI service online · MobileNetV2 model loaded · " + window.EcoSortAPI.predictUrl()
          : "AI service reachable, but the model reports: " + JSON.stringify(h);
      }).catch(function (err) {
        D.apiHint.textContent = "AI service unreachable — " + err.message;
      });
    }
  }
})();

/* ==================================================================
   EcoSort AI — API SERVICE LAYER
   ==================================================================
   The only module that talks to the FastAPI backend. The UI never
   builds a URL, never touches fetch, and never sees a raw payload.

   Contract implemented by backend/app.py:

     GET  {API_BASE_URL}/health
          -> { "status": "ok", "model": "loaded" }

     POST {API_BASE_URL}/predict
          Content-Type: multipart/form-data
          field name: file      (<- required by the backend)

          -> {
               "category": "Plastic",
               "confidence": 0.87,
               "recommended_bin": "Recyclable",
               "predictions": [ { "category": "Plastic", "confidence": 0.87 }, ... ]
             }

   Every displayed number originates in that response. There is no
   mock, no fallback prediction and no default category anywhere in
   this file.
================================================================== */
(function () {
  "use strict";

  var CFG = window.ECOSORT_CONFIG || {};

  /* Label set of the trained MobileNetV2 model (class_names.json, 9 classes).
     Used only for validating what the backend sends back — never to
     synthesise a prediction. */
  var CATEGORIES = [
    "Cardboard", "Food Organics", "Glass", "Metal", "Miscellaneous Trash",
    "Paper", "Plastic", "Textile Trash", "Vegetation"
  ];

  /* Disposal mapping is a static domain rule. The backend sends
     recommended_bin; this is only a display fallback if it is absent. */
  var DISPOSAL = {
    "Cardboard": "Recyclable",
    "Food Organics": "Compost",
    "Glass": "Recyclable",
    "Metal": "Recyclable",
    "Miscellaneous Trash": "Landfill",
    "Paper": "Recyclable",
    "Plastic": "Recyclable",
    "Textile Trash": "Landfill / Textile Drop-off",
    "Vegetation": "Compost"
  };

  function ApiError(message, code) {
    this.name = "EcoSortApiError";
    this.message = message;
    this.code = code || "unknown";
  }
  ApiError.prototype = Object.create(Error.prototype);

  function base() { return String(CFG.API_BASE_URL || "").trim().replace(/\/+$/, ""); }
  function isConfigured() { return base() !== ""; }
  function predictUrl() { return base() + (CFG.PREDICT_ENDPOINT || "/predict"); }
  function healthUrl() { return base() + (CFG.HEALTH_ENDPOINT || "/health"); }

  /* ---------------- client-side validation ---------------- */
  function validateFile(file) {
    var allowedTypes = ["image/jpeg", "image/jpg", "image/png"];
    var allowedExt = /\.(jpe?g|png)$/i;
    var max = CFG.MAX_FILE_BYTES || 10485760;

    if (!file) throw new ApiError("No image selected.", "no_file");
    // Camera captures on some devices report an empty or generic type.
    var typeOk = allowedTypes.indexOf((file.type || "").toLowerCase()) !== -1;
    var extOk = allowedExt.test(file.name || "");
    if (!typeOk && !extOk) {
      throw new ApiError("That file type isn’t supported. Please use a JPG, JPEG or PNG image.", "bad_type");
    }
    if (file.size === 0) {
      throw new ApiError("That file appears to be empty. Please choose another image.", "empty_file");
    }
    if (file.size > max) {
      throw new ApiError("That image is " + (file.size / 1048576).toFixed(1) +
        " MB, over the " + Math.round(max / 1048576) + " MB limit. Please choose a smaller file.", "too_large");
    }
    return true;
  }

  /* ---------------- response normalisation ----------------
     Accepts the documented predictions ARRAY, and also tolerates a
     { label: score } object, so a backend revision cannot break the
     UI. Anything unrecognisable raises malformed_response rather
     than rendering a guess. */
  function normalise(raw) {
    if (!raw || typeof raw !== "object") {
      throw new ApiError("The AI service returned a malformed response.", "malformed_response");
    }

    var list = [];
    if (Array.isArray(raw.predictions)) {
      list = raw.predictions.map(function (p) {
        return {
          label: p && (p.category || p.label || p.class_name),
          score: Number(p && (p.confidence !== undefined ? p.confidence : p.score))
        };
      });
    } else if (raw.predictions && typeof raw.predictions === "object") {
      list = Object.keys(raw.predictions).map(function (k) {
        return { label: k, score: Number(raw.predictions[k]) };
      });
    }

    list = list.filter(function (p) {
      return typeof p.label === "string" && p.label !== "" && isFinite(p.score);
    }).sort(function (a, b) { return b.score - a.score; });

    var category = (typeof raw.category === "string" && raw.category) ||
                   (list[0] && list[0].label) || null;
    if (!category) {
      throw new ApiError("The AI service did not return a waste category.", "malformed_response");
    }

    var confidence = null;
    if (typeof raw.confidence === "number" && isFinite(raw.confidence)) confidence = raw.confidence;
    else if (list[0]) confidence = list[0].score;
    if (confidence === null) {
      throw new ApiError("The AI service did not return a confidence value.", "malformed_response");
    }

    var known = CATEGORIES.indexOf(category) !== -1;

    return {
      category: category,
      confidence: confidence,                          // 0..1 (or 0..100, handled at render)
      recommendedBin: raw.recommended_bin || raw.recommendedBin ||
                      (known ? DISPOSAL[category] : "Check local guidelines"),
      ranked: list.slice(0, CFG.TOP_K || 5),
      raw: raw
    };
  }

  /* ---------------- fetch with timeout ---------------- */
  function request(url, options, timeoutMs) {
    var controller = typeof AbortController !== "undefined" ? new AbortController() : null;
    var timer = controller ? setTimeout(function () { controller.abort(); }, timeoutMs) : null;
    options = options || {};
    if (controller) options.signal = controller.signal;
    return fetch(url, options).then(function (res) {
      if (timer) clearTimeout(timer);
      return res;
    }, function (err) {
      if (timer) clearTimeout(timer);
      throw err;
    });
  }

  function translate(err) {
    if (err instanceof ApiError) return err;
    if (err && err.name === "AbortError") {
      return new ApiError("The AI service took too long to respond. Please try again.", "timeout");
    }
    return new ApiError(
      "Couldn’t reach the AI service. Check that the backend is running and that CORS allows this site.",
      "network"
    );
  }

  /* ---------------- public: health ---------------- */
  function health() {
    if (!isConfigured()) {
      return Promise.reject(new ApiError("Backend URL not configured.", "not_configured"));
    }
    return request(healthUrl(), { method: "GET" }, 12000).then(function (res) {
      if (!res.ok) throw new ApiError("Health check failed (HTTP " + res.status + ").", "http_" + res.status);
      return res.json();
    }).catch(function (e) { throw translate(e); });
  }

  /* ---------------- public: predict ---------------- */
  function predict(file) {
    try { validateFile(file); }
    catch (e) { return Promise.reject(e); }

    if (!isConfigured()) {
      return Promise.reject(new ApiError(
        "The AI service isn’t connected yet. Set API_BASE_URL in /assets/config.js (or VITE_API_URL at build time) to your FastAPI backend URL.",
        "not_configured"
      ));
    }

    var form = new FormData();
    form.append("file", file, file.name || "capture.jpg");   // backend field name: file

    return request(predictUrl(), { method: "POST", body: form }, CFG.TIMEOUT_MS || 45000)
      .then(function (res) {
        if (res.status === 413) {
          throw new ApiError("The AI service rejected that image as too large.", "too_large");
        }
        if (res.status === 415 || res.status === 400) {
          return res.json().catch(function () { return {}; }).then(function (b) {
            throw new ApiError(b.detail || b.message ||
              "The AI service could not read that image. Please try a different JPG or PNG.", "bad_request");
          });
        }
        if (res.status === 503) {
          throw new ApiError("The AI model is still loading on the server. Please try again in a moment.", "model_unavailable");
        }
        if (!res.ok) {
          throw new ApiError("The AI service could not process the image (HTTP " + res.status + ").", "http_" + res.status);
        }
        return res.json().catch(function () {
          throw new ApiError("The AI service returned an unreadable response.", "malformed_response");
        });
      })
      .then(normalise)
      .catch(function (e) { throw translate(e); });
  }

  window.EcoSortAPI = {
    CATEGORIES: CATEGORIES,
    DISPOSAL: DISPOSAL,
    isConfigured: isConfigured,
    predictUrl: predictUrl,
    healthUrl: healthUrl,
    validateFile: validateFile,
    health: health,
    predict: predict,
    Error: ApiError
  };
})();

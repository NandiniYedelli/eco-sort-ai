/* ==================================================================
   EcoSort AI — FRONTEND API CONFIGURATION
   ==================================================================

   >>>>>>>>>>  PUT YOUR BACKEND URL HERE  <<<<<<<<<<

   This is the ONE place in the whole frontend where the backend URL
   is defined. Nothing else hard-codes it.

       API_BASE_URL: "https://your-fastapi-backend.onrender.com"

   Leave it as "" and the AI Detector stays honest: it shows its
   error state ("AI service not reachable") instead of inventing a
   prediction.

   ------------------------------------------------------------------
   Bundled builds (Vite / Next.js)
   ------------------------------------------------------------------
   The same value comes from an environment variable there:

       .env            ->  VITE_API_URL=https://your-backend.example.com
       usage           ->  `${import.meta.env.VITE_API_URL}/predict`

   The resolver below reads VITE_API_URL / NEXT_PUBLIC_API_URL first
   and falls back to the literal string, so this file works
   identically on a static host and inside a bundler.
================================================================== */

(function () {
  var fromEnv = "";

  // Vite  ->  import.meta.env.VITE_API_URL   (injected at build time)
  try { if (typeof __VITE_API_URL__ !== "undefined") fromEnv = __VITE_API_URL__; } catch (e) {}
  // Next.js / Node-injected globals
  try {
    if (!fromEnv && typeof process !== "undefined" && process.env) {
      fromEnv = process.env.VITE_API_URL || process.env.NEXT_PUBLIC_API_URL || "";
    }
  } catch (e) {}
  // Optional runtime override, e.g. ?api=https://... while testing a tunnel
  try {
    var q = new URLSearchParams(window.location.search).get("api");
    if (q) fromEnv = q;
  } catch (e) {}

window.ECOSORT_CONFIG = {
    API_BASE_URL: fromEnv || "https://eco-sort-ai-1-bdll.onrender.com",    PREDICT_ENDPOINT: "/predict",
    HEALTH_ENDPOINT: "/health",
    TOP_K: 5,
    TIMEOUT_MS: 45000,
    MAX_FILE_BYTES: 10 * 1024 * 1024
};
})();

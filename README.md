# EcoSort AI — Complete Project

AI-powered waste classification. A premium marketing/product website whose **AI Detector**
sends an uploaded photo to a FastAPI backend running your trained **MobileNetV2** model
(RealWaste dataset, 9 classes, 224 × 224).

Every value shown in the detector — category, confidence, top-5 breakdown, recommended bin —
comes from your real model. There is no mock data anywhere in the prediction flow.

```
EcoSort AI/
├── frontend/
│   ├── index.html
│   └── assets/
│       ├── config.js      ← THE ONE PLACE YOU SET THE BACKEND URL
│       ├── api.js         ← all backend communication
│       ├── main.js        ← UI, animations, detector states
│       ├── theme.css
│       └── images/hero-waste-scan.png
├── backend/
│   ├── app.py             ← FastAPI + your Keras model
│   ├── requirements.txt
│   ├── class_names.json
│   ├── waste_classifier_final.keras   ← YOU ADD THIS (see step 1)
│   ├── Dockerfile
│   ├── render.yaml
│   ├── Procfile
│   ├── runtime.txt
│   ├── .env.example
│   └── README.md
└── README.md              ← you are here
```

---

## 1. Where to put `waste_classifier_final.keras`

Download it from Colab:

```python
from google.colab import files
files.download('waste_classifier_final.keras')
```

Place it here, with exactly this name:

```
EcoSort AI/backend/waste_classifier_final.keras
```

Nothing else needs changing — `app.py` looks for it next to itself. (To keep it elsewhere,
set `MODEL_PATH=/some/other/path.keras`.)

There is a placeholder note file in `backend/` reminding you of this; delete it once the
real model is in place.

## 2. Where to put `class_names.json`

Same folder:

```
EcoSort AI/backend/class_names.json
```

A copy is already there in the documented order. **Replace it with the one from your
training run** and confirm the order matches:

```python
import json
print(train_ds.class_names)
json.dump(train_ds.class_names, open('class_names.json', 'w'), indent=2)
```

> This matters more than it looks. If the order differs from training, the probabilities
> are still correct but every label is attached to the wrong class.

Expected order:

```
Cardboard, Food Organics, Glass, Metal, Miscellaneous Trash,
Paper, Plastic, Textile Trash, Vegetation
```

## 3. Install backend dependencies

Python 3.11 recommended.

```bash
cd "EcoSort AI/backend"
python -m venv .venv
source .venv/bin/activate          # Windows: .venv\Scripts\activate
pip install -r requirements.txt
```

Optional configuration:

```bash
cp .env.example .env               # then edit ALLOWED_ORIGINS
```

## 4. Run the backend locally

```bash
uvicorn app:app --reload --port 8000
```

Watch the startup log — the model loads **once** here, not per request:

```
Loaded 9 class names: ['Cardboard', 'Food Organics', ...]
Loading Keras model from .../waste_classifier_final.keras …
Model ready in 4.2s (output units: 9)
```

Interactive API docs: <http://localhost:8000/docs>

## 5. Test `GET /health`

```bash
curl http://localhost:8000/health
```

```json
{
  "status": "ok",
  "model": "loaded",
  "architecture": "MobileNetV2 (transfer learning)",
  "dataset": "RealWaste",
  "classes": 9,
  "input_size": [224, 224]
}
```

If you get `"model": "not_loaded"`, the `detail` field says exactly why — almost always a
missing `waste_classifier_final.keras`.

## 6. Test `POST /predict`

Multipart form, field name **`file`**, JPG/JPEG/PNG up to 10 MB:

```bash
curl -X POST -F "file=@test-plastic-bottle.jpg" http://localhost:8000/predict
```

```json
{
  "category": "Plastic",
  "confidence": 0.87,
  "recommended_bin": "♻️ Recyclable",
  "predictions": [
    { "category": "Plastic",   "confidence": 0.87 },
    { "category": "Glass",     "confidence": 0.06 },
    { "category": "Cardboard", "confidence": 0.03 },
    { "category": "Metal",     "confidence": 0.02 },
    { "category": "Paper",     "confidence": 0.01 }
  ]
}
```

Try three or four images whose class you know. If the labels look scrambled, re-check
step 2. If confidence is uniformly low and wrong, see **Preprocessing** below.

## 7. Connect the frontend

The frontend is plain static HTML/CSS/JS — no build step. Serve the folder:

```bash
cd "EcoSort AI/frontend"
python -m http.server 5500
```

Open <http://localhost:5500>. Scroll to **AI Detector**; the small line under the disposal
table reports the live backend status:

- `AI service online · MobileNetV2 model loaded · http://localhost:8000/predict` — ready
- `AI service unreachable — …` — the backend isn't running, or CORS is blocking it

Then: upload or drag an image → **Analyze Waste** → the scan animation runs while the
request is in flight → the real result renders.

> Open `index.html` by double-clicking (a `file://` URL) and browsers block the API call.
> Always serve it over http, as above.

## 8. Set `API_BASE_URL`

One file, one line: **`frontend/assets/config.js`**

```js
API_BASE_URL: fromEnv || "http://localhost:8000",     // local  (current default)
API_BASE_URL: fromEnv || "https://your-api.onrender.com",  // production — no trailing slash
```

Nothing else in the frontend hard-codes a URL; `api.js` builds `${API_BASE_URL}/predict`
from it. Two extras are already wired in:

- **Bundled builds** — `config.js` automatically picks up `VITE_API_URL` or
  `NEXT_PUBLIC_API_URL` if either is defined, so `.env` works without editing code.
- **Quick testing** — append `?api=https://my-tunnel.example.com` to the site URL to
  override for one visit.

## 9. Deploy the backend

Pick one. All the config files are included.

| Platform | How |
|---|---|
| **Render** | New Web Service from your repo, root `backend/`. `render.yaml` is included. Use a **paid instance** — TensorFlow exceeds free-tier RAM. Health check path `/health`. |
| **Railway / Fly.io / Cloud Run** | Use the included `Dockerfile`. Keep it at **one worker** — each worker loads its own copy of the model. |
| **Hugging Face Spaces** | Free and well suited to this. Create a Docker Space, push `backend/`, set `PORT=7860`. |
| **Colab + tunnel** | For a quick demo: run `uvicorn` in a cell behind an ngrok/cloudflared tunnel and paste the https URL into `config.js`. |

Two things to set after deploying:

1. `ALLOWED_ORIGINS` → your published frontend origin, comma separated:
   `ALLOWED_ORIGINS=https://ecosort-ai.moda.page,http://localhost:5500`
2. Confirm `https://your-api.../health` returns `"model": "loaded"`.

If the model file is over ~100 MB, use Git LFS or upload it to the host directly rather
than committing it.

## 10. Deploy the frontend

It is static, so anything works: Moda (press **Publish** on the EcoSort AI website),
Netlify, Vercel, GitHub Pages, Cloudflare Pages, or the same server as the backend.

Before deploying, set the production URL in `config.js` (step 8). A `https://` page cannot
call a `http://` backend — both must be HTTPS in production.

## 11. Test the final live website

1. `https://your-api.../health` → `{"status":"ok","model":"loaded"}`
2. Open the published site, go to **AI Detector**, confirm the status line reads
   *AI service online*.
3. Upload a clear photo of a plastic bottle → **Analyze Waste**.
4. Check the result card: category, confidence percentage, recommended bin, and five
   probability bars — all from your model.
5. Repeat with cardboard, glass and a food scrap.
6. Error paths worth confirming once: upload a `.gif` (rejected as an unsupported type),
   and stop the backend then analyze (a clear connection error, never a fake result).
7. Open it on a phone — the **Use Camera** button captures and goes through the same
   `/predict` flow.

---

## Preprocessing (read once)

Your Colab model graph already contains its own `Rescaling` / `mobilenet_v2.preprocess_input`
layer, so the backend feeds the **raw 0–255 float32 RGB tensor** and applies **no second
normalisation**.

If your exported graph does *not* include that layer, set `APPLY_PREPROCESS_INPUT=true`
and the backend applies `preprocess_input` itself. Getting this backwards produces
plausible-looking but badly degraded accuracy — which is why step 6 asks you to verify
against images whose class you know.

## Model reference

| | |
|---|---|
| Architecture | MobileNetV2 (transfer learning) |
| Dataset | RealWaste — 4,752 images, 9 categories |
| Input | 224 × 224 RGB |
| Test accuracy | **79.79%** |
| Baseline CNN | 36.25% |
| Improvement | **+43.54 percentage points** |

## Disposal mapping

| Category | Recommended bin |
|---|---|
| Cardboard | ♻️ Recyclable |
| Food Organics | 🌱 Compost |
| Glass | ♻️ Recyclable |
| Metal | ♻️ Recyclable |
| Miscellaneous Trash | 🗑️ Landfill |
| Paper | ♻️ Recyclable |
| Plastic | ♻️ Recyclable |
| Textile Trash | 🗑️ Landfill / textile drop-off |
| Vegetation | 🌱 Compost |

*Disposal recommendations may vary according to local recycling guidelines.*

## Notes on quality and security

- Model files stay server-side; nothing runs in browser JavaScript.
- The model loads once at startup (FastAPI `lifespan`) and is warmed with a dummy batch,
  so the first real request isn't the slow one.
- Uploads are validated on both sides: type, emptiness and size (10 MB).
- The backend returns real HTTP status codes (400 / 413 / 415 / 500 / 503) and the frontend
  maps each to a specific, polished error state — never a prediction.
- Duplicate submissions are blocked while a request is in flight.

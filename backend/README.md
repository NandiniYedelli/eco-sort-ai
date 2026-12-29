# EcoSort AI — Backend (FastAPI + MobileNetV2)

Serves the RealWaste MobileNetV2 classifier to the EcoSort AI website.

## 1. Add your model file

Copy these two files out of your Colab project into this folder, next to `app.py`:

```
waste_classifier_final.keras   <-- YOUR trained model (not included here; download it from Colab)
class_names.json               <-- already included; REPLACE it if your training order differs
```

`class_names.json` **must** be in the exact order Keras used during training
(`print(train_ds.class_names)` in Colab). If the order differs, every label is wrong
even though the probabilities are right.

## 2. Run locally

```bash
python -m venv .venv && source .venv/bin/activate     # Windows: .venv\Scripts\activate
pip install -r requirements.txt
cp .env.example .env                                   # then edit ALLOWED_ORIGINS
uvicorn app:app --reload --port 8000
```

Check it:

```bash
curl http://localhost:8000/health
# {"status":"ok","model":"loaded","architecture":"MobileNetV2 (transfer learning)", ...}

curl -X POST -F "file=@test.jpg" http://localhost:8000/predict
```

Interactive docs: http://localhost:8000/docs

## 3. Point the website at it

In the website, edit **`assets/config.js`** and set the one URL:

```js
API_BASE_URL: "http://localhost:8000"        // local
API_BASE_URL: "https://your-api.onrender.com" // deployed
```

For a bundled build, set `VITE_API_URL` instead — `config.js` reads it automatically.
While testing you can also append `?api=http://localhost:8000` to the site URL.

## 4. CORS

Set `ALLOWED_ORIGINS` to your published frontend origin(s), comma separated:

```
ALLOWED_ORIGINS=https://ecosort-ai.moda.page,http://localhost:5173
```

Default is `*`, which is fine for local development only.

## 5. Deploy

| Platform | How |
|---|---|
| **Render** | `render.yaml` is included. Use a paid instance — TensorFlow exceeds free-tier RAM. Set `ALLOWED_ORIGINS`. Health check: `/health`. |
| **Railway / Fly.io / Cloud Run** | Use the included `Dockerfile`. One worker only. |
| **Hugging Face Spaces (free, good option)** | Create a Docker Space, push these files, expose port 7860 (`PORT=7860`). |
| **Colab + tunnel (quick demo)** | Run `uvicorn` in a Colab cell behind an ngrok/cloudflared tunnel and paste the https URL into `config.js`. |

Git LFS is recommended if you commit the `.keras` file (models are usually >10 MB).

## API contract

`GET /health` → `{"status":"ok","model":"loaded"}`

`POST /predict` — `multipart/form-data`, field name **`file`** (JPG/JPEG/PNG, ≤10 MB)

```json
{
  "category": "Plastic",
  "confidence": 0.87,
  "recommended_bin": "Recyclable",
  "predictions": [
    { "category": "Plastic", "confidence": 0.87 },
    { "category": "Glass",   "confidence": 0.06 }
  ]
}
```

Errors return FastAPI's `{"detail": "..."}` with a real status code:
`400` unreadable image · `413` too large · `415` wrong type · `500` inference failure · `503` model not loaded.
The frontend maps each to its polished error state and never shows a prediction.

## Preprocessing (important)

The Colab model graph already contains its own `Rescaling` /
`mobilenet_v2.preprocess_input` layer, so this service feeds the **raw 0-255
float RGB tensor** and applies no second normalisation.

If your exported graph does **not** include that layer, set
`APPLY_PREPROCESS_INPUT=true` and the backend applies `preprocess_input` itself.
Wrong choice here = valid-looking but badly degraded accuracy, so verify against a
few images whose class you know.

## Notes

- The model is loaded **once** at startup (FastAPI lifespan) and warmed with a dummy
  batch, so the first real request isn't the slow one.
- Model files stay server-side. Nothing is ever run in browser JavaScript.
- Output is softmaxed only if it isn't already a probability distribution.
- Model metrics for reference: test accuracy **79.79%**, baseline CNN **36.25%**,
  improvement **+43.54 percentage points**.

"""
EcoSort AI — waste classification API
=====================================
FastAPI service that serves the MobileNetV2 transfer-learning model
trained on the RealWaste dataset (9 classes, 224x224 input).

Endpoints
---------
GET  /health   -> {"status": "ok", "model": "loaded"}
POST /predict  -> multipart/form-data, field name: file
                  {"category", "confidence", "recommended_bin", "predictions": [...]}

Design notes
------------
* The model is loaded ONCE at process start (lifespan), never per request.
* Class names come from class_names.json — the ordering must match the
  order Keras used during training (train_ds.class_names).
* PREPROCESSING: the Colab model graph already contains its own
  Rescaling / mobilenet_v2.preprocess_input layer, so this service feeds
  the raw 0-255 float RGB tensor and applies NO second normalisation.
  If your exported graph does NOT include that layer, set the env var
  APPLY_PREPROCESS_INPUT=true and it will be applied here instead.
* No value in the response is fabricated; every probability comes from
  model.predict().
"""

from __future__ import annotations

import io
import json
import logging
import os
import time
from contextlib import asynccontextmanager
from pathlib import Path
from typing import Any, Dict, List

import numpy as np
from fastapi import FastAPI, File, HTTPException, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from PIL import Image, UnidentifiedImageError

# --------------------------------------------------------------------------
# Configuration (all overridable by environment variables)
# --------------------------------------------------------------------------
BASE_DIR = Path(__file__).resolve().parent

MODEL_PATH = Path(os.getenv("MODEL_PATH", BASE_DIR / "waste_classifier_final.keras"))
CLASS_NAMES_PATH = Path(os.getenv("CLASS_NAMES_PATH", BASE_DIR / "class_names.json"))

IMAGE_SIZE = int(os.getenv("IMAGE_SIZE", "224"))          # model input is 224 x 224
TOP_K = int(os.getenv("TOP_K", "5"))                       # top-5 predictions
MAX_UPLOAD_BYTES = int(os.getenv("MAX_UPLOAD_BYTES", str(10 * 1024 * 1024)))  # 10 MB
APPLY_PREPROCESS_INPUT = os.getenv("APPLY_PREPROCESS_INPUT", "false").lower() in ("1", "true", "yes")

# Comma-separated list of allowed browser origins.
# Add your published frontend, e.g.
#   ALLOWED_ORIGINS=https://ecosort-ai.moda.page,http://localhost:5173
ALLOWED_ORIGINS = [o.strip() for o in os.getenv("ALLOWED_ORIGINS", "*").split(",") if o.strip()]

ALLOWED_CONTENT_TYPES = {"image/jpeg", "image/jpg", "image/png"}
ALLOWED_SUFFIXES = {".jpg", ".jpeg", ".png"}

# Static domain rule — NOT a model output.
DISPOSAL_MAP: Dict[str, str] = {
    "Cardboard": "\u267b\ufe0f Recyclable",
    "Food Organics": "\U0001f331 Compost",
    "Glass": "\u267b\ufe0f Recyclable",
    "Metal": "\u267b\ufe0f Recyclable",
    "Miscellaneous Trash": "\U0001f5d1\ufe0f Landfill",
    "Paper": "\u267b\ufe0f Recyclable",
    "Plastic": "\u267b\ufe0f Recyclable",
    "Textile Trash": "\U0001f5d1\ufe0f Landfill / Textile Drop-off",
    "Vegetation": "\U0001f331 Compost",
}

logging.basicConfig(level=logging.INFO, format="%(asctime)s  %(levelname)-7s %(message)s")
log = logging.getLogger("ecosort")

# Model state, populated once at startup.
STATE: Dict[str, Any] = {"model": None, "class_names": [], "error": None, "loaded_at": None}


# --------------------------------------------------------------------------
# Startup / shutdown — load the model exactly once
# --------------------------------------------------------------------------
def _load_class_names() -> List[str]:
    if not CLASS_NAMES_PATH.exists():
        raise FileNotFoundError(f"class_names.json not found at {CLASS_NAMES_PATH}")
    with CLASS_NAMES_PATH.open("r", encoding="utf-8") as fh:
        data = json.load(fh)
    # Accept ["Cardboard", ...] or {"0": "Cardboard", ...} or {"class_names": [...]}
    if isinstance(data, dict):
        if "class_names" in data and isinstance(data["class_names"], list):
            names = data["class_names"]
        else:
            names = [data[k] for k in sorted(data, key=lambda k: int(k))]
    else:
        names = list(data)
    if not names:
        raise ValueError("class_names.json contained no class names")
    return [str(n) for n in names]


@asynccontextmanager
async def lifespan(app: FastAPI):
    started = time.time()
    try:
        # Imported here so the module is loaded once, in the worker process.
        from tensorflow import keras  # noqa: WPS433

        if not MODEL_PATH.exists():
            raise FileNotFoundError(
                f"Model file not found at {MODEL_PATH}. Copy waste_classifier_final.keras "
                f"from your Colab project next to app.py (or set MODEL_PATH)."
            )

        STATE["class_names"] = _load_class_names()
        log.info("Loaded %d class names: %s", len(STATE["class_names"]), STATE["class_names"])

        log.info("Loading Keras model from %s …", MODEL_PATH)
        model = keras.models.load_model(MODEL_PATH, compile=False)

        # Warm the graph so the first real request is not the slow one.
        dummy = np.zeros((1, IMAGE_SIZE, IMAGE_SIZE, 3), dtype="float32")
        out = model.predict(dummy, verbose=0)
        n_out = int(np.asarray(out).shape[-1])
        if n_out != len(STATE["class_names"]):
            log.warning(
                "Model outputs %d logits but class_names.json has %d entries — "
                "check that class_names.json matches train_ds.class_names.",
                n_out, len(STATE["class_names"]),
            )

        STATE["model"] = model
        STATE["loaded_at"] = time.time()
        log.info("Model ready in %.1fs (output units: %d)", time.time() - started, n_out)
    except Exception as exc:  # noqa: BLE001 — surfaced through /health and /predict
        STATE["error"] = f"{type(exc).__name__}: {exc}"
        log.exception("Model failed to load")

    yield

    STATE["model"] = None
    log.info("Shutdown complete")


app = FastAPI(
    title="EcoSort AI — Waste Classification API",
    description="MobileNetV2 transfer-learning classifier trained on the RealWaste dataset (9 classes).",
    version="1.0.0",
    lifespan=lifespan,
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=ALLOWED_ORIGINS,
    allow_origin_regex=None if ALLOWED_ORIGINS != ["*"] else None,
    allow_credentials=False,
    allow_methods=["GET", "POST", "OPTIONS"],
    allow_headers=["*"],
    max_age=3600,
)


# --------------------------------------------------------------------------
# Preprocessing
# --------------------------------------------------------------------------
def prepare_image(raw: bytes) -> np.ndarray:
    """bytes -> (1, 224, 224, 3) float32 RGB batch."""
    try:
        img = Image.open(io.BytesIO(raw))
        img.load()
    except (UnidentifiedImageError, OSError) as exc:
        raise HTTPException(status_code=400, detail="That file could not be read as an image.") from exc

    img = img.convert("RGB").resize((IMAGE_SIZE, IMAGE_SIZE), Image.BILINEAR)
    arr = np.asarray(img, dtype="float32")           # 0..255, matches Keras image_dataset_from_directory

    if APPLY_PREPROCESS_INPUT:
        # Only for models exported WITHOUT an internal preprocessing layer.
        from tensorflow.keras.applications.mobilenet_v2 import preprocess_input
        arr = preprocess_input(arr)

    return np.expand_dims(arr, axis=0)


def to_probabilities(raw_output: Any) -> np.ndarray:
    """Softmax the model output only if it is not already a distribution."""
    probs = np.asarray(raw_output, dtype="float64").reshape(-1)
    total = float(probs.sum())
    if probs.min() < 0.0 or not (0.98 <= total <= 1.02):
        shifted = probs - probs.max()
        exp = np.exp(shifted)
        probs = exp / exp.sum()
    return probs


# --------------------------------------------------------------------------
# Routes
# --------------------------------------------------------------------------
@app.get("/health")
def health() -> Dict[str, Any]:
    loaded = STATE["model"] is not None
    body: Dict[str, Any] = {
        "status": "ok" if loaded else "error",
        "model": "loaded" if loaded else "not_loaded",
    }
    if loaded:
        body.update({
            "architecture": "MobileNetV2 (transfer learning)",
            "dataset": "RealWaste",
            "classes": len(STATE["class_names"]),
            "input_size": [IMAGE_SIZE, IMAGE_SIZE],
        })
    else:
        body["detail"] = STATE["error"] or "Model is still loading."
    return body


@app.get("/")
def root() -> Dict[str, str]:
    return {"service": "EcoSort AI", "docs": "/docs", "health": "/health", "predict": "POST /predict"}


@app.post("/predict")
async def predict(file: UploadFile = File(...)) -> Dict[str, Any]:
    model = STATE["model"]
    if model is None:
        raise HTTPException(status_code=503, detail=STATE["error"] or "Model is not loaded yet.")

    suffix = Path(file.filename or "").suffix.lower()
    ctype = (file.content_type or "").lower()
    if ctype not in ALLOWED_CONTENT_TYPES and suffix not in ALLOWED_SUFFIXES:
        raise HTTPException(status_code=415, detail="Unsupported file type. Please upload a JPG, JPEG or PNG image.")

    raw = await file.read()
    await file.close()
    if not raw:
        raise HTTPException(status_code=400, detail="The uploaded file was empty.")
    if len(raw) > MAX_UPLOAD_BYTES:
        raise HTTPException(
            status_code=413,
            detail=f"Image is larger than the {MAX_UPLOAD_BYTES // (1024 * 1024)} MB limit.",
        )

    batch = prepare_image(raw)

    try:
        output = model.predict(batch, verbose=0)
    except Exception as exc:  # noqa: BLE001
        log.exception("Inference failed")
        raise HTTPException(status_code=500, detail="Prediction failed while running the model.") from exc

    probs = to_probabilities(output)
    class_names = STATE["class_names"]
    if probs.size != len(class_names):
        log.error("Output size %d != %d class names", probs.size, len(class_names))
        raise HTTPException(status_code=500, detail="Model output does not match the configured class names.")

    order = np.argsort(probs)[::-1]
    top = [
        {"category": class_names[int(i)], "confidence": round(float(probs[int(i)]), 4)}
        for i in order[: max(1, TOP_K)]
    ]
    best = class_names[int(order[0])]

    return {
        "category": best,
        "confidence": round(float(probs[int(order[0])]), 4),
        "recommended_bin": DISPOSAL_MAP.get(best, "Check local guidelines"),
        "predictions": top,
    }


if __name__ == "__main__":
    import uvicorn

    uvicorn.run("app:app", host="0.0.0.0", port=int(os.getenv("PORT", "8000")), reload=False)

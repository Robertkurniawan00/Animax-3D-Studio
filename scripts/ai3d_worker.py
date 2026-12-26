"""
Optional remote GPU worker for Animax 3D Studio.
Deploy on a machine with CUDA GPU + Python 3.10+:
  pip install fastapi uvicorn pillow pydantic torch diffusers hy3dgen
  set ANIMAX_WORKER_TOKEN=<optional-secret>
  python scripts/ai3d_worker.py

Then point Animax UI -> Create -> AI 3D -> Worker URL to http://<gpu-host>:7860
"""

import base64
import io
import os
import tempfile
import threading
from fastapi import FastAPI, Header, HTTPException
from fastapi.responses import JSONResponse
from pydantic import BaseModel
from PIL import Image
import uvicorn

MAX_IMAGE_BYTES = 12 * 1024 * 1024
MAX_IMAGE_DIM = 4096

app = FastAPI(title="Animax 3D GPU Worker")
_PIPELINE = None
_PIPELINE_LOCK = threading.Lock()
_INFER_LOCK = threading.Lock()


class GenerateRequest(BaseModel):
    mode: str = "image"
    prompt: str = ""
    imageDataUrl: str = ""


def _check_auth(authorization: str | None) -> None:
    expected = os.environ.get("ANIMAX_WORKER_TOKEN", "").strip()
    if not expected:
        return
    if not authorization or authorization.strip() != f"Bearer {expected}":
        raise HTTPException(status_code=401, detail="Unauthorized worker request")


def _decode_data_url(data_url: str) -> bytes:
    if "," not in data_url:
        raise HTTPException(status_code=400, detail="Invalid imageDataUrl")
    header, b64 = data_url.split(",", 1)
    header_l = header.lower()
    if not (header_l.startswith("data:image/png") or header_l.startswith("data:image/jpeg") or header_l.startswith("data:image/webp")):
        raise HTTPException(status_code=400, detail="Unsupported image MIME type (PNG/JPEG/WebP only)")
    if len(b64) > (MAX_IMAGE_BYTES * 4) // 3 + 16:
        raise HTTPException(status_code=413, detail="Image payload too large")
    raw = base64.b64decode(b64, validate=True)
    if len(raw) > MAX_IMAGE_BYTES:
        raise HTTPException(status_code=413, detail="Decoded image exceeds limit")
    return raw


def _load_pipeline():
    global _PIPELINE
    if _PIPELINE is not None:
        return _PIPELINE
    with _PIPELINE_LOCK:
        if _PIPELINE is not None:
            return _PIPELINE
        try:
            from hy3dgen.shapegen import Hunyuan3DDiTFlowMatchingPipeline
            model_id = os.environ.get("ANIMAX_3D_MODEL", "tencent/Hunyuan3D-2")
            _PIPELINE = Hunyuan3DDiTFlowMatchingPipeline.from_pretrained(model_id)
            return _PIPELINE
        except Exception as exc:
            raise HTTPException(status_code=503, detail="Hunyuan3D-2 pipeline failed to load") from exc


@app.get("/health")
def health():
    return {"status": "ok", "model": os.environ.get("ANIMAX_3D_MODEL", "tencent/Hunyuan3D-2")}


@app.post("/generate")
def generate(req: GenerateRequest, authorization: str | None = Header(default=None)):
    _check_auth(authorization)
    if req.mode != "image":
        raise HTTPException(
            status_code=400,
            detail="GPU worker expects mode='image'. Generate a Concept Sheet first or upload a reference image.",
        )
    if not req.imageDataUrl:
        raise HTTPException(status_code=400, detail="imageDataUrl is required")

    raw_img = _decode_data_url(req.imageDataUrl)
    pipe = _load_pipeline()

    try:
        with Image.open(io.BytesIO(raw_img)) as opened:
            if opened.width > MAX_IMAGE_DIM or opened.height > MAX_IMAGE_DIM:
                raise HTTPException(status_code=400, detail="Image dimensions exceed 4096px limit")
            image = opened.convert("RGBA")
        with _INFER_LOCK:
            mesh = pipe(image=image)[0]
        with tempfile.NamedTemporaryFile(suffix=".glb", delete=True) as tmp:
            mesh.export(tmp.name)
            with open(tmp.name, "rb") as f:
                glb_b64 = base64.b64encode(f.read()).decode("ascii")
        return JSONResponse({"status": "SUCCEEDED", "glbBase64": glb_b64})
    except HTTPException:
        raise
    except Exception:
        raise HTTPException(status_code=500, detail="Inference failed on worker")


if __name__ == "__main__":
    host = os.environ.get("ANIMAX_WORKER_HOST", "127.0.0.1")
    port = int(os.environ.get("ANIMAX_WORKER_PORT", "7860"))
    uvicorn.run(app, host=host, port=port)

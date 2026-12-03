"""
Optional remote GPU worker for Animax 3D Studio.
Run this on a CUDA GPU machine (e.g. Google Colab T4, RunPod, HuggingFace Space)
and set AI_3D_WORKER_URL=http://<host>:7860 in Animax Studio.

Requirements on the GPU host:
  pip install fastapi uvicorn torch transformers pillow trimesh
  pip install git+https://github.com/Tencent/Hunyuan3D-2.git   # or TripoSR
"""

import base64
import io
import os
from typing import Optional

from fastapi import FastAPI, HTTPException, Response
from pydantic import BaseModel

app = FastAPI(title="Animax 3D Remote GPU Worker")

_PIPELINE = None


class GenerateRequest(BaseModel):
    mode: str = "image"
    prompt: str = ""
    imageDataUrl: Optional[str] = None


def _decode_data_url(data_url: str) -> bytes:
    if "," in data_url:
        data_url = data_url.split(",", 1)[1]
    return base64.b64decode(data_url)


def _load_pipeline():
    global _PIPELINE
    if _PIPELINE is not None:
        return _PIPELINE
    try:
        from hy3dgen.shapegen import Hunyuan3DDiTFlowMatchingPipeline

        _PIPELINE = Hunyuan3DDiTFlowMatchingPipeline.from_pretrained("tencent/Hunyuan3D-2")
        return _PIPELINE
    except Exception as exc:
        raise RuntimeError(
            "Install hy3dgen (Hunyuan3D-2) on a CUDA GPU host to serve Image-to-3D GLB generation."
        ) from exc


@app.get("/health")
def health():
    return {"status": "ok", "model": os.environ.get("ANIMAX_3D_MODEL", "Hunyuan3D-2")}


@app.post("/generate")
def generate(req: GenerateRequest):
    if req.mode != "image" or not req.imageDataUrl:
        raise HTTPException(
            status_code=400,
            detail="Hunyuan3D-2 worker expects mode='image' and imageDataUrl (use Gemini Concept step for text prompts).",
        )
    try:
        from PIL import Image

        pipe = _load_pipeline()
        image = Image.open(io.BytesIO(_decode_data_url(req.imageDataUrl))).convert("RGBA")
        mesh = pipe(image=image)[0]
        glb_bytes = mesh.export(file_type="glb")
        return Response(content=glb_bytes, media_type="model/gltf-binary")
    except HTTPException:
        raise
    except Exception as exc:
        raise HTTPException(status_code=500, detail=str(exc)) from exc


if __name__ == "__main__":
    import uvicorn

    uvicorn.run(app, host="0.0.0.0", port=int(os.environ.get("PORT", "7860")))

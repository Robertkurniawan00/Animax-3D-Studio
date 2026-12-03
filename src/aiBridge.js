import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { MeshoptDecoder } from "three/addons/libs/meshopt_decoder.module.js";

const gltfBinaryParser = new GLTFLoader();
gltfBinaryParser.setMeshoptDecoder(MeshoptDecoder);

export async function fetchAiProviderStatus() {
  try {
    const resp = await fetch("./api/ai3d/providers");
    if (!resp.ok) return {};
    return await resp.json();
  } catch {
    return {};
  }
}

export async function requestConceptImage(prompt, apiKey = "") {
  const resp = await fetch("./api/ai3d/concept", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ prompt, apiKey }),
  });
  const data = await resp.json();
  if (!resp.ok) throw new Error(data.error || `HTTP ${resp.status}`);
  return data;
}

export async function requestAi3dModel({ provider, mode, prompt, imageDataUrl, apiKey, workerUrl, onProgress }) {
  const startResp = await fetch("./api/ai3d/generate", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ provider, mode, prompt, imageDataUrl, apiKey, workerUrl }),
  });
  let state = await startResp.json();
  if (!startResp.ok) throw new Error(state.error || `HTTP ${startResp.status}`);

  const startedAt = Date.now();
  while (state.status === "PENDING") {
    if (onProgress) onProgress(state.progress || 10);
    if (Date.now() - startedAt > 5 * 60 * 1000) {
      throw new Error("AI 3D job timed out after 5 minutes");
    }
    await new Promise((r) => setTimeout(r, 3000));
    const pollResp = await fetch("./api/ai3d/poll", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ provider, taskId: state.taskId, kind: state.kind, apiKey }),
    });
    state = await pollResp.json();
    if (!pollResp.ok || state.status === "FAILED") {
      throw new Error(state.error || `AI 3D polling failed`);
    }
  }

  if (!state.glbBase64) throw new Error("Missing .GLB binary payload from AI provider");
  return base64ToGlbGltf(state.glbBase64);
}

function base64ToGlbGltf(base64Str) {
  const binaryStr = atob(base64Str);
  const bytes = new Uint8Array(binaryStr.length);
  for (let i = 0; i < binaryStr.length; i++) {
    bytes[i] = binaryStr.charCodeAt(i);
  }
  return new Promise((resolve, reject) => {
    gltfBinaryParser.parse(bytes.buffer, "", resolve, reject);
  });
}

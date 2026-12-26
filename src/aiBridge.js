const AI_POLL_INTERVAL_MS = 3000;
const AI_POLL_TIMEOUT_MS = 5 * 60 * 1000;
const AI_FETCH_TIMEOUT_MS = 30000;

async function readJsonSafe(resp) {
  const txt = await resp.text();
  if (!txt) return {};
  try {
    return JSON.parse(txt);
  } catch {
    return { error: txt.slice(0, 240) };
  }
}

export async function fetchAiProviderStatus() {
  try {
    const resp = await fetch("./api/ai3d/providers", {
      signal: AbortSignal.timeout(8000),
    });
    if (!resp.ok) return {};
    return await readJsonSafe(resp);
  } catch {
    return {};
  }
}

export async function requestConceptImage(prompt, apiKey = "") {
  const resp = await fetch("./api/ai3d/concept", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ prompt, apiKey }),
    signal: AbortSignal.timeout(AI_FETCH_TIMEOUT_MS),
  });
  const data = await readJsonSafe(resp);
  if (!resp.ok || !data.imageDataUrl) {
    throw new Error(data.error || data.message || `Concept HTTP ${resp.status}`);
  }
  return data.imageDataUrl;
}

export async function requestAi3dModel({ provider, mode, prompt, imageDataUrl, workerUrl, apiKey, onProgress }) {
  const startResp = await fetch("./api/ai3d/generate", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ provider, mode, prompt, imageDataUrl, workerUrl, apiKey }),
    signal: AbortSignal.timeout(AI_FETCH_TIMEOUT_MS),
  });
  let state = await readJsonSafe(startResp);
  if (!startResp.ok) throw new Error(state.error || state.message || `AI 3D HTTP ${startResp.status}`);

  const startedAt = Date.now();
  while (state.status === "PENDING") {
    if (Date.now() - startedAt > AI_POLL_TIMEOUT_MS) {
      throw new Error("AI 3D generation timed out after 5 minutes.");
    }
    onProgress?.(state.progress || 15, `Generating (${provider})... ${state.progress || 15}%`);
    await new Promise((r) => setTimeout(r, AI_POLL_INTERVAL_MS));

    const pollResp = await fetch("./api/ai3d/poll", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        provider,
        taskId: state.taskId,
        kind: state.kind,
        workerUrl: state.workerUrl || workerUrl,
        apiKey,
      }),
      signal: AbortSignal.timeout(AI_FETCH_TIMEOUT_MS),
    });
    state = await readJsonSafe(pollResp);
    if (!pollResp.ok || state.status === "FAILED") {
      throw new Error(state.error || state.message || `AI 3D job failed (HTTP ${pollResp.status})`);
    }
  }

  if (!state.glbBase64) throw new Error("No GLB binary returned by provider.");
  const cleaned = String(state.glbBase64).replace(/\s+/g, "");
  let binaryStr;
  try {
    binaryStr = atob(cleaned);
  } catch {
    throw new Error("Provider returned invalid base64 GLB payload.");
  }
  const bytes = new Uint8Array(binaryStr.length);
  for (let i = 0; i < binaryStr.length; i++) bytes[i] = binaryStr.charCodeAt(i);
  return new File([bytes], `ai_${provider}_${Date.now()}.glb`, { type: "model/gltf-binary" });
}

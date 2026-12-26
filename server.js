const http = require("http");
const fs = require("fs");
const path = require("path");
const zlib = require("zlib");

const ROOT_DIR = path.resolve(__dirname);
const REAL_ROOT_DIR = fs.realpathSync(ROOT_DIR);
loadLocalEnv(path.join(ROOT_DIR, ".env"));

const PORT = Number(process.env.PORT || 4173);
const HOST = process.env.HOST || "127.0.0.1";
const MAX_JSON_BODY_BYTES = 14 * 1024 * 1024;
const MAX_REMOTE_GLB_BYTES = 100 * 1024 * 1024;
const FETCH_TIMEOUT_MS = 30000;

function makeHttpError(statusCode, message) {
  const err = new Error(message);
  err.statusCode = statusCode;
  return err;
}

function loadLocalEnv(envPath) {
  if (!fs.existsSync(envPath)) return;
  const lines = fs.readFileSync(envPath, "utf8").split(/\r?\n/);
  for (const rawLine of lines) {
    let line = rawLine.trim();
    if (!line || line.startsWith("#")) continue;
    if (line.startsWith("export ")) line = line.slice(7).trim();
    const eqIdx = line.indexOf("=");
    if (eqIdx <= 0) continue;
    const key = line.slice(0, eqIdx).trim();
    let val = line.slice(eqIdx + 1).trim();
    if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
      val = val.slice(1, -1);
    } else {
      const hashIdx = val.indexOf(" #");
      if (hashIdx >= 0) val = val.slice(0, hashIdx).trim();
    }
    if (key && !(key in process.env)) {
      process.env[key] = val;
    }
  }
}

const MIME_TYPES = {
  ".html": "text/html; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".mjs": "application/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".glb": "model/gltf-binary",
  ".gltf": "model/gltf+json",
  ".obj": "text/plain; charset=utf-8",
  ".mtl": "text/plain; charset=utf-8",
  ".fbx": "application/octet-stream",
  ".stl": "model/stl",
  ".ply": "application/octet-stream",
  ".dae": "model/vnd.collada+xml",
  ".3mf": "model/3mf",
  ".usdz": "model/vnd.usdz+zip",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
  ".svg": "image/svg+xml",
  ".wasm": "application/wasm",
  ".txt": "text/plain; charset=utf-8",
  ".md": "text/markdown; charset=utf-8",
};

const COMPRESSIBLE_EXTS = new Set([".html", ".js", ".mjs", ".css", ".json", ".svg", ".obj", ".mtl", ".txt", ".md"]);
const BLOCKED_TOP_DIRS = new Set([".git", "scripts", "tests", "AnimaxStudio.Native"]);
const BLOCKED_ROOT_FILES = new Set(["server.js", "package.json", "package-lock.json", ".env", ".env.example", ".gitignore", ".editorconfig"]);

function setSecurityHeaders(res) {
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("X-Frame-Options", "SAMEORIGIN");
  res.setHeader("Referrer-Policy", "same-origin");
}

function sendJson(res, statusCode, payload) {
  const body = Buffer.from(JSON.stringify(payload, null, 2), "utf8");
  setSecurityHeaders(res);
  res.writeHead(statusCode, {
    "Content-Type": "application/json; charset=utf-8",
    "Content-Length": body.length,
    "Cache-Control": "no-store",
  });
  res.end(body);
}

function readJsonBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let total = 0;
    req.on("data", (chunk) => {
      total += chunk.length;
      if (total > MAX_JSON_BODY_BYTES) {
        reject(makeHttpError(413, "Payload exceeds 14 MB limit"));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on("end", () => {
      try {
        const raw = Buffer.concat(chunks).toString("utf8").trim();
        resolve(raw ? JSON.parse(raw) : {});
      } catch {
        reject(makeHttpError(400, "Invalid JSON request body"));
      }
    });
    req.on("error", reject);
  });
}

function resolveSafePath(requestUrl) {
  const cleanUrl = (requestUrl || "/").split("?")[0];
  let decoded;
  try {
    decoded = decodeURIComponent(cleanUrl);
  } catch {
    return null;
  }
  if (decoded.includes("\0")) return null;
  const relativePath = decoded === "/" ? "index.html" : decoded.replace(/^\/+/, "");
  const fullPath = path.resolve(ROOT_DIR, relativePath);
  if (fullPath !== ROOT_DIR && !fullPath.startsWith(ROOT_DIR + path.sep)) {
    return null;
  }
  const relNormalized = path.relative(ROOT_DIR, fullPath).replace(/\\/g, "/");
  const segments = relNormalized.split("/").filter(Boolean);
  if (segments.length === 0) return null;
  if (segments.some((seg) => seg.startsWith("."))) return null;
  if (BLOCKED_TOP_DIRS.has(segments[0])) return null;
  if (segments.length === 1 && BLOCKED_ROOT_FILES.has(segments[0])) return null;
  return fullPath;
}

function validateHttpUrl(rawUrl, allowLocalhost = false) {
  let parsed;
  try {
    parsed = new URL(String(rawUrl || "").trim());
  } catch {
    throw makeHttpError(400, "Invalid URL");
  }
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    throw makeHttpError(400, "Only http and https URLs are allowed");
  }
  const host = parsed.hostname.toLowerCase();
  if (host === "169.254.169.254" || host === "metadata.google.internal") {
    throw makeHttpError(400, "Blocked metadata host");
  }
  if (!allowLocalhost) {
    if (
      host === "localhost" ||
      host === "0.0.0.0" ||
      host === "::1" ||
      host === "[::1]" ||
      /^127\./.test(host) ||
      /^10\./.test(host) ||
      /^192\.168\./.test(host) ||
      /^172\.(1[6-9]|2\d|3[0-1])\./.test(host) ||
      /^169\.254\./.test(host)
    ) {
      throw makeHttpError(400, "Remote asset URL cannot point to a private or loopback host");
    }
  }
  return parsed.toString().replace(/\/+$/, "");
}

async function readJsonSafe(resp) {
  const text = await resp.text();
  if (!text) return {};
  try {
    return JSON.parse(text);
  } catch {
    return { message: text.slice(0, 240) };
  }
}

async function fetchRemoteGlbBase64(url) {
  const safeUrl = validateHttpUrl(url, false);
  const resp = await fetch(safeUrl, { signal: AbortSignal.timeout(FETCH_TIMEOUT_MS) });
  if (!resp.ok) {
    throw makeHttpError(502, `Failed to download GLB (HTTP ${resp.status})`);
  }
  const contentLen = Number(resp.headers.get("content-length") || 0);
  if (contentLen > MAX_REMOTE_GLB_BYTES) {
    throw makeHttpError(502, "Remote GLB exceeds maximum allowed size (100 MB)");
  }
  const buf = Buffer.from(await resp.arrayBuffer());
  if (buf.length > MAX_REMOTE_GLB_BYTES) {
    throw makeHttpError(502, "Remote GLB exceeds maximum allowed size (100 MB)");
  }
  if (buf.length === 0) {
    throw makeHttpError(502, "Remote GLB payload is empty");
  }
  return buf.toString("base64");
}

function collectDiskAssets() {
  const results = [];
  const checkFile = (relPath, kind) => {
    const abs = path.join(ROOT_DIR, relPath);
    if (fs.existsSync(abs)) {
      const st = fs.statSync(abs);
      if (st.isFile()) {
        results.push({ path: relPath.replace(/\\/g, "/"), kind, bytes: st.size, mtime: st.mtime.toISOString() });
      }
    }
  };

  for (const name of fs.readdirSync(ROOT_DIR)) {
    if (/\.(glb|gltf|obj|mtl|stl|ply)$/i.test(name)) checkFile(name, "model");
  }
  const texDir = path.join(ROOT_DIR, "textures");
  if (fs.existsSync(texDir)) {
    for (const name of fs.readdirSync(texDir)) {
      if (/\.(png|jpg|jpeg|webp)$/i.test(name)) checkFile(path.join("textures", name), "texture");
    }
  }
  return results;
}

async function generateConceptSheet(prompt, apiKey) {
  const cleanPrompt = String(prompt || "").trim();
  if (!cleanPrompt) throw makeHttpError(400, "Prompt is required");
  const key = (apiKey || process.env.GEMINI_API_KEY || "").trim();
  if (!key) {
    throw makeHttpError(400, "GEMINI_API_KEY is not configured. Provide key in UI or .env");
  }

  const curated = `Single isolated 3D game asset concept render of ${cleanPrompt}, centered full object view, clean crisp silhouette, neutral solid white studio background, even studio lighting, no text, no watermark`;
  const resp = await fetch("https://generativelanguage.googleapis.com/v1/interactions", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "x-goog-api-key": key,
      "Api-Revision": "2026-05-20",
    },
    body: JSON.stringify({
      model: "gemini-nano-banana-2.1",
      input: curated,
      response_modalities: ["image"],
    }),
    signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
  });
  const data = await readJsonSafe(resp);
  if (!resp.ok) {
    throw makeHttpError(502, data?.error?.message || data?.message || `Gemini API returned HTTP ${resp.status}`);
  }
  const steps = Array.isArray(data?.steps) ? data.steps : [];
  let imgContent = null;
  for (const step of steps) {
    if (step?.type === "model_output" && Array.isArray(step.content)) {
      const found = step.content.find((c) => c?.type === "image" && c.data);
      if (found) imgContent = found;
    }
  }
  if (!imgContent) {
    throw makeHttpError(502, "Gemini did not return an image step");
  }
  const rawMime = String(imgContent.mime_type || "image/png").toLowerCase();
  const mimeType = /^image\/(png|jpeg|webp|gif)$/.test(rawMime) ? rawMime : "image/png";
  return { mimeType, imageDataUrl: `data:${mimeType};base64,${imgContent.data}` };
}

async function startAi3dJob(body) {
  const provider = String(body.provider || "worker").toLowerCase();
  const mode = body.mode === "image" ? "image" : "text";
  const prompt = String(body.prompt || "").trim();
  const imageDataUrl = typeof body.imageDataUrl === "string" ? body.imageDataUrl : "";

  if (mode === "text" && !prompt) throw makeHttpError(400, "Prompt is required for Text-to-3D");
  if (mode === "image" && !imageDataUrl) throw makeHttpError(400, "Reference image is required for Image-to-3D");

  if (provider === "worker") {
    const rawUrl = String(body.workerUrl || process.env.AI_3D_WORKER_URL || "").trim();
    if (!rawUrl) {
      throw makeHttpError(400, "AI_3D_WORKER_URL is not configured. Start scripts/ai3d_worker.py on a GPU host or use offline Prefabs / Lathe.");
    }
    const safeWorkerUrl = validateHttpUrl(rawUrl, true);
    const workerToken = String(body.apiKey || process.env.AI_3D_WORKER_TOKEN || "").trim();
    const headers = { "Content-Type": "application/json" };
    if (workerToken) headers.Authorization = `Bearer ${workerToken}`;
    const resp = await fetch(`${safeWorkerUrl}/generate`, {
      method: "POST",
      headers,
      body: JSON.stringify({ mode, prompt, imageDataUrl }),
      signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
    });
    const contentType = resp.headers.get("content-type") || "";
    if (!resp.ok) {
      const txt = await resp.text();
      throw makeHttpError(502, `Worker HTTP ${resp.status}: ${txt.slice(0, 240)}`);
    }
    if (contentType.includes("application/json")) {
      const j = await readJsonSafe(resp);
      if (j.glbBase64) return { status: "SUCCEEDED", progress: 100, provider, glbBase64: j.glbBase64 };
      if (j.taskId) return { status: "PENDING", provider, workerUrl: safeWorkerUrl, taskId: j.taskId };
      throw makeHttpError(502, j.error || "Invalid JSON response from worker");
    }
    const buf = Buffer.from(await resp.arrayBuffer());
    if (buf.length === 0 || buf.length > MAX_REMOTE_GLB_BYTES) {
      throw makeHttpError(502, "Worker returned invalid GLB payload size");
    }
    return { status: "SUCCEEDED", progress: 100, provider, glbBase64: buf.toString("base64") };
  }

  if (provider === "meshy") {
    const key = String(body.apiKey || process.env.MESHY_API_KEY || "").trim();
    if (!key) {
      throw makeHttpError(400, "MESHY_API_KEY is not configured. Enter your Meshy API key in the UI or .env");
    }
    const endpoint = mode === "image"
      ? "https://api.meshy.ai/openapi/v1/image-to-3d"
      : "https://api.meshy.ai/openapi/v2/text-to-3d";
    const payload = mode === "image"
      ? { image_url: imageDataUrl, enable_pbr: true }
      : { mode: "preview", prompt, ai_model: "meshy-4" };
    const resp = await fetch(endpoint, {
      method: "POST",
      headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
    });
    const data = await readJsonSafe(resp);
    if (!resp.ok || !data.result) {
      throw makeHttpError(502, data.message || `Meshy HTTP ${resp.status}`);
    }
    return { status: "PENDING", provider: "meshy", kind: mode, taskId: data.result };
  }

  if (provider === "tripo") {
    const key = String(body.apiKey || process.env.TRIPO_API_KEY || "").trim();
    if (!key) {
      throw makeHttpError(400, "TRIPO_API_KEY is not configured. Enter your Tripo3D API key in the UI or .env");
    }
    let tripoFileRef = null;
    if (mode === "image") {
      if (imageDataUrl.startsWith("data:")) {
        const match = imageDataUrl.match(/^data:(image\/(?:png|jpeg|webp));base64,(.+)$/i);
        if (!match) throw makeHttpError(400, "Invalid image data URL (PNG/JPEG/WebP only)");
        const mime = match[1].toLowerCase();
        const ext = mime.includes("jpeg") ? "jpg" : (mime.split("/")[1] || "png");
        const imgBuf = Buffer.from(match[2], "base64");
        const form = new FormData();
        form.append("file", new Blob([imgBuf], { type: mime }), `reference.${ext}`);
        const upResp = await fetch("https://api.tripo3d.ai/v2/openapi/upload", {
          method: "POST",
          headers: { Authorization: `Bearer ${key}` },
          body: form,
          signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
        });
        const upData = await readJsonSafe(upResp);
        const token = upData?.data?.image_token;
        if (!upResp.ok || !token) {
          throw makeHttpError(502, upData?.message || `Tripo upload HTTP ${upResp.status}`);
        }
        tripoFileRef = { type: ext, file_token: token };
      } else {
        tripoFileRef = { type: "png", url: validateHttpUrl(imageDataUrl, false) };
      }
    }
    const payload = mode === "text"
      ? { type: "text_to_model", prompt }
      : { type: "image_to_model", file: tripoFileRef };
    const resp = await fetch("https://api.tripo3d.ai/v2/openapi/task", {
      method: "POST",
      headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
    });
    const data = await readJsonSafe(resp);
    const taskId = data?.data?.task_id;
    if (!resp.ok || !taskId) {
      throw makeHttpError(502, data?.message || `Tripo HTTP ${resp.status}`);
    }
    return { status: "PENDING", provider: "tripo", kind: mode, taskId };
  }

  throw makeHttpError(400, `Unsupported AI provider: ${provider}`);
}

async function pollAi3dJob(body) {
  const provider = String(body.provider || "").toLowerCase();
  const taskId = String(body.taskId || "").trim();
  if (!taskId) throw makeHttpError(400, "taskId is required");

  if (provider === "worker") {
    const rawUrl = String(body.workerUrl || process.env.AI_3D_WORKER_URL || "").trim();
    if (!rawUrl) throw makeHttpError(400, "workerUrl is required to poll worker tasks");
    const safeWorkerUrl = validateHttpUrl(rawUrl, true);
    const workerToken = String(body.apiKey || process.env.AI_3D_WORKER_TOKEN || "").trim();
    const headers = workerToken ? { Authorization: `Bearer ${workerToken}` } : {};
    const resp = await fetch(`${safeWorkerUrl}/status/${encodeURIComponent(taskId)}`, {
      headers,
      signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
    });
    const data = await readJsonSafe(resp);
    if (!resp.ok) throw makeHttpError(502, data.error || data.message || `Worker status HTTP ${resp.status}`);
    if (data.glbBase64) return { status: "SUCCEEDED", progress: 100, glbBase64: data.glbBase64 };
    if (data.status === "FAILED") return { status: "FAILED", error: data.error || "Worker task failed" };
    return { status: "PENDING", progress: Number(data.progress || 15) };
  }

  if (provider === "meshy") {
    const key = String(body.apiKey || process.env.MESHY_API_KEY || "").trim();
    if (!key) throw makeHttpError(400, "MESHY_API_KEY is required to poll Meshy tasks");
    const endpoint = body.kind === "image"
      ? `https://api.meshy.ai/openapi/v1/image-to-3d/${encodeURIComponent(taskId)}`
      : `https://api.meshy.ai/openapi/v2/text-to-3d/${encodeURIComponent(taskId)}`;
    const resp = await fetch(endpoint, {
      headers: { Authorization: `Bearer ${key}` },
      signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
    });
    const data = await readJsonSafe(resp);
    if (!resp.ok) throw makeHttpError(502, data.message || `Meshy status HTTP ${resp.status}`);
    if (data.status === "SUCCEEDED" && data.model_urls?.glb) {
      const glbBase64 = await fetchRemoteGlbBase64(data.model_urls.glb);
      return { status: "SUCCEEDED", progress: 100, glbBase64 };
    }
    if (data.status === "FAILED" || data.status === "EXPIRED") {
      return { status: "FAILED", error: data.task_error?.message || data.status };
    }
    return { status: "PENDING", progress: Number(data.progress || 10) };
  }

  if (provider === "tripo") {
    const key = String(body.apiKey || process.env.TRIPO_API_KEY || "").trim();
    if (!key) throw makeHttpError(400, "TRIPO_API_KEY is required to poll Tripo tasks");
    const resp = await fetch(`https://api.tripo3d.ai/v2/openapi/task/${encodeURIComponent(taskId)}`, {
      headers: { Authorization: `Bearer ${key}` },
      signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
    });
    const data = await readJsonSafe(resp);
    if (!resp.ok) throw makeHttpError(502, data.message || `Tripo status HTTP ${resp.status}`);
    const task = data.data || {};
    if (task.status === "success" && (task.output?.model || task.output?.pbr_model)) {
      const modelUrl = task.output.pbr_model || task.output.model;
      const glbBase64 = await fetchRemoteGlbBase64(modelUrl);
      return { status: "SUCCEEDED", progress: 100, glbBase64 };
    }
    if (task.status === "failed" || task.status === "cancelled") {
      return { status: "FAILED", error: task.status };
    }
    return { status: "PENDING", progress: Number(task.progress || 15) };
  }

  throw makeHttpError(400, `Polling not supported for provider: ${provider}`);
}

const server = http.createServer(async (req, res) => {
  const pathname = (req.url || "/").split("?")[0];

  if (req.method === "POST" && pathname.startsWith("/api/ai3d/")) {
    try {
      const body = await readJsonBody(req);
      if (pathname === "/api/ai3d/concept") {
        const result = await generateConceptSheet(body.prompt, body.apiKey);
        return sendJson(res, 200, result);
      }
      if (pathname === "/api/ai3d/generate") {
        const result = await startAi3dJob(body);
        return sendJson(res, 200, result);
      }
      if (pathname === "/api/ai3d/poll") {
        const result = await pollAi3dJob(body);
        return sendJson(res, 200, result);
      }
      return sendJson(res, 404, { error: "Unknown AI 3D endpoint" });
    } catch (err) {
      return sendJson(res, err.statusCode || 500, { error: err?.message || "AI 3D request failed" });
    }
  }

  if (req.method !== "GET" && req.method !== "HEAD") {
    setSecurityHeaders(res);
    res.writeHead(405, { "Content-Type": "text/plain; charset=utf-8" });
    res.end("Method Not Allowed");
    return;
  }

  if (pathname === "/api/health") {
    return sendJson(res, 200, {
      status: "ok",
      app: "Animax 3D Studio",
      node: process.version,
      port: PORT,
      uptimeSec: Math.round(process.uptime()),
      diskModelsCount: collectDiskAssets().filter((a) => a.kind === "model").length,
    });
  }
  if (pathname === "/api/assets") {
    const assets = collectDiskAssets();
    return sendJson(res, 200, { count: assets.length, assets });
  }
  if (pathname === "/api/ai3d/providers") {
    return sendJson(res, 200, {
      geminiConfigured: Boolean(process.env.GEMINI_API_KEY),
      meshyConfigured: Boolean(process.env.MESHY_API_KEY),
      tripoConfigured: Boolean(process.env.TRIPO_API_KEY),
      workerConfigured: Boolean(process.env.AI_3D_WORKER_URL),
    });
  }
  if (pathname === "/api/capabilities") {
    return sendJson(res, 200, {
      app: "Animax 3D Studio",
      importFormats: [".glb", ".gltf", ".obj", ".stl", ".ply", ".dae", ".3mf", ".fbx"],
      exportFormats: [".glb", ".gltf", ".obj", ".stl", ".ply", ".usdz"],
      modelingTools: ["subdivide", "laplacian-smooth", "mirror-x", "flip-normals", "center-pivot", "normalize-scale", "auto-box-uv", "vertex-paint", "join-meshes", "csg-boolean", "soft-edit", "lod-decimate"],
      creators: ["humanoid-rig", "modular-sword", "stylized-tree", "stylized-rock", "lathe-profile", "ai3d-proxy"],
      engineTargets: ["unity", "unreal", "godot", "blender", "webgl", "print3d"],
      nativeCliProcess: "AnimaxStudio.exe --process <input> <output> [--subdivide] [--smooth] [--decimate 0.5] [--normalize 1.7] [--snap-floor]",
    });
  }

  const filePath = resolveSafePath(req.url);
  if (!filePath) {
    setSecurityHeaders(res);
    res.writeHead(403, { "Content-Type": "text/plain; charset=utf-8" });
    res.end("Forbidden");
    return;
  }

  fs.realpath(filePath, (rpErr, realFilePath) => {
    if (rpErr) {
      setSecurityHeaders(res);
      res.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" });
      res.end("Not Found");
      return;
    }
    if (realFilePath !== REAL_ROOT_DIR && !realFilePath.startsWith(REAL_ROOT_DIR + path.sep)) {
      setSecurityHeaders(res);
      res.writeHead(403, { "Content-Type": "text/plain; charset=utf-8" });
      res.end("Forbidden");
      return;
    }

    fs.stat(realFilePath, (err, stats) => {
      if (err || !stats.isFile()) {
        setSecurityHeaders(res);
        res.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" });
        res.end("Not Found");
        return;
      }

      const ext = path.extname(realFilePath).toLowerCase();
      const contentType = MIME_TYPES[ext] || "application/octet-stream";
      const acceptGzip = /\bgzip\b/i.test(req.headers["accept-encoding"] || "");
      const useGzip = acceptGzip && COMPRESSIBLE_EXTS.has(ext) && stats.size > 512 && req.method === "GET" && !req.headers.range;
      const baseEtag = `W/"${stats.size}-${Math.floor(stats.mtimeMs)}"`;
      const etag = useGzip ? `W/"${stats.size}-${Math.floor(stats.mtimeMs)}-gz"` : baseEtag;
      const cacheHeader = ext === ".glb" || ext === ".png" ? "public, max-age=3600" : "no-cache";
      setSecurityHeaders(res);

      if (req.headers["if-none-match"] === etag) {
        res.writeHead(304, { ETag: etag, "Cache-Control": cacheHeader, Vary: "Accept-Encoding" });
        res.end();
        return;
      }

      const rangeHeader = req.headers.range;
      if (rangeHeader && /^bytes=\d*-\d*$/.test(rangeHeader) && rangeHeader !== "bytes=-") {
        const [startStr, endStr] = rangeHeader.replace("bytes=", "").split("-");
        let start;
        let end;
        if (!startStr && endStr) {
          const suffix = Number(endStr);
          if (Number.isNaN(suffix) || suffix <= 0) {
            res.writeHead(416, { "Content-Range": `bytes */${stats.size}` });
            res.end();
            return;
          }
          start = Math.max(0, stats.size - suffix);
          end = stats.size - 1;
        } else {
          start = startStr ? Number(startStr) : 0;
          end = endStr ? Math.min(Number(endStr), stats.size - 1) : stats.size - 1;
        }
        if (Number.isNaN(start) || Number.isNaN(end) || start > end || start >= stats.size) {
          res.writeHead(416, { "Content-Range": `bytes */${stats.size}` });
          res.end();
          return;
        }
        res.writeHead(206, {
          "Content-Type": contentType,
          "Content-Range": `bytes ${start}-${end}/${stats.size}`,
          "Content-Length": end - start + 1,
          "Accept-Ranges": "bytes",
          ETag: baseEtag,
          "Cache-Control": cacheHeader,
        });
        if (req.method === "HEAD") { res.end(); return; }
        const rStream = fs.createReadStream(realFilePath, { start, end });
        res.on("close", () => { if (!rStream.destroyed) rStream.destroy(); });
        rStream.on("error", () => {
          if (!res.headersSent) {
            res.writeHead(500, { "Content-Type": "text/plain; charset=utf-8" });
            res.end("Internal Server Error");
          } else {
            res.destroy();
          }
        });
        rStream.pipe(res);
        return;
      }

      if (useGzip) {
        res.writeHead(200, {
          "Content-Type": contentType,
          "Content-Encoding": "gzip",
          Vary: "Accept-Encoding",
          ETag: etag,
          "Cache-Control": cacheHeader,
        });
        const src = fs.createReadStream(realFilePath);
        const gz = zlib.createGzip({ level: 6 });
        res.on("close", () => {
          if (!src.destroyed) src.destroy();
          if (!gz.destroyed) gz.destroy();
        });
        const onPipeError = () => {
          if (!src.destroyed) src.destroy();
          if (!gz.destroyed) gz.destroy();
          if (!res.headersSent) {
            res.writeHead(500, { "Content-Type": "text/plain; charset=utf-8" });
            res.end("Internal Server Error");
          } else {
            res.destroy();
          }
        };
        src.on("error", onPipeError);
        gz.on("error", onPipeError);
        src.pipe(gz).pipe(res);
        return;
      }

      res.writeHead(200, {
        "Content-Type": contentType,
        "Content-Length": stats.size,
        "Accept-Ranges": "bytes",
        ETag: baseEtag,
        Vary: "Accept-Encoding",
        "Cache-Control": cacheHeader,
      });

      if (req.method === "HEAD") {
        res.end();
        return;
      }

      const stream = fs.createReadStream(realFilePath);
      res.on("close", () => { if (!stream.destroyed) stream.destroy(); });
      stream.on("error", () => {
        if (!res.headersSent) {
          res.writeHead(500, { "Content-Type": "text/plain; charset=utf-8" });
          res.end("Internal Server Error");
        } else {
          res.destroy();
        }
      });
      stream.pipe(res);
    });
  });
});

function shutdown() {
  server.close(() => process.exit(0));
  setTimeout(() => process.exit(0), 2500).unref();
}
process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);

server.listen(PORT, HOST, () => {
  console.log(`Animax 3D Studio running at http://${HOST}:${PORT}`);
});

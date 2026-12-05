const http = require("http");
const fs = require("fs");
const path = require("path");
const zlib = require("zlib");

const ROOT_DIR = path.resolve(__dirname);
loadLocalEnv(path.join(ROOT_DIR, ".env"));

const PORT = Number(process.env.PORT || 4173);
const HOST = process.env.HOST || "127.0.0.1";
const MAX_JSON_BODY_BYTES = 14 * 1024 * 1024;

function loadLocalEnv(envPath) {
  if (!fs.existsSync(envPath)) return;
  const lines = fs.readFileSync(envPath, "utf8").split(/\r?\n/);
  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line || line.startsWith("#")) continue;
    const eqIdx = line.indexOf("=");
    if (eqIdx <= 0) continue;
    const key = line.slice(0, eqIdx).trim();
    const val = line.slice(eqIdx + 1).trim().replace(/^["']|["']$/g, "");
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
        reject(new Error("Payload exceeds 14 MB limit"));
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
        reject(new Error("Invalid JSON request body"));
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
  return fullPath;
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
  if (!cleanPrompt) throw new Error("Prompt is required");
  const key = (apiKey || process.env.GEMINI_API_KEY || "").trim();
  if (!key) {
    const err = new Error("GEMINI_API_KEY is not configured. Provide key in UI or .env");
    err.statusCode = 400;
    throw err;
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
  });
  const data = await resp.json();
  if (!resp.ok) {
    throw new Error(data?.error?.message || data?.message || `Gemini API returned HTTP ${resp.status}`);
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
    throw new Error("Gemini did not return an image step");
  }
  const mimeType = imgContent.mime_type || "image/png";
  return { mimeType, imageDataUrl: `data:${mimeType};base64,${imgContent.data}` };
}

async function startAi3dJob(body) {
  const provider = String(body.provider || "worker").toLowerCase();
  const mode = body.mode === "image" ? "image" : "text";
  const prompt = String(body.prompt || "").trim();
  const imageDataUrl = typeof body.imageDataUrl === "string" ? body.imageDataUrl : "";

  if (mode === "text" && !prompt) throw new Error("Prompt is required for Text-to-3D");
  if (mode === "image" && !imageDataUrl) throw new Error("Reference image is required for Image-to-3D");

  if (provider === "worker") {
    const rawUrl = String(body.workerUrl || process.env.AI_3D_WORKER_URL || "").trim().replace(/\/+$/, "");
    if (!rawUrl) {
      const err = new Error("AI_3D_WORKER_URL is not configured. Start scripts/ai3d_worker.py on a GPU host or pick offline 2D-to-3D / Prefab.");
      err.statusCode = 400;
      throw err;
    }
    const resp = await fetch(`${rawUrl}/generate`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ mode, prompt, imageDataUrl }),
    });
    const contentType = resp.headers.get("content-type") || "";
    if (!resp.ok) {
      const txt = await resp.text();
      throw new Error(`Worker HTTP ${resp.status}: ${txt.slice(0, 240)}`);
    }
    if (contentType.includes("application/json")) {
      const j = await resp.json();
      if (j.glbBase64) return { status: "SUCCEEDED", progress: 100, provider, glbBase64: j.glbBase64 };
      if (j.taskId) return { status: "PENDING", provider, workerUrl: rawUrl, taskId: j.taskId };
      throw new Error(j.error || "Invalid JSON response from worker");
    }
    const buf = Buffer.from(await resp.arrayBuffer());
    return { status: "SUCCEEDED", progress: 100, provider, glbBase64: buf.toString("base64") };
  }

  if (provider === "meshy") {
    const key = String(body.apiKey || process.env.MESHY_API_KEY || "").trim();
    if (!key) {
      const err = new Error("MESHY_API_KEY is not configured. Enter your Meshy API key in the UI or .env");
      err.statusCode = 400;
      throw err;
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
    });
    const data = await resp.json();
    if (!resp.ok || !data.result) {
      throw new Error(data.message || `Meshy HTTP ${resp.status}`);
    }
    return { status: "PENDING", provider: "meshy", kind: mode, taskId: data.result };
  }

  if (provider === "tripo") {
    const key = String(body.apiKey || process.env.TRIPO_API_KEY || "").trim();
    if (!key) {
      const err = new Error("TRIPO_API_KEY is not configured. Enter your Tripo3D API key in the UI or .env");
      err.statusCode = 400;
      throw err;
    }
    let tripoFileRef = null;
    if (mode === "image") {
      if (imageDataUrl.startsWith("data:")) {
        const match = imageDataUrl.match(/^data:(image\/[a-zA-Z0-9.+-]+);base64,(.+)$/);
        if (!match) throw new Error("Invalid image data URL");
        const mime = match[1];
        const ext = mime.includes("jpeg") ? "jpg" : (mime.split("/")[1] || "png");
        const imgBuf = Buffer.from(match[2], "base64");
        const form = new FormData();
        form.append("file", new Blob([imgBuf], { type: mime }), `reference.${ext}`);
        const upResp = await fetch("https://api.tripo3d.ai/v2/openapi/upload", {
          method: "POST",
          headers: { Authorization: `Bearer ${key}` },
          body: form,
        });
        const upData = await upResp.json();
        const token = upData?.data?.image_token;
        if (!upResp.ok || !token) {
          throw new Error(upData?.message || `Tripo upload HTTP ${upResp.status}`);
        }
        tripoFileRef = { type: ext, file_token: token };
      } else {
        tripoFileRef = { type: "png", url: imageDataUrl };
      }
    }
    const payload = mode === "text"
      ? { type: "text_to_model", prompt }
      : { type: "image_to_model", file: tripoFileRef };
    const resp = await fetch("https://api.tripo3d.ai/v2/openapi/task", {
      method: "POST",
      headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
    const data = await resp.json();
    const taskId = data?.data?.task_id;
    if (!resp.ok || !taskId) {
      throw new Error(data?.message || `Tripo HTTP ${resp.status}`);
    }
    return { status: "PENDING", provider: "tripo", kind: mode, taskId };
  }

  throw new Error(`Unsupported AI provider: ${provider}`);
}

async function pollAi3dJob(body) {
  const provider = String(body.provider || "").toLowerCase();
  const taskId = String(body.taskId || "").trim();
  if (!taskId) throw new Error("taskId is required");

  if (provider === "meshy") {
    const key = String(body.apiKey || process.env.MESHY_API_KEY || "").trim();
    const endpoint = body.kind === "image"
      ? `https://api.meshy.ai/openapi/v1/image-to-3d/${encodeURIComponent(taskId)}`
      : `https://api.meshy.ai/openapi/v2/text-to-3d/${encodeURIComponent(taskId)}`;
    const resp = await fetch(endpoint, { headers: { Authorization: `Bearer ${key}` } });
    const data = await resp.json();
    if (!resp.ok) throw new Error(data.message || `Meshy status HTTP ${resp.status}`);
    if (data.status === "SUCCEEDED" && data.model_urls?.glb) {
      const glbResp = await fetch(data.model_urls.glb);
      const glbBuf = Buffer.from(await glbResp.arrayBuffer());
      return { status: "SUCCEEDED", progress: 100, glbBase64: glbBuf.toString("base64") };
    }
    if (data.status === "FAILED" || data.status === "EXPIRED") {
      return { status: "FAILED", error: data.task_error?.message || data.status };
    }
    return { status: "PENDING", progress: Number(data.progress || 10) };
  }

  if (provider === "tripo") {
    const key = String(body.apiKey || process.env.TRIPO_API_KEY || "").trim();
    const resp = await fetch(`https://api.tripo3d.ai/v2/openapi/task/${encodeURIComponent(taskId)}`, {
      headers: { Authorization: `Bearer ${key}` },
    });
    const data = await resp.json();
    if (!resp.ok) throw new Error(data.message || `Tripo status HTTP ${resp.status}`);
    const task = data.data || {};
    if (task.status === "success" && (task.output?.model || task.output?.pbr_model)) {
      const modelUrl = task.output.pbr_model || task.output.model;
      const glbResp = await fetch(modelUrl);
      const glbBuf = Buffer.from(await glbResp.arrayBuffer());
      return { status: "SUCCEEDED", progress: 100, glbBase64: glbBuf.toString("base64") };
    }
    if (task.status === "failed" || task.status === "cancelled") {
      return { status: "FAILED", error: task.status };
    }
    return { status: "PENDING", progress: Number(task.progress || 15) };
  }

  throw new Error(`Polling not supported for provider: ${provider}`);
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

  fs.stat(filePath, (err, stats) => {
    if (err || !stats.isFile()) {
      setSecurityHeaders(res);
      res.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" });
      res.end("Not Found");
      return;
    }

    const ext = path.extname(filePath).toLowerCase();
    const contentType = MIME_TYPES[ext] || "application/octet-stream";
    const etag = `W/"${stats.size}-${Math.floor(stats.mtimeMs)}"`;
    const cacheHeader = ext === ".glb" || ext === ".png" ? "public, max-age=3600" : "no-cache";
    setSecurityHeaders(res);

    if (req.headers["if-none-match"] === etag) {
      res.writeHead(304, { ETag: etag, "Cache-Control": cacheHeader });
      res.end();
      return;
    }

    const rangeHeader = req.headers.range;
    if (rangeHeader && /^bytes=\d*-\d*$/.test(rangeHeader)) {
      const [startStr, endStr] = rangeHeader.replace("bytes=", "").split("-");
      const start = startStr ? Number(startStr) : 0;
      const end = endStr ? Math.min(Number(endStr), stats.size - 1) : stats.size - 1;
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
        ETag: etag,
        "Cache-Control": cacheHeader,
      });
      if (req.method === "HEAD") { res.end(); return; }
      fs.createReadStream(filePath, { start, end }).pipe(res);
      return;
    }

    const acceptGzip = /\bgzip\b/i.test(req.headers["accept-encoding"] || "");
    if (acceptGzip && COMPRESSIBLE_EXTS.has(ext) && stats.size > 512 && req.method === "GET") {
      res.writeHead(200, {
        "Content-Type": contentType,
        "Content-Encoding": "gzip",
        Vary: "Accept-Encoding",
        ETag: etag,
        "Cache-Control": cacheHeader,
      });
      const src = fs.createReadStream(filePath);
      const gz = zlib.createGzip({ level: 6 });
      res.on("close", () => { if (!src.destroyed) src.destroy(); });
      src.pipe(gz).pipe(res);
      return;
    }

    res.writeHead(200, {
      "Content-Type": contentType,
      "Content-Length": stats.size,
      "Accept-Ranges": "bytes",
      ETag: etag,
      "Cache-Control": cacheHeader,
    });

    if (req.method === "HEAD") {
      res.end();
      return;
    }

    const stream = fs.createReadStream(filePath);
    res.on("close", () => { if (!stream.destroyed) stream.destroy(); });
    stream.on("error", () => {
      if (!res.headersSent) res.writeHead(500, { "Content-Type": "text/plain; charset=utf-8" });
      res.end("Internal Server Error");
    });
    stream.pipe(res);
  });
});

function shutdown() {
  server.close(() => process.exit(0));
}
process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);

server.listen(PORT, HOST, () => {
  console.log(`Animax 3D Studio running at http://${HOST}:${PORT}`);
});

const http = require("http");
const fs = require("fs");
const path = require("path");
const zlib = require("zlib");

const ROOT_DIR = path.resolve(__dirname);
const PORT = Number(process.env.PORT || 4173);
const HOST = process.env.HOST || "127.0.0.1";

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

const server = http.createServer((req, res) => {
  if (req.method !== "GET" && req.method !== "HEAD") {
    setSecurityHeaders(res);
    res.writeHead(405, { "Content-Type": "text/plain; charset=utf-8" });
    res.end("Method Not Allowed");
    return;
  }

  const pathname = (req.url || "/").split("?")[0];
  if (pathname === "/api/health") {
    return sendJson(res, 200, {
      status: "ok",
      app: "Animax 3D Studio",
      node: process.version,
      port: PORT,
      uptimeSec: Math.round(process.uptime()),
      heroGlbReady: fs.existsSync(path.join(ROOT_DIR, "adventurer_character_3d.glb")),
    });
  }
  if (pathname === "/api/assets") {
    const assets = collectDiskAssets();
    return sendJson(res, 200, { count: assets.length, assets });
  }
  if (pathname === "/api/capabilities") {
    return sendJson(res, 200, {
      app: "Animax 3D Studio",
      importFormats: [".glb", ".gltf", ".obj", ".stl", ".ply", ".dae", ".3mf", ".fbx"],
      exportFormats: [".glb", ".gltf", ".obj", ".stl", ".ply", ".usdz"],
      modelingTools: ["subdivide", "laplacian-smooth", "mirror-x", "flip-normals", "center-pivot", "normalize-scale", "soft-edit", "lod-decimate"],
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

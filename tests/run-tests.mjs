import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import * as THREE from "three";

import {
  LATHE_PRESETS,
  createHumanoidBlockout,
  applyHumanoidPose,
  createModularSword,
  createStylizedTree,
  createStylizedRock,
  createLatheMeshFromPoints,
} from "../src/creators.js";
import { performCsgBoolean } from "../src/csg.js";
import {
  applyAutoBoxUvProjection,
  paintVertexColorAtPoint,
  fillObjectVertexColor,
  clearObjectVertexColors,
  joinObjectsIntoMesh,
  subdivideMeshGeometry,
  laplacianSmoothMesh,
  computeObjectTopologyMetrics,
} from "../src/meshTools.js";

function assertFiniteGeometry(root, label) {
  let meshCount = 0;
  let totalVerts = 0;
  root.traverse((c) => {
    if (!c.isMesh) return;
    meshCount += 1;
    const pos = c.geometry.getAttribute("position");
    assert.ok(pos && pos.count > 0, `${label}: empty vertex positions`);
    totalVerts += pos.count;
    for (let i = 0; i < pos.array.length; i++) {
      assert.ok(Number.isFinite(pos.array[i]), `${label}: NaN/Inf coordinate at ${i}`);
    }
  });
  assert.ok(meshCount > 0 && totalVerts > 0, `${label}: expected >= 1 mesh`);
}

console.log("[1/4] Testing parametric creators & rigged humanoid poses...");
const humanoid = createHumanoidBlockout({ height: 1.7, bulk: 1.0, pose: "apose" });
assertFiniteGeometry(humanoid, "Humanoid");
let boneCount = 0;
humanoid.traverse((c) => { if (c.isBone) boneCount += 1; });
assert.ok(boneCount >= 10, `Expected articulated bone joints >= 10, got ${boneCount}`);
assert.equal(applyHumanoidPose(humanoid, "tpose"), true);
assert.equal(applyHumanoidPose(humanoid, "walk"), true);

const sword = createModularSword({ bladeLength: 0.9 });
assertFiniteGeometry(sword, "Sword");
const tree = createStylizedTree({ height: 1.9, canopyClusters: 4 });
assertFiniteGeometry(tree, "Tree");
const rock = createStylizedRock({ radius: 0.45, detail: 2 });
assertFiniteGeometry(rock, "Rock");
const rockTopo = computeObjectTopologyMetrics(rock);
assert.equal(rockTopo.isWatertight, true, "Stylized Rock must be watertight");

const overlapGroup = new THREE.Group();
overlapGroup.add(new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshStandardMaterial()));
overlapGroup.add(new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshStandardMaterial()));
const overlapTopo = computeObjectTopologyMetrics(overlapGroup);
assert.equal(overlapTopo.isWatertight, true, "Overlapping separate watertight meshes must not collide edge keys");
assert.equal(overlapTopo.nonManifoldEdges, 0, "Overlapping meshes must report 0 non-manifold edges");

for (const [key, pts] of Object.entries(LATHE_PRESETS)) {
  const lathe = createLatheMeshFromPoints(pts, { name: `Lathe_${key}`, segments: 24 });
  assertFiniteGeometry(lathe, `Lathe_${key}`);
}

console.log("[2/4] Testing Auto Box UV, Vertex Paint, Subdivide, Smooth & Join...");
const cubeA = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshStandardMaterial({ color: 0xff0000 }));
cubeA.geometry.deleteAttribute("uv");
assert.equal(applyAutoBoxUvProjection(cubeA, 1.0), 1);
const uvAttr = cubeA.geometry.getAttribute("uv");
assert.ok(uvAttr && uvAttr.count === 36, "Box non-indexed UV projection should produce 36 UV entries");

const painted = paintVertexColorAtPoint(cubeA, new THREE.Vector3(0.5, 0.5, 0.5), "#00ff00", 1.0, 1.0);
assert.ok(painted > 0, "Expected painted vertices near corner");
assert.ok(cubeA.geometry.getAttribute("color"), "Vertex color attribute missing after brush stroke");
fillObjectVertexColor(cubeA, "#112233");
clearObjectVertexColors(cubeA);
assert.equal(cubeA.geometry.getAttribute("color"), undefined, "Vertex color attribute should clear");

const subRes = subdivideMeshGeometry(cubeA);
assert.equal(subRes.ok, true);
assert.equal(subRes.tris, 48, "12 triangles subdivided 1->4 should equal 48 triangles");
assert.equal(laplacianSmoothMesh(cubeA, 0.3).ok, true);

const cubeB = new THREE.Mesh(new THREE.BoxGeometry(0.6, 0.6, 0.6), new THREE.MeshStandardMaterial({ color: 0x0088ff }));
cubeB.position.set(0.35, 0.2, 0.15);
const joined = joinObjectsIntoMesh([cubeA, cubeB], "JoinedTest");
assertFiniteGeometry(joined, "JoinedTest");
assert.ok(joined.geometry.getAttribute("color"), "Joined mesh should preserve per-part vertex colors");

console.log("[3/4] Testing CSG Boolean (Union, Subtract, Intersect)...");
const box1 = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshStandardMaterial());
const box2 = new THREE.Mesh(new THREE.BoxGeometry(0.6, 0.6, 0.6), new THREE.MeshStandardMaterial());
box2.position.set(0.35, 0.35, 0.35);

const subMesh = performCsgBoolean(box1, box2, "subtract");
const uniMesh = performCsgBoolean(box1, box2, "union");
const intMesh = performCsgBoolean(box1, box2, "intersect");
assertFiniteGeometry(subMesh, "CSG_Subtract");
assertFiniteGeometry(uniMesh, "CSG_Union");
assertFiniteGeometry(intMesh, "CSG_Intersect");

const origVol = computeObjectTopologyMetrics(box1).volumeCm3;
const subVol = computeObjectTopologyMetrics(subMesh).volumeCm3;
const uniVol = computeObjectTopologyMetrics(uniMesh).volumeCm3;
const intVol = computeObjectTopologyMetrics(intMesh).volumeCm3;
assert.ok(subVol < origVol && subVol > 0, `Subtract volume (${subVol}) must be less than original (${origVol})`);
assert.ok(uniVol > origVol, `Union volume (${uniVol}) must exceed box1 (${origVol})`);
assert.ok(intVol > 0 && intVol < subVol, `Intersect volume (${intVol}) must fit overlap`);

console.log("[4/4] Testing HTTP server API & verifying clean project without 2D-to-3D...");
const port = 4187;
const srv = spawn(process.execPath, ["server.js"], {
  env: { ...process.env, PORT: String(port) },
  stdio: ["ignore", "pipe", "pipe"],
});

await new Promise((resolve, reject) => {
  const timer = setTimeout(() => reject(new Error("Server boot timeout")), 6000);
  srv.stdout.on("data", (d) => {
    if (d.toString().includes(String(port))) {
      clearTimeout(timer);
      resolve();
    }
  });
  srv.on("error", reject);
});

try {
  const htmlResp = await fetch(`http://127.0.0.1:${port}/`);
  assert.equal(htmlResp.status, 200);
  const health = await fetch(`http://127.0.0.1:${port}/api/health`).then((r) => r.json());
  assert.equal(health.status, "ok");

  const caps = await fetch(`http://127.0.0.1:${port}/api/capabilities`).then((r) => r.json());
  assert.ok(!caps.creators.includes("image-relief"), "2D-to-3D image-relief must be removed");
  assert.ok(caps.creators.includes("humanoid-rig"), "humanoid-rig creator missing");
  assert.ok(caps.modelingTools.includes("csg-boolean"), "csg-boolean missing from capabilities");

  const providers = await fetch(`http://127.0.0.1:${port}/api/ai3d/providers`).then((r) => r.json());
  assert.equal(typeof providers.geminiConfigured, "boolean");

  const noKeyResp = await fetch(`http://127.0.0.1:${port}/api/ai3d/concept`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ prompt: "iron helmet" }),
  });
  assert.equal(noKeyResp.status, 400);

  // Security & RFC 9110 suffix range checks
  for (const blockedPath of ["/.env", "/server.js", "/scripts/audit.mjs", "/package.json"]) {
    const blocked = await fetch(`http://127.0.0.1:${port}${blockedPath}`);
    assert.equal(blocked.status, 403, `Expected 403 for ${blockedPath}, got ${blocked.status}`);
  }
  const ssrfResp = await fetch(`http://127.0.0.1:${port}/api/ai3d/generate`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ provider: "worker", mode: "text", prompt: "sword", workerUrl: "file:///etc/passwd" }),
  });
  assert.equal(ssrfResp.status, 400, "file:// workerUrl must be rejected with 400");

  const fullHtml = await htmlResp.text();
  const suffixResp = await fetch(`http://127.0.0.1:${port}/`, {
    headers: { Range: "bytes=-20" },
  });
  assert.equal(suffixResp.status, 206, "Suffix Range bytes=-20 must return 206");
  const suffixText = await suffixResp.text();
  assert.equal(suffixText, fullHtml.slice(-20), "Suffix Range must return last 20 bytes");

  const root = path.resolve(import.meta.dirname, "..");
  assert.equal(fs.existsSync(path.join(root, "textures")), false, "Private textures folder must remain deleted");
} finally {
  srv.kill();
}

console.log("ALL FUNCTIONAL TESTS PASSED (4/4 groups).");

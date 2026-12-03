import * as THREE from "three";
import { SimplifyModifier } from "three/addons/modifiers/SimplifyModifier.js";

export const MAX_EDIT_VERTICES = 5000;
export const MAX_MOD_VERTICES = 15000;

const simplifyModifier = new SimplifyModifier();

export function initBaseGeometryData(mesh) {
  const pos = mesh.geometry?.attributes?.position;
  if (!pos || pos.count > MAX_MOD_VERTICES) return;
  mesh.userData.basePositions = new Float32Array(pos.array);
  mesh.userData.modifiers = { twist: 0, taper: 0, noise: 0, spherify: 0 };
}

export function resolveSingleEditableMesh(obj) {
  if (!obj) return null;
  if (obj.isMesh) return obj;
  const meshes = [];
  obj.traverse((c) => {
    if (c.isMesh && !c.userData.isWireOverlay && !c.userData.isLightProxy && !c.userData.isVertexHandle) {
      meshes.push(c);
    }
  });
  return meshes.length === 1 ? meshes[0] : null;
}

export function buildVertexHandleOverlay(mesh) {
  const posAttr = mesh.geometry.attributes.position;
  const clusters = new Map();
  for (let i = 0; i < posAttr.count; i++) {
    const x = posAttr.getX(i);
    const y = posAttr.getY(i);
    const z = posAttr.getZ(i);
    const key = `${x.toFixed(3)}_${y.toFixed(3)}_${z.toFixed(3)}`;
    if (!clusters.has(key)) clusters.set(key, { x, y, z, indices: [] });
    clusters.get(key).indices.push(i);
  }

  const handleGroup = new THREE.Group();
  const handleGeo = new THREE.SphereGeometry(0.032, 8, 8);
  const handleMat = new THREE.MeshBasicMaterial({ color: 0xe87d0d });
  const handles = [];

  for (const c of clusters.values()) {
    const h = new THREE.Mesh(handleGeo, handleMat.clone());
    h.position.set(c.x, c.y, c.z);
    h.userData.isVertexHandle = true;
    h.userData.vertexIndices = c.indices;
    h.userData.prevPosition = h.position.clone();
    handleGroup.add(h);
    handles.push(h);
  }
  handleMat.dispose();
  mesh.add(handleGroup);
  return { handleGroup, handleGeo, handles };
}

export function moveClusteredVertex(mesh, handle, allHandles = null, softRadius = 0) {
  if (!mesh?.geometry) return;
  const posAttr = mesh.geometry.attributes.position;
  const prev = handle.userData.prevPosition || handle.position;
  const dx = handle.position.x - prev.x;
  const dy = handle.position.y - prev.y;
  const dz = handle.position.z - prev.z;

  if (softRadius > 0.005 && Array.isArray(allHandles) && (dx * dx + dy * dy + dz * dz) > 1e-12) {
    for (const h of allHandles) {
      if (h === handle) {
        for (const idx of h.userData.vertexIndices) {
          posAttr.setXYZ(idx, h.position.x, h.position.y, h.position.z);
        }
        h.userData.prevPosition.copy(h.position);
        continue;
      }
      const d = h.position.distanceTo(prev);
      if (d < softRadius) {
        const w = 0.5 * (1 + Math.cos(Math.PI * (d / softRadius)));
        h.position.x += dx * w;
        h.position.y += dy * w;
        h.position.z += dz * w;
        h.userData.prevPosition.copy(h.position);
        for (const idx of h.userData.vertexIndices) {
          posAttr.setXYZ(idx, h.position.x, h.position.y, h.position.z);
        }
      }
    }
  } else {
    for (const idx of handle.userData.vertexIndices) {
      posAttr.setXYZ(idx, handle.position.x, handle.position.y, handle.position.z);
    }
    handle.userData.prevPosition.copy(handle.position);
  }

  posAttr.needsUpdate = true;
  mesh.geometry.computeVertexNormals();
  mesh.geometry.computeBoundingBox();
}

function syncMeshAuxAfterTopologyChange(mesh) {
  mesh.geometry.computeVertexNormals();
  mesh.geometry.computeBoundingBox();
  mesh.geometry.computeBoundingSphere();
  if (mesh.userData.overlayMesh) mesh.userData.overlayMesh.geometry = mesh.geometry;
  mesh.userData.cachedTopo = null;
  initBaseGeometryData(mesh);
}

/**
 * Midpoint 1->4 Triangle Subdivision with shared-edge deduplication & UV interpolation.
 */
export function subdivideMeshGeometry(mesh) {
  if (!mesh?.isMesh || !mesh.geometry) return { ok: false, reason: "Select a single Mesh" };
  const src = mesh.geometry;
  const posAttr = src.getAttribute("position");
  if (!posAttr) return { ok: false, reason: "Missing position buffer" };
  const idxAttr = src.getIndex();
  const triCount = idxAttr ? Math.floor(idxAttr.count / 3) : Math.floor(posAttr.count / 3);
  if (triCount > 25000) return { ok: false, reason: "Subdivide limit ≤ 25,000 triangles" };

  const normAttr = src.getAttribute("normal");
  const uvAttr = src.getAttribute("uv");

  const positions = Array.from(posAttr.array);
  const normals = normAttr ? Array.from(normAttr.array) : new Array(posAttr.count * 3).fill(0);
  const uvs = uvAttr ? Array.from(uvAttr.array) : new Array(posAttr.count * 2).fill(0);
  const edgeMid = new Map();

  const getMid = (a, b) => {
    const key = a < b ? `${a}_${b}` : `${b}_${a}`;
    if (edgeMid.has(key)) return edgeMid.get(key);
    const newIdx = Math.floor(positions.length / 3);
    positions.push(
      0.5 * (positions[a * 3] + positions[b * 3]),
      0.5 * (positions[a * 3 + 1] + positions[b * 3 + 1]),
      0.5 * (positions[a * 3 + 2] + positions[b * 3 + 2])
    );
    const nx = 0.5 * (normals[a * 3] + normals[b * 3]);
    const ny = 0.5 * (normals[a * 3 + 1] + normals[b * 3 + 1]);
    const nz = 0.5 * (normals[a * 3 + 2] + normals[b * 3 + 2]);
    const nLen = Math.hypot(nx, ny, nz) || 1;
    normals.push(nx / nLen, ny / nLen, nz / nLen);
    uvs.push(0.5 * (uvs[a * 2] + uvs[b * 2]), 0.5 * (uvs[a * 2 + 1] + uvs[b * 2 + 1]));
    edgeMid.set(key, newIdx);
    return newIdx;
  };

  const outIndices = [];
  for (let t = 0; t < triCount; t++) {
    const i0 = idxAttr ? idxAttr.getX(t * 3) : t * 3;
    const i1 = idxAttr ? idxAttr.getX(t * 3 + 1) : t * 3 + 1;
    const i2 = idxAttr ? idxAttr.getX(t * 3 + 2) : t * 3 + 2;
    const m01 = getMid(i0, i1);
    const m12 = getMid(i1, i2);
    const m20 = getMid(i2, i0);
    outIndices.push(i0, m01, m20, i1, m12, m01, i2, m20, m12, m01, m12, m20);
  }

  const nextGeom = new THREE.BufferGeometry();
  nextGeom.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  nextGeom.setAttribute("normal", new THREE.Float32BufferAttribute(normals, 3));
  nextGeom.setAttribute("uv", new THREE.Float32BufferAttribute(uvs, 2));
  nextGeom.setIndex(outIndices);
  src.dispose();
  mesh.geometry = nextGeom;
  syncMeshAuxAfterTopologyChange(mesh);
  return { ok: true, tris: Math.floor(outIndices.length / 3) };
}

/**
 * Uniform Laplacian surface smoothing over spatially welded vertex adjacency graph.
 */
export function laplacianSmoothMesh(mesh, lambda = 0.45) {
  if (!mesh?.isMesh || !mesh.geometry) return { ok: false, reason: "Select a single Mesh" };
  const posAttr = mesh.geometry.getAttribute("position");
  if (!posAttr || posAttr.count > 45000) return { ok: false, reason: "Smooth limit ≤ 45,000 vertices" };

  const idxAttr = mesh.geometry.getIndex();
  const triCount = idxAttr ? Math.floor(idxAttr.count / 3) : Math.floor(posAttr.count / 3);
  const weldMap = new Map();
  const vertToWeld = new Int32Array(posAttr.count);
  const sumPos = [];
  const counts = [];

  for (let i = 0; i < posAttr.count; i++) {
    const x = posAttr.getX(i), y = posAttr.getY(i), z = posAttr.getZ(i);
    const key = `${Math.round(x * 2000)}_${Math.round(y * 2000)}_${Math.round(z * 2000)}`;
    let wid = weldMap.get(key);
    if (wid === undefined) {
      wid = sumPos.length;
      weldMap.set(key, wid);
      sumPos.push([x, y, z]);
      counts.push(1);
    } else {
      sumPos[wid][0] += x; sumPos[wid][1] += y; sumPos[wid][2] += z;
      counts[wid] += 1;
    }
    vertToWeld[i] = wid;
  }

  const weldCoords = sumPos.map((s, wi) => [s[0] / counts[wi], s[1] / counts[wi], s[2] / counts[wi]]);
  const adj = Array.from({ length: weldCoords.length }, () => new Set());
  for (let t = 0; t < triCount; t++) {
    const w0 = vertToWeld[idxAttr ? idxAttr.getX(t * 3) : t * 3];
    const w1 = vertToWeld[idxAttr ? idxAttr.getX(t * 3 + 1) : t * 3 + 1];
    const w2 = vertToWeld[idxAttr ? idxAttr.getX(t * 3 + 2) : t * 3 + 2];
    if (w0 !== w1) { adj[w0].add(w1); adj[w1].add(w0); }
    if (w1 !== w2) { adj[w1].add(w2); adj[w2].add(w1); }
    if (w2 !== w0) { adj[w2].add(w0); adj[w0].add(w2); }
  }

  const nextWeld = weldCoords.map((p, wi) => {
    const nSet = adj[wi];
    if (nSet.size === 0) return p;
    let ax = 0, ay = 0, az = 0;
    for (const ni of nSet) {
      ax += weldCoords[ni][0]; ay += weldCoords[ni][1]; az += weldCoords[ni][2];
    }
    ax /= nSet.size; ay /= nSet.size; az /= nSet.size;
    return [p[0] + (ax - p[0]) * lambda, p[1] + (ay - p[1]) * lambda, p[2] + (az - p[2]) * lambda];
  });

  for (let i = 0; i < posAttr.count; i++) {
    const np = nextWeld[vertToWeld[i]];
    posAttr.setXYZ(i, np[0], np[1], np[2]);
  }
  posAttr.needsUpdate = true;
  syncMeshAuxAfterTopologyChange(mesh);
  return { ok: true };
}

export function flipMeshNormals(mesh) {
  if (!mesh?.isMesh || !mesh.geometry) return false;
  const geom = mesh.geometry;
  const posAttr = geom.getAttribute("position");
  const idxAttr = geom.getIndex();
  if (idxAttr) {
    const arr = idxAttr.array;
    for (let i = 0; i + 2 < arr.length; i += 3) {
      const tmp = arr[i + 1]; arr[i + 1] = arr[i + 2]; arr[i + 2] = tmp;
    }
    idxAttr.needsUpdate = true;
  } else if (posAttr) {
    const normAttr = geom.getAttribute("normal");
    const uvAttr = geom.getAttribute("uv");
    for (let i = 0; i + 2 < posAttr.count; i += 3) {
      for (const attr of [posAttr, normAttr, uvAttr]) {
        if (!attr) continue;
        const s = attr.itemSize;
        for (let k = 0; k < s; k++) {
          const idx1 = (i + 1) * s + k, idx2 = (i + 2) * s + k;
          const tmp = attr.array[idx1]; attr.array[idx1] = attr.array[idx2]; attr.array[idx2] = tmp;
        }
        attr.needsUpdate = true;
      }
    }
  }
  syncMeshAuxAfterTopologyChange(mesh);
  return true;
}

export function mirrorMeshX(mesh) {
  if (!mesh?.isMesh || !mesh.geometry) return false;
  const posAttr = mesh.geometry.getAttribute("position");
  if (!posAttr) return false;
  for (let i = 0; i < posAttr.count; i++) posAttr.setX(i, -posAttr.getX(i));
  posAttr.needsUpdate = true;
  flipMeshNormals(mesh);
  return true;
}

export function centerMeshPivot(mesh) {
  if (!mesh?.isMesh || !mesh.geometry) return false;
  mesh.geometry.computeBoundingBox();
  const box = mesh.geometry.boundingBox;
  if (!box || box.isEmpty()) return false;
  const center = box.getCenter(new THREE.Vector3());
  mesh.geometry.translate(-center.x, -center.y, -center.z);
  const worldShift = center.clone().multiply(mesh.scale).applyQuaternion(mesh.quaternion);
  mesh.position.add(worldShift);
  syncMeshAuxAfterTopologyChange(mesh);
  return true;
}

export function normalizeObjectHeight(obj, targetMeters = 1.7) {
  if (!obj || obj.isPointLight) return false;
  obj.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(obj);
  if (box.isEmpty()) return false;
  const size = box.getSize(new THREE.Vector3());
  const h = Math.max(0.001, size.y);
  const factor = targetMeters / h;
  obj.scale.multiplyScalar(factor);
  obj.userData.cachedTopo = null;
  return true;
}

export function applyProceduralModifiers(mesh) {
  if (!mesh?.isMesh || !mesh.userData.basePositions) return;

  const base = mesh.userData.basePositions;
  const posAttr = mesh.geometry.attributes.position;
  const { twist, taper, noise, spherify } = mesh.userData.modifiers;
  const twistRad = THREE.MathUtils.degToRad(twist);

  for (let i = 0; i < posAttr.count; i++) {
    let x = base[i * 3];
    let y = base[i * 3 + 1];
    let z = base[i * 3 + 2];

    if (taper !== 0) {
      const factor = Math.max(0.05, 1 + y * taper * 0.5);
      x *= factor;
      z *= factor;
    }
    if (twistRad !== 0) {
      const a = y * twistRad * 0.6;
      const ca = Math.cos(a);
      const sa = Math.sin(a);
      [x, z] = [x * ca - z * sa, x * sa + z * ca];
    }
    if (noise > 0) {
      const n = Math.sin(x * 4.1 + y * 3.7) * Math.cos(z * 4.3 + y * 2.9);
      x += n * noise * 0.35;
      y += Math.cos(x * 3.3 + z * 3.9) * noise * 0.35;
      z += Math.sin(z * 4.7 + x * 2.1) * noise * 0.35;
    }
    if (spherify > 0) {
      const len = Math.sqrt(x * x + y * y + z * z) || 1;
      const r = 0.45;
      x = THREE.MathUtils.lerp(x, (x / len) * r, spherify);
      y = THREE.MathUtils.lerp(y, (y / len) * r, spherify);
      z = THREE.MathUtils.lerp(z, (z / len) * r, spherify);
    }

    posAttr.setXYZ(i, x, y, z);
  }
  posAttr.needsUpdate = true;
  mesh.geometry.computeVertexNormals();
  mesh.geometry.computeBoundingBox();
}

export async function decimateObjectLod(targetObj, ratio) {
  const meshes = [];
  targetObj.traverse((c) => {
    if (c.isMesh && !c.userData.isWireOverlay && !c.userData.isLightProxy && !c.userData.isVertexHandle) {
      meshes.push(c);
    }
  });
  if (!meshes.length) return 0;

  for (const m of meshes) {
    if (!m.userData.originalGeometry) m.userData.originalGeometry = m.geometry;
    const srcGeom = m.userData.originalGeometry;
    const vertCount = srcGeom.getAttribute("position")?.count || 0;
    if (vertCount < 200) continue;

    const removeCount = Math.max(1, Math.floor(vertCount * (1 - ratio)));
    const simplified = await simplifyModifier.modify(srcGeom, removeCount);
    if (!simplified.getAttribute("normal")) simplified.computeVertexNormals();

    if (m.geometry !== m.userData.originalGeometry) m.geometry.dispose();
    m.geometry = simplified;
    if (m.userData.overlayMesh) m.userData.overlayMesh.geometry = simplified;
  }
  return meshes.length;
}

export function restoreObjectLod(targetObj) {
  let restored = 0;
  targetObj.traverse((c) => {
    if (c.isMesh && c.userData.originalGeometry && c.geometry !== c.userData.originalGeometry) {
      c.geometry.dispose();
      c.geometry = c.userData.originalGeometry;
      if (c.userData.overlayMesh) c.userData.overlayMesh.geometry = c.userData.originalGeometry;
      restored += 1;
    }
  });
  return restored;
}

/**
 * Exact computational geometry metrics:
 * - Surface Area (m^2) via half cross-product sum
 * - Signed Volume (cm^3) via Divergence Theorem: 1/6 * sum(v0 . (v1 x v2))
 * - Manifold topology (open boundary & non-manifold edge counts) via spatial vertex welding
 */
export function computeObjectTopologyMetrics(root) {
  let areaM2 = 0;
  let signedVolM3 = 0;
  let totalTris = 0;
  const edgeCounts = new Map();
  let topologySkipped = false;

  const p0 = new THREE.Vector3();
  const p1 = new THREE.Vector3();
  const p2 = new THREE.Vector3();
  const e1 = new THREE.Vector3();
  const e2 = new THREE.Vector3();
  const cross = new THREE.Vector3();

  root.updateMatrixWorld(true);
  root.traverse((c) => {
    if (!c.isMesh || c.userData.isWireOverlay || c.userData.isLightProxy || c.userData.isVertexHandle) return;
    const pos = c.geometry?.getAttribute("position");
    if (!pos) return;

    const index = c.geometry.getIndex();
    const triCount = index ? Math.floor(index.count / 3) : Math.floor(pos.count / 3);
    totalTris += triCount;

    const checkEdges = totalTris <= 350000;
    if (!checkEdges) topologySkipped = true;

    const vertKey = (idx) => {
      const qx = Math.round(pos.getX(idx) * 2000);
      const qy = Math.round(pos.getY(idx) * 2000);
      const qz = Math.round(pos.getZ(idx) * 2000);
      return `${qx},${qy},${qz}`;
    };

    for (let t = 0; t < triCount; t++) {
      const i0 = index ? index.getX(t * 3) : t * 3;
      const i1 = index ? index.getX(t * 3 + 1) : t * 3 + 1;
      const i2 = index ? index.getX(t * 3 + 2) : t * 3 + 2;

      p0.fromBufferAttribute(pos, i0).applyMatrix4(c.matrixWorld);
      p1.fromBufferAttribute(pos, i1).applyMatrix4(c.matrixWorld);
      p2.fromBufferAttribute(pos, i2).applyMatrix4(c.matrixWorld);

      e1.subVectors(p1, p0);
      e2.subVectors(p2, p0);
      cross.crossVectors(e1, e2);
      areaM2 += 0.5 * cross.length();

      cross.crossVectors(p1, p2);
      signedVolM3 += p0.dot(cross) / 6.0;

      if (checkEdges) {
        const k0 = vertKey(i0);
        const k1 = vertKey(i1);
        const k2 = vertKey(i2);
        const addEdge = (a, b) => {
          const ek = a < b ? `${a}|${b}` : `${b}|${a}`;
          edgeCounts.set(ek, (edgeCounts.get(ek) || 0) + 1);
        };
        if (k0 !== k1) addEdge(k0, k1);
        if (k1 !== k2) addEdge(k1, k2);
        if (k2 !== k0) addEdge(k2, k0);
      }
    }
  });

  let openEdges = 0;
  let nonManifoldEdges = 0;
  if (!topologySkipped) {
    for (const count of edgeCounts.values()) {
      if (count === 1) openEdges += 1;
      else if (count > 2) nonManifoldEdges += 1;
    }
  }

  return {
    areaM2,
    volumeCm3: Math.abs(signedVolM3) * 1_000_000,
    openEdges,
    nonManifoldEdges,
    isWatertight: !topologySkipped && openEdges === 0 && nonManifoldEdges === 0 && totalTris > 0,
    topologySkipped,
  };
}

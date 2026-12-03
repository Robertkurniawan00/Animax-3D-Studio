import * as THREE from "three";
import { SVGLoader } from "three/addons/loaders/SVGLoader.js";

export const LATHE_PRESETS = {
  potion: [
    { x: 0.0, y: 0.0 },
    { x: 0.26, y: 0.0 },
    { x: 0.34, y: 0.14 },
    { x: 0.36, y: 0.32 },
    { x: 0.22, y: 0.52 },
    { x: 0.11, y: 0.64 },
    { x: 0.11, y: 0.84 },
    { x: 0.16, y: 0.9 },
    { x: 0.15, y: 0.96 },
    { x: 0.0, y: 0.96 },
  ],
  vase: [
    { x: 0.0, y: 0.0 },
    { x: 0.2, y: 0.0 },
    { x: 0.24, y: 0.12 },
    { x: 0.35, y: 0.36 },
    { x: 0.3, y: 0.58 },
    { x: 0.16, y: 0.78 },
    { x: 0.22, y: 0.94 },
    { x: 0.19, y: 1.0 },
    { x: 0.0, y: 1.0 },
  ],
  goblet: [
    { x: 0.0, y: 0.0 },
    { x: 0.24, y: 0.0 },
    { x: 0.22, y: 0.06 },
    { x: 0.07, y: 0.12 },
    { x: 0.055, y: 0.42 },
    { x: 0.11, y: 0.48 },
    { x: 0.28, y: 0.65 },
    { x: 0.3, y: 0.96 },
    { x: 0.25, y: 0.96 },
    { x: 0.0, y: 0.54 },
  ],
  pillar: [
    { x: 0.0, y: 0.0 },
    { x: 0.32, y: 0.0 },
    { x: 0.32, y: 0.08 },
    { x: 0.24, y: 0.14 },
    { x: 0.21, y: 0.2 },
    { x: 0.19, y: 0.8 },
    { x: 0.25, y: 0.88 },
    { x: 0.33, y: 0.94 },
    { x: 0.33, y: 1.0 },
    { x: 0.0, y: 1.0 },
  ],
  pawn: [
    { x: 0.0, y: 0.0 },
    { x: 0.3, y: 0.0 },
    { x: 0.3, y: 0.09 },
    { x: 0.22, y: 0.16 },
    { x: 0.14, y: 0.48 },
    { x: 0.19, y: 0.56 },
    { x: 0.09, y: 0.63 },
    { x: 0.17, y: 0.78 },
    { x: 0.15, y: 0.92 },
    { x: 0.0, y: 0.98 },
  ],
};

function makePbrMat(colorHex, roughness = 0.58, metalness = 0.08, extra = {}) {
  return new THREE.MeshStandardMaterial({
    color: colorHex,
    roughness,
    metalness,
    ...extra,
  });
}

function finalizePart(mesh, name) {
  mesh.name = name;
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  mesh.userData.originalMaterial = mesh.material;
  return mesh;
}

function groundGroupToZero(group) {
  group.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(group);
  if (!box.isEmpty()) {
    const center = box.getCenter(new THREE.Vector3());
    group.children.forEach((c) => {
      c.position.x -= center.x;
      c.position.z -= center.z;
      c.position.y -= box.min.y;
    });
  }
}

export function createHumanoidBlockout({ height = 1.7, bulk = 1.0, headRatio = 1.0 } = {}) {
  const group = new THREE.Group();
  group.name = "Humanoid_Blockout";

  const s = height / 1.7;
  const b = bulk;
  const hScale = headRatio;

  const skinMat = makePbrMat(0xe2b49a, 0.62, 0.02);
  const clothMat = makePbrMat(0x3f6ea6, 0.72, 0.05);
  const pantsMat = makePbrMat(0x2c3444, 0.78, 0.04);
  const bootMat = makePbrMat(0x1f232b, 0.52, 0.14);

  const addLimb = (name, geo, mat, x, y, z, rx = 0, rz = 0) => {
    const m = new THREE.Mesh(geo, mat.clone());
    m.position.set(x * s, y * s, z * s);
    m.rotation.set(rx, 0, rz);
    return group.add(finalizePart(m, name));
  };

  // Head & Neck
  addLimb("Head", new THREE.SphereGeometry(0.115 * hScale * s, 20, 16), skinMat, 0, 1.56, 0);
  addLimb("Neck", new THREE.CylinderGeometry(0.048 * b * s, 0.055 * b * s, 0.08 * s, 14), skinMat, 0, 1.41, 0);

  // Torso & Pelvis
  addLimb("Torso", new THREE.CylinderGeometry(0.175 * b * s, 0.135 * b * s, 0.44 * s, 16), clothMat, 0, 1.15, 0);
  addLimb("Pelvis", new THREE.CylinderGeometry(0.135 * b * s, 0.125 * b * s, 0.16 * s, 14), pantsMat, 0, 0.85, 0);

  // Arms (L / R)
  for (const [side, sx] of [["L", 1], ["R", -1]]) {
    const armX = (0.21 * b + 0.035) * sx;
    addLimb(`Shoulder_${side}`, new THREE.SphereGeometry(0.058 * b * s, 12, 10), clothMat, armX, 1.32, 0);
    addLimb(`UpperArm_${side}`, new THREE.CylinderGeometry(0.048 * b * s, 0.042 * b * s, 0.27 * s, 12), clothMat, armX + 0.025 * sx, 1.17, 0, 0, -0.1 * sx);
    addLimb(`Forearm_${side}`, new THREE.CylinderGeometry(0.04 * b * s, 0.032 * b * s, 0.25 * s, 12), skinMat, armX + 0.05 * sx, 0.91, 0.02, -0.08, -0.06 * sx);
    addLimb(`Hand_${side}`, new THREE.BoxGeometry(0.055 * s, 0.09 * s, 0.04 * s), skinMat, armX + 0.06 * sx, 0.75, 0.03);
  }

  // Legs (L / R)
  for (const [side, sx] of [["L", 1], ["R", -1]]) {
    const legX = 0.095 * b * sx;
    addLimb(`Thigh_${side}`, new THREE.CylinderGeometry(0.068 * b * s, 0.054 * b * s, 0.39 * s, 14), pantsMat, legX, 0.59, 0);
    addLimb(`Shin_${side}`, new THREE.CylinderGeometry(0.052 * b * s, 0.038 * b * s, 0.37 * s, 14), pantsMat, legX, 0.23, 0);
    addLimb(`Foot_${side}`, new THREE.BoxGeometry(0.085 * b * s, 0.07 * s, 0.19 * s), bootMat, legX, 0.035, 0.045);
  }

  groundGroupToZero(group);
  return group;
}

export function createModularSword({ bladeLength = 0.9, bladeWidth = 0.085, guardWidth = 0.3 } = {}) {
  const group = new THREE.Group();
  group.name = "Modular_Sword";

  const steelMat = makePbrMat(0xcbd5e1, 0.26, 0.84, { flatShading: true });
  const goldMat = makePbrMat(0xd49b35, 0.32, 0.78);
  const gripMat = makePbrMat(0x4a2e20, 0.78, 0.08);

  const gripLen = 0.24;
  const pommel = finalizePart(new THREE.Mesh(new THREE.OctahedronGeometry(0.042, 1), goldMat), "Pommel");
  pommel.position.y = 0.042;
  group.add(pommel);

  const grip = finalizePart(new THREE.Mesh(new THREE.CylinderGeometry(0.023, 0.02, gripLen, 14), gripMat), "Grip");
  grip.position.y = 0.06 + gripLen * 0.5;
  group.add(grip);

  const guardY = 0.06 + gripLen;
  const guard = finalizePart(new THREE.Mesh(new THREE.BoxGeometry(guardWidth, 0.036, 0.062), goldMat), "Crossguard");
  guard.position.y = guardY;
  group.add(guard);

  // Diamond cross-section blade
  const bw = bladeWidth * 0.5;
  const bd = Math.max(0.014, bladeWidth * 0.22);
  const bodyLen = Math.max(0.3, bladeLength * 0.8);
  const tipLen = Math.max(0.1, bladeLength * 0.2);

  const bladeShape = new THREE.Shape();
  bladeShape.moveTo(0, -bd);
  bladeShape.lineTo(bw, 0);
  bladeShape.lineTo(0, bd);
  bladeShape.lineTo(-bw, 0);
  bladeShape.closePath();

  const bladeBodyGeo = new THREE.ExtrudeGeometry(bladeShape, { depth: bodyLen, bevelEnabled: false });
  bladeBodyGeo.rotateX(-Math.PI / 2);
  bladeBodyGeo.computeVertexNormals();
  const bladeBody = finalizePart(new THREE.Mesh(bladeBodyGeo, steelMat), "Blade_Body");
  bladeBody.position.y = guardY + 0.015;
  group.add(bladeBody);

  const tipGeo = new THREE.ConeGeometry(bw, tipLen, 4);
  tipGeo.rotateY(Math.PI / 4);
  tipGeo.scale(1, 1, bd / bw);
  tipGeo.computeVertexNormals();
  const tipMesh = finalizePart(new THREE.Mesh(tipGeo, steelMat.clone()), "Blade_Tip");
  tipMesh.position.y = guardY + 0.015 + bodyLen + tipLen * 0.5;
  group.add(tipMesh);

  groundGroupToZero(group);
  return group;
}

export function createStylizedTree({ height = 1.9, canopyClusters = 4 } = {}) {
  const group = new THREE.Group();
  group.name = "Stylized_Tree";

  const barkMat = makePbrMat(0x6b472f, 0.88, 0.02, { flatShading: true });
  const leafPalette = [0x3c8d40, 0x4ca64c, 0x2f7536, 0x5ab855];

  const trunkH = height * 0.55;
  const rBottom = height * 0.075;
  const rTop = height * 0.034;

  const trunk = finalizePart(new THREE.Mesh(new THREE.CylinderGeometry(rTop, rBottom, trunkH, 9, 2), barkMat), "Trunk");
  trunk.position.y = trunkH * 0.5;
  group.add(trunk);

  const count = Math.max(2, Math.min(7, Math.round(canopyClusters)));
  for (let i = 0; i < count; i++) {
    const t = count === 1 ? 0.5 : i / (count - 1);
    const angle = i * 2.39996;
    const spread = i === 0 ? 0 : height * (0.14 + 0.05 * Math.sin(i * 1.7));
    const radius = height * (0.28 - t * 0.08);
    const leafGeo = new THREE.IcosahedronGeometry(radius, 1);
    const leafMat = makePbrMat(leafPalette[i % leafPalette.length], 0.82, 0.02, { flatShading: true });
    const leaf = finalizePart(new THREE.Mesh(leafGeo, leafMat), `Canopy_${i + 1}`);
    leaf.position.set(
      Math.cos(angle) * spread,
      trunkH * (0.78 + t * 0.42),
      Math.sin(angle) * spread
    );
    leaf.scale.set(1.08, 0.88, 1.05);
    group.add(leaf);
  }

  groundGroupToZero(group);
  return group;
}

export function createStylizedRock({ radius = 0.45, detail = 2, irregularity = 0.26, seed = 3 } = {}) {
  const geo = new THREE.IcosahedronGeometry(radius, Math.max(1, Math.min(3, Math.round(detail))));
  const pos = geo.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const z = pos.getZ(i);
    const len = Math.hypot(x, y, z) || 1;
    const nx = x / len;
    const ny = y / len;
    const nz = z / len;
    const ridge =
      Math.sin(nx * 3.1 + seed) * Math.cos(ny * 2.7 - seed * 0.5) * 0.55 +
      Math.sin(nz * 4.3 + nx * 2.2) * 0.45;
    const factor = Math.max(0.45, 1 + ridge * irregularity);
    const flattenBottom = ny < -0.25 ? 0.72 : 1.0;
    pos.setXYZ(i, x * factor, y * factor * flattenBottom, z * factor);
  }
  geo.computeVertexNormals();
  const mat = makePbrMat(0x7c8491, 0.88, 0.05, { flatShading: true });
  const mesh = finalizePart(new THREE.Mesh(geo, mat), "Stylized_Rock");
  mesh.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(mesh);
  if (!box.isEmpty()) mesh.position.y -= box.min.y;
  return mesh;
}

export function createLatheMeshFromPoints(points2D, { name = "Lathe_Asset", segments = 32, heightScale = 1.0, colorHex = 0x5aa6ff } = {}) {
  const safePts = (points2D && points2D.length >= 2 ? points2D : LATHE_PRESETS.potion).map(
    (p) => new THREE.Vector2(Math.max(0, Math.min(0.65, p.x)) * heightScale, Math.max(0, Math.min(1.4, p.y)) * heightScale)
  );
  const geo = new THREE.LatheGeometry(safePts, Math.max(12, Math.min(64, Math.round(segments))));
  geo.computeVertexNormals();
  const mat = makePbrMat(colorHex, 0.36, 0.14, { side: THREE.DoubleSide });
  const mesh = finalizePart(new THREE.Mesh(geo, mat), name);
  mesh.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(mesh);
  if (!box.isEmpty()) mesh.position.y -= box.min.y;
  return mesh;
}

export function buildImageReliefMesh(imageEl, { depth = 0.2, resolution = 72, invert = false, solidBase = true, name = "Image_Relief" } = {}) {
  const aspect = imageEl.naturalWidth && imageEl.naturalHeight ? imageEl.naturalWidth / imageEl.naturalHeight : 1;
  const maxGrid = Math.max(20, Math.min(144, Math.round(resolution)));
  const cols = aspect >= 1 ? maxGrid : Math.max(16, Math.round(maxGrid * aspect));
  const rows = aspect >= 1 ? Math.max(16, Math.round(maxGrid / aspect)) : maxGrid;

  const sampleCanvas = document.createElement("canvas");
  sampleCanvas.width = cols;
  sampleCanvas.height = rows;
  const sCtx = sampleCanvas.getContext("2d", { willReadFrequently: true });
  sCtx.drawImage(imageEl, 0, 0, cols, rows);
  const rgba = sCtx.getImageData(0, 0, cols, rows).data;

  // High-resolution display texture
  const texCanvas = document.createElement("canvas");
  const texMax = 1024;
  texCanvas.width = aspect >= 1 ? texMax : Math.round(texMax * aspect);
  texCanvas.height = aspect >= 1 ? Math.round(texMax / aspect) : texMax;
  const tCtx = texCanvas.getContext("2d");
  tCtx.drawImage(imageEl, 0, 0, texCanvas.width, texCanvas.height);
  const mapTex = new THREE.CanvasTexture(texCanvas);
  mapTex.colorSpace = THREE.SRGBColorSpace;
  mapTex.needsUpdate = true;

  const widthM = aspect >= 1 ? 1.1 : 1.1 * aspect;
  const heightM = aspect >= 1 ? 1.1 / aspect : 1.1;
  const baseThick = 0.03;

  const positions = [];
  const uvs = [];
  const indices = [];

  const vxCount = cols;
  const vzCount = rows;
  const heightAt = (ix, iz) => {
    const idx = (iz * cols + ix) * 4;
    const a = rgba[idx + 3] / 255;
    const lum = (0.299 * rgba[idx] + 0.587 * rgba[idx + 1] + 0.114 * rgba[idx + 2]) / 255;
    const hVal = invert ? 1 - lum : lum;
    return baseThick + hVal * a * depth;
  };

  // Top vertices (0 .. N-1)
  for (let iz = 0; iz < vzCount; iz++) {
    const v = 1 - iz / (vzCount - 1);
    const z = (iz / (vzCount - 1) - 0.5) * heightM;
    for (let ix = 0; ix < vxCount; ix++) {
      const u = ix / (vxCount - 1);
      const x = (u - 0.5) * widthM;
      positions.push(x, heightAt(ix, iz), z);
      uvs.push(u, v);
    }
  }

  for (let iz = 0; iz < vzCount - 1; iz++) {
    for (let ix = 0; ix < vxCount - 1; ix++) {
      const a = iz * vxCount + ix;
      const b = a + 1;
      const c = a + vxCount;
      const d = c + 1;
      indices.push(a, c, b, b, c, d);
    }
  }

  if (solidBase) {
    const topN = vxCount * vzCount;
    for (let iz = 0; iz < vzCount; iz++) {
      const v = 1 - iz / (vzCount - 1);
      const z = (iz / (vzCount - 1) - 0.5) * heightM;
      for (let ix = 0; ix < vxCount; ix++) {
        const u = ix / (vxCount - 1);
        const x = (u - 0.5) * widthM;
        positions.push(x, 0, z);
        uvs.push(u, v);
      }
    }
    for (let iz = 0; iz < vzCount - 1; iz++) {
      for (let ix = 0; ix < vxCount - 1; ix++) {
        const a = topN + iz * vxCount + ix;
        const b = a + 1;
        const c = a + vxCount;
        const d = c + 1;
        indices.push(a, b, c, b, d, c);
      }
    }
    // 4 stitched perimeter walls
    for (let ix = 0; ix < vxCount - 1; ix++) {
      const t0 = ix, t1 = ix + 1, b0 = topN + t0, b1 = topN + t1;
      indices.push(t0, t1, b0, t1, b1, b0);
      const tr0 = (vzCount - 1) * vxCount + ix, tr1 = tr0 + 1, br0 = topN + tr0, br1 = topN + tr1;
      indices.push(tr0, br0, tr1, tr1, br0, br1);
    }
    for (let iz = 0; iz < vzCount - 1; iz++) {
      const tl0 = iz * vxCount, tl1 = (iz + 1) * vxCount, bl0 = topN + tl0, bl1 = topN + tl1;
      indices.push(tl0, bl0, tl1, tl1, bl0, bl1);
      const tr0 = iz * vxCount + (vxCount - 1), tr1 = (iz + 1) * vxCount + (vxCount - 1), br0 = topN + tr0, br1 = topN + tr1;
      indices.push(tr0, tr1, br0, tr1, br1, br0);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute("uv", new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();

  const mat = makePbrMat(0xffffff, 0.55, 0.06, {
    map: mapTex,
    side: solidBase ? THREE.FrontSide : THREE.DoubleSide,
  });
  return finalizePart(new THREE.Mesh(geo, mat), name);
}

export function buildSvgExtrudeGroup(svgText, { depth = 0.08, bevel = true, name = "SVG_Extrude" } = {}) {
  const loader = new SVGLoader();
  const parsed = loader.parse(svgText);
  const parts = [];

  for (const path of parsed.paths || []) {
    const fillCol = path.userData?.style?.fill;
    if (fillCol && fillCol !== "none") {
      const mat = makePbrMat(fillCol, 0.45, 0.12, { side: THREE.DoubleSide });
      for (const shape of SVGLoader.createShapes(path)) {
        const geo = new THREE.ExtrudeGeometry(shape, {
          depth: Math.max(0.01, depth * 120),
          bevelEnabled: bevel,
          bevelThickness: bevel ? 2.5 : 0,
          bevelSize: bevel ? 1.8 : 0,
          bevelSegments: 2,
          curveSegments: 10,
        });
        const mesh = new THREE.Mesh(geo, mat);
        parts.push(mesh);
      }
    }
  }

  if (parts.length === 0) {
    throw new Error("No filled SVG paths found to extrude");
  }

  const group = new THREE.Group();
  group.name = name;
  parts.forEach((m, i) => {
    group.add(finalizePart(m, `SVG_Part_${i + 1}`));
  });

  group.updateMatrixWorld(true);
  const rawBox = new THREE.Box3().setFromObject(group);
  const size = rawBox.getSize(new THREE.Vector3());
  const maxDim = Math.max(size.x, size.y, size.z, 1e-4);
  const scaleFactor = 1.0 / maxDim;
  group.children.forEach((m) => {
    // Flip Y and Z together (det > 0) so triangle winding stays outward-facing
    m.geometry.scale(scaleFactor, -scaleFactor, -scaleFactor);
    m.geometry.computeVertexNormals();
  });

  groundGroupToZero(group);
  return group;
}

export function buildRasterCutoutExtrudeMesh(imageEl, { depth = 0.14, grid = 64, bgThreshold = 36, name = "Cutout_3D" } = {}) {
  const aspect = imageEl.naturalWidth && imageEl.naturalHeight ? imageEl.naturalWidth / imageEl.naturalHeight : 1;
  const maxSide = Math.max(24, Math.min(96, Math.round(grid)));
  const cols = aspect >= 1 ? maxSide : Math.max(16, Math.round(maxSide * aspect));
  const rows = aspect >= 1 ? Math.max(16, Math.round(maxSide / aspect)) : maxSide;

  const canvas = document.createElement("canvas");
  canvas.width = cols;
  canvas.height = rows;
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  ctx.drawImage(imageEl, 0, 0, cols, rows);
  const data = ctx.getImageData(0, 0, cols, rows).data;

  // Detect whether image has meaningful alpha channel; otherwise key against corner bg color
  let hasTransparent = false;
  for (let i = 3; i < data.length; i += 4) {
    if (data[i] < 230) { hasTransparent = true; break; }
  }
  const bgR = data[0], bgG = data[1], bgB = data[2];

  const isSolid = new Uint8Array(cols * rows);
  let solidCount = 0;
  for (let y = 0; y < rows; y++) {
    for (let x = 0; x < cols; x++) {
      const i = (y * cols + x) * 4;
      let solid = false;
      if (hasTransparent) {
        solid = data[i + 3] > 60;
      } else {
        const dist = Math.hypot(data[i] - bgR, data[i + 1] - bgG, data[i + 2] - bgB);
        solid = dist > bgThreshold;
      }
      if (solid) {
        isSolid[y * cols + x] = 1;
        solidCount += 1;
      }
    }
  }
  if (solidCount === 0) {
    throw new Error("Could not isolate foreground silhouette (try PNG with transparent or clean background)");
  }

  const texCanvas = document.createElement("canvas");
  texCanvas.width = 512;
  texCanvas.height = Math.max(128, Math.round(512 / aspect));
  const tCtx = texCanvas.getContext("2d");
  tCtx.drawImage(imageEl, 0, 0, texCanvas.width, texCanvas.height);
  const tex = new THREE.CanvasTexture(texCanvas);
  tex.colorSpace = THREE.SRGBColorSpace;

  const widthM = aspect >= 1 ? 1.0 : aspect;
  const heightM = aspect >= 1 ? 1.0 / aspect : 1.0;
  const dx = widthM / cols;
  const dy = heightM / rows;
  const halfZ = depth * 0.5;

  const pos = [];
  const norm = [];
  const uv = [];
  const idx = [];
  let vBase = 0;

  const emitQuad = (p0, p1, p2, p3, n, u0, v0, u1, v1) => {
    pos.push(...p0, ...p1, ...p2, ...p3);
    for (let k = 0; k < 4; k++) norm.push(n[0], n[1], n[2]);
    uv.push(u0, v0, u1, v0, u1, v1, u0, v1);
    idx.push(vBase, vBase + 1, vBase + 2, vBase, vBase + 2, vBase + 3);
    vBase += 4;
  };

  const occupied = (x, y) => x >= 0 && x < cols && y >= 0 && y < rows && isSolid[y * cols + x] === 1;

  for (let y = 0; y < rows; y++) {
    const yTop = heightM - y * dy;
    const yBot = yTop - dy;
    const vTop = 1 - y / rows;
    const vBot = 1 - (y + 1) / rows;
    for (let x = 0; x < cols; x++) {
      if (!occupied(x, y)) continue;
      const x0 = -widthM * 0.5 + x * dx;
      const x1 = x0 + dx;
      const u0 = x / cols;
      const u1 = (x + 1) / cols;

      // Front & Back
      emitQuad([x0, yBot, halfZ], [x1, yBot, halfZ], [x1, yTop, halfZ], [x0, yTop, halfZ], [0, 0, 1], u0, vBot, u1, vTop);
      emitQuad([x1, yBot, -halfZ], [x0, yBot, -halfZ], [x0, yTop, -halfZ], [x1, yTop, -halfZ], [0, 0, -1], u1, vBot, u0, vTop);

      // Perimeter edges only
      const uc = (u0 + u1) * 0.5;
      const vc = (vBot + vTop) * 0.5;
      if (!occupied(x - 1, y)) emitQuad([x0, yBot, -halfZ], [x0, yBot, halfZ], [x0, yTop, halfZ], [x0, yTop, -halfZ], [-1, 0, 0], uc, vc, uc, vc);
      if (!occupied(x + 1, y)) emitQuad([x1, yBot, halfZ], [x1, yBot, -halfZ], [x1, yTop, -halfZ], [x1, yTop, halfZ], [1, 0, 0], uc, vc, uc, vc);
      if (!occupied(x, y - 1)) emitQuad([x0, yTop, halfZ], [x1, yTop, halfZ], [x1, yTop, -halfZ], [x0, yTop, -halfZ], [0, 1, 0], uc, vc, uc, vc);
      if (!occupied(x, y + 1)) emitQuad([x0, yBot, -halfZ], [x1, yBot, -halfZ], [x1, yBot, halfZ], [x0, yBot, halfZ], [0, -1, 0], uc, vc, uc, vc);
    }
  }

  const singleGeo = new THREE.BufferGeometry();
  singleGeo.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  singleGeo.setAttribute("normal", new THREE.Float32BufferAttribute(norm, 3));
  singleGeo.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
  singleGeo.setIndex(idx);

  const mat = makePbrMat(0xffffff, 0.48, 0.08, { map: tex });
  return finalizePart(new THREE.Mesh(singleGeo, mat), name);
}

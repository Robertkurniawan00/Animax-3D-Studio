import * as THREE from "three";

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

const HUMANOID_POSES = {
  apose: {
    Pelvis: [0, 0, 0],
    Spine: [0, 0, 0],
    Head: [0, 0, 0],
    Shoulder_L: [0, 0, -0.35],
    Elbow_L: [0.12, 0, -0.06],
    Shoulder_R: [0, 0, 0.35],
    Elbow_R: [0.12, 0, 0.06],
    Hip_L: [0, 0, 0.04],
    Knee_L: [0, 0, 0],
    Hip_R: [0, 0, -0.04],
    Knee_R: [0, 0, 0],
  },
  tpose: {
    Pelvis: [0, 0, 0],
    Spine: [0, 0, 0],
    Head: [0, 0, 0],
    Shoulder_L: [0, 0, 0],
    Elbow_L: [0, 0, 0],
    Shoulder_R: [0, 0, 0],
    Elbow_R: [0, 0, 0],
    Hip_L: [0, 0, 0],
    Knee_L: [0, 0, 0],
    Hip_R: [0, 0, 0],
    Knee_R: [0, 0, 0],
  },
  idle: {
    Pelvis: [0, 0.08, 0],
    Spine: [0.04, -0.08, 0],
    Head: [-0.04, 0.05, 0],
    Shoulder_L: [0.06, 0, -1.15],
    Elbow_L: [0.28, 0, -0.08],
    Shoulder_R: [-0.04, 0, 1.15],
    Elbow_R: [0.24, 0, 0.08],
    Hip_L: [-0.05, 0.08, 0.06],
    Knee_L: [0.08, 0, 0],
    Hip_R: [0.06, -0.06, -0.05],
    Knee_R: [0.05, 0, 0],
  },
  walk: {
    Pelvis: [0.05, -0.1, 0],
    Spine: [0.08, 0.14, 0],
    Head: [-0.06, -0.06, 0],
    Shoulder_L: [-0.45, 0, -1.2],
    Elbow_L: [0.42, 0, 0],
    Shoulder_R: [0.45, 0, 1.2],
    Elbow_R: [0.55, 0, 0],
    Hip_L: [-0.36, 0, 0.03],
    Knee_L: [0.22, 0, 0],
    Hip_R: [0.34, 0, -0.03],
    Knee_R: [0.42, 0, 0],
  },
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

export function applyHumanoidPose(obj, poseKey = "apose") {
  const safeKey = Object.prototype.hasOwnProperty.call(HUMANOID_POSES, poseKey) ? poseKey : "apose";
  const pose = HUMANOID_POSES[safeKey];
  let updated = 0;
  obj.traverse((child) => {
    if (child.isBone && pose[child.name]) {
      const [rx, ry, rz] = pose[child.name];
      child.rotation.set(rx, ry, rz);
      updated += 1;
    }
  });
  if (updated > 0) {
    obj.userData.activePose = safeKey;
    obj.updateMatrixWorld(true);
  }
  return updated > 0;
}

export function createHumanoidBlockout({ height = 1.7, bulk = 1.0, headRatio = 1.0, pose = "apose" } = {}) {
  const group = new THREE.Group();
  group.name = "Humanoid_Blockout";
  group.userData.isHumanoidRig = true;

  const safeH = Math.max(0.2, Number(height) || 1.7);
  const s = safeH / 1.7;
  const b = Math.max(0.3, Number(bulk) || 1.0);
  const hScale = Math.max(0.5, Number(headRatio) || 1.0);

  const skinMat = makePbrMat(0xe2b49a, 0.62, 0.02);
  const clothMat = makePbrMat(0x3f6ea6, 0.72, 0.05);
  const pantsMat = makePbrMat(0x2c3444, 0.78, 0.04);
  const bootMat = makePbrMat(0x1f232b, 0.52, 0.14);

  const makeBone = (name, x, y, z) => {
    const bone = new THREE.Bone();
    bone.name = name;
    bone.position.set(x * s, y * s, z * s);
    return bone;
  };
  const attachMesh = (parent, name, geo, mat, ox = 0, oy = 0, oz = 0, rz = 0) => {
    const m = finalizePart(new THREE.Mesh(geo, mat.clone()), name);
    m.position.set(ox * s, oy * s, oz * s);
    m.rotation.z = rz;
    parent.add(m);
    return m;
  };

  // Articulated Bone Skeleton Root (Pelvis)
  const pelvis = makeBone("Pelvis", 0, 0.85, 0);
  attachMesh(pelvis, "Pelvis_Mesh", new THREE.CylinderGeometry(0.135 * b * s, 0.125 * b * s, 0.16 * s, 14), pantsMat);

  const spine = makeBone("Spine", 0, 0.08, 0);
  pelvis.add(spine);
  attachMesh(spine, "Torso_Mesh", new THREE.CylinderGeometry(0.175 * b * s, 0.135 * b * s, 0.44 * s, 16), clothMat, 0, 0.22, 0);

  const neck = makeBone("Head", 0, 0.48, 0);
  spine.add(neck);
  attachMesh(neck, "Neck_Mesh", new THREE.CylinderGeometry(0.048 * b * s, 0.055 * b * s, 0.08 * s, 14), skinMat, 0, 0.04, 0);
  attachMesh(neck, "Head_Mesh", new THREE.SphereGeometry(0.115 * hScale * s, 20, 16), skinMat, 0, 0.20, 0);

  // Arms extending horizontally in rest pose so shoulder/elbow rotations behave naturally
  for (const [side, sx] of [["L", 1], ["R", -1]]) {
    const shoulder = makeBone(`Shoulder_${side}`, (0.195 * b) * sx, 0.40, 0);
    spine.add(shoulder);
    attachMesh(shoulder, `ShoulderCap_${side}`, new THREE.SphereGeometry(0.058 * b * s, 12, 10), clothMat);
    attachMesh(shoulder, `UpperArm_${side}`, new THREE.CylinderGeometry(0.046 * b * s, 0.04 * b * s, 0.26 * s, 12), clothMat, 0.14 * sx, 0, 0, Math.PI / 2);

    const elbow = makeBone(`Elbow_${side}`, 0.28 * sx, 0, 0);
    shoulder.add(elbow);
    attachMesh(elbow, `Forearm_${side}`, new THREE.CylinderGeometry(0.039 * b * s, 0.031 * b * s, 0.24 * s, 12), skinMat, 0.12 * sx, 0, 0, Math.PI / 2);
    attachMesh(elbow, `Hand_${side}`, new THREE.BoxGeometry(0.095 * s, 0.045 * s, 0.06 * s), skinMat, 0.27 * sx, 0, 0);
  }

  // Legs extending downward cleanly from Hip & Knee joints
  for (const [side, sx] of [["L", 1], ["R", -1]]) {
    const hip = makeBone(`Hip_${side}`, 0.095 * b * sx, -0.06, 0);
    pelvis.add(hip);
    attachMesh(hip, `Thigh_${side}`, new THREE.CylinderGeometry(0.068 * b * s, 0.054 * b * s, 0.38 * s, 14), pantsMat, 0, -0.19, 0);

    const knee = makeBone(`Knee_${side}`, 0, -0.39, 0);
    hip.add(knee);
    attachMesh(knee, `Shin_${side}`, new THREE.CylinderGeometry(0.052 * b * s, 0.038 * b * s, 0.36 * s, 14), pantsMat, 0, -0.18, 0);
    attachMesh(knee, `Foot_${side}`, new THREE.BoxGeometry(0.085 * b * s, 0.07 * s, 0.19 * s), bootMat, 0, -0.38, 0.045);
  }

  group.add(pelvis);
  applyHumanoidPose(group, pose);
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

  const safeBladeWidth = Math.max(0.02, Number(bladeWidth) || 0.085);
  const safeBladeLen = Math.max(0.3, Number(bladeLength) || 0.9);
  const safeGuardW = Math.max(0.08, Number(guardWidth) || 0.3);
  const guardY = 0.06 + gripLen;
  const guard = finalizePart(new THREE.Mesh(new THREE.BoxGeometry(safeGuardW, 0.036, 0.062), goldMat), "Crossguard");
  guard.position.y = guardY;
  group.add(guard);

  const bw = safeBladeWidth * 0.5;
  const bd = Math.max(0.014, safeBladeWidth * 0.22);
  const bodyLen = Math.max(0.3, safeBladeLen * 0.8);
  const tipLen = Math.max(0.1, safeBladeLen * 0.2);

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

  const safeH = Math.max(0.4, Number(height) || 1.9);
  const trunkH = safeH * 0.55;
  const rBottom = safeH * 0.075;
  const rTop = safeH * 0.034;

  const trunk = finalizePart(new THREE.Mesh(new THREE.CylinderGeometry(rTop, rBottom, trunkH, 9, 2), barkMat), "Trunk");
  trunk.position.y = trunkH * 0.5;
  group.add(trunk);

  const count = Math.max(2, Math.min(7, Math.round(Number(canopyClusters) || 4)));
  for (let i = 0; i < count; i++) {
    const t = i / (count - 1);
    const angle = i * 2.39996;
    const spread = i === 0 ? 0 : safeH * (0.14 + 0.05 * Math.sin(i * 1.7));
    const radius = safeH * (0.28 - t * 0.08);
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

import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { TransformControls } from "three/addons/controls/TransformControls.js";
import { HDRLoader } from "three/addons/loaders/HDRLoader.js";
import { EXRLoader } from "three/addons/loaders/EXRLoader.js";

import { translate, applyDomTranslations } from "./i18n.js";
import { createAxisGizmo } from "./axisGizmo.js";
import { getMatCapMaterial } from "./matcaps.js";
import { ENGINE_META, generateEngineCode } from "./codeBridge.js";
import { loadGlbUrl, import3DFileFromDisk, SUPPORTED_IMPORT_ACCEPT } from "./importers.js";
import { evaluateEngineCompatibility } from "./engineAudit.js";
import { THEME_PRESETS, loadSavedThemeConfig, applyUiTheme } from "./theme.js";
import { renderSceneOutliner } from "./outliner.js";
import {
  LATHE_PRESETS,
  createHumanoidBlockout,
  applyHumanoidPose,
  createModularSword,
  createStylizedTree,
  createStylizedRock,
  createLatheMeshFromPoints,
} from "./creators.js";
import { performCsgBoolean } from "./csg.js";
import { fetchAiProviderStatus, requestConceptImage, requestAi3dModel } from "./aiBridge.js";
import {
  MAX_EDIT_VERTICES,
  initBaseGeometryData,
  resolveSingleEditableMesh,
  buildVertexHandleOverlay,
  moveClusteredVertex,
  applyProceduralModifiers,
  decimateObjectLod,
  restoreObjectLod,
  computeObjectTopologyMetrics,
  subdivideMeshGeometry,
  laplacianSmoothMesh,
  mirrorMeshX,
  flipMeshNormals,
  centerMeshPivot,
  normalizeObjectHeight,
  applyAutoBoxUvProjection,
  paintVertexColorAtPoint,
  fillObjectVertexColor,
  clearObjectVertexColors,
  joinObjectsIntoMesh,
} from "./meshTools.js";
import {
  downloadBlob,
  exportAsGLTF,
  exportAsOBJ,
  exportAsSTL,
  exportAsPLY,
  exportAsUSDZ,
  captureCanvasPng,
  renderFourInOneModelSheet,
} from "./exporters.js";

const canvas = document.getElementById("studioCanvas");
const axisCanvas = document.getElementById("axisGizmoCanvas");
const viewportWrap = document.getElementById("viewportWrap");
const loadingOverlay = document.getElementById("loadingOverlay");
const loadingText = document.getElementById("loadingText");
const hudActiveMode = document.getElementById("hudActiveMode");

const hudFps = document.getElementById("hudFps");
const hudCalls = document.getElementById("hudCalls");
const hudVerts = document.getElementById("hudVerts");
const hudTris = document.getElementById("hudTris");
const hudBounds = document.getElementById("hudBounds");
const hudEcoBadge = document.getElementById("hudEcoBadge");

const statSelectedName = document.getElementById("statSelectedName");
const statTriangles = document.getElementById("statTriangles");
const statVertices = document.getElementById("statVertices");
const statDims = document.getElementById("statDims");
const statAttrs = document.getElementById("statAttrs");
const statGround = document.getElementById("statGround");
const statAreaVol = document.getElementById("statAreaVol");
const statTopology = document.getElementById("statTopology");
const statRig = document.getElementById("statRig");

const outlinerList = document.getElementById("outlinerList");
const outlinerCount = document.getElementById("outlinerCount");
const statusMode = document.getElementById("statusMode");
const statusSelected = document.getElementById("statusSelected");
const refOverlayImg = document.getElementById("refOverlayImg");

const state = {
  lang: "id",
  mode: "object",
  paintMode: false,
  shading: "pbr",
  matcapPreset: "redclay",
  cameraPreset: "hero",
  lighting: "studio",
  ecoMode: false,
  snapEnabled: false,
  wireOverlay: false,
  turntable: false,
  turntableSpeed: 0.6,
  showBounds: false,
  showRuler: false,
  quadView: false,
  selectedObject: null,
  sceneObjects: [],
  objectCounter: 1,
  cachedVertCount: 0,
  cachedTriCount: 0,
  undoStack: [],
  redoStack: [],
  bookmarks: [null, null, null, null],
  vertexHandlesGroup: null,
  vertexHandleGeo: null,
  vertexHandles: [],
  selectedVertexHandle: null,
  editTargetMesh: null,
  softEditRadius: 0,
  activeCharacterFile: "animax_asset.glb",
  refObjectUrl: null,
  customEnvMap: null,
  animMixer: null,
  animClips: [],
  animAction: null,
  animPlaying: false,
  uiTheme: loadSavedThemeConfig(),
};

// ==================== RENDERER & SCENE ====================
const renderer = new THREE.WebGLRenderer({
  canvas,
  antialias: true,
  preserveDrawingBuffer: true,
  powerPreference: "high-performance",
});
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.05;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;

const scene = new THREE.Scene();
scene.background = new THREE.Color(0x141517);

function buildSoftboxStudioEnvironment(pmremGen) {
  const envScene = new THREE.Scene();
  envScene.background = new THREE.Color(0x141517);

  const addPanel = (color, intensity, pos, scale, rot = [0, 0, 0]) => {
    const geo = new THREE.PlaneGeometry(1, 1);
    const mat = new THREE.MeshBasicMaterial({
      color: new THREE.Color(color).multiplyScalar(intensity),
      side: THREE.DoubleSide,
    });
    const m = new THREE.Mesh(geo, mat);
    m.position.set(...pos);
    m.scale.set(...scale);
    m.rotation.set(...rot);
    envScene.add(m);
  };

  // Photographic 5-panel softbox studio rig
  addPanel(0xfff1e2, 4.0, [2.6, 2.0, 3.2], [2.4, 3.6, 1], [0, -0.62, 0]);
  addPanel(0xc8dcf7, 2.0, [-3.0, 1.8, 2.4], [2.8, 3.4, 1], [0, 0.72, 0]);
  addPanel(0xfff5e8, 2.2, [0.0, 4.2, 1.2], [3.6, 2.4, 1], [Math.PI / 2, 0, 0]);
  addPanel(0xffe1c8, 3.2, [0.0, 2.4, -3.6], [4.5, 1.4, 1], [0, 0, 0]);
  addPanel(0x3a3734, 0.85, [0.0, -2.5, 0.0], [6.0, 6.0, 1], [-Math.PI / 2, 0, 0]);

  const rt = pmremGen.fromScene(envScene, 0.05);
  envScene.traverse((o) => {
    if (o.isMesh) {
      o.geometry.dispose();
      o.material.dispose();
    }
  });
  return rt.texture;
}

const pmrem = new THREE.PMREMGenerator(renderer);
const defaultEnvTexture = buildSoftboxStudioEnvironment(pmrem);
scene.environment = defaultEnvTexture;
scene.environmentIntensity = 0.65;

// Subtle curved studio halo dome (BackSide gradient shader)
const backdropUniforms = {
  uEdgeColor: { value: new THREE.Color(0x111216) },
  uHaloColor: { value: new THREE.Color(0x272a33) },
  uHaloStrength: { value: 0.92 },
};
const backdropDome = new THREE.Mesh(
  new THREE.SphereGeometry(42, 36, 24),
  new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    uniforms: backdropUniforms,
    vertexShader: `
      varying vec3 vWorldPos;
      void main() {
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vWorldPos = wp.xyz;
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: `
      uniform vec3 uEdgeColor;
      uniform vec3 uHaloColor;
      uniform float uHaloStrength;
      varying vec3 vWorldPos;
      void main() {
        vec3 d = normalize(vWorldPos - vec3(0.0, 1.0, 0.0));
        vec3 centerDir = normalize(vec3(0.0, 0.06, -1.0));
        float halo = smoothstep(0.04, 0.98, max(0.0, dot(d, centerDir)));
        float vGrad = smoothstep(-0.6, 0.8, d.y);
        float mixAmt = clamp(pow(halo, 1.5) * uHaloStrength * 0.92 + (1.0 - halo) * (1.0 - vGrad) * 0.08, 0.0, 1.0);
        vec3 col = mix(uEdgeColor, uHaloColor, mixAmt);
        gl_FragColor = vec4(col, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
  })
);
backdropDome.name = "Studio_BackdropDome";
scene.add(backdropDome);

let gridHelper = null;

function syncBackdropFromColor(color) {
  const base = color.clone ? color.clone() : new THREE.Color(color);
  const hsl = {};
  base.getHSL(hsl);
  const isLight = hsl.l > 0.55;
  backdropUniforms.uEdgeColor.value.copy(base).multiplyScalar(isLight ? 0.88 : 0.78);
  const halo = base.clone();
  if (isLight) {
    halo.setHSL(hsl.h, Math.max(0.04, hsl.s * 0.7), Math.min(0.96, hsl.l + 0.1));
  } else {
    halo.setHSL(hsl.h, Math.max(0.05, hsl.s * 1.15), Math.min(0.32, hsl.l + 0.1));
  }
  backdropUniforms.uHaloColor.value.copy(halo);
  viewportWrap.classList.toggle("light-vp", isLight);
  if (gridHelper?.material?.uniforms) {
    gridHelper.material.uniforms.uMinorColor.value.setHex(isLight ? 0x9aa3b2 : 0x3a3e49);
    gridHelper.material.uniforms.uMajorColor.value.setHex(isLight ? 0x647084 : 0x525866);
  }
}
syncBackdropFromColor(scene.background);

const camera = new THREE.PerspectiveCamera(36, 1, 0.05, 120);
camera.position.set(1.25, 1.32, 2.75);

const orthoFront = new THREE.OrthographicCamera(-1.5, 1.5, 1.5, -1.5, 0.1, 100);
const orthoRight = new THREE.OrthographicCamera(-1.5, 1.5, 1.5, -1.5, 0.1, 100);
const orthoTop = new THREE.OrthographicCamera(-1.5, 1.5, 1.5, -1.5, 0.1, 100);

const orbit = new OrbitControls(camera, canvas);
orbit.enableDamping = true;
orbit.dampingFactor = 0.07;
orbit.target.set(0, 0.96, 0);
orbit.minDistance = 0.45;
orbit.maxDistance = 16.0;

const cameraTween = {
  active: false,
  elapsed: 0,
  duration: 0.42,
  startPos: new THREE.Vector3(),
  endPos: new THREE.Vector3(),
  startTarget: new THREE.Vector3(),
  endTarget: new THREE.Vector3(),
};

function startCameraTween(targetPos, targetLookAt, duration = 0.42) {
  cameraTween.startPos.copy(camera.position);
  cameraTween.endPos.copy(targetPos);
  cameraTween.startTarget.copy(orbit.target);
  cameraTween.endTarget.copy(targetLookAt);
  cameraTween.elapsed = 0;
  cameraTween.duration = duration;
  cameraTween.active = true;
}

orbit.addEventListener("start", () => { cameraTween.active = false; });

const transformControls = new TransformControls(camera, canvas);
transformControls.setSize(0.75);
const transformHelper = transformControls.getHelper();
scene.add(transformHelper);

let transformBeforeDrag = null;
let lastGizmoDragEnd = 0;

transformControls.addEventListener("dragging-changed", (event) => {
  orbit.enabled = !event.value && !state.paintMode;
  if (event.value) {
    if (state.mode === "object" && state.selectedObject) {
      transformBeforeDrag = captureTransform(state.selectedObject);
    }
  } else {
    lastGizmoDragEnd = performance.now();
    if (state.mode === "object" && state.selectedObject && transformBeforeDrag) {
      pushUndo({
        type: "transform",
        object: state.selectedObject,
        before: transformBeforeDrag,
        after: captureTransform(state.selectedObject),
      });
      transformBeforeDrag = null;
      refreshEngineAndCodeIfVisible();
    }
  }
});

transformControls.addEventListener("objectChange", () => {
  if (state.mode === "object" && state.selectedObject) {
    refreshSelectionHelpers();
    syncTransformInputs();
  } else if (state.mode === "edit" && state.selectedVertexHandle && state.editTargetMesh) {
    moveClusteredVertex(state.editTargetMesh, state.selectedVertexHandle, state.vertexHandles, state.softEditRadius);
  }
});

// ==================== LIGHTS & STAGE ====================
const hemiLight = new THREE.HemisphereLight(0xf3f7ff, 0x262933, 0.65);
scene.add(hemiLight);

const keyLight = new THREE.DirectionalLight(0xfff4e8, 2.25);
keyLight.position.set(2.4, 3.6, 2.8);
keyLight.castShadow = true;
keyLight.shadow.mapSize.set(2048, 2048);
keyLight.shadow.camera.near = 0.5;
keyLight.shadow.camera.far = 14;
keyLight.shadow.camera.left = -2.4;
keyLight.shadow.camera.right = 2.4;
keyLight.shadow.camera.top = 2.8;
keyLight.shadow.camera.bottom = -0.6;
keyLight.shadow.bias = -0.0005;
keyLight.shadow.radius = 3.2;
scene.add(keyLight);

const fillLight = new THREE.DirectionalLight(0xc2d4f2, 0.92);
fillLight.position.set(-2.6, 1.9, 1.8);
scene.add(fillLight);

// Dual rim lights carve silhouette cleanly off studio backdrops
const rimLight = new THREE.DirectionalLight(0xffe1c8, 1.85);
rimLight.position.set(-1.5, 2.4, -2.8);
scene.add(rimLight);

const rimLight2 = new THREE.DirectionalLight(0xa5c0f0, 0.95);
rimLight2.position.set(2.0, 2.0, -2.6);
scene.add(rimLight2);

const contactShadowTex = (() => {
  const c = document.createElement("canvas");
  c.width = 256;
  c.height = 256;
  const ctx = c.getContext("2d");
  const g = ctx.createRadialGradient(128, 128, 8, 128, 128, 124);
  g.addColorStop(0.0, "rgba(6, 6, 8, 0.55)");
  g.addColorStop(0.45, "rgba(6, 6, 8, 0.2)");
  g.addColorStop(1.0, "rgba(6, 6, 8, 0.0)");
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 256, 256);
  return new THREE.CanvasTexture(c);
})();
const contactShadowDisc = new THREE.Mesh(
  new THREE.PlaneGeometry(2.2, 2.2),
  new THREE.MeshBasicMaterial({ map: contactShadowTex, transparent: true, depthWrite: false })
);
contactShadowDisc.rotation.x = -Math.PI / 2;
contactShadowDisc.position.y = 0.0002;
scene.add(contactShadowDisc);

const shadowCatcher = new THREE.Mesh(
  new THREE.PlaneGeometry(12, 12),
  new THREE.ShadowMaterial({ opacity: 0.36 })
);
shadowCatcher.rotation.x = -Math.PI / 2;
shadowCatcher.position.y = 0.0005;
shadowCatcher.receiveShadow = true;
scene.add(shadowCatcher);

function createInfiniteFadeGrid() {
  const mat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    uniforms: {
      uMinorColor: { value: new THREE.Color(0x3a3e49) },
      uMajorColor: { value: new THREE.Color(0x525866) },
      uAxisX: { value: new THREE.Color(0xb85959) },
      uAxisZ: { value: new THREE.Color(0x4d7fb8) },
      uFadeRadius: { value: 9.0 },
    },
    vertexShader: `
      varying vec3 vWorldPos;
      void main() {
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vWorldPos = wp.xyz;
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: `
      uniform vec3 uMinorColor;
      uniform vec3 uMajorColor;
      uniform vec3 uAxisX;
      uniform vec3 uAxisZ;
      uniform float uFadeRadius;
      varying vec3 vWorldPos;

      float gridLine(vec2 coord, float scale, float lineWidth) {
        vec2 p = coord / scale;
        vec2 grid = abs(fract(p - 0.5) - 0.5) / max(fwidth(p), vec2(0.0001));
        float d = min(grid.x, grid.y);
        return 1.0 - min(d / lineWidth, 1.0);
      }

      void main() {
        float dist = length(vWorldPos.xz);
        float fade = 1.0 - smoothstep(uFadeRadius * 0.35, uFadeRadius, dist);
        if (fade <= 0.002) discard;

        float minor = gridLine(vWorldPos.xz, 0.25, 1.0) * 0.28;
        float major = gridLine(vWorldPos.xz, 1.0, 1.25) * 0.52;

        vec2 axisDist = abs(vWorldPos.xz) / max(fwidth(vWorldPos.xz), vec2(0.0001));
        float xAxis = 1.0 - min(axisDist.y / 1.5, 1.0);
        float zAxis = 1.0 - min(axisDist.x / 1.5, 1.0);

        vec3 col = mix(uMinorColor, uMajorColor, clamp(major * 1.4, 0.0, 1.0));
        float alpha = max(minor, major);
        if (xAxis > 0.02) { col = mix(col, uAxisX, xAxis * 0.85); alpha = max(alpha, xAxis * 0.65); }
        if (zAxis > 0.02) { col = mix(col, uAxisZ, zAxis * 0.85); alpha = max(alpha, zAxis * 0.65); }

        gl_FragColor = vec4(col, alpha * fade);
      }
    `,
  });
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(24, 24), mat);
  mesh.rotation.x = -Math.PI / 2;
  mesh.position.y = 0.001;
  mesh.name = "Studio_InfiniteGrid";
  return mesh;
}

gridHelper = createInfiniteFadeGrid();
scene.add(gridHelper);

const axesHelper = new THREE.AxesHelper(0.45);
axesHelper.position.y = 0.003;
axesHelper.visible = false;
scene.add(axesHelper);

const exactBoundsBox = new THREE.Box3Helper(new THREE.Box3(), 0x38bdf8);
exactBoundsBox.visible = false;
scene.add(exactBoundsBox);

function createScaleRulerGroup() {
  const group = new THREE.Group();
  group.position.set(-1.05, 0, 0);
  group.visible = false;

  const postMat = new THREE.MeshBasicMaterial({ color: 0x38bdf8 });
  const post = new THREE.Mesh(new THREE.BoxGeometry(0.018, 1.7, 0.018), postMat);
  post.position.y = 0.85;
  group.add(post);

  [0.0, 0.5, 1.0, 1.5, 1.7].forEach((h) => {
    const tick = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.012, 0.012), postMat);
    tick.position.set(0.06, Math.max(0.006, h), 0);
    group.add(tick);

    const labelCanvas = document.createElement("canvas");
    labelCanvas.width = 128;
    labelCanvas.height = 48;
    const ctx = labelCanvas.getContext("2d");
    ctx.fillStyle = "rgba(18, 22, 30, 0.85)";
    ctx.fillRect(4, 6, 120, 36);
    ctx.strokeStyle = "#38bdf8";
    ctx.lineWidth = 2;
    ctx.strokeRect(4, 6, 120, 36);
    ctx.fillStyle = "#e5f6ff";
    ctx.font = "bold 22px Consolas, monospace";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(`${h.toFixed(2)}m`, 64, 25);

    const tex = new THREE.CanvasTexture(labelCanvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, transparent: true }));
    sprite.scale.set(0.28, 0.105, 1);
    sprite.position.set(-0.18, Math.max(0.05, h), 0);
    group.add(sprite);
  });

  scene.add(group);
  return group;
}

const scaleRulerGroup = createScaleRulerGroup();

function createDefaultPedestal() {
  const group = new THREE.Group();
  group.name = "Studio_Pedestal";
  group.userData.isSceneObject = true;
  group.userData.isPedestal = true;
  group.userData.primitiveType = "pedestal";

  const topMat = new THREE.MeshStandardMaterial({ color: 0x2c2f36, roughness: 0.58, metalness: 0.12 });
  const top = new THREE.Mesh(new THREE.CylinderGeometry(0.76, 0.79, 0.05, 64), topMat);
  top.position.y = 0.025;
  top.receiveShadow = true;
  top.userData.originalMaterial = topMat;
  group.add(top);

  const rimMat = new THREE.MeshStandardMaterial({ color: 0x454a54, roughness: 0.42, metalness: 0.32 });
  const rim = new THREE.Mesh(new THREE.TorusGeometry(0.765, 0.012, 16, 64), rimMat);
  rim.rotation.x = Math.PI / 2;
  rim.position.y = 0.048;
  rim.userData.originalMaterial = rimMat;
  group.add(rim);

  scene.add(group);
  state.sceneObjects.push(group);
  return group;
}

const pedestalGroup = createDefaultPedestal();

// ==================== SHARED SHADING MATERIALS ====================
const clayMaterial = new THREE.MeshStandardMaterial({ color: 0xc9c2ba, roughness: 0.72, metalness: 0.04, side: THREE.DoubleSide });
const normalDebugMaterial = new THREE.MeshNormalMaterial({ side: THREE.DoubleSide });
const wireframeSharedMaterial = new THREE.MeshBasicMaterial({ color: 0x5aa6ff, wireframe: true });

let uvCheckerMaterial = null;
function getUvCheckerMaterial() {
  if (uvCheckerMaterial) return uvCheckerMaterial;
  const size = 512;
  const cells = 16;
  const step = size / cells;
  const c = document.createElement("canvas");
  c.width = size;
  c.height = size;
  const ctx = c.getContext("2d");
  for (let y = 0; y < cells; y++) {
    for (let x = 0; x < cells; x++) {
      ctx.fillStyle = (x + y) % 2 === 0 ? "#252a36" : "#e5e9f0";
      ctx.fillRect(x * step, y * step, step, step);
    }
  }
  ctx.strokeStyle = "#e87d0d";
  ctx.lineWidth = 4;
  ctx.strokeRect(2, 2, size - 4, size - 4);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.anisotropy = 4;
  uvCheckerMaterial = new THREE.MeshStandardMaterial({ map: tex, roughness: 0.65, metalness: 0.05, side: THREE.DoubleSide });
  return uvCheckerMaterial;
}

let toonGradientMap = null;
function getToonGradientMap() {
  if (toonGradientMap) return toonGradientMap;
  const colors = new Uint8Array([92, 92, 92, 255, 178, 178, 178, 255, 255, 255, 255, 255]);
  const tex = new THREE.DataTexture(colors, 3, 1, THREE.RGBAFormat);
  tex.minFilter = THREE.NearestFilter;
  tex.magFilter = THREE.NearestFilter;
  tex.generateMipmaps = false;
  tex.needsUpdate = true;
  toonGradientMap = tex;
  return tex;
}

// ==================== UTILITIES ====================
function showToast(message, type = "info") {
  const container = document.getElementById("toastContainer");
  const el = document.createElement("div");
  el.className = `toast ${type}`;
  el.textContent = message;
  container.appendChild(el);
  setTimeout(() => {
    el.style.opacity = "0";
    el.style.transform = "translateY(8px)";
    setTimeout(() => el.remove(), 260);
  }, 2400);
}

function scheduleHeavyTask(preparingMessage, taskFn) {
  showToast(preparingMessage);
  requestAnimationFrame(() => setTimeout(taskFn, 24));
}

function countObjectStats(root) {
  let triangles = 0;
  let vertices = 0;
  let hasSkin = false;
  let hasUV = false;
  let hasNormal = false;

  root.traverse((child) => {
    if (child.isSkinnedMesh || child.isBone) hasSkin = true;
    if (child.isMesh && !child.userData.isWireOverlay && !child.userData.isLightProxy && !child.userData.isVertexHandle) {
      const geom = child.geometry;
      const pos = geom?.getAttribute("position");
      if (pos) vertices += pos.count;
      if (geom?.getAttribute("uv")) hasUV = true;
      if (geom?.getAttribute("normal")) hasNormal = true;
      if (geom?.index) triangles += Math.round(geom.index.count / 3);
      else if (pos) triangles += Math.round(pos.count / 3);
    }
  });

  return { triangles, vertices, hasSkin, hasUV, hasNormal };
}

function recomputeCachedSceneStats() {
  let verts = 0;
  let tris = 0;
  for (const obj of state.sceneObjects) {
    if (!obj.visible) continue;
    const stats = countObjectStats(obj);
    verts += stats.vertices;
    tris += stats.triangles;
  }
  state.cachedVertCount = verts;
  state.cachedTriCount = tris;
}

function refreshSelectionHelpers() {
  if (!state.selectedObject || state.mode === "edit") {
    exactBoundsBox.visible = false;
    hudBounds.textContent = "--";
    return;
  }
  state.selectedObject.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(state.selectedObject);
  if (!box.isEmpty()) {
    const size = box.getSize(new THREE.Vector3());
    hudBounds.textContent = `${size.x.toFixed(2)}×${size.y.toFixed(2)}×${size.z.toFixed(2)}m`;
    exactBoundsBox.box.copy(box);
    exactBoundsBox.visible = state.showBounds;
  } else {
    exactBoundsBox.visible = false;
    hudBounds.textContent = "--";
  }
}

function setToggleState(stateKey, checkboxId, btnId, visible, onAfter = null) {
  state[stateKey] = visible;
  document.getElementById(checkboxId).checked = visible;
  document.getElementById(btnId).classList.toggle("active", visible);
  if (onAfter) onAfter(visible);
}

// ==================== MATERIAL & SHADING ENGINE ====================
function ensureOriginalMaterialRefs(root) {
  root.traverse((child) => {
    if (!child.isMesh || child.userData.isWireOverlay || child.userData.isLightProxy) return;
    if (!child.userData.originalMaterial) {
      child.userData.originalMaterial = child.material;
    }
    if (!child.userData.overlayMesh && child.geometry) {
      const overlayMat = new THREE.MeshBasicMaterial({
        color: 0x70b8ff,
        wireframe: true,
        transparent: true,
        opacity: 0.28,
      });
      const overlayMesh = new THREE.Mesh(child.geometry, overlayMat);
      overlayMesh.userData.isWireOverlay = true;
      overlayMesh.visible = state.wireOverlay && state.shading !== "wireframe";
      overlayMesh.scale.setScalar(1.0008);
      child.add(overlayMesh);
      child.userData.overlayMesh = overlayMesh;
    }
  });
}

function applyShadingToObject(root) {
  root.traverse((child) => {
    if (!child.isMesh || child.userData.isWireOverlay || child.userData.isLightProxy || child.userData.isVertexHandle) return;
    const orig = child.userData.originalMaterial;
    if (!orig) return;

    if (state.shading === "pbr") {
      child.material = orig;
    } else if (state.shading === "toon") {
      if (!child.userData.toonMaterial) {
        child.userData.toonMaterial = new THREE.MeshToonMaterial({
          color: orig.color ? orig.color.clone() : new THREE.Color(0xffffff),
          map: orig.map || null,
          gradientMap: getToonGradientMap(),
          side: THREE.DoubleSide,
        });
      }
      if (orig.color) child.userData.toonMaterial.color.copy(orig.color);
      child.material = child.userData.toonMaterial;
    } else if (state.shading === "clay") {
      child.material = clayMaterial;
    } else if (state.shading === "matcap") {
      child.material = getMatCapMaterial(state.matcapPreset);
    } else if (state.shading === "normal") {
      child.material = normalDebugMaterial;
    } else if (state.shading === "uv") {
      child.material = getUvCheckerMaterial();
    } else if (state.shading === "wireframe") {
      child.material = wireframeSharedMaterial;
    }

    if (child.userData.overlayMesh) {
      child.userData.overlayMesh.visible = state.wireOverlay && state.shading !== "wireframe";
    }
  });
}

function setShadingMode(mode) {
  state.shading = mode;
  state.sceneObjects.forEach(applyShadingToObject);
  document.querySelectorAll("#shadingGroup .seg-btn").forEach((btn) => {
    btn.classList.toggle("active", btn.dataset.shading === mode);
  });
  updateHudText();
}

// ==================== MESHOPT LOD DECIMATOR ====================
function decimateSelectedLod() {
  const targetObj = state.selectedObject;
  if (!targetObj || targetObj.isPointLight) {
    return showToast("Select a mesh object first", "error");
  }
  const ratio = Number(document.getElementById("lodTargetRatio").value);
  scheduleHeavyTask(`Generating ${Math.round(ratio * 100)}% LOD via Meshopt...`, async () => {
    try {
      const count = await decimateObjectLod(targetObj, ratio);
      if (!count) return showToast("No mesh geometry found", "error");

      targetObj.userData.cachedTopo = null;
      recomputeCachedSceneStats();
      refreshSelectionHelpers();
      syncInspectorAll();
      refreshEngineAndCodeIfVisible();
      showToast(`LOD applied (${Math.round(ratio * 100)}%)!`, "success");
    } catch (err) {
      console.error(err);
      showToast(`LOD failed: ${err?.message || "Unknown"}`, "error");
    }
  });
}

function restoreOriginalLod() {
  const targetObj = state.selectedObject;
  if (!targetObj) return;
  const restored = restoreObjectLod(targetObj);
  if (restored === 0) return showToast("Already at original resolution", "info");
  targetObj.userData.cachedTopo = null;
  recomputeCachedSceneStats();
  refreshSelectionHelpers();
  syncInspectorAll();
  refreshEngineAndCodeIfVisible();
  showToast("Restored original geometry!", "success");
}

// ==================== ANIMATION CLIP PLAYER ====================
function setupAnimations(root, animations) {
  if (state.animMixer) {
    state.animMixer.stopAllAction();
    state.animMixer = null;
  }
  state.animClips = animations || [];
  state.animAction = null;
  state.animPlaying = false;

  const noneNote = document.getElementById("animNoneNote");
  const ctrlWrap = document.getElementById("animControlsWrap");
  const animSelect = document.getElementById("animSelect");

  if (!state.animClips.length) {
    noneNote.classList.remove("hidden");
    ctrlWrap.classList.add("hidden");
    return;
  }

  noneNote.classList.add("hidden");
  ctrlWrap.classList.remove("hidden");
  animSelect.innerHTML = "";
  state.animClips.forEach((clip, idx) => {
    const opt = document.createElement("option");
    opt.value = String(idx);
    opt.textContent = `${clip.name || `Clip ${idx + 1}`} (${clip.duration.toFixed(2)}s)`;
    animSelect.appendChild(opt);
  });

  state.animMixer = new THREE.AnimationMixer(root);
  selectAnimationClip(0, true);
}

function selectAnimationClip(index, autoPlay = false) {
  if (!state.animMixer || !state.animClips[index]) return;
  state.animMixer.stopAllAction();
  const clip = state.animClips[index];
  state.animAction = state.animMixer.clipAction(clip);
  state.animAction.play();
  state.animAction.paused = !autoPlay;
  state.animPlaying = autoPlay;

  const scrub = document.getElementById("animScrub");
  scrub.max = String(Math.max(0.01, clip.duration));
  scrub.value = "0";
  document.getElementById("valAnimTime").textContent = "0.00s";
}

// ==================== CUSTOM HDRI ENVIRONMENT LOADER ====================
const hdrLoader = new HDRLoader();
const exrLoader = new EXRLoader();

function loadCustomHdri(file) {
  const ext = file.name.split(".").pop().toLowerCase();
  if (ext !== "hdr" && ext !== "exr") return showToast("Choose .HDR or .EXR file", "error");
  const url = URL.createObjectURL(file);
  const loader = ext === "exr" ? exrLoader : hdrLoader;

  showToast(`Loading ${file.name}...`);
  loader.load(
    url,
    (texture) => {
      texture.mapping = THREE.EquirectangularReflectionMapping;
      const envMap = pmrem.fromEquirectangular(texture).texture;
      texture.dispose();
      URL.revokeObjectURL(url);

      if (state.customEnvMap) state.customEnvMap.dispose();
      state.customEnvMap = envMap;
      scene.environment = envMap;
      document.getElementById("hdriStatusLabel").textContent = file.name;
      showToast(`HDRI active: ${file.name}`, "success");
    },
    undefined,
    () => {
      URL.revokeObjectURL(url);
      showToast(`Failed to parse ${file.name}`, "error");
    }
  );
}

function resetEnvironmentToDefault() {
  if (state.customEnvMap) {
    state.customEnvMap.dispose();
    state.customEnvMap = null;
  }
  scene.environment = defaultEnvTexture;
  document.getElementById("hdriStatusLabel").textContent = "Studio Softbox Rig (Built-in)";
  showToast("Reset to built-in Studio Softbox Environment");
}

// ==================== MEMORY-SAFE DISPOSAL & REGISTRATION ====================
let heroCharacterObject = null;

function disposeMaterialAndTextures(mat) {
  if (!mat) return;
  if (Array.isArray(mat)) {
    mat.forEach(disposeMaterialAndTextures);
    return;
  }
  [
    "map", "alphaMap", "normalMap", "bumpMap", "displacementMap",
    "roughnessMap", "metalnessMap", "emissiveMap", "aoMap", "lightMap",
    "clearcoatMap", "clearcoatNormalMap", "clearcoatRoughnessMap",
    "transmissionMap", "thicknessMap", "sheenColorMap", "sheenRoughnessMap",
    "specularColorMap", "specularIntensityMap", "iridescenceMap",
    "iridescenceThicknessMap", "anisotropyMap", "envMap",
  ].forEach((prop) => {
    if (mat[prop] && typeof mat[prop].dispose === "function") {
      mat[prop].dispose();
    }
  });
  mat.dispose();
}

function disposeObjectTree(root) {
  root.traverse((child) => {
    if (child.isMesh) {
      if (child.userData.isWireOverlay || child.userData.isVertexHandle) {
        child.material?.dispose();
        return;
      }
      child.geometry?.dispose();
      if (child.userData.originalGeometry && child.userData.originalGeometry !== child.geometry) {
        child.userData.originalGeometry.dispose();
      }
      child.userData.toonMaterial?.dispose();
      const orig = child.userData.originalMaterial;
      if (orig && orig !== clayMaterial && orig !== normalDebugMaterial && orig !== wireframeSharedMaterial && orig !== uvCheckerMaterial) {
        disposeMaterialAndTextures(orig);
      } else if (!orig && child.userData.isLightProxy) {
        disposeMaterialAndTextures(child.material);
      }
    }
  });
}

function registerSceneObject(obj, { prepend = false, skipUndo = false, toastMsg = null } = {}) {
  ensureOriginalMaterialRefs(obj);
  applyShadingToObject(obj);
  scene.add(obj);
  if (prepend) state.sceneObjects.unshift(obj);
  else state.sceneObjects.push(obj);

  recomputeCachedSceneStats();
  selectObject(obj);
  if (!skipUndo) pushUndo({ type: "add", object: obj });
  if (toastMsg) showToast(toastMsg, "success");
}

function snapObjectToFloor(obj, targetFloorY = null) {
  const floorY = targetFloorY !== null ? targetFloorY : (pedestalGroup.visible ? 0.05 : 0.0);
  obj.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(obj);
  if (!box.isEmpty()) obj.position.y += floorY - box.min.y;
}

function loadHeroCharacter(filename) {
  if (recState.active) stopTurntableRecording();
  state.activeCharacterFile = filename;
  loadingOverlay.classList.remove("hidden");
  loadingText.textContent = `${state.lang === "en" ? "Loading 3D model" : "Memuat model 3D"} (${filename})...`;

  if (heroCharacterObject) {
    setupAnimations(null, []);
    if (state.selectedObject === heroCharacterObject) selectObject(null);
    scene.remove(heroCharacterObject);
    state.sceneObjects = state.sceneObjects.filter((o) => o !== heroCharacterObject);
    disposeObjectTree(heroCharacterObject);
    heroCharacterObject = null;
  }

  const safeUrl = "./" + filename.split(/[\\/]/).map((s) => encodeURIComponent(s)).join("/");
  loadGlbUrl(
    safeUrl,
    (gltf) => {
      const wrapper = new THREE.Group();
      wrapper.name = filename.replace(/^.*[\\/]/, "").replace(/\.[^/.]+$/, "") || "Studio_Model";
      wrapper.userData.isSceneObject = true;
      wrapper.userData.isHeroCharacter = true;
      wrapper.userData.primitiveType = "hero";

      const inner = gltf.scene;
      inner.rotation.y = Math.PI;
      inner.traverse((child) => {
        if (child.isMesh) {
          child.castShadow = true;
          child.receiveShadow = true;
        }
      });
      wrapper.add(inner);

      wrapper.updateMatrixWorld(true);
      const box = new THREE.Box3().setFromObject(wrapper);
      const center = box.getCenter(new THREE.Vector3());
      inner.position.set(-center.x, 0, -center.z);
      snapObjectToFloor(wrapper);

      heroCharacterObject = wrapper;
      setupAnimations(inner, gltf.animations);
      registerSceneObject(wrapper, { prepend: true, skipUndo: true, toastMsg: `Loaded ${wrapper.name}` });
      refreshEngineAndCodeIfVisible();
      loadingOverlay.classList.add("hidden");
    },
    (evt) => {
      if (evt.total > 0) {
        const pct = Math.min(100, Math.round((evt.loaded / evt.total) * 100));
        loadingText.textContent = `${filename}... ${pct}%`;
      }
    },
    () => {
      loadingOverlay.classList.add("hidden");
      if (!heroCharacterObject) {
        spawnPrefabObject("humanoid", true);
        switchInspectorTab("create");
        showToast("Starter humanoid ready - create, import, or generate 3D", "info");
      } else {
        showToast(`Optional asset not found: ${filename}`, "info");
      }
    }
  );
}

function createPrimitive(type, customName = null, skipUndo = false) {
  let obj;
  if (type === "pointlight") {
    const light = new THREE.PointLight(0xfff3d6, 5, 20);
    light.position.set(1.6, 2.2, 1.6);
    const bulb = new THREE.Mesh(
      new THREE.SphereGeometry(0.1, 10, 10),
      new THREE.MeshBasicMaterial({ color: 0xffd166, wireframe: true })
    );
    bulb.userData.isLightProxy = true;
    light.add(bulb);
    light.name = customName || `PointLight.${String(state.objectCounter++).padStart(3, "0")}`;
    light.userData.isSceneObject = true;
    light.userData.primitiveType = "pointlight";
    obj = light;
  } else {
    let geometry;
    switch (type) {
      case "cube": geometry = new THREE.BoxGeometry(0.6, 0.6, 0.6, 4, 4, 4); break;
      case "sphere": geometry = new THREE.SphereGeometry(0.35, 24, 16); break;
      case "cylinder": geometry = new THREE.CylinderGeometry(0.45, 0.45, 0.25, 24, 2); break;
      case "cone": geometry = new THREE.ConeGeometry(0.42, 0.7, 24, 2); break;
      case "icosahedron": geometry = new THREE.IcosahedronGeometry(0.38, 1); break;
      case "plane": geometry = new THREE.PlaneGeometry(3, 3, 8, 8); geometry.rotateX(-Math.PI / 2); break;
      case "torus": geometry = new THREE.TorusGeometry(0.35, 0.12, 14, 32); break;
      default: geometry = new THREE.BoxGeometry(0.6, 0.6, 0.6, 4, 4, 4);
    }
    const mat = new THREE.MeshStandardMaterial({
      color: 0x9aa4b8,
      roughness: 0.55,
      metalness: 0.12,
      side: type === "plane" ? THREE.DoubleSide : THREE.FrontSide,
    });
    const mesh = new THREE.Mesh(geometry, mat);
    mesh.position.set(0.95, type === "plane" ? 0.004 : 0.35, 0);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    mesh.name = customName || `${type.charAt(0).toUpperCase() + type.slice(1)}.${String(state.objectCounter++).padStart(3, "0")}`;
    mesh.userData.isSceneObject = true;
    mesh.userData.primitiveType = type;
    mesh.userData.originalMaterial = mat;
    initBaseGeometryData(mesh);
    obj = mesh;
  }

  registerSceneObject(obj, { skipUndo, toastMsg: skipUndo ? null : `Added ${obj.name}` });
  return obj;
}

function handleDisk3DImport(file) {
  showToast(`Importing ${file.name}...`);
  import3DFileFromDisk(
    file,
    (root, animations) => {
      root.name = root.name || file.name.replace(/\.[^/.]+$/, "");
      root.userData.isSceneObject = true;
      root.userData.primitiveType = "imported";
      root.traverse((child) => {
        if (child.isMesh) {
          if (!child.material) {
            child.material = new THREE.MeshStandardMaterial({ color: 0xcccccc, roughness: 0.55, metalness: 0.1 });
          }
          child.castShadow = true;
          child.receiveShadow = true;
          initBaseGeometryData(child);
        }
      });
      snapObjectToFloor(root);
      if (animations.length > 0) setupAnimations(root, animations);
      registerSceneObject(root, { toastMsg: `Imported ${file.name}` });
      refreshEngineAndCodeIfVisible();
    },
    (err) => {
      console.error(err);
      showToast(`Import failed: ${err?.message || "Unsupported file"}`, "error");
    }
  );
}

// ==================== SELECTION, DUPLICATE, DELETE, HISTORY ====================
function selectObject(obj) {
  if (state.mode === "edit") exitEditMode();
  if (state.paintMode && (!obj || obj.isPointLight)) setPaintMode(false);
  state.selectedObject = obj;

  if (obj) {
    transformControls.attach(obj);
    transformHelper.visible = !state.quadView && !recState.active;
    refreshSelectionHelpers();
    statusSelected.textContent = obj.name;
  } else {
    transformControls.detach();
    transformHelper.visible = false;
    exactBoundsBox.visible = false;
    hudBounds.textContent = "--";
    statusSelected.textContent = "None";
  }

  renderOutliner();
  syncInspectorAll();
  refreshEngineAndCodeIfVisible();
}

function frameSelectedObject() {
  const targetObj = state.selectedObject || heroCharacterObject || pedestalGroup;
  if (!targetObj) return;
  targetObj.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(targetObj);
  if (box.isEmpty()) return;

  const center = box.getCenter(new THREE.Vector3());
  const sphere = box.getBoundingSphere(new THREE.Sphere());
  const vFovRad = THREE.MathUtils.degToRad(camera.fov);
  const hFovRad = 2 * Math.atan(Math.tan(vFovRad / 2) * Math.max(0.4, camera.aspect));
  const minSin = Math.min(Math.sin(vFovRad / 2), Math.sin(hFovRad / 2));
  const dist = Math.max(0.85, (sphere.radius / minSin) * 1.15);

  const dir = camera.position.clone().sub(orbit.target);
  if (dir.lengthSq() < 0.001) dir.set(0.45, 0.25, 1);
  dir.normalize();

  startCameraTween(center.clone().addScaledVector(dir, dist), center);
}

function deleteSelectedObject() {
  const obj = state.selectedObject;
  if (!obj) return;
  if (obj === heroCharacterObject) {
    showToast(state.lang === "en" ? "Use File menu to swap hero character (or hide via Outliner)" : "Gunakan menu File untuk mengganti karakter utama (atau sembunyikan di Outliner)", "info");
    return;
  }
  if (state.mode === "edit") exitEditMode();
  if (isolatePrevVis && state.sceneObjects.every((o) => o === obj || o.isPointLight || !o.visible)) {
    state.sceneObjects.forEach((o) => {
      if (isolatePrevVis.has(o)) o.visible = isolatePrevVis.get(o);
    });
    document.getElementById("pedestalToggle").checked = pedestalGroup.visible;
    isolatePrevVis = null;
  }
  scene.remove(obj);
  state.sceneObjects = state.sceneObjects.filter((o) => o !== obj);
  pushUndo({ type: "delete", object: obj });
  recomputeCachedSceneStats();
  selectObject(heroCharacterObject || null);
  showToast(`Deleted ${obj.name}`);
}

function duplicateSelectedObject() {
  const src = state.selectedObject;
  if (!src) return;
  if (src === heroCharacterObject) {
    showToast(state.lang === "en" ? "Hero duplication disabled to protect browser RAM" : "Duplikasi karakter utama dinonaktifkan untuk menjaga RAM browser", "info");
    return;
  }
  if (state.mode === "edit") exitEditMode();

  const clone = src.clone();
  const toStrip = [];
  clone.traverse((child) => {
    if (child.userData.isWireOverlay || child.userData.isVertexHandle) {
      toStrip.push(child);
    } else if (child.userData.isLightProxy) {
      child.geometry = child.geometry.clone();
      child.material = child.material.clone();
    } else if (child.isMesh) {
      child.geometry = child.geometry.clone();
      const orig = child.userData.originalMaterial || child.material;
      child.material = Array.isArray(orig) ? orig.map((m) => m.clone()) : orig.clone();
      child.userData.originalMaterial = child.material;
      delete child.userData.overlayMesh;
      delete child.userData.originalGeometry;
      delete child.userData.toonMaterial;
      initBaseGeometryData(child);
    }
  });
  toStrip.forEach((n) => n.parent?.remove(n));
  clone.position.x += 0.45;
  clone.position.z += 0.45;
  const baseName = src.name.replace(/\.\d{3}$/, "");
  clone.name = `${baseName}.${String(state.objectCounter++).padStart(3, "0")}`;
  clone.userData.isSceneObject = true;
  delete clone.userData.isPedestal;
  if (src.userData.isPedestal) clone.userData.primitiveType = "cylinder";
  delete clone.userData.cachedTopo;

  registerSceneObject(clone, { toastMsg: `Duplicated ${clone.name}` });
}

function captureTransform(obj) {
  return { pos: obj.position.clone(), rot: obj.rotation.clone(), scl: obj.scale.clone() };
}

function applyTransformSnapshot(obj, snap) {
  obj.position.copy(snap.pos);
  obj.rotation.copy(snap.rot);
  obj.scale.copy(snap.scl);
  refreshSelectionHelpers();
  syncTransformInputs();
}

function pushUndo(action) {
  state.undoStack.push(action);
  if (state.undoStack.length > 40) {
    const evicted = state.undoStack.shift();
    if (evicted?.type === "delete" && evicted.object && !state.sceneObjects.includes(evicted.object)) {
      disposeObjectTree(evicted.object);
    }
  }
  state.redoStack.forEach((dropped) => {
    if (dropped?.type === "add" && dropped.object && !state.sceneObjects.includes(dropped.object)) {
      disposeObjectTree(dropped.object);
    }
  });
  state.redoStack = [];
}

function applyHistoryAction(action, isUndo) {
  if (action.type === "transform") {
    applyTransformSnapshot(action.object, isUndo ? action.before : action.after);
    refreshEngineAndCodeIfVisible();
    return;
  }
  const shouldRestore = (action.type === "delete" && isUndo) || (action.type === "add" && !isUndo);
  if (shouldRestore) {
    scene.add(action.object);
    state.sceneObjects.push(action.object);
    recomputeCachedSceneStats();
    selectObject(action.object);
  } else {
    scene.remove(action.object);
    state.sceneObjects = state.sceneObjects.filter((o) => o !== action.object);
    recomputeCachedSceneStats();
    if (state.selectedObject === action.object) selectObject(heroCharacterObject || null);
    else renderOutliner();
    refreshEngineAndCodeIfVisible();
  }
}

function describeHistoryAction(action) {
  const name = action.object?.name || "Object";
  if (action.type === "transform") return `Transform ${name}`;
  if (action.type === "add") return `Add ${name}`;
  if (action.type === "delete") return `Delete ${name}`;
  return name;
}

function undo() {
  const action = state.undoStack.pop();
  if (!action) return showToast("Nothing to undo");
  state.redoStack.push(action);
  applyHistoryAction(action, true);
  showToast(`Undo: ${describeHistoryAction(action)}`);
}

function redo() {
  const action = state.redoStack.pop();
  if (!action) return showToast("Nothing to redo");
  state.undoStack.push(action);
  applyHistoryAction(action, false);
  showToast(`Redo: ${describeHistoryAction(action)}`);
}

// ==================== EDIT MODE (WITH SINGLE-CHILD GROUP SUPPORT & CLEAN DISPOSE) ====================
function toggleEditMode() {
  if (state.mode === "object") {
    const mesh = resolveSingleEditableMesh(state.selectedObject);
    if (!mesh) {
      showToast(state.lang === "en" ? "Select a single Mesh to enter Edit Mode" : "Pilih satu objek Mesh untuk masuk Edit Mode", "error");
      return;
    }
    const vertCount = mesh.geometry?.attributes?.position?.count || 0;
    if (vertCount > MAX_EDIT_VERTICES) {
      showToast(`Edit Mode ≤ ${MAX_EDIT_VERTICES.toLocaleString()} verts`, "info");
      return;
    }
    enterEditMode(mesh);
  } else {
    exitEditMode();
  }
}

function enterEditMode(mesh) {
  if (state.paintMode) setPaintMode(false);
  state.mode = "edit";
  state.editTargetMesh = mesh;
  transformControls.detach();
  exactBoundsBox.visible = false;

  const { handleGroup, handleGeo, handles } = buildVertexHandleOverlay(mesh);
  state.vertexHandleGeo = handleGeo;
  state.vertexHandles = handles;
  state.vertexHandlesGroup = handleGroup;
  state.selectedVertexHandle = null;
  updateModeUI();
  showToast(`Edit Mode: ${state.vertexHandles.length} vertices`);
}

function exitEditMode() {
  if (state.mode !== "edit") return;
  if (state.editTargetMesh && state.vertexHandlesGroup) {
    state.editTargetMesh.remove(state.vertexHandlesGroup);
    state.vertexHandles.forEach((h) => h.material?.dispose());
    state.vertexHandleGeo?.dispose();
    initBaseGeometryData(state.editTargetMesh);
  }
  state.vertexHandleGeo = null;
  state.vertexHandlesGroup = null;
  state.vertexHandles = [];
  state.selectedVertexHandle = null;
  state.editTargetMesh = null;
  state.mode = "object";
  if (state.selectedObject) {
    transformControls.attach(state.selectedObject);
    transformHelper.visible = !state.quadView && !recState.active;
    refreshSelectionHelpers();
  }
  updateModeUI();
}

function selectVertexHandle(handle) {
  if (state.selectedVertexHandle) state.selectedVertexHandle.material.color.setHex(0xe87d0d);
  state.selectedVertexHandle = handle;
  if (handle) {
    handle.material.color.setHex(0x00ffaa);
    setTransformTool("translate");
    transformControls.attach(handle);
    transformHelper.visible = !state.quadView && !recState.active;
  } else {
    transformControls.detach();
    transformHelper.visible = false;
  }
}

function updateModeUI() {
  const isEdit = state.mode === "edit";
  document.getElementById("editModeBanner").classList.toggle("hidden", !isEdit);
  document.getElementById("btnModeToggle").classList.toggle("edit-active", isEdit);
  document.getElementById("labelModeShort").textContent = isEdit ? "EDIT" : "OBJ";
  statusMode.textContent = isEdit ? "EDIT MODE" : "OBJECT MODE";
  statusMode.classList.toggle("edit", isEdit);
}

// ==================== PROCEDURAL MODIFIERS ====================
function applyModifiersToSelected() {
  if (!state.selectedObject?.isMesh) return;
  state.selectedObject.userData.cachedTopo = null;
  applyProceduralModifiers(state.selectedObject);
  refreshSelectionHelpers();
}

// ==================== OUTLINER ====================
const outlinerSearch = document.getElementById("outlinerSearch");
outlinerSearch.addEventListener("input", () => renderOutliner());

function renderOutliner() {
  renderSceneOutliner({
    outlinerList,
    outlinerCount,
    sceneObjects: state.sceneObjects,
    selectedObject: state.selectedObject,
    heroCharacterObject,
    searchQuery: outlinerSearch.value || "",
    onSelect: (obj) => selectObject(obj),
    onToggleVisibility: (obj) => {
      obj.visible = !obj.visible;
      if (obj === pedestalGroup) document.getElementById("pedestalToggle").checked = obj.visible;
      recomputeCachedSceneStats();
      renderOutliner();
    },
    onDelete: (obj) => {
      selectObject(obj);
      deleteSelectedObject();
    },
    onRename: (obj, newName) => {
      obj.name = newName;
      if (state.selectedObject === obj) statusSelected.textContent = obj.name;
      renderOutliner();
    },
  });

  const kbSelect = document.getElementById("kitbashTargetSelect");
  if (kbSelect) {
    const prev = kbSelect.value;
    kbSelect.innerHTML = "";
    state.sceneObjects.forEach((obj, idx) => {
      if (obj === state.selectedObject || obj.isPointLight || obj.userData.isPedestal) return;
      const opt = document.createElement("option");
      opt.value = String(idx);
      opt.textContent = obj.name;
      kbSelect.appendChild(opt);
    });
    if (prev) kbSelect.value = prev;
  }
}

function getFirstEditableMeshMaterial(obj) {
  let found = null;
  if (!obj) return null;
  obj.traverse((child) => {
    if (!found && child.isMesh && !child.userData.isWireOverlay && !child.userData.isLightProxy) {
      found = child.userData.originalMaterial || child.material;
    }
  });
  return found;
}

function syncTransformInputs() {
  const obj = state.selectedObject;
  document.getElementById("noSelectionTransform").classList.toggle("hidden", !!obj);
  document.getElementById("transformControlsWrap").classList.toggle("hidden", !obj);
  if (!obj) return;

  document.getElementById("inpPosX").value = obj.position.x.toFixed(2);
  document.getElementById("inpPosY").value = obj.position.y.toFixed(2);
  document.getElementById("inpPosZ").value = obj.position.z.toFixed(2);

  document.getElementById("inpRotX").value = THREE.MathUtils.radToDeg(obj.rotation.x).toFixed(1);
  document.getElementById("inpRotY").value = THREE.MathUtils.radToDeg(obj.rotation.y).toFixed(1);
  document.getElementById("inpRotZ").value = THREE.MathUtils.radToDeg(obj.rotation.z).toFixed(1);

  document.getElementById("inpSclX").value = obj.scale.x.toFixed(2);
  document.getElementById("inpSclY").value = obj.scale.y.toFixed(2);
  document.getElementById("inpSclZ").value = obj.scale.z.toFixed(2);

  const stats = countObjectStats(obj);
  obj.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(obj);
  const size = box.isEmpty() ? new THREE.Vector3() : box.getSize(new THREE.Vector3());

  statSelectedName.textContent = obj.name;
  statTriangles.textContent = stats.triangles.toLocaleString("en-US");
  statVertices.textContent = stats.vertices.toLocaleString("en-US");
  statDims.textContent = `${size.x.toFixed(2)} × ${size.y.toFixed(2)} × ${size.z.toFixed(2)}`;
  statAttrs.textContent = obj.isPointLight ? "Light Source" : `${stats.hasUV ? "UV ✓" : "No UV"} • ${stats.hasNormal ? "Norm ✓" : "No Norm"}`;
  statGround.textContent = box.isEmpty() ? "-" : `minY = ${box.min.y.toFixed(3)}m`;

  if (obj.isPointLight) {
    statAreaVol.textContent = "-";
    statTopology.textContent = "Light Emitter";
  } else {
    if (!obj.userData.cachedTopo || stats.triangles <= 40000) {
      obj.userData.cachedTopo = computeObjectTopologyMetrics(obj);
    }
    const t = obj.userData.cachedTopo;
    statAreaVol.textContent = `${t.areaM2.toFixed(2)} m² / ${Math.round(t.volumeCm3).toLocaleString("en-US")} cm³`;
    statTopology.textContent = t.topologySkipped
      ? `Hi-Poly (${stats.triangles.toLocaleString("en-US")})`
      : (t.isWatertight ? "Watertight ✓" : `${t.openEdges} open • ${t.nonManifoldEdges} non-man`);
  }
  statRig.textContent = obj.isPointLight ? "Point Light" : stats.hasSkin ? "Skinned / Rigged" : "Unrigged (Static)";
}

// ==================== MORPH TARGET / BLENDSHAPE INSPECTOR ====================
function collectMorphTargetEntries(root) {
  const map = new Map();
  if (!root || root.isPointLight) return [];
  root.traverse((c) => {
    if (!c.isMesh || !c.morphTargetDictionary || !c.morphTargetInfluences) return;
    for (const [name, idx] of Object.entries(c.morphTargetDictionary)) {
      if (!map.has(name)) map.set(name, []);
      map.get(name).push({ mesh: c, idx });
    }
  });
  return Array.from(map.entries());
}

function syncMorphTargetsUi() {
  const noneNote = document.getElementById("morphNoneNote");
  const ctrlWrap = document.getElementById("morphControlsWrap");
  const listEl = document.getElementById("morphSlidersList");
  if (!noneNote || !ctrlWrap || !listEl) return;

  const entries = collectMorphTargetEntries(state.selectedObject);
  if (!entries.length) {
    noneNote.classList.remove("hidden");
    ctrlWrap.classList.add("hidden");
    listEl.innerHTML = "";
    return;
  }

  noneNote.classList.add("hidden");
  ctrlWrap.classList.remove("hidden");
  listEl.innerHTML = "";
  entries.slice(0, 64).forEach(([name, targets]) => {
    const val = Number(targets[0].mesh.morphTargetInfluences[targets[0].idx] || 0);
    const group = document.createElement("div");
    group.className = "slider-group";
    const row = document.createElement("div");
    row.className = "row-between";
    const lbl = document.createElement("span");
    lbl.textContent = name;
    const code = document.createElement("code");
    code.textContent = val.toFixed(2);
    row.append(lbl, code);
    const range = document.createElement("input");
    range.type = "range";
    range.min = "0";
    range.max = "1";
    range.step = "0.01";
    range.value = String(val);
    range.addEventListener("input", () => {
      const next = parseFloat(range.value) || 0;
      code.textContent = next.toFixed(2);
      targets.forEach(({ mesh, idx }) => {
        mesh.morphTargetInfluences[idx] = next;
      });
    });
    group.append(row, range);
    listEl.appendChild(group);
  });
}

document.getElementById("btnResetMorphs")?.addEventListener("click", () => {
  const entries = collectMorphTargetEntries(state.selectedObject);
  entries.forEach(([, targets]) => {
    targets.forEach(({ mesh, idx }) => { mesh.morphTargetInfluences[idx] = 0; });
  });
  syncMorphTargetsUi();
  showToast("Expressions / blendshapes reset");
});

function syncInspectorAll() {
  syncTransformInputs();
  syncMorphTargetsUi();
  const obj = state.selectedObject;
  const isLight = Boolean(obj?.isPointLight);
  const mat = !isLight ? getFirstEditableMeshMaterial(obj) : null;

  document.getElementById("noSelectionMaterial").classList.toggle("hidden", Boolean(mat || isLight));
  document.getElementById("materialControlsWrap").classList.toggle("hidden", !mat);
  document.getElementById("lightControlsWrap").classList.toggle("hidden", !isLight);

  if (mat) {
    if (mat.color) document.getElementById("matColor").value = "#" + mat.color.getHexString();
    const rough = typeof mat.roughness === "number" ? mat.roughness : 1;
    const metal = typeof mat.metalness === "number" ? mat.metalness : 0;
    document.getElementById("matRoughness").value = rough;
    document.getElementById("valRoughness").textContent = rough.toFixed(2);
    document.getElementById("matMetalness").value = metal;
    document.getElementById("valMetalness").textContent = metal.toFixed(2);
    if (mat.emissive) document.getElementById("matEmissive").value = "#" + mat.emissive.getHexString();
    const emInt = typeof mat.emissiveIntensity === "number" ? mat.emissiveIntensity : 0;
    document.getElementById("matEmissiveInt").value = emInt;
    document.getElementById("valEmissiveInt").textContent = emInt.toFixed(2);
    const opa = typeof mat.opacity === "number" ? mat.opacity : 1;
    document.getElementById("matOpacity").value = opa;
    document.getElementById("valOpacity").textContent = opa.toFixed(2);
    document.getElementById("matFlat").checked = Boolean(mat.flatShading);
  } else if (isLight) {
    document.getElementById("lightColor").value = "#" + obj.color.getHexString();
    document.getElementById("lightIntensity").value = obj.intensity;
    document.getElementById("valLightInt").textContent = obj.intensity.toFixed(1);
  }

  const modEligible = Boolean(obj?.isMesh && obj.userData.modifiers);
  document.getElementById("modifiersControlsWrap").classList.toggle("hidden", !modEligible);
  const editableMesh = resolveSingleEditableMesh(obj);
  ["btnMeshSubdivide", "btnMeshSmooth", "btnMeshMirrorX", "btnMeshFlipNorm", "btnMeshCenterPivot"].forEach((id) => {
    const b = document.getElementById(id);
    if (b) b.disabled = !editableMesh;
  });
  const modNote = document.getElementById("modGuardNote");
  if (!obj) {
    modNote.textContent = translate(state.lang, "modDefault");
  } else if (!modEligible) {
    modNote.textContent = translate(state.lang, "modDisabled", { name: obj.name });
  } else {
    modNote.textContent = translate(state.lang, "modActive", { name: obj.name });
    const mods = obj.userData.modifiers;
    document.getElementById("modTwist").value = mods.twist;
    document.getElementById("valModTwist").textContent = `${mods.twist}°`;
    document.getElementById("modTaper").value = mods.taper;
    document.getElementById("valModTaper").textContent = mods.taper.toFixed(2);
    document.getElementById("modNoise").value = mods.noise;
    document.getElementById("valModNoise").textContent = mods.noise.toFixed(2);
    document.getElementById("modSpherify").value = mods.spherify;
    document.getElementById("valModSpherify").textContent = mods.spherify.toFixed(2);
  }
}

// ==================== ENGINE PREFLIGHT AUDIT & CODE BRIDGE ====================
function refreshEngineAudit() {
  const targetObj = state.selectedObject || heroCharacterObject;
  const profileKey = document.getElementById("engineProfileSelect").value;
  const metaBox = document.getElementById("engineMetaBox");
  const listEl = document.getElementById("engineChecklist");

  if (!targetObj) {
    metaBox.textContent = "No active mesh object.";
    listEl.innerHTML = "";
    return;
  }

  const stats = countObjectStats(targetObj);
  targetObj.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(targetObj);
  const size = box.isEmpty() ? new THREE.Vector3() : box.getSize(new THREE.Vector3());
  const minY = box.isEmpty() ? 0 : box.min.y;
  const topo = targetObj.isPointLight ? null : (targetObj.userData.cachedTopo || computeObjectTopologyMetrics(targetObj));

  const { profile, checks } = evaluateEngineCompatibility(profileKey, stats, size, minY, topo);
  metaBox.innerHTML = `<strong>${profile.upAxis}</strong> • ${profile.unit} • ${profile.forward}<br/>Recommended: <strong>${profile.recommendedFormats}</strong>`;
  listEl.innerHTML = "";
  checks.forEach((chk) => {
    const li = document.createElement("li");
    li.className = chk.level;
    li.textContent = chk.text;
    listEl.appendChild(li);
  });
}

function refreshCodeBridge() {
  const key = document.getElementById("codeEngineSelect").value;
  const meta = ENGINE_META[key] || ENGINE_META["three-js"];
  document.getElementById("codeLangBadge").textContent = meta.lang;
  document.getElementById("codeExtBadge").textContent = meta.ext;
  document.getElementById("codePreviewBox").textContent = generateEngineCode(key, {
    file: state.activeCharacterFile,
    camPos: camera.position,
    camTarget: orbit.target,
    exposure: renderer.toneMappingExposure,
    ambient: hemiLight.intensity,
    sun: keyLight.intensity,
    bgHex: "#" + scene.background.getHexString(),
    turntable: state.turntable,
    turntableSpeed: state.turntableSpeed,
  });
}

function refreshEngineAndCodeIfVisible() {
  if (!document.getElementById("tab-code").classList.contains("hidden")) {
    refreshEngineAudit();
    refreshCodeBridge();
  }
}

function runMultiFormatExport(format, scope = "selected") {
  if (format === "glb" || format === "gltf") {
    const isBin = format === "glb";
    scheduleHeavyTask(`Exporting .${format.toUpperCase()}...`, () => {
      exportAsGLTF(
        state.sceneObjects,
        state.selectedObject,
        scope,
        isBin,
        () => showToast(`Exported .${format.toUpperCase()}!`, "success"),
        (err) => showToast(`Export failed: ${err?.message || "Unknown"}`, "error")
      );
    });
  } else if (format === "obj") {
    scheduleHeavyTask("Exporting .OBJ...", () => {
      try {
        exportAsOBJ(state.sceneObjects, state.selectedObject, scope);
        showToast("Exported .OBJ!", "success");
      } catch (err) {
        showToast(`Export OBJ failed: ${err.message}`, "error");
      }
    });
  } else if (format === "stl") {
    scheduleHeavyTask("Exporting Binary .STL...", () => {
      try {
        exportAsSTL(state.sceneObjects, state.selectedObject, scope);
        showToast("Exported Binary .STL!", "success");
      } catch (err) {
        showToast(`Export STL failed: ${err.message}`, "error");
      }
    });
  } else if (format === "ply") {
    scheduleHeavyTask("Exporting Binary .PLY...", () => {
      exportAsPLY(state.sceneObjects, state.selectedObject, scope, () => showToast("Exported .PLY!", "success"));
    });
  } else if (format === "usdz") {
    scheduleHeavyTask("Exporting .USDZ...", async () => {
      try {
        await exportAsUSDZ(state.sceneObjects, state.selectedObject, scope);
        showToast("Exported .USDZ!", "success");
      } catch (err) {
        showToast(`Export USDZ failed: ${err.message}`, "error");
      }
    });
  }
}

// ==================== CAMERA BOOKMARKS, QUAD-VIEW & PRESETS ====================
function renderBookmarkButtons() {
  const names = ["Cam A", "Cam B", "Cam C", "Cam D"];
  const emptyLbl = translate(state.lang, "emptySlot");
  document.querySelectorAll(".bm-load").forEach((btn) => {
    const idx = Number(btn.dataset.slot);
    const saved = state.bookmarks[idx];
    btn.textContent = saved ? `${names[idx]} ✓` : `${names[idx]} (${emptyLbl})`;
    btn.classList.toggle("accent", Boolean(saved));
  });
}

function saveCameraBookmark(slotIdx) {
  state.bookmarks[slotIdx] = { pos: camera.position.toArray(), target: orbit.target.toArray() };
  renderBookmarkButtons();
  showToast(`Saved ${String.fromCharCode(65 + slotIdx)}`, "success");
}

function loadCameraBookmark(slotIdx) {
  const bm = state.bookmarks[slotIdx];
  if (!bm) return showToast(`Bookmark ${String.fromCharCode(65 + slotIdx)}: ${translate(state.lang, "emptySlot")}`, "info");
  startCameraTween(new THREE.Vector3(...bm.pos), new THREE.Vector3(...bm.target));
}

function toggleQuadView() {
  if (!state.quadView && state.paintMode) setPaintMode(false);
  state.quadView = !state.quadView;
  document.getElementById("quadOverlay").classList.toggle("hidden", !state.quadView);
  document.getElementById("btnQuadView").classList.toggle("active", state.quadView);
  axisCanvas.classList.toggle("hidden", state.quadView);
  transformControls.enabled = !state.quadView;
  transformHelper.visible = !state.quadView && !recState.active && Boolean(state.selectedObject);
  if (!state.quadView) {
    renderer.setScissorTest(false);
    resizeViewport();
  }
}

function applyLightingPreset(name) {
  state.lighting = name;
  const presets = {
    studio: { hemi: [0xd9dce6, 0x261f1e, 0.58], key: [0xfff0df, 2.25, [2.4, 3.6, 2.8]], fill: [0xc2d4f2, 0.92], rim: [0xffe1c8, 1.85], rim2: [0xa5c0f0, 0.95], env: 0.65 },
    daylight: { hemi: [0xffffff, 0x45526c, 0.95], key: [0xfffdf7, 2.6, [3.0, 4.2, 3.0]], fill: [0xcfe6ff, 1.25], rim: [0xe6f2ff, 1.15], rim2: [0xdbe8ff, 0.65], env: 0.78 },
    dramatic: { hemi: [0x90a8d8, 0x11131a, 0.28], key: [0xffeed8, 2.75, [2.8, 3.4, 1.5]], fill: [0x3d5c94, 0.42], rim: [0x58b8ff, 3.1], rim2: [0xffa970, 1.1], env: 0.32 },
    sunset: { hemi: [0xffcfb0, 0x2c2238, 0.58], key: [0xff9e5e, 2.5, [3.2, 2.2, 2.4]], fill: [0x93a8ff, 0.78], rim: [0xffcb82, 2.15], rim2: [0xf0d6c2, 0.85], env: 0.48 },
  };
  const p = presets[name] || presets.studio;
  hemiLight.color.setHex(p.hemi[0]);
  hemiLight.groundColor.setHex(p.hemi[1]);
  hemiLight.intensity = p.hemi[2];
  keyLight.color.setHex(p.key[0]);
  keyLight.intensity = p.key[1];
  keyLight.position.set(...p.key[2]);
  fillLight.color.setHex(p.fill[0]);
  fillLight.intensity = p.fill[1];
  rimLight.color.setHex(p.rim[0]);
  rimLight.intensity = p.rim[1];
  rimLight2.color.setHex(p.rim2[0]);
  rimLight2.intensity = p.rim2[1];
  scene.environmentIntensity = p.env;
  syncBackdropFromColor(scene.background);

  document.getElementById("worldAmbient").value = p.hemi[2];
  document.getElementById("valWorldAmbient").textContent = p.hemi[2].toFixed(2);
  document.getElementById("worldSun").value = p.key[1];
  document.getElementById("valWorldSun").textContent = p.key[1].toFixed(2);
  document.getElementById("worldEnvInt").value = p.env;
  document.getElementById("valEnvInt").textContent = p.env.toFixed(2);

  document.querySelectorAll("#lightingGroup .chip").forEach((c) => c.classList.toggle("active", c.dataset.light === name));
  refreshEngineAndCodeIfVisible();
}

function setEcoMode(enabled) {
  state.ecoMode = enabled;
  renderer.setPixelRatio(enabled ? 1 : Math.min(window.devicePixelRatio, 2));
  const wantShadows = document.getElementById("worldShadows").checked;
  renderer.shadowMap.enabled = !enabled && wantShadows;
  shadowCatcher.visible = renderer.shadowMap.enabled;
  hudEcoBadge.classList.toggle("hidden", !enabled);
  resizeViewport();
  showToast(enabled ? "Eco Mode ON (1x, Shadows OFF)" : "Eco Mode OFF (High Quality)");
}

function applyCameraPreset(presetName, instant = false) {
  state.cameraPreset = presetName;
  const presets = {
    hero: { pos: [1.25, 1.32, 2.75], target: [0, 0.96, 0] },
    front: { pos: [0, 1.12, 3.1], target: [0, 0.96, 0] },
    left: { pos: [-3.1, 1.12, 0], target: [0, 0.96, 0] },
    right: { pos: [3.1, 1.12, 0], target: [0, 0.96, 0] },
    top: { pos: [0, 4.4, 0.01], target: [0, 0.96, 0] },
    back: { pos: [0, 1.15, -3.1], target: [0, 0.96, 0] },
    portrait: { pos: [0.22, 1.56, 1.25], target: [0, 1.44, 0] },
  };
  const p = presets[presetName] || presets.hero;
  const posVec = new THREE.Vector3(...p.pos);
  const tgtVec = new THREE.Vector3(...p.target);

  if (instant) {
    cameraTween.active = false;
    camera.position.copy(posVec);
    orbit.target.copy(tgtVec);
    orbit.update();
  } else {
    startCameraTween(posVec, tgtVec);
  }

  document.querySelectorAll("#cameraGroup .seg-btn").forEach((b) => b.classList.toggle("active", b.dataset.cam === presetName));
  updateHudText();
}

function updateHudText() {
  const modeLabel = {
    pbr: "Material PBR",
    toon: "Anime Toon",
    clay: "Clay Matte",
    matcap: `MatCap (${state.matcapPreset})`,
    normal: "Normal Map",
    uv: "UV Checker",
    wireframe: "Wireframe",
  }[state.shading];
  const camLabel = {
    hero: "Hero 3/4",
    front: "Front",
    left: "Left",
    right: "Right",
    top: "Top",
    back: "Back",
    portrait: "Close-Up",
  }[state.cameraPreset];
  hudActiveMode.textContent = `${modeLabel} • ${camLabel}`;
}

// ==================== 360° TURNTABLE VIDEO RECORDER ====================
const recState = { active: false, targetObj: null, recorder: null, stream: null, chunks: [], elapsed: 0, duration: 6.0, startRotY: 0, prevHelpers: null };

function getActiveAssetSlug() {
  const raw = state.selectedObject?.name || "animax_asset";
  return raw.toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_|_$/g, "") || "animax_asset";
}

function toggleTurntableRecording() {
  if (recState.active) return stopTurntableRecording();
  if (typeof MediaRecorder === "undefined" || typeof canvas.captureStream !== "function") {
    return showToast("MediaRecorder unsupported in this browser", "error");
  }
  const target = heroCharacterObject || state.selectedObject;
  if (!target) return showToast("No model to record", "error");

  const mimeType = MediaRecorder.isTypeSupported("video/webm;codecs=vp9")
    ? "video/webm;codecs=vp9"
    : MediaRecorder.isTypeSupported("video/webm") ? "video/webm" : "";
  if (!mimeType) return showToast("video/webm codec unavailable", "error");

  recState.prevHelpers = { boundsVis: exactBoundsBox.visible, gizmoVis: transformHelper.visible };
  exactBoundsBox.visible = false;
  transformHelper.visible = false;
  state.turntable = false;
  document.getElementById("turntableToggle").checked = false;

  recState.chunks = [];
  recState.elapsed = 0;
  recState.targetObj = target;
  recState.startRotY = target.rotation.y;
  recState.active = true;

  const stream = canvas.captureStream(30);
  recState.stream = stream;
  const recorder = new MediaRecorder(stream, { mimeType, videoBitsPerSecond: 6_000_000 });
  recorder.ondataavailable = (e) => { if (e.data?.size > 0) recState.chunks.push(e.data); };
  recorder.onstop = () => {
    const blob = new Blob(recState.chunks, { type: "video/webm" });
    if (blob.size > 0) {
      downloadBlob(blob, `${getActiveAssetSlug()}_turntable_360_${Date.now()}.webm`);
      showToast("Saved turntable .webm!", "success");
    }
    recState.chunks = [];
    if (recState.stream) {
      recState.stream.getTracks().forEach((track) => track.stop());
      recState.stream = null;
    }
  };

  recState.recorder = recorder;
  recorder.start();
  document.getElementById("recBanner").classList.remove("hidden");
  document.getElementById("recordBtn").classList.add("recording");
  document.getElementById("recordBtn").textContent = translate(state.lang, "btn.stop");
}

function stopTurntableRecording() {
  if (!recState.active) return;
  recState.active = false;
  const target = recState.targetObj || heroCharacterObject || state.selectedObject;
  if (target) target.rotation.y = recState.startRotY;
  recState.targetObj = null;

  if (recState.prevHelpers) {
    exactBoundsBox.visible = recState.prevHelpers.boundsVis && Boolean(state.selectedObject);
    transformHelper.visible = !state.quadView && Boolean(state.selectedObject) && recState.prevHelpers.gizmoVis;
    recState.prevHelpers = null;
  }
  if (recState.recorder && recState.recorder.state !== "inactive") {
    recState.recorder.stop();
  } else if (recState.stream) {
    recState.stream.getTracks().forEach((track) => track.stop());
    recState.stream = null;
  }
  recState.recorder = null;

  document.getElementById("recBanner").classList.add("hidden");
  document.getElementById("recordBtn").classList.remove("recording");
  document.getElementById("recordBtn").textContent = "Rec 360°";
}

// ==================== CAPTURE & PROJECT SAVE/LOAD ====================
function getExportRenderContext() {
  return { renderer, scene, camera, canvas, exactBoundsBox, transformHelper, sceneObjects: state.sceneObjects };
}

function triggerPngCapture() {
  const preset = document.getElementById("exportPreset").value;
  let targetW = canvas.clientWidth;
  let targetH = canvas.clientHeight;
  if (preset !== "viewport") {
    const [w, h] = preset.split("x").map(Number);
    targetW = w;
    targetH = h;
  }
  const filename = `${getActiveAssetSlug()}_${state.shading}_${state.cameraPreset}_${targetW}x${targetH}.png`;
  return captureCanvasPng(getExportRenderContext(), targetW, targetH, filename).then(() => {
    if (state.quadView) resizeViewport();
  });
}

async function triggerTurnaroundPack() {
  const prevPreset = state.cameraPreset;
  const prevTurntable = state.turntable;
  const prevRotY = heroCharacterObject ? heroCharacterObject.rotation.y : 0;
  state.turntable = false;
  if (heroCharacterObject) heroCharacterObject.rotation.y = 0;

  const views = ["hero", "front", "left", "back"];
  showToast("Generating 4-View Turnaround Pack...");
  for (const view of views) {
    applyCameraPreset(view, true);
    await new Promise((r) => setTimeout(r, 80));
    await captureCanvasPng(getExportRenderContext(), 1920, 1080, `${getActiveAssetSlug()}_turnaround_${view}_1920x1080.png`);
  }
  if (heroCharacterObject) heroCharacterObject.rotation.y = prevRotY;
  state.turntable = prevTurntable;
  applyCameraPreset(prevPreset, true);
  if (state.quadView) resizeViewport();
  showToast("4-View Turnaround Pack downloaded!", "success");
}

function triggerModelSheet() {
  scheduleHeavyTask("Rendering 4-in-1 Model Sheet (1920×1080)...", async () => {
    const prevTurntable = state.turntable;
    const prevRotY = heroCharacterObject ? heroCharacterObject.rotation.y : 0;
    state.turntable = false;
    if (heroCharacterObject) heroCharacterObject.rotation.y = 0;

    await renderFourInOneModelSheet(
      getExportRenderContext(),
      applyCameraPreset,
      setShadingMode,
      state.cameraPreset,
      state.shading
    );

    if (heroCharacterObject) heroCharacterObject.rotation.y = prevRotY;
    state.turntable = prevTurntable;
    if (state.quadView) resizeViewport();
    showToast("Saved 4-in-1 Model Sheet PNG!", "success");
  });
}

function saveStudioSetupJSON() {
  const payload = {
    version: "3.1",
    activeCharacterFile: state.activeCharacterFile,
    shading: state.shading,
    matcapPreset: state.matcapPreset,
    lighting: state.lighting,
    exposure: renderer.toneMappingExposure,
    envIntensity: scene.environmentIntensity,
    background: "#" + scene.background.getHexString(),
    ambientIntensity: hemiLight.intensity,
    sunIntensity: keyLight.intensity,
    pedestalVisible: pedestalGroup.visible,
    gridVisible: gridHelper.visible,
    showBounds: state.showBounds,
    showRuler: state.showRuler,
    wireOverlay: state.wireOverlay,
    worldShadows: document.getElementById("worldShadows").checked,
    bookmarks: state.bookmarks,
    uiTheme: state.uiTheme,
    camera: { pos: camera.position.toArray(), target: orbit.target.toArray() },
    objects: state.sceneObjects
      .filter((o) => o.userData.isHeroCharacter || o.userData.isPedestal || o.userData.primitiveType === "pointlight" || ["cube", "sphere", "cylinder", "plane", "torus"].includes(o.userData.primitiveType))
      .map((obj) => {
        const entry = {
          name: obj.name,
          kind: obj.userData.primitiveType,
          position: obj.position.toArray(),
          rotation: [obj.rotation.x, obj.rotation.y, obj.rotation.z],
          scale: obj.scale.toArray(),
          visible: obj.visible,
        };
        if (obj.isPointLight) entry.light = { color: "#" + obj.color.getHexString(), intensity: obj.intensity };
        return entry;
      }),
  };
  downloadBlob(new Blob([JSON.stringify(payload, null, 2)], { type: "application/json" }), "animax-studio-setup.json");
  showToast("Saved studio setup (.json)", "success");
}

function loadStudioSetupJSON(file) {
  const reader = new FileReader();
  reader.onload = (e) => {
    try {
      const data = JSON.parse(e.target.result);
      if (data.background) {
        scene.background.set(data.background);
        syncBackdropFromColor(scene.background);
        document.getElementById("worldBg").value = data.background;
      }
      if (data.lighting) applyLightingPreset(data.lighting);
      if (data.matcapPreset) {
        state.matcapPreset = data.matcapPreset;
        document.querySelectorAll("#matcapGroup .chip").forEach((c) => c.classList.toggle("active", c.dataset.matcap === data.matcapPreset));
      }
      if (typeof data.exposure === "number") {
        renderer.toneMappingExposure = data.exposure;
        document.getElementById("worldExposure").value = data.exposure;
        document.getElementById("valExposure").textContent = data.exposure.toFixed(2);
      }
      if (typeof data.envIntensity === "number") {
        scene.environmentIntensity = data.envIntensity;
        document.getElementById("worldEnvInt").value = data.envIntensity;
        document.getElementById("valEnvInt").textContent = data.envIntensity.toFixed(2);
      }
      if (typeof data.ambientIntensity === "number") {
        hemiLight.intensity = data.ambientIntensity;
        document.getElementById("worldAmbient").value = data.ambientIntensity;
        document.getElementById("valWorldAmbient").textContent = data.ambientIntensity.toFixed(2);
      }
      if (typeof data.sunIntensity === "number") {
        keyLight.intensity = data.sunIntensity;
        document.getElementById("worldSun").value = data.sunIntensity;
        document.getElementById("valWorldSun").textContent = data.sunIntensity.toFixed(2);
      }
      if (typeof data.pedestalVisible === "boolean") {
        pedestalGroup.visible = data.pedestalVisible;
        document.getElementById("pedestalToggle").checked = data.pedestalVisible;
      }
      if (typeof data.gridVisible === "boolean") {
        gridHelper.visible = data.gridVisible;
        document.getElementById("gridToggle").checked = data.gridVisible;
      }
      if (typeof data.showBounds === "boolean") setToggleState("showBounds", "boundsToggle", "btnBounds", data.showBounds, refreshSelectionHelpers);
      if (typeof data.showRuler === "boolean") setToggleState("showRuler", "rulerToggle", "btnRuler", data.showRuler, (v) => { scaleRulerGroup.visible = v; });
      if (typeof data.wireOverlay === "boolean") {
        state.wireOverlay = data.wireOverlay;
        document.getElementById("wireOverlayToggle").checked = data.wireOverlay;
        if (!data.shading) state.sceneObjects.forEach(applyShadingToObject);
      }
      if (typeof data.worldShadows === "boolean") {
        document.getElementById("worldShadows").checked = data.worldShadows;
        renderer.shadowMap.enabled = !state.ecoMode && data.worldShadows;
        shadowCatcher.visible = renderer.shadowMap.enabled;
      }
      if (Array.isArray(data.bookmarks) && data.bookmarks.length === 4) {
        state.bookmarks = data.bookmarks;
        renderBookmarkButtons();
      }
      if (data.shading) setShadingMode(data.shading);
      if (data.uiTheme) {
        state.uiTheme = { ...state.uiTheme, ...data.uiTheme };
        applyUiTheme(state.uiTheme);
        syncThemeModalInputs();
      }
      if (data.camera?.pos && data.camera?.target) startCameraTween(new THREE.Vector3(...data.camera.pos), new THREE.Vector3(...data.camera.target));

      if (recState.active) stopTurntableRecording();
      if (state.mode === "edit") exitEditMode();
      if (state.paintMode) setPaintMode(false);
      isolatePrevVis = null;
      state.undoStack = [];
      state.redoStack = [];
      if (state.selectedObject && !state.selectedObject.userData.isHeroCharacter && !state.selectedObject.userData.isPedestal) {
        selectObject(heroCharacterObject || null);
      }
      state.sceneObjects.filter((o) => !o.userData.isHeroCharacter && !o.userData.isPedestal).forEach((o) => {
        scene.remove(o);
        disposeObjectTree(o);
      });
      state.sceneObjects = state.sceneObjects.filter((o) => o.userData.isHeroCharacter || o.userData.isPedestal);

      (data.objects || []).forEach((item) => {
        let target = null;
        if (item.kind === "hero") target = heroCharacterObject;
        else if (item.kind === "pedestal") target = pedestalGroup;
        else if (item.kind) target = createPrimitive(item.kind, item.name, true);
        if (!target) return;
        target.name = item.name;
        target.position.fromArray(item.position);
        target.rotation.set(...item.rotation);
        target.scale.fromArray(item.scale);
        target.visible = item.visible !== false;
        if (target === pedestalGroup) document.getElementById("pedestalToggle").checked = target.visible;
        if (item.light && target.isPointLight) {
          target.color.set(item.light.color);
          target.intensity = item.light.intensity;
        }
      });
      recomputeCachedSceneStats();
      renderOutliner();
      syncInspectorAll();
      refreshEngineAndCodeIfVisible();
      showToast("Loaded studio setup!", "success");
    } catch (err) {
      showToast(`Invalid JSON: ${err.message}`, "error");
    }
  };
  reader.readAsText(file);
}

// ==================== 2D REFERENCE OVERLAY & DRAG-DROP ====================
function loadReferenceImage(file) {
  if (!file || !file.type.startsWith("image/")) return showToast("Choose PNG / JPG / WebP image", "error");
  if (state.refObjectUrl) URL.revokeObjectURL(state.refObjectUrl);
  state.refObjectUrl = URL.createObjectURL(file);
  refOverlayImg.src = state.refObjectUrl;
  refOverlayImg.style.opacity = document.getElementById("refOpacity").value;
  refOverlayImg.classList.remove("hidden");
  showToast(`Reference loaded: ${file.name}`, "success");
}

function clearReferenceImage() {
  if (state.refObjectUrl) {
    URL.revokeObjectURL(state.refObjectUrl);
    state.refObjectUrl = null;
  }
  refOverlayImg.src = "";
  refOverlayImg.classList.add("hidden");
}

let dragCounter = 0;
const dropZoneBanner = document.getElementById("dropZoneBanner");

viewportWrap.addEventListener("dragenter", (e) => {
  e.preventDefault();
  dragCounter += 1;
  dropZoneBanner.classList.remove("hidden");
});
viewportWrap.addEventListener("dragover", (e) => e.preventDefault());
viewportWrap.addEventListener("dragleave", () => {
  dragCounter = Math.max(0, dragCounter - 1);
  if (dragCounter === 0) dropZoneBanner.classList.add("hidden");
});
viewportWrap.addEventListener("drop", (e) => {
  e.preventDefault();
  dragCounter = 0;
  dropZoneBanner.classList.add("hidden");
  const file = e.dataTransfer?.files?.[0];
  if (!file) return;
  const ext = file.name.split(".").pop().toLowerCase();
  if (ext === "hdr" || ext === "exr") loadCustomHdri(file);
  else if (file.type.startsWith("image/")) loadReferenceImage(file);
  else handleDisk3DImport(file);
});

// ==================== RESIZABLE INSPECTOR DIVIDER ====================
const inspectorSidebar = document.getElementById("inspectorSidebar");
const inspectorResizer = document.getElementById("inspectorResizer");
let isResizingInspector = false;

inspectorResizer.addEventListener("pointerdown", (e) => {
  isResizingInspector = true;
  inspectorResizer.classList.add("dragging");
  inspectorResizer.setPointerCapture(e.pointerId);
});

window.addEventListener("pointermove", (e) => {
  if (!isResizingInspector) return;
  const newWidth = Math.min(520, Math.max(260, window.innerWidth - e.clientX));
  inspectorSidebar.style.width = `${newWidth}px`;
  resizeViewport();
});

window.addEventListener("pointerup", () => {
  if (!isResizingInspector) return;
  isResizingInspector = false;
  inspectorResizer.classList.remove("dragging");
  saveUiLayoutState();
});

// ==================== VIEWPORT PICKING & VERTEX PAINTING ====================
let pointerDownPos = { x: 0, y: 0 };
let paintStrokeActive = false;
const raycaster = new THREE.Raycaster();
const pointer = new THREE.Vector2();

function setPaintMode(enabled) {
  state.paintMode = Boolean(enabled);
  const btn = document.getElementById("btnPaintMode");
  if (btn) {
    btn.classList.toggle("active", state.paintMode);
    btn.textContent = state.paintMode
      ? (state.lang === "en" ? "Paint Mode: ON (Click Mesh)" : "Paint Mode: AKTIF (Klik Mesh)")
      : translate(state.lang, "btn.paintMode");
  }
  orbit.enabled = !state.paintMode;
  canvas.style.cursor = state.paintMode ? "crosshair" : "default";
}

function paintMeshAtClientPos(clientX, clientY) {
  const target = state.selectedObject;
  if (!target || target.isPointLight) return;
  const rect = canvas.getBoundingClientRect();
  pointer.x = ((clientX - rect.left) / rect.width) * 2 - 1;
  pointer.y = -((clientY - rect.top) / rect.height) * 2 + 1;
  raycaster.setFromCamera(pointer, camera);

  const meshes = [];
  target.traverse((c) => {
    if (c.isMesh && !c.userData.isWireOverlay && !c.userData.isVertexHandle && !c.userData.isLightProxy) meshes.push(c);
  });
  const hits = raycaster.intersectObjects(meshes, false);
  if (hits.length > 0) {
    const colorHex = document.getElementById("paintColor").value;
    const radius = parseFloat(document.getElementById("paintRadius").value) || 0.22;
    paintVertexColorAtPoint(hits[0].object, hits[0].point, colorHex, radius);
  }
}

canvas.addEventListener("pointerdown", (e) => {
  pointerDownPos = { x: e.clientX, y: e.clientY };
  const startPaintObj = state.selectedObject;
  if (state.paintMode && e.button === 0 && !state.quadView && startPaintObj) {
    paintStrokeActive = true;
    paintMeshAtClientPos(e.clientX, e.clientY);
  }
});

canvas.addEventListener("pointermove", (e) => {
  if (state.paintMode && paintStrokeActive) {
    paintMeshAtClientPos(e.clientX, e.clientY);
  }
});

window.addEventListener("pointerup", () => {
  paintStrokeActive = false;
});

canvas.addEventListener("pointerup", (e) => {
  if (e.button !== 0 || state.quadView || state.paintMode) return;
  const dist = Math.hypot(e.clientX - pointerDownPos.x, e.clientY - pointerDownPos.y);
  if (dist > 5 || transformControls.dragging || performance.now() - lastGizmoDragEnd < 150) return;

  const rect = canvas.getBoundingClientRect();
  pointer.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
  pointer.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
  raycaster.setFromCamera(pointer, camera);

  if (state.mode === "edit") {
    const hits = raycaster.intersectObjects(state.vertexHandles, false);
    if (hits.length > 0) selectVertexHandle(hits[0].object);
    return;
  }

  const pickables = [];
  state.sceneObjects.forEach((obj) => {
    if (!obj.visible) return;
    if (obj.isPointLight && obj.children[0]) {
      pickables.push(obj.children[0]);
    } else {
      obj.traverse((child) => {
        if (child.isMesh && !child.userData.isWireOverlay && !child.userData.isVertexHandle) pickables.push(child);
      });
    }
  });

  const hits = raycaster.intersectObjects(pickables, false);
  if (hits.length === 0) return selectObject(null);

  let cur = hits[0].object;
  while (cur && !cur.userData.isSceneObject) cur = cur.parent;
  if (cur) selectObject(cur);
});

// ==================== UI EVENT BINDINGS ====================
document.querySelectorAll(".dropdown .menu-trigger").forEach((btn) => {
  btn.addEventListener("click", (e) => {
    e.stopPropagation();
    const parent = btn.closest(".dropdown");
    const wasOpen = parent.classList.contains("open");
    document.querySelectorAll(".dropdown").forEach((d) => d.classList.remove("open"));
    if (!wasOpen) parent.classList.add("open");
  });
});
window.addEventListener("click", () => {
  document.querySelectorAll(".dropdown").forEach((d) => d.classList.remove("open"));
});

const helpModal = document.getElementById("helpModal");
function openHelpModal() { helpModal.classList.remove("hidden"); }

const themeModal = document.getElementById("themeModal");
function syncThemeModalInputs() {
  const { preset, accent, panel, bg, density } = state.uiTheme;
  document.querySelectorAll("#themePresetGrid .chip").forEach((c) => {
    c.classList.toggle("active", c.dataset.theme === preset);
  });
  document.getElementById("themeAccentPicker").value = accent;
  document.getElementById("themePanelPicker").value = panel;
  document.getElementById("themeBgPicker").value = bg;
  document.getElementById("themeDensitySelect").value = String(density || "12");
}
function openThemeModal() {
  syncThemeModalInputs();
  themeModal.classList.remove("hidden");
}

document.querySelectorAll("[data-action]").forEach((btn) => {
  btn.addEventListener("click", () => {
    const act = btn.dataset.action;
    if (act === "new-scene") resetToStarterHumanoidScene();
    else if (act === "import-3d") document.getElementById("fileImport3d").click();
    else if (act === "load-hdri") document.getElementById("fileLoadHdri").click();
    else if (act === "load-ref") document.getElementById("fileLoadRef").click();
    else if (act.startsWith("export-")) runMultiFormatExport(act.replace("export-", ""), document.getElementById("exportScopeSelect").value);
    else if (act === "save-json") saveStudioSetupJSON();
    else if (act === "load-json") document.getElementById("fileLoadJson").click();
    else if (act === "render-png") runPngCaptureWithToast();
    else if (act === "model-sheet") triggerModelSheet();
    else if (act === "render-pack") triggerTurnaroundPack();
    else if (act === "record-turntable") toggleTurntableRecording();
    else if (act === "frame-selected") frameSelectedObject();
    else if (act === "quad-view") toggleQuadView();
    else if (act === "open-help") openHelpModal();
  });
});

document.querySelectorAll("[data-add]").forEach((btn) => btn.addEventListener("click", () => createPrimitive(btn.dataset.add)));
document.querySelectorAll("[data-cam-menu]").forEach((btn) => btn.addEventListener("click", () => applyCameraPreset(btn.dataset.camMenu)));

const fileImportInput = document.getElementById("fileImport3d");
fileImportInput.accept = SUPPORTED_IMPORT_ACCEPT;
fileImportInput.addEventListener("change", (e) => { if (e.target.files[0]) handleDisk3DImport(e.target.files[0]); e.target.value = ""; });
document.getElementById("fileLoadJson").addEventListener("change", (e) => { if (e.target.files[0]) loadStudioSetupJSON(e.target.files[0]); e.target.value = ""; });
document.getElementById("fileLoadRef").addEventListener("change", (e) => { if (e.target.files[0]) loadReferenceImage(e.target.files[0]); e.target.value = ""; });
document.getElementById("fileLoadHdri").addEventListener("change", (e) => { if (e.target.files[0]) loadCustomHdri(e.target.files[0]); e.target.value = ""; });

document.getElementById("langSelect").addEventListener("change", (e) => {
  state.lang = e.target.value;
  applyDomTranslations(state.lang);
  renderBookmarkButtons();
  syncInspectorAll();
});

document.getElementById("shadingGroup").addEventListener("click", (e) => {
  const btn = e.target.closest("[data-shading]");
  if (btn) setShadingMode(btn.dataset.shading);
});
document.getElementById("cameraGroup").addEventListener("click", (e) => {
  const btn = e.target.closest("[data-cam]");
  if (btn) applyCameraPreset(btn.dataset.cam);
});

function runPngCaptureWithToast() {
  triggerPngCapture()
    .then(() => showToast("PNG Snapshot saved!", "success"))
    .catch((err) => showToast(`PNG capture failed: ${err?.message || err}`, "error"));
}

document.getElementById("ecoModeToggle").addEventListener("change", (e) => setEcoMode(e.target.checked));
document.getElementById("captureBtn").addEventListener("click", runPngCaptureWithToast);
document.getElementById("sheetBtn").addEventListener("click", triggerModelSheet);
document.getElementById("recordBtn").addEventListener("click", toggleTurntableRecording);
document.getElementById("btnStopRec").addEventListener("click", stopTurntableRecording);
document.getElementById("helpBtn").addEventListener("click", openHelpModal);
document.getElementById("helpModalClose").addEventListener("click", () => helpModal.classList.add("hidden"));
helpModal.querySelector(".modal-backdrop").addEventListener("click", () => helpModal.classList.add("hidden"));

document.getElementById("themeBtn").addEventListener("click", openThemeModal);
document.getElementById("themeModalClose").addEventListener("click", () => themeModal.classList.add("hidden"));
themeModal.querySelector(".modal-backdrop").addEventListener("click", () => themeModal.classList.add("hidden"));
document.getElementById("themePresetGrid").addEventListener("click", (e) => {
  const chip = e.target.closest("[data-theme]");
  if (!chip) return;
  const presetKey = chip.dataset.theme;
  const p = THEME_PRESETS[presetKey] || THEME_PRESETS.blender;
  state.uiTheme = { ...state.uiTheme, preset: presetKey, accent: p.accent, panel: p.panel, bg: p.bg };
  applyUiTheme(state.uiTheme);
  syncThemeModalInputs();
  const targetBg = p.isLight ? "#d8dde6" : "#141517";
  scene.background.set(targetBg);
  document.getElementById("worldBg").value = targetBg;
  syncBackdropFromColor(scene.background);
  document.querySelectorAll("#bgGroup .chip").forEach((c) => c.classList.toggle("active", c.dataset.bg === targetBg));
});
document.getElementById("themeAccentPicker").addEventListener("input", (e) => {
  state.uiTheme.accent = e.target.value;
  applyUiTheme(state.uiTheme);
});
document.getElementById("themePanelPicker").addEventListener("input", (e) => {
  state.uiTheme.panel = e.target.value;
  applyUiTheme(state.uiTheme);
});
document.getElementById("themeBgPicker").addEventListener("input", (e) => {
  state.uiTheme.bg = e.target.value;
  applyUiTheme(state.uiTheme);
});
document.getElementById("themeDensitySelect").addEventListener("change", (e) => {
  state.uiTheme.density = e.target.value;
  applyUiTheme(state.uiTheme);
});
document.getElementById("btnResetTheme").addEventListener("click", () => {
  const def = THEME_PRESETS.blender;
  state.uiTheme = { preset: "blender", accent: def.accent, panel: def.panel, bg: def.bg, density: "12" };
  applyUiTheme(state.uiTheme);
  syncThemeModalInputs();
  showToast("UI Theme reset to default", "info");
});

document.getElementById("toggleSidebarBtn").addEventListener("click", () => inspectorSidebar.classList.toggle("open"));

function setTransformTool(tool) {
  transformControls.setMode(tool);
  document.querySelectorAll("[data-tool]").forEach((b) => b.classList.toggle("active", b.dataset.tool === tool));
}
document.querySelectorAll("[data-tool]").forEach((btn) => btn.addEventListener("click", () => setTransformTool(btn.dataset.tool)));
let transformSpace = "world";
document.getElementById("btnSpaceToggle").addEventListener("click", (e) => {
  transformSpace = transformSpace === "world" ? "local" : "world";
  transformControls.setSpace(transformSpace);
  document.getElementById("labelSpaceShort").textContent = transformSpace === "world" ? "WLD" : "LCL";
  e.currentTarget.classList.toggle("active", transformSpace === "local");
  showToast(`Transform Space: ${transformSpace === "world" ? "World" : "Local"}`);
});

// Blender/Unreal-style horizontal drag scrubbing on X/Y/Z labels
document.querySelectorAll(".xyz span").forEach((labelEl) => {
  const input = labelEl.nextElementSibling;
  if (!input || input.tagName !== "INPUT") return;
  labelEl.title = "Drag left/right to scrub (hold Shift for fine control)";
  labelEl.addEventListener("pointerdown", (e) => {
    const scrubObj = state.selectedObject;
    if (!scrubObj) return;
    e.preventDefault();
    const startX = e.clientX;
    const startVal = parseFloat(input.value) || 0;
    const step = parseFloat(input.step) || 0.05;
    const before = captureTransform(scrubObj);
    let moved = false;

    const onMove = (ev) => {
      if (state.selectedObject !== scrubObj) return;
      const dx = ev.clientX - startX;
      if (Math.abs(dx) > 1) moved = true;
      const mult = ev.shiftKey ? 0.1 : 1.0;
      const next = startVal + dx * step * 0.25 * mult;
      input.value = step >= 1 ? next.toFixed(1) : next.toFixed(2);
      input.dispatchEvent(new Event("input", { bubbles: true }));
    };

    const onUp = () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      if (moved) {
        pushUndo({
          type: "transform",
          object: scrubObj,
          before,
          after: captureTransform(scrubObj),
        });
        syncTransformInputs();
        refreshEngineAndCodeIfVisible();
      }
    };

    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
  });
});

document.getElementById("btnModeToggle").addEventListener("click", toggleEditMode);
document.getElementById("btnExitEdit").addEventListener("click", exitEditMode);
document.getElementById("btnFrame").addEventListener("click", frameSelectedObject);
document.getElementById("btnQuadView").addEventListener("click", toggleQuadView);

document.getElementById("btnSnap").addEventListener("click", (e) => {
  state.snapEnabled = !state.snapEnabled;
  transformControls.setTranslationSnap(state.snapEnabled ? 0.25 : null);
  transformControls.setRotationSnap(state.snapEnabled ? THREE.MathUtils.degToRad(15) : null);
  transformControls.setScaleSnap(state.snapEnabled ? 0.1 : null);
  e.currentTarget.classList.toggle("active", state.snapEnabled);
  showToast(`Snap to Grid: ${state.snapEnabled ? "ON" : "OFF"}`);
});

document.getElementById("btnRuler").addEventListener("click", () => setToggleState("showRuler", "rulerToggle", "btnRuler", !state.showRuler, (v) => { scaleRulerGroup.visible = v; }));
document.getElementById("rulerToggle").addEventListener("change", (e) => setToggleState("showRuler", "rulerToggle", "btnRuler", e.target.checked, (v) => { scaleRulerGroup.visible = v; }));
document.getElementById("btnBounds").addEventListener("click", () => setToggleState("showBounds", "boundsToggle", "btnBounds", !state.showBounds, refreshSelectionHelpers));
document.getElementById("boundsToggle").addEventListener("change", (e) => setToggleState("showBounds", "boundsToggle", "btnBounds", e.target.checked, refreshSelectionHelpers));

document.getElementById("btnDuplicate").addEventListener("click", duplicateSelectedObject);
document.getElementById("btnDelete").addEventListener("click", deleteSelectedObject);
document.getElementById("btnUndo").addEventListener("click", undo);
document.getElementById("btnRedo").addEventListener("click", redo);

const UI_STATE_KEY = "animax_ui_state_v1";

function loadUiLayoutState() {
  try {
    return JSON.parse(localStorage.getItem(UI_STATE_KEY) || "{}") || {};
  } catch {
    return {};
  }
}

function saveUiLayoutState(patch = {}) {
  try {
    const prev = loadUiLayoutState();
    const openMap = {};
    document.querySelectorAll(".tabs-body details.card-mini").forEach((d, idx) => {
      openMap[idx] = d.open;
    });
    const next = {
      ...prev,
      width: inspectorSidebar.style.width || prev.width || "",
      sections: openMap,
      ...patch,
    };
    localStorage.setItem(UI_STATE_KEY, JSON.stringify(next));
  } catch {
    // Ignore storage quota errors
  }
}

function switchInspectorTab(tabKey, persist = true) {
  document.querySelectorAll(".tab-btn").forEach((tBtn) => tBtn.classList.toggle("active", tBtn.dataset.tab === tabKey));
  document.querySelectorAll(".tab-panel").forEach((p) => p.classList.add("hidden"));
  const panel = document.getElementById(`tab-${tabKey}`);
  if (panel) panel.classList.remove("hidden");
  if (tabKey === "code") {
    refreshEngineAudit();
    refreshCodeBridge();
  }
  if (persist) saveUiLayoutState({ activeTab: tabKey });
}

document.querySelectorAll(".tabs-body details.card-mini").forEach((d) => {
  d.addEventListener("toggle", () => saveUiLayoutState());
});

(() => {
  const saved = loadUiLayoutState();
  if (saved.width) inspectorSidebar.style.width = saved.width;
  if (saved.sections && typeof saved.sections === "object") {
    document.querySelectorAll(".tabs-body details.card-mini").forEach((d, idx) => {
      if (typeof saved.sections[idx] === "boolean") d.open = saved.sections[idx];
    });
  }
  if (saved.activeTab) switchInspectorTab(saved.activeTab, false);
})();

document.querySelectorAll(".tab-btn").forEach((tab) => {
  tab.addEventListener("click", () => switchInspectorTab(tab.dataset.tab));
});

function spawnPrefabObject(prefabKey, skipUndo = false) {
  const heightVal = Number(document.getElementById("prefabScale")?.value || 1.7);
  const detailVal = Number(document.getElementById("prefabDetail")?.value || 1.0);
  const poseVal = document.getElementById("humanoidPoseSelect")?.value || "apose";
  let root;
  if (prefabKey === "humanoid") {
    root = createHumanoidBlockout({ height: heightVal, bulk: detailVal, headRatio: 1.0, pose: poseVal });
  } else if (prefabKey === "sword") {
    root = createModularSword({ bladeLength: heightVal * 0.52, bladeWidth: 0.08 * detailVal, guardWidth: 0.28 * detailVal });
  } else if (prefabKey === "tree") {
    root = createStylizedTree({ height: heightVal * 1.1, canopyClusters: Math.round(detailVal * 4) });
  } else {
    root = createStylizedRock({ radius: heightVal * 0.28, detail: detailVal >= 1.2 ? 3 : 2, irregularity: 0.24 * detailVal });
  }
  const suffix = String(state.objectCounter++).padStart(3, "0");
  root.name = `${root.name}.${suffix}`;
  root.userData.isSceneObject = true;
  root.userData.primitiveType = prefabKey;
  root.traverse((child) => {
    if (child.isMesh) initBaseGeometryData(child);
  });
  if (heroCharacterObject) root.position.set(0.85, 0, 0);
  snapObjectToFloor(root);
  registerSceneObject(root, { skipUndo, toastMsg: skipUndo ? null : `Created ${root.name}` });
  return root;
}

document.getElementById("btnDecimateLod").addEventListener("click", decimateSelectedLod);
document.getElementById("btnRestoreLod").addEventListener("click", restoreOriginalLod);
document.getElementById("engineProfileSelect").addEventListener("change", refreshEngineAudit);
document.getElementById("btnRunEngineExport").addEventListener("click", () => {
  runMultiFormatExport(document.getElementById("exportFormatSelect").value, document.getElementById("exportScopeSelect").value);
});

document.getElementById("matcapGroup").addEventListener("click", (e) => {
  const chip = e.target.closest("[data-matcap]");
  if (!chip) return;
  state.matcapPreset = chip.dataset.matcap;
  document.querySelectorAll("#matcapGroup .chip").forEach((c) => c.classList.toggle("active", c === chip));
  setShadingMode("matcap");
});

document.getElementById("animSelect").addEventListener("change", (e) => selectAnimationClip(Number(e.target.value), state.animPlaying));
document.getElementById("btnAnimPlay").addEventListener("click", () => {
  if (!state.animAction) return;
  state.animPlaying = !state.animPlaying;
  state.animAction.paused = !state.animPlaying;
});
document.getElementById("btnAnimReset").addEventListener("click", () => {
  if (!state.animAction) return;
  state.animAction.time = 0;
  state.animAction.paused = true;
  state.animPlaying = false;
  state.animMixer?.update(0);
  document.getElementById("animScrub").value = "0";
  document.getElementById("valAnimTime").textContent = "0.00s";
});
document.getElementById("animScrub").addEventListener("input", (e) => {
  if (!state.animAction || !state.animMixer) return;
  state.animPlaying = false;
  state.animAction.paused = true;
  state.animAction.time = Number(e.target.value);
  state.animMixer.update(0);
  document.getElementById("valAnimTime").textContent = `${Number(e.target.value).toFixed(2)}s`;
});

document.getElementById("btnLoadHdri").addEventListener("click", () => document.getElementById("fileLoadHdri").click());
document.getElementById("btnResetHdri").addEventListener("click", resetEnvironmentToDefault);

document.getElementById("codeEngineSelect").addEventListener("change", refreshCodeBridge);
document.getElementById("btnCopyCode").addEventListener("click", async () => {
  const code = document.getElementById("codePreviewBox").textContent;
  try {
    await navigator.clipboard.writeText(code);
    showToast("Code copied!", "success");
  } catch {
    showToast("Copy manually from the code box", "info");
  }
});
document.getElementById("btnDownloadCode").addEventListener("click", () => {
  const key = document.getElementById("codeEngineSelect").value;
  const meta = ENGINE_META[key] || ENGINE_META["three-js"];
  const code = document.getElementById("codePreviewBox").textContent;
  const dlName = `${getActiveAssetSlug()}_${key}${meta.ext}`;
  downloadBlob(new Blob([code], { type: "text/plain;charset=utf-8" }), dlName);
  showToast(`Downloaded ${dlName}`, "success");
});

document.getElementById("bookmarkGrid").addEventListener("click", (e) => {
  const saveBtn = e.target.closest(".bm-save");
  if (saveBtn) return saveCameraBookmark(Number(saveBtn.dataset.slot));
  const loadBtn = e.target.closest(".bm-load");
  if (loadBtn) loadCameraBookmark(Number(loadBtn.dataset.slot));
});

["Pos", "Rot", "Scl"].forEach((prop) => {
  ["X", "Y", "Z"].forEach((axis) => {
    const inp = document.getElementById(`inp${prop}${axis}`);
    let beforeSnap = null;
    inp.addEventListener("focus", () => {
      if (state.selectedObject) beforeSnap = captureTransform(state.selectedObject);
    });
    inp.addEventListener("input", (e) => {
      const obj = state.selectedObject;
      if (!obj) return;
      const val = parseFloat(e.target.value);
      if (Number.isNaN(val)) return;
      const key = axis.toLowerCase();
      if (prop === "Pos") obj.position[key] = val;
      else if (prop === "Rot") obj.rotation[key] = THREE.MathUtils.degToRad(val);
      else if (prop === "Scl") obj.scale[key] = Math.max(0.01, val);
      refreshSelectionHelpers();
    });
    inp.addEventListener("change", () => {
      const obj = state.selectedObject;
      if (obj && beforeSnap) {
        pushUndo({ type: "transform", object: obj, before: beforeSnap, after: captureTransform(obj) });
        beforeSnap = captureTransform(obj);
      }
      syncTransformInputs();
      refreshEngineAndCodeIfVisible();
    });
  });
});

document.getElementById("btnResetTransform").addEventListener("click", () => {
  const obj = state.selectedObject;
  if (!obj) return;
  const before = captureTransform(obj);
  obj.position.set(0, 0, 0);
  obj.rotation.set(0, 0, 0);
  obj.scale.set(1, 1, 1);
  if (obj.userData.isHeroCharacter) snapObjectToFloor(obj);
  pushUndo({ type: "transform", object: obj, before, after: captureTransform(obj) });
  refreshSelectionHelpers();
  syncTransformInputs();
  refreshEngineAndCodeIfVisible();
});

document.getElementById("btnSnapFloor").addEventListener("click", () => {
  const obj = state.selectedObject;
  if (!obj) return;
  const before = captureTransform(obj);
  snapObjectToFloor(obj);
  pushUndo({ type: "transform", object: obj, before, after: captureTransform(obj) });
  refreshSelectionHelpers();
  syncTransformInputs();
  refreshEngineAndCodeIfVisible();
  showToast("Snapped to floor");
});

function updateSelectedMeshesMaterial(fn) {
  const obj = state.selectedObject;
  if (!obj) return;
  obj.traverse((child) => {
    if (child.isMesh && !child.userData.isWireOverlay && !child.userData.isLightProxy) {
      const mat = child.userData.originalMaterial || child.material;
      if (mat) fn(mat);
    }
  });
}

document.getElementById("matColor").addEventListener("input", (e) => updateSelectedMeshesMaterial((m) => m.color?.set(e.target.value)));
document.getElementById("matRoughness").addEventListener("input", (e) => {
  const v = parseFloat(e.target.value);
  document.getElementById("valRoughness").textContent = v.toFixed(2);
  updateSelectedMeshesMaterial((m) => { if ("roughness" in m) m.roughness = v; });
});
document.getElementById("matMetalness").addEventListener("input", (e) => {
  const v = parseFloat(e.target.value);
  document.getElementById("valMetalness").textContent = v.toFixed(2);
  updateSelectedMeshesMaterial((m) => { if ("metalness" in m) m.metalness = v; });
});
document.getElementById("matEmissive").addEventListener("input", (e) => updateSelectedMeshesMaterial((m) => m.emissive?.set(e.target.value)));
document.getElementById("matEmissiveInt").addEventListener("input", (e) => {
  const v = parseFloat(e.target.value);
  document.getElementById("valEmissiveInt").textContent = v.toFixed(2);
  updateSelectedMeshesMaterial((m) => { if ("emissiveIntensity" in m) m.emissiveIntensity = v; });
});
document.getElementById("matOpacity").addEventListener("input", (e) => {
  const v = parseFloat(e.target.value);
  document.getElementById("valOpacity").textContent = v.toFixed(2);
  updateSelectedMeshesMaterial((m) => { m.opacity = v; m.transparent = v < 1; m.needsUpdate = true; });
});
document.getElementById("matFlat").addEventListener("change", (e) => updateSelectedMeshesMaterial((m) => { m.flatShading = e.target.checked; m.needsUpdate = true; }));
document.getElementById("wireOverlayToggle").addEventListener("change", (e) => {
  state.wireOverlay = e.target.checked;
  state.sceneObjects.forEach(applyShadingToObject);
});

document.getElementById("lightColor").addEventListener("input", (e) => { if (state.selectedObject?.isPointLight) state.selectedObject.color.set(e.target.value); });
document.getElementById("lightIntensity").addEventListener("input", (e) => {
  const v = parseFloat(e.target.value);
  document.getElementById("valLightInt").textContent = v.toFixed(1);
  if (state.selectedObject?.isPointLight) state.selectedObject.intensity = v;
});

document.getElementById("turntableToggle").addEventListener("change", (e) => { state.turntable = e.target.checked; });
document.getElementById("turntableSpeed").addEventListener("input", (e) => {
  state.turntableSpeed = Number(e.target.value);
  document.getElementById("valTurntableSpeed").textContent = state.turntableSpeed.toFixed(1);
});
document.getElementById("pedestalToggle").addEventListener("change", (e) => {
  pedestalGroup.visible = e.target.checked;
  if (heroCharacterObject) {
    snapObjectToFloor(heroCharacterObject);
    if (state.selectedObject === heroCharacterObject) refreshSelectionHelpers();
  }
  renderOutliner();
});
document.getElementById("gridToggle").addEventListener("change", (e) => {
  gridHelper.visible = e.target.checked;
});

document.getElementById("btnLoadRef").addEventListener("click", () => document.getElementById("fileLoadRef").click());
document.getElementById("btnClearRef").addEventListener("click", () => {
  clearReferenceImage();
  showToast("Reference image cleared");
});
document.getElementById("refOpacity").addEventListener("input", (e) => {
  const v = parseFloat(e.target.value);
  document.getElementById("valRefOpacity").textContent = v.toFixed(2);
  refOverlayImg.style.opacity = String(v);
});

["Twist", "Taper", "Noise", "Spherify"].forEach((modName) => {
  document.getElementById(`mod${modName}`).addEventListener("input", (e) => {
    const mesh = state.selectedObject;
    if (!mesh?.userData.modifiers) return;
    const key = modName.toLowerCase();
    const v = parseFloat(e.target.value);
    mesh.userData.modifiers[key] = v;
    document.getElementById(`valMod${modName}`).textContent = key === "twist" ? `${v}°` : v.toFixed(2);
    applyModifiersToSelected();
  });
});

document.getElementById("btnModApply").addEventListener("click", () => {
  if (state.selectedObject?.isMesh) {
    state.selectedObject.userData.cachedTopo = null;
    initBaseGeometryData(state.selectedObject);
    recomputeCachedSceneStats();
    refreshSelectionHelpers();
    syncInspectorAll();
    refreshEngineAndCodeIfVisible();
    showToast("Modifiers applied!", "success");
  }
});
document.getElementById("btnModReset").addEventListener("click", () => {
  const mesh = state.selectedObject;
  if (!mesh?.userData.modifiers) return;
  mesh.userData.modifiers = { twist: 0, taper: 0, noise: 0, spherify: 0 };
  applyModifiersToSelected();
  syncInspectorAll();
  showToast("Geometry reset");
});

document.getElementById("softEditRadius").addEventListener("input", (e) => {
  state.softEditRadius = parseFloat(e.target.value) || 0;
  document.getElementById("valSoftRadius").textContent = `${state.softEditRadius.toFixed(2)}m`;
});

function runMeshModelingOp(opFn, successLabel) {
  const mesh = resolveSingleEditableMesh(state.selectedObject);
  if (!mesh) return showToast("Select a single Mesh object", "error");
  if (state.mode === "edit") exitEditMode();
  const res = opFn(mesh);
  if (res && res.ok === false) return showToast(res.reason, "error");
  recomputeCachedSceneStats();
  refreshSelectionHelpers();
  syncInspectorAll();
  refreshEngineAndCodeIfVisible();
  showToast(typeof successLabel === "function" ? successLabel(res) : successLabel, "success");
}

document.getElementById("btnMeshSubdivide").addEventListener("click", () =>
  runMeshModelingOp(subdivideMeshGeometry, (r) => `Subdivided (${r.tris.toLocaleString()} tris)`)
);
document.getElementById("btnMeshSmooth").addEventListener("click", () =>
  runMeshModelingOp((m) => laplacianSmoothMesh(m, 0.45), "Applied Laplacian Smooth")
);
document.getElementById("btnMeshMirrorX").addEventListener("click", () =>
  runMeshModelingOp(mirrorMeshX, "Mirrored geometry on X")
);
document.getElementById("btnMeshFlipNorm").addEventListener("click", () =>
  runMeshModelingOp(flipMeshNormals, "Flipped triangle normals")
);
document.getElementById("btnMeshCenterPivot").addEventListener("click", () =>
  runMeshModelingOp(centerMeshPivot, "Centered pivot to bounding box")
);
document.getElementById("btnMeshAutoUv").addEventListener("click", () => {
  const obj = state.selectedObject;
  if (!obj || obj.isPointLight) return showToast("Select a mesh object", "error");
  if (state.mode === "edit") exitEditMode();
  const count = applyAutoBoxUvProjection(obj, 1.0);
  recomputeCachedSceneStats();
  syncInspectorAll();
  refreshEngineAndCodeIfVisible();
  showToast(`Auto Box UV projected on ${count} mesh(es)`, "success");
});

document.getElementById("paintRadius").addEventListener("input", (e) => {
  document.getElementById("valPaintRadius").textContent = `${Number(e.target.value).toFixed(2)}m`;
});
document.getElementById("btnPaintMode").addEventListener("click", () => {
  if (!state.selectedObject || state.selectedObject.isPointLight) return showToast("Select a mesh first", "error");
  setPaintMode(!state.paintMode);
});
document.getElementById("btnPaintFill").addEventListener("click", () => {
  const obj = state.selectedObject;
  if (!obj || obj.isPointLight) return showToast("Select a mesh first", "error");
  fillObjectVertexColor(obj, document.getElementById("paintColor").value);
  showToast("Filled vertex colors", "success");
});
document.getElementById("btnPaintClear").addEventListener("click", () => {
  const obj = state.selectedObject;
  if (!obj || obj.isPointLight) return showToast("Select a mesh first", "error");
  clearObjectVertexColors(obj);
  showToast("Cleared vertex colors", "info");
});

function runKitbashAction(kind) {
  const objA = state.selectedObject;
  const targetIdx = parseInt(document.getElementById("kitbashTargetSelect").value, 10);
  const objB = Number.isInteger(targetIdx) ? state.sceneObjects[targetIdx] : null;
  if (!objA || objA.isPointLight) return showToast("Select a mesh object first", "error");
  if (!objB || objB === objA || objB.isPointLight) return showToast("Choose another mesh in 'Combine With'", "error");

  try {
    let resultMesh;
    if (kind === "join") {
      resultMesh = joinObjectsIntoMesh([objA, objB], `Joined_${String(state.objectCounter++).padStart(3, "0")}`);
    } else {
      resultMesh = performCsgBoolean(objA, objB, kind);
      resultMesh.name = `${resultMesh.name}.${String(state.objectCounter++).padStart(3, "0")}`;
      initBaseGeometryData(resultMesh);
    }
    resultMesh.userData.isSceneObject = true;
    resultMesh.userData.primitiveType = kind;
    registerSceneObject(resultMesh, { toastMsg: `Created ${resultMesh.name}` });
    refreshEngineAndCodeIfVisible();
  } catch (err) {
    showToast(err?.message || "Kitbash failed", "error");
  }
}

document.getElementById("btnKitbashJoin").addEventListener("click", () => runKitbashAction("join"));
document.getElementById("btnCsgUnion").addEventListener("click", () => runKitbashAction("union"));
document.getElementById("btnCsgSubtract").addEventListener("click", () => runKitbashAction("subtract"));
document.getElementById("btnCsgIntersect").addEventListener("click", () => runKitbashAction("intersect"));
document.getElementById("btnNormalizeScale").addEventListener("click", () => {
  const obj = state.selectedObject;
  if (!obj || obj.isPointLight) return showToast("Select a mesh object", "error");
  if (!normalizeObjectHeight(obj, 1.7)) return;
  snapObjectToFloor(obj);
  refreshSelectionHelpers();
  syncInspectorAll();
  refreshEngineAndCodeIfVisible();
  showToast("Normalized height to 1.70m", "success");
});
document.getElementById("pbrPresetGroup").addEventListener("click", (e) => {
  const chip = e.target.closest("[data-pbr]");
  if (!chip) return;
  const key = chip.dataset.pbr;
  document.querySelectorAll("#pbrPresetGroup .chip").forEach((c) => c.classList.toggle("active", c === chip));
  const map = {
    matte: { rough: 0.85, metal: 0.0, em: 0.0 },
    metal: { rough: 0.24, metal: 0.92, em: 0.0 },
    ceramic: { rough: 0.12, metal: 0.05, em: 0.0 },
    neon: { rough: 0.35, metal: 0.0, em: 1.6 },
  };
  const cfg = map[key] || map.matte;
  updateSelectedMeshesMaterial((m) => {
    if ("roughness" in m) m.roughness = cfg.rough;
    if ("metalness" in m) m.metalness = cfg.metal;
    if ("emissiveIntensity" in m) m.emissiveIntensity = cfg.em;
    if (key === "neon" && m.emissive && m.color) m.emissive.copy(m.color);
  });
  syncInspectorAll();
});

document.getElementById("lightingGroup").addEventListener("click", (e) => {
  const chip = e.target.closest("[data-light]");
  if (chip) applyLightingPreset(chip.dataset.light);
});
document.getElementById("worldExposure").addEventListener("input", (e) => {
  const v = parseFloat(e.target.value);
  renderer.toneMappingExposure = v;
  document.getElementById("valExposure").textContent = v.toFixed(2);
  refreshEngineAndCodeIfVisible();
});
document.getElementById("worldEnvInt").addEventListener("input", (e) => {
  const v = parseFloat(e.target.value);
  scene.environmentIntensity = v;
  document.getElementById("valEnvInt").textContent = v.toFixed(2);
});
document.getElementById("worldAmbient").addEventListener("input", (e) => {
  const v = parseFloat(e.target.value);
  hemiLight.intensity = v;
  document.getElementById("valWorldAmbient").textContent = v.toFixed(2);
  refreshEngineAndCodeIfVisible();
});
document.getElementById("worldSun").addEventListener("input", (e) => {
  const v = parseFloat(e.target.value);
  keyLight.intensity = v;
  document.getElementById("valWorldSun").textContent = v.toFixed(2);
  refreshEngineAndCodeIfVisible();
});
document.getElementById("worldBg").addEventListener("input", (e) => {
  scene.background.set(e.target.value);
  syncBackdropFromColor(scene.background);
  refreshEngineAndCodeIfVisible();
});
document.getElementById("bgGroup").addEventListener("click", (e) => {
  const chip = e.target.closest("[data-bg]");
  if (!chip) return;
  scene.background.set(chip.dataset.bg);
  syncBackdropFromColor(scene.background);
  document.getElementById("worldBg").value = chip.dataset.bg;
  document.querySelectorAll("#bgGroup .chip").forEach((c) => c.classList.toggle("active", c === chip));
  refreshEngineAndCodeIfVisible();
});
document.getElementById("worldShadows").addEventListener("change", (e) => {
  if (state.ecoMode && e.target.checked) {
    e.target.checked = false;
    return showToast("Disable Eco Mode to enable Shadows", "info");
  }
  renderer.shadowMap.enabled = e.target.checked;
  shadowCatcher.visible = e.target.checked;
});

const texModal = document.getElementById("texModal");
document.getElementById("textureGrid").addEventListener("click", (e) => {
  const card = e.target.closest(".tex-card");
  if (!card) return;
  document.getElementById("texModalTitle").textContent = card.dataset.label || "Texture Preview";
  document.getElementById("texModalImg").src = `./${card.dataset.tex}`;
  texModal.classList.remove("hidden");
});
document.getElementById("texModalClose").addEventListener("click", () => texModal.classList.add("hidden"));
texModal.querySelector(".modal-backdrop").addEventListener("click", () => texModal.classList.add("hidden"));

// ==================== ISOLATE SELECTED (/) ====================
let isolatePrevVis = null;
function toggleIsolateSelected() {
  if (isolatePrevVis) {
    state.sceneObjects.forEach((obj) => {
      if (isolatePrevVis.has(obj)) obj.visible = isolatePrevVis.get(obj);
    });
    isolatePrevVis = null;
    recomputeCachedSceneStats();
    renderOutliner();
    showToast("Isolate OFF: restored scene visibility");
    return;
  }
  const target = state.selectedObject;
  if (!target) return showToast("Select an object to isolate", "error");
  isolatePrevVis = new Map();
  state.sceneObjects.forEach((obj) => {
    isolatePrevVis.set(obj, obj.visible);
    if (obj !== target && !obj.isPointLight) obj.visible = false;
  });
  target.visible = true;
  recomputeCachedSceneStats();
  renderOutliner();
  frameSelectedObject();
  showToast(`Isolate ON: ${target.name} (press / to exit)`);
}

// ==================== COMMAND PALETTE (Ctrl+K) ====================
const cmdModal = document.getElementById("cmdModal");
const cmdSearch = document.getElementById("cmdSearch");
const cmdList = document.getElementById("cmdList");
let cmdFiltered = [];
let cmdActiveIdx = 0;

const COMMANDS = [
  { label: "Add Humanoid Blockout", cat: "Create", run: () => spawnPrefabObject("humanoid") },
  { label: "Add Modular Sword", cat: "Create", run: () => spawnPrefabObject("sword") },
  { label: "Add Stylized Tree", cat: "Create", run: () => spawnPrefabObject("tree") },
  { label: "Add Stylized Rock", cat: "Create", run: () => spawnPrefabObject("rock") },
  { label: "Add Cube", cat: "Add", run: () => document.querySelector('[data-add="cube"]')?.click() },
  { label: "Add UV Sphere", cat: "Add", run: () => document.querySelector('[data-add="sphere"]')?.click() },
  { label: "Add Cylinder", cat: "Add", run: () => document.querySelector('[data-add="cylinder"]')?.click() },
  { label: "Add Torus", cat: "Add", run: () => document.querySelector('[data-add="torus"]')?.click() },
  { label: "Add Point Light", cat: "Light", run: () => document.querySelector('[data-add="pointlight"]')?.click() },
  { label: "Frame Selected (F)", cat: "View", run: () => frameSelectedObject() },
  { label: "Toggle Isolate Selected (/)", cat: "View", run: () => toggleIsolateSelected() },
  { label: "Toggle Quad-View (Ctrl+Alt+Q)", cat: "View", run: () => toggleQuadView() },
  { label: "Camera: Hero 3/4", cat: "Camera", run: () => applyCameraPreset("hero") },
  { label: "Camera: Front (1)", cat: "Camera", run: () => applyCameraPreset("front") },
  { label: "Camera: Right (3)", cat: "Camera", run: () => applyCameraPreset("right") },
  { label: "Camera: Top (7)", cat: "Camera", run: () => applyCameraPreset("top") },
  { label: "Tool: Move (G)", cat: "Tool", run: () => setTransformTool("translate") },
  { label: "Tool: Rotate (R)", cat: "Tool", run: () => setTransformTool("rotate") },
  { label: "Tool: Scale (S)", cat: "Tool", run: () => setTransformTool("scale") },
  { label: "Toggle Edit Mode (Tab)", cat: "Tool", run: () => toggleEditMode() },
  { label: "Toggle World / Local Space", cat: "Tool", run: () => document.getElementById("btnSpaceToggle").click() },
  { label: "Snap Selected to Floor", cat: "Transform", run: () => document.getElementById("btnSnapFloor").click() },
  { label: "Duplicate Selected (Shift+D)", cat: "Object", run: () => duplicateSelectedObject() },
  { label: "Delete Selected (X)", cat: "Object", run: () => deleteSelectedObject() },
  { label: "Subdivide Mesh (1->4)", cat: "Mesh", run: () => document.getElementById("btnMeshSubdivide").click() },
  { label: "Smooth Mesh", cat: "Mesh", run: () => document.getElementById("btnMeshSmooth").click() },
  { label: "Auto Box UV Projection", cat: "Mesh", run: () => document.getElementById("btnMeshAutoUv").click() },
  { label: "Center Pivot to Bounds", cat: "Mesh", run: () => document.getElementById("btnMeshCenterPivot").click() },
  { label: "Normalize Scale (1.70m)", cat: "Mesh", run: () => document.getElementById("btnNormalizeScale").click() },
  { label: "Shading: Material PBR", cat: "Shading", run: () => document.querySelector('[data-shading="pbr"]')?.click() },
  { label: "Shading: Clay", cat: "Shading", run: () => document.querySelector('[data-shading="clay"]')?.click() },
  { label: "Shading: MatCap", cat: "Shading", run: () => document.querySelector('[data-shading="matcap"]')?.click() },
  { label: "Shading: Wireframe", cat: "Shading", run: () => document.querySelector('[data-shading="wireframe"]')?.click() },
  { label: "Shading: Normal", cat: "Shading", run: () => document.querySelector('[data-shading="normal"]')?.click() },
  { label: "Shading: UV Checker", cat: "Shading", run: () => document.querySelector('[data-shading="uv"]')?.click() },
  { label: "Capture PNG Snapshot", cat: "Export", run: () => document.getElementById("captureBtn").click() },
  { label: "Render 4-in-1 Model Sheet", cat: "Export", run: () => document.getElementById("sheetBtn").click() },
  { label: "Export .GLB Binary", cat: "Export", run: () => document.querySelector('[data-action="export-glb"]')?.click() },
  { label: "Export .OBJ Wavefront", cat: "Export", run: () => document.querySelector('[data-action="export-obj"]')?.click() },
  { label: "Export .STL (3D Print)", cat: "Export", run: () => document.querySelector('[data-action="export-stl"]')?.click() },
  { label: "Customize UI Theme", cat: "UI", run: () => document.getElementById("themeBtn").click() },
  { label: "Keyboard Shortcuts (?)", cat: "Help", run: () => helpModal.classList.remove("hidden") },
  { label: "Undo (Ctrl+Z)", cat: "History", run: () => undo() },
  { label: "Redo (Ctrl+Y)", cat: "History", run: () => redo() },
];

function renderCommandPalette() {
  const q = cmdSearch.value.trim().toLowerCase();
  cmdFiltered = q ? COMMANDS.filter((c) => c.label.toLowerCase().includes(q) || c.cat.toLowerCase().includes(q)) : COMMANDS;
  if (cmdActiveIdx >= cmdFiltered.length) cmdActiveIdx = 0;
  cmdList.innerHTML = "";
  if (!cmdFiltered.length) {
    const empty = document.createElement("div");
    empty.className = "cmd-empty";
    empty.textContent = "No matching commands";
    cmdList.appendChild(empty);
    return;
  }
  cmdFiltered.forEach((cmd, idx) => {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = `cmd-item${idx === cmdActiveIdx ? " active" : ""}`;
    btn.innerHTML = `<span>${cmd.label}</span><span class="cmd-item-cat">${cmd.cat}</span>`;
    btn.addEventListener("mouseenter", () => {
      cmdActiveIdx = idx;
      cmdList.querySelectorAll(".cmd-item").forEach((el, i) => el.classList.toggle("active", i === idx));
    });
    btn.addEventListener("click", () => {
      closeCommandPalette();
      cmd.run();
    });
    cmdList.appendChild(btn);
  });
}

function openCommandPalette() {
  cmdModal.classList.remove("hidden");
  cmdSearch.value = "";
  cmdActiveIdx = 0;
  renderCommandPalette();
  setTimeout(() => cmdSearch.focus(), 10);
}

function closeCommandPalette() {
  cmdModal.classList.add("hidden");
}

document.getElementById("cmdBtn").addEventListener("click", openCommandPalette);
cmdModal.querySelector(".modal-backdrop").addEventListener("click", closeCommandPalette);
cmdSearch.addEventListener("input", () => {
  cmdActiveIdx = 0;
  renderCommandPalette();
});
cmdSearch.addEventListener("keydown", (e) => {
  if (e.key === "ArrowDown") {
    e.preventDefault();
    if (cmdFiltered.length) cmdActiveIdx = (cmdActiveIdx + 1) % cmdFiltered.length;
    renderCommandPalette();
    cmdList.querySelector(".cmd-item.active")?.scrollIntoView({ block: "nearest" });
  } else if (e.key === "ArrowUp") {
    e.preventDefault();
    if (cmdFiltered.length) cmdActiveIdx = (cmdActiveIdx - 1 + cmdFiltered.length) % cmdFiltered.length;
    renderCommandPalette();
    cmdList.querySelector(".cmd-item.active")?.scrollIntoView({ block: "nearest" });
  } else if (e.key === "Enter") {
    e.preventDefault();
    const chosen = cmdFiltered[cmdActiveIdx];
    if (chosen) {
      closeCommandPalette();
      chosen.run();
    }
  } else if (e.key === "Escape") {
    e.preventDefault();
    closeCommandPalette();
  }
});

window.addEventListener("keydown", (e) => {
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
    e.preventDefault();
    if (cmdModal.classList.contains("hidden")) openCommandPalette();
    else closeCommandPalette();
    return;
  }
  if (["INPUT", "TEXTAREA", "SELECT"].includes(document.activeElement?.tagName)) return;
  const key = e.key.toLowerCase();

  if (e.ctrlKey && e.altKey && key === "q") {
    e.preventDefault();
    toggleQuadView();
    return;
  }
  if (e.ctrlKey || e.metaKey) {
    if (key === "z" && e.shiftKey) { e.preventDefault(); redo(); }
    else if (key === "z") { e.preventDefault(); undo(); }
    else if (key === "y") { e.preventDefault(); redo(); }
    return;
  }
  if (e.shiftKey && key === "d") {
    e.preventDefault();
    duplicateSelectedObject();
    return;
  }
  if (e.key === "Escape") {
    helpModal.classList.add("hidden");
    themeModal.classList.add("hidden");
    closeCommandPalette();
    if (state.mode === "edit") exitEditMode();
    if (state.paintMode) setPaintMode(false);
    if (isolatePrevVis) toggleIsolateSelected();
    return;
  }
  if (e.key === "?" || (e.shiftKey && key === "/")) {
    helpModal.classList.toggle("hidden");
    return;
  }
  if (e.key === "/") {
    e.preventDefault();
    toggleIsolateSelected();
    return;
  }

  switch (key) {
    case "g": setTransformTool("translate"); break;
    case "r": if (state.mode !== "edit") setTransformTool("rotate"); break;
    case "s": if (state.mode !== "edit") setTransformTool("scale"); break;
    case "f": frameSelectedObject(); break;
    case "t":
      document.getElementById("toolbarLeft").classList.toggle("hidden");
      resizeViewport();
      break;
    case "n":
      inspectorSidebar.classList.toggle("hidden");
      inspectorResizer.classList.toggle("hidden");
      resizeViewport();
      break;
    case "tab": e.preventDefault(); toggleEditMode(); break;
    case "x":
    case "delete": if (state.mode !== "edit") deleteSelectedObject(); break;
    case "1": applyCameraPreset("front"); break;
    case "3": applyCameraPreset("right"); break;
    case "7": applyCameraPreset("top"); break;
  }
});

// ==================== QUAD-VIEW & RENDER LOOP ====================
function renderViewportFrame() {
  const w = viewportWrap.clientWidth;
  const h = viewportWrap.clientHeight;
  if (w <= 0 || h <= 0) return;

  if (!state.quadView) {
    renderer.setScissorTest(false);
    renderer.setViewport(0, 0, w, h);
    renderer.render(scene, camera);
    return;
  }

  const hw = Math.floor(w / 2);
  const hh = Math.floor(h / 2);
  const rw = Math.max(1, w - hw);
  const th = Math.max(1, h - hh);
  const halfH = Math.max(0.6, camera.position.distanceTo(orbit.target) * 0.42);
  const setOrthoAspect = (cam, pw, ph) => {
    const aspectW = halfH * (pw / Math.max(1, ph));
    cam.left = -aspectW;
    cam.right = aspectW;
    cam.top = halfH;
    cam.bottom = -halfH;
    cam.updateProjectionMatrix();
  };

  const tgt = orbit.target;
  orthoFront.position.set(tgt.x, tgt.y, tgt.z + 10);
  orthoFront.lookAt(tgt);
  orthoRight.position.set(tgt.x + 10, tgt.y, tgt.z);
  orthoRight.lookAt(tgt);
  orthoTop.position.set(tgt.x, tgt.y + 10, tgt.z + 0.001);
  orthoTop.lookAt(tgt);

  const prevAutoReset = renderer.info.autoReset;
  renderer.info.autoReset = false;
  renderer.info.reset();
  renderer.setScissorTest(true);

  camera.aspect = hw / th;
  camera.updateProjectionMatrix();
  renderer.setViewport(0, hh, hw, th);
  renderer.setScissor(0, hh, hw, th);
  renderer.render(scene, camera);

  setOrthoAspect(orthoFront, rw, th);
  renderer.setViewport(hw, hh, rw, th);
  renderer.setScissor(hw, hh, rw, th);
  renderer.render(scene, orthoFront);

  setOrthoAspect(orthoRight, hw, hh);
  renderer.setViewport(0, 0, hw, hh);
  renderer.setScissor(0, 0, hw, hh);
  renderer.render(scene, orthoRight);

  setOrthoAspect(orthoTop, rw, hh);
  renderer.setViewport(hw, 0, rw, hh);
  renderer.setScissor(hw, 0, rw, hh);
  renderer.render(scene, orthoTop);

  renderer.setScissorTest(false);
  renderer.info.autoReset = prevAutoReset;
}

function resizeViewport() {
  const w = viewportWrap.clientWidth;
  const h = viewportWrap.clientHeight;
  if (w <= 0 || h <= 0) return;
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
  renderer.setSize(w, h, false);
}
window.addEventListener("resize", resizeViewport);

const renderAxisGizmo = createAxisGizmo(axisCanvas, camera, (camName) => applyCameraPreset(camName));
const clock = new THREE.Clock();
let frameCount = 0;
let lastHudTime = performance.now();

function animate() {
  requestAnimationFrame(animate);
  const dt = Math.min(clock.getDelta(), 0.1);

  if (cameraTween.active) {
    cameraTween.elapsed += dt;
    const progress = Math.min(1, cameraTween.elapsed / cameraTween.duration);
    const ease = 1 - Math.pow(1 - progress, 3);
    camera.position.lerpVectors(cameraTween.startPos, cameraTween.endPos, ease);
    orbit.target.lerpVectors(cameraTween.startTarget, cameraTween.endTarget, ease);
    if (progress >= 1) cameraTween.active = false;
  }

  if (state.animMixer && state.animPlaying && state.animAction) {
    state.animMixer.update(dt);
    const clipLen = Math.max(0.01, state.animAction.getClip().duration);
    const curT = state.animAction.time % clipLen;
    document.getElementById("animScrub").value = String(curT);
    document.getElementById("valAnimTime").textContent = `${curT.toFixed(2)}s`;
  }

  if (recState.active) {
    recState.elapsed += dt;
    const progress = Math.min(1, recState.elapsed / recState.duration);
    const target = recState.targetObj || heroCharacterObject || state.selectedObject;
    if (target) target.rotation.y = recState.startRotY + progress * Math.PI * 2;
    document.getElementById("recProgressText").textContent = `Recording 360°... ${Math.round(progress * 100)}%`;
    if (progress >= 1) stopTurntableRecording();
  } else if (state.turntable) {
    const turnTarget = heroCharacterObject || state.selectedObject;
    if (turnTarget && !turnTarget.isPointLight && !turnTarget.userData.isPedestal) {
      turnTarget.rotation.y += dt * state.turntableSpeed;
      if (state.selectedObject === turnTarget && !transformControls.dragging && state.showBounds) {
        refreshSelectionHelpers();
      }
    }
  }

  orbit.update();
  renderViewportFrame();
  if (!state.quadView) renderAxisGizmo();

  frameCount += 1;
  const now = performance.now();
  if (now - lastHudTime >= 400) {
    const fps = Math.round((frameCount * 1000) / (now - lastHudTime));
    hudFps.textContent = String(fps);
    hudCalls.textContent = String(renderer.info.render.calls);
    hudTris.textContent = state.cachedTriCount.toLocaleString("en-US");
    hudVerts.textContent = state.cachedVertCount.toLocaleString("en-US");
    frameCount = 0;
    lastHudTime = now;
  }
}

function initCreateStudio() {
  let aiRefDataUrl = "";
  let lathePoints = LATHE_PRESETS.potion.map((p) => ({ ...p }));

  const previewImg = document.getElementById("previewAiRefImg");
  const statusEl = document.getElementById("ai3dStatusText");
  const envStatusEl = document.getElementById("ai3dEnvStatus");
  const latheCanvas = document.getElementById("lathePadCanvas");
  const lCtx = latheCanvas.getContext("2d");

  const redrawLathePad = () => {
    const w = latheCanvas.width;
    const h = latheCanvas.height;
    lCtx.clearRect(0, 0, w, h);
    lCtx.fillStyle = "#14161b";
    lCtx.fillRect(0, 0, w, h);
    lCtx.strokeStyle = "#38bdf8";
    lCtx.lineWidth = 1.5;
    lCtx.setLineDash([4, 3]);
    lCtx.beginPath();
    lCtx.moveTo(16, 8);
    lCtx.lineTo(16, h - 8);
    lCtx.stroke();
    lCtx.setLineDash([]);

    if (lathePoints.length >= 2) {
      const toX = (nx) => 16 + nx * (w - 32);
      const toY = (ny) => h - 10 - ny * (h - 20);
      lCtx.strokeStyle = "#e87d0d";
      lCtx.lineWidth = 2.5;
      lCtx.beginPath();
      lathePoints.forEach((pt, idx) => {
        if (idx === 0) lCtx.moveTo(toX(pt.x), toY(pt.y));
        else lCtx.lineTo(toX(pt.x), toY(pt.y));
      });
      lCtx.stroke();
      lCtx.fillStyle = "#fde68a";
      lathePoints.forEach((pt) => {
        lCtx.beginPath();
        lCtx.arc(toX(pt.x), toY(pt.y), 2.5, 0, Math.PI * 2);
        lCtx.fill();
      });
    }
  };

  redrawLathePad();

  let drawingLathe = false;
  const pushLathePointer = (evt) => {
    const rect = latheCanvas.getBoundingClientRect();
    const nx = Math.max(0, Math.min(0.62, (evt.clientX - rect.left - 16) / Math.max(1, rect.width - 32)));
    const ny = Math.max(0, Math.min(1.0, (rect.bottom - evt.clientY - 10) / Math.max(1, rect.height - 20)));
    lathePoints.push({ x: nx, y: ny });
    redrawLathePad();
  };

  latheCanvas.addEventListener("pointerdown", (e) => {
    drawingLathe = true;
    lathePoints = [];
    document.querySelectorAll("[data-lathe-preset]").forEach((b) => b.classList.remove("active"));
    pushLathePointer(e);
  });
  latheCanvas.addEventListener("pointermove", (e) => { if (drawingLathe) pushLathePointer(e); });
  window.addEventListener("pointerup", () => { drawingLathe = false; });

  document.querySelectorAll("[data-lathe-preset]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const key = btn.dataset.lathePreset;
      document.querySelectorAll("[data-lathe-preset]").forEach((b) => b.classList.toggle("active", b === btn));
      lathePoints = (LATHE_PRESETS[key] || LATHE_PRESETS.potion).map((p) => ({ ...p }));
      redrawLathePad();
    });
  });

  document.getElementById("btnClearLathe").addEventListener("click", () => {
    lathePoints = [{ x: 0, y: 0 }, { x: 0.25, y: 0.4 }, { x: 0.12, y: 0.9 }, { x: 0, y: 0.95 }];
    redrawLathePad();
  });

  document.getElementById("btnGenLathe").addEventListener("click", () => {
    const scale = Number(document.getElementById("prefabScale").value || 1.1);
    const mesh = createLatheMeshFromPoints(lathePoints, {
      name: `Lathe_${String(state.objectCounter++).padStart(3, "0")}`,
      segments: 36,
      heightScale: Math.max(0.6, scale * 0.65),
    });
    mesh.userData.isSceneObject = true;
    mesh.userData.primitiveType = "lathe";
    initBaseGeometryData(mesh);
    if (heroCharacterObject) mesh.position.set(0.85, 0, 0);
    snapObjectToFloor(mesh);
    registerSceneObject(mesh, { toastMsg: `Built ${mesh.name}` });
  });

  document.getElementById("prefabScale").addEventListener("input", (e) => {
    document.getElementById("valPrefabScale").textContent = `${Number(e.target.value).toFixed(2)}m`;
  });
  document.getElementById("prefabDetail").addEventListener("input", (e) => {
    document.getElementById("valPrefabDetail").textContent = Number(e.target.value).toFixed(2);
  });
  document.querySelectorAll("[data-prefab]").forEach((btn) => {
    btn.addEventListener("click", () => spawnPrefabObject(btn.dataset.prefab));
  });

  document.getElementById("btnApplyHumanoidPose").addEventListener("click", () => {
    const target = state.selectedObject || state.sceneObjects.find((o) => o.userData.isHumanoidRig);
    if (!target || !applyHumanoidPose(target, document.getElementById("humanoidPoseSelect").value)) {
      return showToast("Select a rigged Humanoid Blockout first", "error");
    }
    snapObjectToFloor(target);
    refreshSelectionHelpers();
    syncInspectorAll();
    showToast(`Applied ${target.userData.activePose.toUpperCase()} pose`, "success");
  });

  const setAiRefPreview = (dataUrl) => {
    aiRefDataUrl = dataUrl;
    previewImg.src = dataUrl;
    previewImg.classList.remove("hidden");
  };

  document.getElementById("btnPickAiRef").addEventListener("click", () => document.getElementById("fileAiRefImg").click());
  document.getElementById("fileAiRefImg").addEventListener("change", (e) => {
    const file = e.target.files[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      setAiRefPreview(String(reader.result || ""));
      showToast(`AI Reference ready: ${file.name}`, "success");
    };
    reader.readAsDataURL(file);
    e.target.value = "";
  });

  fetchAiProviderStatus().then((st) => {
    const ready = [];
    if (st.workerConfigured) ready.push("Worker");
    if (st.meshyConfigured) ready.push("Meshy");
    if (st.tripoConfigured) ready.push("Tripo");
    if (st.geminiConfigured) ready.push("Gemini");
    envStatusEl.textContent = ready.length > 0 ? `Server .env ready: ${ready.join(", ")}` : "Configure API Key / Worker URL below or in .env";
  });

  document.getElementById("btnAiConcept").addEventListener("click", async () => {
    const prompt = document.getElementById("ai3dPrompt").value.trim();
    const geminiKey = document.getElementById("ai3dGeminiKey").value.trim();
    if (!prompt) return showToast("Enter a prompt first", "error");
    statusEl.textContent = "Generating studio concept image via Gemini...";
    try {
      const res = await requestConceptImage(prompt, geminiKey);
      setAiRefPreview(res.imageDataUrl);
      statusEl.textContent = "Concept ready! Click 'Image to 3D' to generate a .GLB asset.";
      showToast("Concept sheet ready", "success");
    } catch (err) {
      statusEl.textContent = `Concept error: ${err.message}`;
      showToast(err.message, "error");
    }
  });

  const runAi3d = async (mode) => {
    const provider = document.getElementById("ai3dProvider").value;
    const prompt = document.getElementById("ai3dPrompt").value.trim();
    const workerUrl = document.getElementById("ai3dWorkerUrl").value.trim();
    const apiKey = document.getElementById("ai3dApiKey").value.trim();
    if (mode === "text" && !prompt) return showToast("Enter a 3D asset prompt", "error");
    if (mode === "image" && !aiRefDataUrl) return showToast("Upload a reference image or generate a Concept Sheet first", "error");

    statusEl.textContent = `Submitting ${mode}-to-3D job (${provider})...`;
    try {
      const gltf = await requestAi3dModel({
        provider,
        mode,
        prompt,
        imageDataUrl: aiRefDataUrl,
        apiKey,
        workerUrl,
        onProgress: (pct) => { statusEl.textContent = `Generating 3D (${provider}): ${pct}%...`; },
      });
      const root = gltf.scene;
      root.name = `AI_${provider}_${String(state.objectCounter++).padStart(3, "0")}`;
      root.userData.isSceneObject = true;
      root.userData.primitiveType = "ai3d";
      root.traverse((c) => { if (c.isMesh) { c.castShadow = true; c.receiveShadow = true; initBaseGeometryData(c); } });
      snapObjectToFloor(root);
      registerSceneObject(root, { toastMsg: `AI 3D Loaded: ${root.name}` });
      statusEl.textContent = `Loaded ${root.name} into viewport.`;
    } catch (err) {
      statusEl.textContent = `Error: ${err.message}`;
      showToast(err.message, "error");
    }
  };

  document.getElementById("btnAiTextTo3d").addEventListener("click", () => runAi3d("text"));
  document.getElementById("btnAiImageTo3d").addEventListener("click", () => runAi3d("image"));
}

function resetToStarterHumanoidScene() {
  if (recState.active) stopTurntableRecording();
  setupAnimations(null, []);
  if (state.mode === "edit") exitEditMode();
  if (state.paintMode) setPaintMode(false);
  isolatePrevVis = null;
  state.undoStack = [];
  state.redoStack = [];
  selectObject(null);
  state.sceneObjects.filter((o) => !o.userData.isPedestal).forEach((o) => {
    scene.remove(o);
    disposeObjectTree(o);
  });
  state.sceneObjects = state.sceneObjects.filter((o) => o.userData.isPedestal);
  pedestalGroup.visible = true;
  document.getElementById("pedestalToggle").checked = true;
  heroCharacterObject = null;
  const starter = spawnPrefabObject("humanoid", true);
  starter.position.set(0, 0, 0);
  snapObjectToFloor(starter);
  selectObject(starter);
  switchInspectorTab("create");
  showToast("New starter Humanoid Blockout scene", "info");
}

async function initStudioWorkspaceAssets() {
  try {
    const resp = await fetch("./api/assets");
    if (resp.ok) {
      const data = await resp.json();
      const assets = Array.isArray(data?.assets) ? data.assets : [];

      const texGrid = document.getElementById("textureGrid");
      const texEmpty = document.getElementById("textureEmptyNote");
      const textures = assets.filter((a) => a.kind === "texture");
      texGrid.innerHTML = "";
      texEmpty.classList.toggle("hidden", textures.length > 0);
      textures.forEach((t) => {
        const btn = document.createElement("button");
        btn.type = "button";
        btn.className = "tex-card";
        btn.dataset.tex = t.path;
        btn.dataset.label = t.path;
        const img = document.createElement("img");
        img.src = `./${t.path}`;
        img.alt = t.path;
        img.loading = "lazy";
        const sp = document.createElement("span");
        sp.textContent = t.path.split("/").pop();
        btn.appendChild(img);
        btn.appendChild(sp);
        texGrid.appendChild(btn);
      });

      const firstGlb = assets.find((a) => a.kind === "model" && /\.(glb|gltf)$/i.test(a.path));
      if (firstGlb) {
        loadHeroCharacter(firstGlb.path);
        return;
      }
    }
  } catch {
    // Fallback cleanly to offline starter prefab
  }
  loadingOverlay.classList.add("hidden");
  resetToStarterHumanoidScene();
}

initCreateStudio();
resizeViewport();
applyUiTheme(state.uiTheme, false);
syncThemeModalInputs();
applyDomTranslations("id");
applyLightingPreset("studio");
applyCameraPreset("hero", true);
renderOutliner();
renderBookmarkButtons();
refreshEngineAudit();
refreshCodeBridge();
initStudioWorkspaceAssets();
animate();

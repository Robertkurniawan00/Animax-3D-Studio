import * as THREE from "three";
import { GLTFExporter } from "three/addons/exporters/GLTFExporter.js";
import { STLExporter } from "three/addons/exporters/STLExporter.js";
import { OBJExporter } from "three/addons/exporters/OBJExporter.js";
import { PLYExporter } from "three/addons/exporters/PLYExporter.js";
import { USDZExporter } from "three/addons/exporters/USDZExporter.js";

export function downloadBlob(blob, filename) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1200);
}

function buildCleanExportGroup(sceneObjects, selectedObject = null, scope = "selected") {
  const group = new THREE.Group();
  const targets = scope === "selected" && selectedObject && !selectedObject.isPointLight
    ? [selectedObject]
    : sceneObjects;

  targets.forEach((obj) => {
    if (!obj.visible || obj.isPointLight) return;
    const cloned = obj.clone();
    const toRemove = [];
    cloned.traverse((child) => {
      if (child.userData.isWireOverlay || child.userData.isLightProxy || child.userData.isVertexHandle) {
        toRemove.push(child);
      } else if (child.isMesh && child.userData.originalMaterial) {
        child.material = child.userData.originalMaterial;
      }
    });
    toRemove.forEach((n) => n.parent?.remove(n));
    group.add(cloned);
  });
  return group;
}

export function exportAsGLTF(sceneObjects, selectedObject, scope, binary, onDone, onError) {
  const exporter = new GLTFExporter();
  const group = buildCleanExportGroup(sceneObjects, selectedObject, scope);
  if (!group.children.length) {
    onError?.(new Error("No visible mesh objects to export."));
    return;
  }
  exporter.parse(
    group,
    (result) => {
      if (binary) {
        const blob = result instanceof ArrayBuffer
          ? new Blob([result], { type: "model/gltf-binary" })
          : new Blob([JSON.stringify(result)], { type: "model/gltf+json" });
        downloadBlob(blob, `animax_asset_${Date.now()}.glb`);
      } else {
        downloadBlob(new Blob([JSON.stringify(result, null, 2)], { type: "model/gltf+json" }), `animax_asset_${Date.now()}.gltf`);
      }
      onDone?.();
    },
    onError,
    { binary }
  );
}

export function exportAsSTL(sceneObjects, selectedObject, scope) {
  const group = buildCleanExportGroup(sceneObjects, selectedObject, scope);
  if (!group.children.length) throw new Error("No visible mesh objects to export.");
  const result = new STLExporter().parse(group, { binary: true });
  const payload = result instanceof DataView
    ? result.buffer.slice(result.byteOffset, result.byteOffset + result.byteLength)
    : result;
  downloadBlob(new Blob([payload], { type: "application/octet-stream" }), `animax_asset_${Date.now()}.stl`);
}

export function exportAsOBJ(sceneObjects, selectedObject, scope) {
  const group = buildCleanExportGroup(sceneObjects, selectedObject, scope);
  if (!group.children.length) throw new Error("No visible mesh objects to export.");
  const objText = new OBJExporter().parse(group);
  downloadBlob(new Blob([objText], { type: "text/plain;charset=utf-8" }), `animax_asset_${Date.now()}.obj`);
}

export function exportAsPLY(sceneObjects, selectedObject, scope, onDone, onError) {
  const group = buildCleanExportGroup(sceneObjects, selectedObject, scope);
  if (!group.children.length) {
    onError?.(new Error("No visible mesh objects to export."));
    return;
  }
  try {
    new PLYExporter().parse(
      group,
      (result) => {
        const blob = result instanceof ArrayBuffer
          ? new Blob([result], { type: "application/octet-stream" })
          : new Blob([result], { type: "text/plain;charset=utf-8" });
        downloadBlob(blob, `animax_asset_${Date.now()}.ply`);
        onDone?.();
      },
      { binary: true, littleEndian: true }
    );
  } catch (err) {
    onError?.(err);
  }
}

export async function exportAsUSDZ(sceneObjects, selectedObject, scope) {
  const group = buildCleanExportGroup(sceneObjects, selectedObject, scope);
  if (!group.children.length) throw new Error("No visible mesh objects to export.");
  const buffer = await new USDZExporter().parseAsync(group);
  downloadBlob(new Blob([buffer], { type: "model/vnd.usdz+zip" }), `animax_asset_${Date.now()}.usdz`);
}

function renderOffscreenFrame(ctx, targetW, targetH) {
  const { renderer, scene, camera, canvas, exactBoundsBox, transformHelper, sceneObjects } = ctx;
  const prevWidth = Math.max(1, canvas.clientWidth);
  const prevHeight = Math.max(1, canvas.clientHeight);
  const prevPixelRatio = renderer.getPixelRatio();
  const prevBoundsVis = exactBoundsBox.visible;
  const prevGizmoVis = transformHelper.visible;
  const prevScissorTest = renderer.getScissorTest();

  const hiddenProxies = [];
  sceneObjects.forEach((o) => {
    if (!o.isPointLight) return;
    o.traverse((c) => {
      if (c.userData.isLightProxy && c.visible) {
        c.visible = false;
        hiddenProxies.push(c);
      }
    });
  });

  exactBoundsBox.visible = false;
  transformHelper.visible = false;

  renderer.setScissorTest(false);
  renderer.setPixelRatio(1);
  renderer.setSize(targetW, targetH, false);
  renderer.setViewport(0, 0, targetW, targetH);
  camera.aspect = targetW / targetH;
  camera.updateProjectionMatrix();
  renderer.render(scene, camera);

  return {
    restore() {
      exactBoundsBox.visible = prevBoundsVis;
      transformHelper.visible = prevGizmoVis;
      hiddenProxies.forEach((p) => { p.visible = true; });
      renderer.setScissorTest(prevScissorTest);
      renderer.setPixelRatio(prevPixelRatio);
      renderer.setSize(prevWidth, prevHeight, false);
      camera.aspect = prevWidth / prevHeight;
      camera.updateProjectionMatrix();
    },
  };
}

export function captureCanvasPng(ctx, targetW, targetH, filename) {
  const session = renderOffscreenFrame(ctx, targetW, targetH);
  return new Promise((resolve) => {
    ctx.canvas.toBlob((blob) => {
      if (blob) downloadBlob(blob, filename);
      session.restore();
      resolve();
    }, "image/png");
  });
}

export async function renderFourInOneModelSheet(ctx, applyCamPreset, setShading, currentCam, currentShading) {
  const sheetW = 1920;
  const sheetH = 1080;
  const cellW = 960;
  const cellH = 540;

  const outCanvas = document.createElement("canvas");
  outCanvas.width = sheetW;
  outCanvas.height = sheetH;
  const outCtx = outCanvas.getContext("2d");
  if (!outCtx) throw new Error("Failed to create 2D context for model sheet.");
  outCtx.fillStyle = "#18191d";
  outCtx.fillRect(0, 0, sheetW, sheetH);

  const panels = [
    { label: "FRONT (PBR)", cam: "front", shade: "pbr", x: 0, y: 0 },
    { label: "RIGHT SIDE", cam: "right", shade: "pbr", x: cellW, y: 0 },
    { label: "BACK VIEW", cam: "back", shade: "pbr", x: 0, y: cellH },
    { label: "WIREFRAME TOPOLOGY", cam: "hero", shade: "wireframe", x: cellW, y: cellH },
  ];

  try {
    for (const panel of panels) {
      setShading(panel.shade);
      applyCamPreset(panel.cam, true);
      const session = renderOffscreenFrame(ctx, cellW, cellH);
      try {
        outCtx.drawImage(ctx.canvas, panel.x, panel.y, cellW, cellH);
      } finally {
        session.restore();
      }

      outCtx.strokeStyle = "#3f3f46";
      outCtx.lineWidth = 2;
      outCtx.strokeRect(panel.x + 1, panel.y + 1, cellW - 2, cellH - 2);

      outCtx.fillStyle = "rgba(18, 19, 23, 0.82)";
      outCtx.fillRect(panel.x + 16, panel.y + cellH - 42, 235, 28);
      outCtx.fillStyle = "#f3f4f6";
      outCtx.font = "bold 14px Consolas, monospace";
      outCtx.fillText(panel.label, panel.x + 26, panel.y + cellH - 23);
    }
  } finally {
    setShading(currentShading);
    applyCamPreset(currentCam, true);
  }

  outCtx.fillStyle = "rgba(217, 119, 28, 0.92)";
  outCtx.fillRect(sheetW - 236, 14, 220, 28);
  outCtx.fillStyle = "#ffffff";
  outCtx.font = "bold 13px Segoe UI, sans-serif";
  outCtx.fillText("ANIMAX 3D • MODEL SHEET", sheetW - 222, 33);

  return new Promise((resolve) => {
    outCanvas.toBlob((blob) => {
      if (blob) downloadBlob(blob, `animax_model_sheet_1920x1080.png`);
      resolve();
    }, "image/png");
  });
}

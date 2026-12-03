import * as THREE from "three";

const MATCAP_SPECS = {
  redclay: { center: "#e07a5f", mid: "#9e3b2e", edge: "#2e100d", spec: "#ffcab8" },
  ceramic: { center: "#ffffff", mid: "#c7d2e0", edge: "#3e4c63", spec: "#ffffff" },
  chrome: { center: "#e8eef5", mid: "#63728a", edge: "#131722", spec: "#ffffff" },
  ivory: { center: "#f4ebd9", mid: "#b8a68e", edge: "#352e27", spec: "#fff9ec" },
};

const materialCache = new Map();

function buildMatCapTexture(spec) {
  const size = 256;
  const c = document.createElement("canvas");
  c.width = size;
  c.height = size;
  const ctx = c.getContext("2d");

  const grad = ctx.createRadialGradient(size * 0.42, size * 0.36, size * 0.04, size * 0.5, size * 0.5, size * 0.5);
  grad.addColorStop(0, spec.spec);
  grad.addColorStop(0.28, spec.center);
  grad.addColorStop(0.75, spec.mid);
  grad.addColorStop(1, spec.edge);

  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export function getMatCapMaterial(presetKey = "redclay") {
  const key = MATCAP_SPECS[presetKey] ? presetKey : "redclay";
  if (!materialCache.has(key)) {
    const mat = new THREE.MeshMatcapMaterial({
      matcap: buildMatCapTexture(MATCAP_SPECS[key]),
      side: THREE.DoubleSide,
    });
    materialCache.set(key, mat);
  }
  return materialCache.get(key);
}

import * as THREE from "three";

export function createAxisGizmo(axisCanvas, camera, onSelectPreset) {
  const ctx = axisCanvas.getContext("2d");
  const camQuat = new THREE.Quaternion();
  const vec = new THREE.Vector3();
  let hotspots = [];

  const axes = [
    { label: "X", cam: "right", dir: [1, 0, 0], color: "#ef4444", pos: true },
    { label: "-X", cam: "left", dir: [-1, 0, 0], color: "#991b1b", pos: false },
    { label: "Y", cam: "top", dir: [0, 1, 0], color: "#22c55e", pos: true },
    { label: "-Y", cam: "hero", dir: [0, -1, 0], color: "#166534", pos: false },
    { label: "Z", cam: "front", dir: [0, 0, 1], color: "#3b82f6", pos: true },
    { label: "-Z", cam: "back", dir: [0, 0, -1], color: "#1e40af", pos: false },
  ];

  axisCanvas.addEventListener("click", (e) => {
    const rect = axisCanvas.getBoundingClientRect();
    const x = ((e.clientX - rect.left) / rect.width) * axisCanvas.width;
    const y = ((e.clientY - rect.top) / rect.height) * axisCanvas.height;
    for (let i = hotspots.length - 1; i >= 0; i--) {
      const item = hotspots[i];
      if (Math.hypot(x - item.sx, y - item.sy) <= 12) {
        onSelectPreset(item.cam);
        return;
      }
    }
  });

  return function render() {
    const w = axisCanvas.width;
    const h = axisCanvas.height;
    const cx = w / 2;
    const cy = h / 2;
    const radius = 32;

    ctx.clearRect(0, 0, w, h);
    ctx.fillStyle = "rgba(22, 22, 26, 0.65)";
    ctx.beginPath();
    ctx.arc(cx, cy, 42, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = "rgba(255, 255, 255, 0.08)";
    ctx.lineWidth = 1;
    ctx.stroke();

    camQuat.copy(camera.quaternion).invert();

    hotspots = axes
      .map((a) => {
        vec.set(...a.dir).applyQuaternion(camQuat);
        return { ...a, sx: cx + vec.x * radius, sy: cy - vec.y * radius, depth: vec.z };
      })
      .sort((a, b) => a.depth - b.depth);

    for (const item of hotspots) {
      if (item.pos) {
        ctx.strokeStyle = item.color;
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(cx, cy);
        ctx.lineTo(item.sx, item.sy);
        ctx.stroke();
      }
      const r = item.pos ? 9 : 6.5;
      ctx.fillStyle = item.color;
      ctx.beginPath();
      ctx.arc(item.sx, item.sy, r, 0, Math.PI * 2);
      ctx.fill();

      if (item.pos) {
        ctx.fillStyle = "#ffffff";
        ctx.font = "bold 9px Consolas, sans-serif";
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        ctx.fillText(item.label, item.sx, item.sy + 0.5);
      }
    }
  };
}

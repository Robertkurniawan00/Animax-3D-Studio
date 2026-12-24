import * as THREE from "three";

export function createAxisGizmo(axisCanvas, camera, onSelectPreset) {
  const ctx = axisCanvas.getContext("2d");
  const camQuat = new THREE.Quaternion();
  const vec = new THREE.Vector3();
  let hotspots = [];
  let hovering = false;

  const axes = [
    { label: "X", cam: "right", dir: [1, 0, 0], color: "#d46565", pos: true },
    { label: "-X", cam: "left", dir: [-1, 0, 0], color: "#8c4646", pos: false },
    { label: "Y", cam: "top", dir: [0, 1, 0], color: "#59ad78", pos: true },
    { label: "-Y", cam: "hero", dir: [0, -1, 0], color: "#3d7252", pos: false },
    { label: "Z", cam: "front", dir: [0, 0, 1], color: "#5c97d6", pos: true },
    { label: "-Z", cam: "back", dir: [0, 0, -1], color: "#3e6591", pos: false },
  ];

  axisCanvas.addEventListener("pointerenter", () => { hovering = true; });
  axisCanvas.addEventListener("pointerleave", () => { hovering = false; });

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
    const radius = 31;

    ctx.clearRect(0, 0, w, h);

    if (hovering) {
      ctx.fillStyle = "rgba(255, 255, 255, 0.06)";
      ctx.beginPath();
      ctx.arc(cx, cy, 40, 0, Math.PI * 2);
      ctx.fill();
    }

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
        ctx.lineWidth = 1.8;
        ctx.beginPath();
        ctx.moveTo(cx, cy);
        ctx.lineTo(item.sx, item.sy);
        ctx.stroke();

        ctx.fillStyle = item.color;
        ctx.beginPath();
        ctx.arc(item.sx, item.sy, 8.2, 0, Math.PI * 2);
        ctx.fill();

        ctx.fillStyle = "#141517";
        ctx.font = "700 8.5px 'JetBrains Mono', Consolas, sans-serif";
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        ctx.fillText(item.label, item.sx, item.sy + 0.5);
      } else {
        ctx.strokeStyle = item.color;
        ctx.lineWidth = 1.4;
        ctx.fillStyle = "rgba(20, 21, 23, 0.45)";
        ctx.beginPath();
        ctx.arc(item.sx, item.sy, 5.2, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
      }
    }
  };
}

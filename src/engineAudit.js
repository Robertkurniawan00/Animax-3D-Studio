const ENGINE_PROFILES = {
  unity: {
    label: "Unity (URP / HDRP)",
    upAxis: "Y-Up (Left-Handed)",
    unit: "1 unit = 1 meter",
    forward: "+Z Forward",
    recommendedFormats: ".FBX / .GLB (glTFast)",
    maxTrisWarn: 80000,
    maxTrisCritical: 250000,
  },
  unreal: {
    label: "Unreal Engine 5",
    upAxis: "Z-Up (Left-Handed)",
    unit: "1 unit = 1 cm (glTF auto-scales 100×)",
    forward: "+X Forward",
    recommendedFormats: ".GLB (Interchange) / .FBX / .USDZ",
    maxTrisWarn: 120000,
    maxTrisCritical: 400000,
  },
  godot: {
    label: "Godot Engine 4",
    upAxis: "Y-Up (Right-Handed)",
    unit: "1 unit = 1 meter",
    forward: "-Z Forward",
    recommendedFormats: ".GLB / .GLTF / .DAE",
    maxTrisWarn: 80000,
    maxTrisCritical: 250000,
  },
  blender: {
    label: "Blender 4.x",
    upAxis: "Z-Up (Right-Handed)",
    unit: "1 unit = 1 meter",
    forward: "-Y Forward",
    recommendedFormats: ".GLB / .OBJ / .USDZ / .FBX",
    maxTrisWarn: 300000,
    maxTrisCritical: 1500000,
  },
  webgl: {
    label: "Three.js / WebGL / Bevy",
    upAxis: "Y-Up (Right-Handed)",
    unit: "1 unit = 1 meter",
    forward: "+Z / -Z",
    recommendedFormats: ".GLB (Meshopt / WebP)",
    maxTrisWarn: 65000,
    maxTrisCritical: 200000,
  },
  print3d: {
    label: "3D Print (Cura / Bambu / Resin)",
    upAxis: "Z-Up",
    unit: "mm (Scale 1000× in slicer if exported in meters)",
    forward: "Manifold Solid",
    recommendedFormats: ".STL (Binary) / .OBJ / .PLY",
    maxTrisWarn: 1500000,
    maxTrisCritical: 3000000,
  },
};

export function evaluateEngineCompatibility(profileKey, stats, boundsSize, minY, topo = null) {
  const profile = ENGINE_PROFILES[profileKey] || ENGINE_PROFILES.unity;
  const checks = [];

  if (stats.triangles > profile.maxTrisCritical) {
    checks.push({
      level: "error",
      text: `Polycount ${stats.triangles.toLocaleString()} tris melebihi batas ideal ${profile.label} (${profile.maxTrisCritical.toLocaleString()}). Gunakan LOD Decimate di tab Stage.`,
    });
  } else if (stats.triangles > profile.maxTrisWarn) {
    checks.push({
      level: "warn",
      text: `Polycount ${stats.triangles.toLocaleString()} tris cukup berat untuk ${profile.label}; disarankan LOD ≤ ${profile.maxTrisWarn.toLocaleString()} tris.`,
    });
  } else {
    checks.push({
      level: "ok",
      text: `Polycount ${stats.triangles.toLocaleString()} tris aman untuk ${profile.label}.`,
    });
  }

  if (profileKey !== "print3d") {
    checks.push({
      level: stats.hasUV ? "ok" : "warn",
      text: stats.hasUV ? "UV Channel 0 tersedia untuk tekstur PBR." : "Tidak ada UV coordinates — tekstur tidak akan ter-mapping.",
    });
    checks.push({
      level: stats.hasSkin ? "ok" : "warn",
      text: stats.hasSkin ? "Armature / Skinning terdeteksi (siap animasi)." : "Mesh statis (0 bones) — perlu rigging jika ingin animasi karakter.",
    });
  } else {
    checks.push({
      level: "ok",
      text: `Dimensi model ${boundsSize.x.toFixed(2)}×${boundsSize.y.toFixed(2)}×${boundsSize.z.toFixed(2)}m (ekspor .STL binary untuk slicer).`,
    });
    if (topo && !topo.topologySkipped) {
      checks.push({
        level: topo.isWatertight ? "ok" : "warn",
        text: topo.isWatertight
          ? `Manifold Watertight ✓ (Vol ≈ ${topo.volumeCm3.toFixed(0)} cm³, Area ${topo.areaM2.toFixed(2)} m²).`
          : `Non-manifold/terbuka: ${topo.openEdges} open edge, ${topo.nonManifoldEdges} non-manifold edge (periksa shell di slicer).`,
      });
    }
  }

  const grounded = Math.abs(minY) <= 0.06;
  checks.push({
    level: grounded ? "ok" : "warn",
    text: grounded ? `Ground offset minY=${minY.toFixed(3)}m (dekat lantai 0).` : `Pivot dasar di minY=${minY.toFixed(3)}m — klik "Snap ke Lantai" sebelum ekspor.`,
  });

  return { profile, checks };
}

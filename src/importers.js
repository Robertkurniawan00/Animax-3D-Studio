import * as THREE from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { OBJLoader } from "three/addons/loaders/OBJLoader.js";
import { FBXLoader } from "three/addons/loaders/FBXLoader.js";
import { STLLoader } from "three/addons/loaders/STLLoader.js";
import { PLYLoader } from "three/addons/loaders/PLYLoader.js";
import { ColladaLoader } from "three/addons/loaders/ColladaLoader.js";
import { ThreeMFLoader } from "three/addons/loaders/3MFLoader.js";
import { MeshoptDecoder } from "three/addons/libs/meshopt_decoder.module.js";

const gltfLoader = new GLTFLoader();
gltfLoader.setMeshoptDecoder(MeshoptDecoder);

const objLoader = new OBJLoader();
const fbxLoader = new FBXLoader();
const stlLoader = new STLLoader();
const plyLoader = new PLYLoader();
const colladaLoader = new ColladaLoader();
const threeMfLoader = new ThreeMFLoader();

export const SUPPORTED_IMPORT_ACCEPT = ".glb,.gltf,.fbx,.obj,.stl,.ply,.dae,.3mf";

export function loadGlbUrl(url, onSuccess, onProgress, onError) {
  gltfLoader.load(url, onSuccess, onProgress, onError);
}

function wrapGeometryAsMesh(geometry, name, colorHex = 0xb8c0cc) {
  if (!geometry.getAttribute("normal")) geometry.computeVertexNormals();
  const hasVertexColors = Boolean(geometry.getAttribute("color"));
  const mat = new THREE.MeshStandardMaterial({
    color: hasVertexColors ? 0xffffff : colorHex,
    vertexColors: hasVertexColors,
    roughness: 0.55,
    metalness: 0.1,
    side: THREE.DoubleSide,
  });
  const mesh = new THREE.Mesh(geometry, mat);
  mesh.name = name;
  return mesh;
}

export function import3DFileFromDisk(file, onSuccess, onError) {
  const dotIdx = file.name.lastIndexOf(".");
  if (dotIdx <= 0) {
    onError(new Error("File has no recognized 3D extension."), "");
    return;
  }
  const ext = file.name.slice(dotIdx + 1).toLowerCase();
  const baseName = file.name.slice(0, dotIdx);
  const url = URL.createObjectURL(file);

  const cleanupAndDone = (root, animations = []) => {
    URL.revokeObjectURL(url);
    onSuccess(root, animations, ext);
  };

  const fail = (err) => {
    URL.revokeObjectURL(url);
    onError(err, ext);
  };

  try {
    switch (ext) {
      case "glb":
      case "gltf":
        gltfLoader.load(url, (gltf) => cleanupAndDone(gltf.scene, gltf.animations || []), undefined, fail);
        break;
      case "fbx":
        fbxLoader.load(url, (group) => cleanupAndDone(group, group.animations || []), undefined, fail);
        break;
      case "obj":
        objLoader.load(url, (group) => cleanupAndDone(group, []), undefined, fail);
        break;
      case "stl":
        stlLoader.load(url, (geom) => cleanupAndDone(wrapGeometryAsMesh(geom, baseName), []), undefined, fail);
        break;
      case "ply":
        plyLoader.load(url, (geom) => cleanupAndDone(wrapGeometryAsMesh(geom, baseName), []), undefined, fail);
        break;
      case "dae":
        colladaLoader.load(url, (dae) => cleanupAndDone(dae.scene, dae.scene.animations || []), undefined, fail);
        break;
      case "3mf":
        threeMfLoader.load(url, (group) => cleanupAndDone(group, []), undefined, fail);
        break;
      default:
        fail(new Error(`Unsupported extension .${ext}`));
    }
  } catch (err) {
    fail(err);
  }
}

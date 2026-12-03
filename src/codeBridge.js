export const ENGINE_META = {
  "three-js": { lang: "JavaScript", ext: ".js" },
  "r3f-tsx": { lang: "TypeScript (TSX)", ext: ".tsx" },
  "babylon-ts": { lang: "TypeScript", ext: ".ts" },
  "unity-cs": { lang: "C#", ext: ".cs" },
  "unreal-cpp": { lang: "C++", ext: ".cpp" },
  "godot-gd": { lang: "GDScript", ext: ".gd" },
  "blender-py": { lang: "Python (bpy)", ext: ".py" },
  "bevy-rs": { lang: "Rust", ext: ".rs" },
  "trimesh-py": { lang: "Python", ext: ".py" },
};

export function generateEngineCode(engineKey, ctx) {
  const { file, camPos, camTarget, exposure, ambient, sun, bgHex, turntable, turntableSpeed } = ctx;
  const cx = camPos.x.toFixed(2);
  const cy = camPos.y.toFixed(2);
  const cz = camPos.z.toFixed(2);
  const tx = camTarget.x.toFixed(2);
  const ty = camTarget.y.toFixed(2);
  const tz = camTarget.z.toFixed(2);
  const exp = exposure.toFixed(2);
  const amb = ambient.toFixed(2);
  const sunStr = sun.toFixed(2);

  switch (engineKey) {
    case "three-js":
      return `import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';

const scene = new THREE.Scene();
scene.background = new THREE.Color('${bgHex}');

const camera = new THREE.PerspectiveCamera(36, window.innerWidth / window.innerHeight, 0.05, 100);
camera.position.set(${cx}, ${cy}, ${cz});

const renderer = new THREE.WebGLRenderer({ antialias: true });
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = ${exp};
document.body.appendChild(renderer.domElement);

const controls = new OrbitControls(camera, renderer.domElement);
controls.target.set(${tx}, ${ty}, ${tz});

scene.add(new THREE.HemisphereLight(0xf3f7ff, 0x262933, ${amb}));
const keyLight = new THREE.DirectionalLight(0xfff6ea, ${sunStr});
keyLight.position.set(2.4, 3.6, 2.8);
scene.add(keyLight);

new GLTFLoader().load('./${file}', (gltf) => {
  gltf.scene.rotation.y = Math.PI;
  scene.add(gltf.scene);
});

function animate() {
  requestAnimationFrame(animate);
  controls.update();
  renderer.render(scene, camera);
}
animate();`;

    case "r3f-tsx":
      return `import { Suspense } from 'react';
import { Canvas } from '@react-three/fiber';
import { OrbitControls, useGLTF, Environment } from '@react-three/drei';

function AdventurerMage() {
  const { scene } = useGLTF('/${file}');
  return <primitive object={scene} rotation={[0, Math.PI, 0]} />;
}

export default function AdventurerScene() {
  return (
    <Canvas
      shadows
      camera={{ position: [${cx}, ${cy}, ${cz}], fov: 36 }}
      gl={{ toneMappingExposure: ${exp} }}
      style={{ width: '100vw', height: '100vh', background: '${bgHex}' }}
    >
      <hemisphereLight args={['#f3f7ff', '#262933', ${amb}]} />
      <directionalLight position={[2.4, 3.6, 2.8]} intensity={${sunStr}} castShadow />
      <Environment preset="studio" />
      <Suspense fallback={null}>
        <AdventurerMage />
      </Suspense>
      <OrbitControls target={[${tx}, ${ty}, ${tz}]} />
    </Canvas>
  );
}`;

    case "babylon-ts":
      return `import { Engine, Scene, ArcRotateCamera, Vector3, HemisphericLight, DirectionalLight, SceneLoader, Color4 } from '@babylonjs/core';
import '@babylonjs/loaders/glTF';

const canvas = document.getElementById('renderCanvas') as HTMLCanvasElement;
const engine = new Engine(canvas, true);
const scene = new Scene(engine);
scene.clearColor = Color4.FromHexString('${bgHex}FF');

const camera = new ArcRotateCamera('cam', Math.PI / 2, 1.3, 3.1, new Vector3(${tx}, ${ty}, ${tz}), scene);
camera.setPosition(new Vector3(${cx}, ${cy}, ${cz}));
camera.attachControl(canvas, true);

new HemisphericLight('hemi', new Vector3(0, 1, 0), scene).intensity = ${amb};
const key = new DirectionalLight('key', new Vector3(-2.4, -3.6, -2.8), scene);
key.intensity = ${sunStr};

SceneLoader.ImportMeshAsync('', './', '${file}', scene).then((res) => {
  res.meshes[0].rotation = new Vector3(0, Math.PI, 0);
});

engine.runRenderLoop(() => scene.render());`;

    case "unity-cs":
      return `using UnityEngine;

public class AnimaxAssetLoader : MonoBehaviour
{
    public float turntableSpeed = ${(turntableSpeed * 30).toFixed(1)}f;
    public bool autoRotate = ${turntable ? "true" : "false"};
    public Light keyLight;

    void Start()
    {
        transform.rotation = Quaternion.Euler(0f, 180f, 0f);
        if (keyLight != null)
            keyLight.intensity = ${sunStr}f;
    }

    void Update()
    {
        if (autoRotate)
            transform.Rotate(Vector3.up, turntableSpeed * Time.deltaTime, Space.World);
    }
}`;

    case "unreal-cpp":
      return `#pragma once
#include "CoreMinimal.h"
#include "GameFramework/Actor.h"
#include "AnimaxAssetActor.generated.h"

UCLASS()
class AAnimaxAssetActor : public AActor
{
    GENERATED_BODY()
public:
    UPROPERTY(VisibleAnywhere, BlueprintReadOnly)
    UStaticMeshComponent* CharacterMesh;

    UPROPERTY(EditAnywhere, BlueprintReadWrite)
    float TurntableYawSpeed = ${(turntableSpeed * 30).toFixed(1)}f;

    AAnimaxAssetActor()
    {
        PrimaryActorTick.bCanEverTick = true;
        CharacterMesh = CreateDefaultSubobject<UStaticMeshComponent>(TEXT("AdventurerMage"));
        RootComponent = CharacterMesh;
        CharacterMesh->SetRelativeRotation(FRotator(0.f, 180.f, 0.f));
    }

    virtual void Tick(float DeltaTime) override
    {
        Super::Tick(DeltaTime);
        AddActorWorldRotation(FRotator(0.f, TurntableYawSpeed * DeltaTime, 0.f));
    }
};`;

    case "godot-gd":
      return `extends Node3D

@export var turntable_speed: float = ${turntableSpeed.toFixed(2)}
@export var auto_rotate: bool = ${turntable ? "true" : "false"}

func _ready() -> void:
\tif has_node("AdventurerMage"):
\t\t$AdventurerMage.rotation.y = PI

func _process(delta: float) -> void:
\tif auto_rotate and has_node("AdventurerMage"):
\t\t$AdventurerMage.rotate_y(turntable_speed * delta)`;

    case "blender-py":
      return `import bpy, math

bpy.ops.import_scene.gltf(filepath="${file}")
for obj in bpy.context.selected_objects:
    if obj.parent is None:
        obj.rotation_euler.z = math.pi

scene = bpy.context.scene
scene.view_settings.exposure = ${Math.log2(Math.max(0.1, exposure)).toFixed(2)}
if scene.camera:
    scene.camera.location = (${cx}, -${cz}, ${cy})`;

    case "bevy-rs":
      return `use bevy::prelude::*;

fn setup(mut commands: Commands, asset_server: Res<AssetServer>) {
    commands.spawn((
        SceneRoot(asset_server.load("${file}#Scene0")),
        Transform::from_rotation(Quat::from_rotation_y(std::f32::consts::PI)),
    ));
    commands.spawn((
        DirectionalLight { illuminance: ${(sun * 4500).toFixed(0)}.0, shadows_enabled: true, ..default() },
        Transform::from_xyz(2.4, 3.6, 2.8).looking_at(Vec3::ZERO, Vec3::Y),
    ));
    commands.spawn((
        Camera3d::default(),
        Transform::from_xyz(${cx}, ${cy}, ${cz}).looking_at(Vec3::new(${tx}, ${ty}, ${tz}), Vec3::Y),
    ));
}`;

    case "trimesh-py":
    default:
      return `import trimesh

scene = trimesh.load("${file}")
print("Meshes:", len(scene.geometry))
print("Bounds (m):", scene.bounds)
print("Extents WxHxD (m):", scene.extents)
total_tris = sum(len(g.faces) for g in scene.geometry.values())
print("Total triangles:", total_tris)`;
  }
}

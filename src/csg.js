import * as THREE from "three";

const EPSILON = 1e-5;
const MAX_CSG_POLYS = 6500;
const MAX_BSP_DEPTH = 48;
const MAX_POST_SPLIT_POLYS = 45000;

class CsgVertex {
  constructor(pos, normal, uv) {
    this.pos = pos.clone();
    this.normal = normal.clone();
    this.uv = uv.clone();
  }
  clone() { return new CsgVertex(this.pos, this.normal, this.uv); }
  flip() { this.normal.negate(); }
  interpolate(other, t) {
    const n = this.normal.clone().lerp(other.normal, t);
    if (n.lengthSq() > 1e-10) n.normalize();
    else n.copy(this.normal);
    return new CsgVertex(
      this.pos.clone().lerp(other.pos, t),
      n,
      this.uv.clone().lerp(other.uv, t)
    );
  }
}

class CsgPlane {
  constructor(normal, w) {
    this.normal = normal.clone();
    this.w = w;
  }
  static fromPoints(a, b, c) {
    const n = b.clone().sub(a).cross(c.clone().sub(a));
    const len = n.length();
    if (len < 1e-10) return null;
    n.divideScalar(len);
    return new CsgPlane(n, n.dot(a));
  }
  clone() { return new CsgPlane(this.normal, this.w); }
  flip() { this.normal.negate(); this.w = -this.w; }

  splitPolygon(polygon, coplanarFront, coplanarBack, front, back) {
    const COPLANAR = 0, FRONT = 1, BACK = 2, SPANNING = 3;
    let polygonType = 0;
    const types = [];
    for (let i = 0; i < polygon.vertices.length; i++) {
      const t = this.normal.dot(polygon.vertices[i].pos) - this.w;
      const type = t < -EPSILON ? BACK : t > EPSILON ? FRONT : COPLANAR;
      polygonType |= type;
      types.push(type);
    }

    switch (polygonType) {
      case COPLANAR:
        (this.normal.dot(polygon.plane.normal) > 0 ? coplanarFront : coplanarBack).push(polygon);
        break;
      case FRONT:
        front.push(polygon);
        break;
      case BACK:
        back.push(polygon);
        break;
      case SPANNING: {
        const f = [], b = [];
        for (let i = 0; i < polygon.vertices.length; i++) {
          const j = (i + 1) % polygon.vertices.length;
          const ti = types[i], tj = types[j];
          const vi = polygon.vertices[i], vj = polygon.vertices[j];
          if (ti !== BACK) f.push(vi);
          if (ti !== FRONT) b.push(ti !== BACK ? vi.clone() : vi);
          if ((ti | tj) === SPANNING) {
            const denom = this.normal.dot(vj.pos.clone().sub(vi.pos));
            const t = Math.abs(denom) > 1e-10 ? (this.w - this.normal.dot(vi.pos)) / denom : 0.5;
            const v = vi.interpolate(vj, Math.max(0, Math.min(1, t)));
            f.push(v);
            b.push(v.clone());
          }
        }
        if (f.length >= 3) {
          const pl = CsgPlane.fromPoints(f[0].pos, f[1].pos, f[2].pos);
          if (pl) front.push(new CsgPolygon(f, pl));
        }
        if (b.length >= 3) {
          const pl = CsgPlane.fromPoints(b[0].pos, b[1].pos, b[2].pos);
          if (pl) back.push(new CsgPolygon(b, pl));
        }
        break;
      }
    }
  }
}

class CsgPolygon {
  constructor(vertices, plane = null) {
    this.vertices = vertices;
    this.plane = plane || CsgPlane.fromPoints(vertices[0].pos, vertices[1].pos, vertices[2].pos);
  }
  flip() {
    this.vertices.reverse().forEach((v) => v.flip());
    this.plane.flip();
  }
}

class BspNode {
  constructor(polygons = null) {
    this.plane = null;
    this.front = null;
    this.back = null;
    this.polygons = [];
    if (polygons && polygons.length) this.build(polygons, 0);
  }
  invert() {
    for (let i = 0; i < this.polygons.length; i++) this.polygons[i].flip();
    if (this.plane) this.plane.flip();
    if (this.front) this.front.invert();
    if (this.back) this.back.invert();
    [this.front, this.back] = [this.back, this.front];
  }
  clipPolygons(polygons, depth = 0) {
    if (!this.plane || depth >= MAX_BSP_DEPTH) return polygons.slice();
    let front = [], back = [];
    for (let i = 0; i < polygons.length; i++) {
      this.plane.splitPolygon(polygons[i], front, back, front, back);
      if (front.length + back.length > MAX_POST_SPLIT_POLYS) {
        throw new Error("CSG geometry exploded beyond safe polygon limit.");
      }
    }
    front = this.front ? this.front.clipPolygons(front, depth + 1) : front;
    back = this.back ? this.back.clipPolygons(back, depth + 1) : [];
    return front.concat(back);
  }
  clipTo(bsp) {
    this.polygons = bsp.clipPolygons(this.polygons);
    if (this.front) this.front.clipTo(bsp);
    if (this.back) this.back.clipTo(bsp);
  }
  allPolygons() {
    let list = this.polygons.slice();
    if (this.front) list = list.concat(this.front.allPolygons());
    if (this.back) list = list.concat(this.back.allPolygons());
    return list;
  }
  build(polygons, depth = 0) {
    if (!polygons.length) return;
    if (depth >= MAX_BSP_DEPTH) {
      this.polygons.push(...polygons);
      return;
    }
    if (!this.plane) this.plane = polygons[0].plane.clone();
    const front = [], back = [];
    for (let i = 0; i < polygons.length; i++) {
      this.plane.splitPolygon(polygons[i], this.polygons, this.polygons, front, back);
      if (front.length + back.length + this.polygons.length > MAX_POST_SPLIT_POLYS) {
        throw new Error("CSG geometry exploded beyond safe polygon limit.");
      }
    }
    if (front.length) {
      if (!this.front) this.front = new BspNode();
      this.front.build(front, depth + 1);
    }
    if (back.length) {
      if (!this.back) this.back = new BspNode();
      this.back.build(back, depth + 1);
    }
  }
}

function extractWorldPolygons(obj) {
  obj.updateMatrixWorld(true);
  const polys = [];
  const normMat = new THREE.Matrix3();
  obj.traverse((child) => {
    if (!child.isMesh || child.userData.isWireOverlay || child.userData.isLightProxy || child.userData.isVertexHandle) return;
    const g = child.geometry;
    const pos = g.getAttribute("position");
    if (!pos) return;
    const norm = g.getAttribute("normal");
    const uv = g.getAttribute("uv");
    const idx = g.getIndex();
    normMat.getNormalMatrix(child.matrixWorld);

    const triCount = idx ? Math.floor(idx.count / 3) : Math.floor(pos.count / 3);
    const readVert = (vi, fallbackNorm) => {
      const p = new THREE.Vector3(pos.getX(vi), pos.getY(vi), pos.getZ(vi)).applyMatrix4(child.matrixWorld);
      const n = norm
        ? new THREE.Vector3(norm.getX(vi), norm.getY(vi), norm.getZ(vi)).applyMatrix3(normMat).normalize()
        : fallbackNorm.clone();
      const u = uv ? new THREE.Vector2(uv.getX(vi), uv.getY(vi)) : new THREE.Vector2();
      return new CsgVertex(p, n, u);
    };

    const flipWinding = child.matrixWorld.determinant() < 0;
    for (let t = 0; t < triCount; t++) {
      const i0 = idx ? idx.getX(t * 3) : t * 3;
      const i1 = idx ? idx.getX(t * 3 + (flipWinding ? 2 : 1)) : t * 3 + (flipWinding ? 2 : 1);
      const i2 = idx ? idx.getX(t * 3 + (flipWinding ? 1 : 2)) : t * 3 + (flipWinding ? 1 : 2);
      const p0 = new THREE.Vector3(pos.getX(i0), pos.getY(i0), pos.getZ(i0)).applyMatrix4(child.matrixWorld);
      const p1 = new THREE.Vector3(pos.getX(i1), pos.getY(i1), pos.getZ(i1)).applyMatrix4(child.matrixWorld);
      const p2 = new THREE.Vector3(pos.getX(i2), pos.getY(i2), pos.getZ(i2)).applyMatrix4(child.matrixWorld);
      const facePl = CsgPlane.fromPoints(p0, p1, p2);
      if (!facePl) continue;
      polys.push(new CsgPolygon([readVert(i0, facePl.normal), readVert(i1, facePl.normal), readVert(i2, facePl.normal)], facePl));
    }
  });
  return polys;
}

function polygonsToGeometry(polygons) {
  const pos = [];
  const norm = [];
  const uv = [];
  for (let i = 0; i < polygons.length; i++) {
    const verts = polygons[i].vertices;
    for (let j = 2; j < verts.length; j++) {
      for (const v of [verts[0], verts[j - 1], verts[j]]) {
        pos.push(v.pos.x, v.pos.y, v.pos.z);
        norm.push(v.normal.x, v.normal.y, v.normal.z);
        uv.push(v.uv.x, v.uv.y);
      }
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute("normal", new THREE.Float32BufferAttribute(norm, 3));
  geo.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
  geo.computeBoundingBox();
  const center = geo.boundingBox && !geo.boundingBox.isEmpty() ? geo.boundingBox.getCenter(new THREE.Vector3()) : new THREE.Vector3();
  geo.translate(-center.x, -center.y, -center.z);
  geo.computeBoundingSphere();
  return { geometry: geo, center };
}

export function performCsgBoolean(objA, objB, op = "union") {
  const polysA = extractWorldPolygons(objA);
  const polysB = extractWorldPolygons(objB);
  if (polysA.length === 0 || polysB.length === 0) {
    throw new Error("Both selected objects must contain mesh triangles for CSG Boolean.");
  }
  if (polysA.length + polysB.length > MAX_CSG_POLYS) {
    throw new Error(`CSG triangle limit is ${MAX_CSG_POLYS.toLocaleString()} combined polygons (current: ${polysA.length + polysB.length}).`);
  }

  const a = new BspNode(polysA);
  const b = new BspNode(polysB);

  if (op === "union") {
    a.clipTo(b);
    b.clipTo(a);
    b.invert();
    b.clipTo(a);
    b.invert();
    a.build(b.allPolygons());
  } else if (op === "subtract") {
    a.invert();
    a.clipTo(b);
    b.clipTo(a);
    b.invert();
    b.clipTo(a);
    b.invert();
    a.build(b.allPolygons());
    a.invert();
  } else if (op === "intersect") {
    a.invert();
    b.clipTo(a);
    b.invert();
    a.clipTo(b);
    b.clipTo(a);
    a.build(b.allPolygons());
    a.invert();
  } else {
    throw new Error(`Unknown CSG operation: ${op}`);
  }

  const outPolys = a.allPolygons();
  if (outPolys.length === 0) {
    throw new Error("CSG result is empty (meshes may not overlap or subtract removed entire volume).");
  }

  const { geometry, center } = polygonsToGeometry(outPolys);
  let baseMat = null;
  objA.traverse((c) => {
    if (!baseMat && c.isMesh && !c.userData.isWireOverlay && !c.userData.isLightProxy && !c.userData.isVertexHandle) {
      const raw = c.userData.originalMaterial || c.material;
      baseMat = Array.isArray(raw) ? raw[0] : raw;
    }
  });
  const mat = baseMat?.clone ? baseMat.clone() : new THREE.MeshStandardMaterial({ color: 0x9aa4b8, roughness: 0.55, metalness: 0.12 });
  const mesh = new THREE.Mesh(geometry, mat);
  mesh.position.copy(center);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  mesh.userData.originalMaterial = mat;
  mesh.name = `CSG_${op.charAt(0).toUpperCase() + op.slice(1)}`;
  return mesh;
}

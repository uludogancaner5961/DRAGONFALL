// Çevre nesneleri: instanced ağaçlar/kayalar/otlar (rüzgâr shader'ı),
// LOD'lu evler, kale duvarları, kuleler, sütunlar, meşaleler, portallar,
// sandıklar, toplama noktaları, NPC'ler, lav havuzları.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { barkTextures, stoneBrickTextures, woodTextures, roofTexture, grassBladeTexture, lavaTexture, groundTextures, clothTexture } from '../core/textures.js';
import { mulberry32 } from '../core/utils.js';
import { buildSkeleton, limb, latheMesh, sphereMesh, cylMesh, coneMesh, boxMesh, ProceduralCharacter } from '../player/rig.js';
import { bakeRig } from '../core/bake.js';

export const windUniform = { value: 0 };

const CELL = 48;
/** Konumları ızgara hücrelerine böl: her hücre ayrı InstancedMesh olur ve görüş dışındaysa çizilmez */
function cells(items, getXZ) {
  const map = new Map();
  for (const it of items) {
    const [x, z] = getXZ(it);
    const k = Math.floor(x / CELL) + ',' + Math.floor(z / CELL);
    if (!map.has(k)) map.set(k, []);
    map.get(k).push(it);
  }
  return [...map.values()];
}

function addWind(mat, strength, key) {
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uWindTime = windUniform;
    shader.vertexShader = 'uniform float uWindTime;\n' + shader.vertexShader.replace('#include <begin_vertex>', `
      #include <begin_vertex>
      float wh = max(0.0, position.y);
      #ifdef USE_INSTANCING
        vec4 wpos = instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0);
      #else
        vec4 wpos = vec4(0.0);
      #endif
      float wph = wpos.x * 0.13 + wpos.z * 0.11;
      transformed.x += sin(uWindTime * 1.7 + wph) * ${strength.toFixed(4)} * wh * wh;
      transformed.z += cos(uWindTime * 1.25 + wph * 1.3) * ${(strength * 0.6).toFixed(4)} * wh * wh;
    `);
  };
  mat.customProgramCacheKey = () => 'wind_' + key;
  return mat;
}

function vcolor(geo, fn) {
  const p = geo.attributes.position;
  const cols = new Float32Array(p.count * 3);
  const c = new THREE.Color();
  for (let i = 0; i < p.count; i++) {
    fn(p.getX(i), p.getY(i), p.getZ(i), c);
    cols[i * 3] = c.r; cols[i * 3 + 1] = c.g; cols[i * 3 + 2] = c.b;
  }
  geo.setAttribute('color', new THREE.BufferAttribute(cols, 3));
  return geo;
}

function jitter(geo, amt, seed = 1) {
  const rng = mulberry32(seed);
  const p = geo.attributes.position;
  const map = new Map();
  for (let i = 0; i < p.count; i++) {
    const k = `${p.getX(i).toFixed(3)},${p.getY(i).toFixed(3)},${p.getZ(i).toFixed(3)}`;
    if (!map.has(k)) map.set(k, [(rng() - 0.5) * amt, (rng() - 0.5) * amt * 0.6, (rng() - 0.5) * amt]);
    const j = map.get(k);
    p.setXYZ(i, p.getX(i) + j[0], p.getY(i) + j[1], p.getZ(i) + j[2]);
  }
  geo.computeVertexNormals();
  return geo;
}

function strip(geo) {
  // birleştirme için ortak öznitelik seti
  const g = geo.index ? geo.toNonIndexed() : geo;
  for (const k of Object.keys(g.attributes)) if (!['position', 'normal', 'uv', 'color'].includes(k)) g.deleteAttribute(k);
  if (!g.attributes.uv) g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(g.attributes.position.count * 2), 2));
  if (!g.attributes.color) vcolor(g, (x, y, z, c) => c.setRGB(1, 1, 1));
  return g;
}

// ------------------------------------------------------------------ Ağaç tipleri
const treeCache = {};
function treeGeometries(kind) {
  if (treeCache[kind]) return treeCache[kind];
  let trunk, foliage = null;
  if (kind === 'pine' || kind === 'snowpine') {
    trunk = new THREE.CylinderGeometry(0.14, 0.28, 3.4, 7).translate(0, 1.7, 0);
    const parts = [];
    const layers = 5;
    for (let i = 0; i < layers; i++) {
      const r = 2.1 - i * 0.36, h = 2.2 - i * 0.18;
      const g = new THREE.ConeGeometry(r, h, 9, 2).translate(0, 2.0 + i * 1.05 + h / 2, 0);
      jitter(g, 0.35, 10 + i);
      parts.push(g);
    }
    foliage = mergeGeometries(parts.map(strip));
    vcolor(foliage, (x, y, z, c) => {
      const t = Math.min(1, (y - 2) / 6);
      if (kind === 'snowpine') c.setRGB(0.16 + t * 0.4, 0.22 + t * 0.4, 0.2 + t * 0.45);
      else c.setRGB(0.07 + t * 0.06, 0.15 + t * 0.12, 0.09 + t * 0.05);
      // kar: üst yüzeyler beyaz
    });
  } else if (kind === 'oak') {
    trunk = mergeGeometries([
      new THREE.CylinderGeometry(0.22, 0.4, 3.2, 7).translate(0, 1.6, 0),
      new THREE.CylinderGeometry(0.08, 0.16, 1.8, 5).rotateZ(0.8).translate(0.7, 3.2, 0),
      new THREE.CylinderGeometry(0.08, 0.15, 1.6, 5).rotateZ(-0.7).translate(-0.6, 3.0, 0.2),
    ].map(strip));
    const parts = [];
    const blobs = [[0, 4.6, 0, 2.0], [1.3, 4.0, 0.4, 1.4], [-1.2, 3.9, -0.3, 1.5], [0.3, 5.6, -0.4, 1.3], [-0.4, 4.3, 1.2, 1.3]];
    blobs.forEach(([x, y, z, r], i) => parts.push(jitter(new THREE.IcosahedronGeometry(r, 1).translate(x, y, z), 0.5, 20 + i)));
    foliage = mergeGeometries(parts.map(strip));
    vcolor(foliage, (x, y, z, c) => {
      const t = Math.min(1, (y - 3) / 3.5);
      c.setRGB(0.1 + t * 0.08, 0.16 + t * 0.12, 0.07 + t * 0.03);
    });
  } else {
    // ölü ağaç
    const parts = [new THREE.CylinderGeometry(0.12, 0.35, 4.5, 6).translate(0, 2.25, 0)];
    const rng = mulberry32(7);
    for (let i = 0; i < 6; i++) {
      const y = 1.8 + rng() * 2.5, a = rng() * Math.PI * 2, l = 0.8 + rng() * 1.4;
      parts.push(new THREE.CylinderGeometry(0.03, 0.09, l, 4).translate(0, l / 2, 0).rotateZ(0.6 + rng() * 0.6).rotateY(a).translate(0, y, 0));
    }
    trunk = mergeGeometries(parts.map(strip));
  }
  trunk = strip(trunk);
  treeCache[kind] = { trunk, foliage };
  return treeCache[kind];
}

/** Bir grup ağacı instanced olarak ekler ve çarpışma daireleri kaydeder */
export function addTrees(world, kind, positions, opts = {}) {
  if (!positions.length) return;
  const { trunk, foliage } = treeGeometries(kind);
  trunk.userData.shared = true;
  if (foliage) foliage.userData.shared = true;
  const bark = barkTextures();
  const trunkMat = new THREE.MeshStandardMaterial({ map: bark.map, normalMap: bark.normal, color: opts.trunkColor ?? (kind === 'dead' ? 0x6a625a : 0x8a7a6a), roughness: 0.95 });
  addWind(trunkMat, kind === 'dead' ? 0.002 : 0.0015, 'trunk' + kind);
  let fMat = null;
  if (foliage) {
    fMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.85, flatShading: true, color: opts.leafTint ?? 0xffffff });
    addWind(fMat, kind === 'oak' ? 0.008 : 0.006, 'leaf' + kind);
  }
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), s = new THREE.Vector3(), p = new THREE.Vector3();
  const up = new THREE.Vector3(0, 1, 0);
  for (const group of cells(positions, (it) => it)) {
    const tMesh = new THREE.InstancedMesh(trunk, trunkMat, group.length);
    const fMesh = foliage ? new THREE.InstancedMesh(foliage, fMat, group.length) : null;
    group.forEach(([x, z, scale, rot], i) => {
      const y = world.heightAt(x, z) - 0.15;
      p.set(x, y, z);
      q.setFromAxisAngle(up, rot);
      s.setScalar(scale);
      m.compose(p, q, s);
      tMesh.setMatrixAt(i, m);
      if (fMesh) fMesh.setMatrixAt(i, m);
      world.physics.addCircle(x, z, 0.35 * scale, y - 1, y + 6 * scale);
    });
    tMesh.castShadow = true; tMesh.receiveShadow = true;
    tMesh.computeBoundingSphere();
    world.group.add(tMesh);
    if (fMesh) { fMesh.castShadow = true; fMesh.receiveShadow = true; fMesh.computeBoundingSphere(); world.group.add(fMesh); }
  }
}

// ------------------------------------------------------------------ Kayalar
let rockGeo = null;
export function addRocks(world, positions, color = 0x5a5650, opts = {}) {
  if (!positions.length) return;
  if (!rockGeo) {
    rockGeo = new THREE.IcosahedronGeometry(1, 1);
    const p = rockGeo.attributes.position;
    const rng = mulberry32(3);
    const seen = new Map();
    for (let i = 0; i < p.count; i++) {
      const k = `${p.getX(i).toFixed(3)},${p.getY(i).toFixed(3)},${p.getZ(i).toFixed(3)}`;
      if (!seen.has(k)) seen.set(k, 0.75 + rng() * 0.45);
      const f = seen.get(k);
      p.setXYZ(i, p.getX(i) * f, p.getY(i) * f * 0.7, p.getZ(i) * f);
    }
    rockGeo.computeVertexNormals();
  }
  const tex = groundTextures();
  const mat = new THREE.MeshStandardMaterial({ color, roughness: 0.92, flatShading: true, map: tex.map, emissive: opts.emissive ?? 0x000000, emissiveIntensity: opts.emissiveIntensity ?? 1 });
  rockGeo.userData.shared = true;
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler();
  for (const group of cells(positions, (it) => it)) {
    const mesh = new THREE.InstancedMesh(rockGeo, mat, group.length);
    group.forEach(([x, z, scale, rot], i) => {
      const y = world.heightAt(x, z);
      e.set(rot * 0.3, rot, rot * 0.2);
      q.setFromEuler(e);
      m.compose(new THREE.Vector3(x, y + scale * 0.15, z), q, new THREE.Vector3(scale, scale, scale));
      mesh.setMatrixAt(i, m);
      if (scale > 0.7 && !opts.noCollide) world.physics.addCircle(x, z, scale * 0.85, y - 1, y + scale * 0.9);
    });
    mesh.castShadow = true; mesh.receiveShadow = true;
    mesh.computeBoundingSphere();
    world.group.add(mesh);
  }
}

// ------------------------------------------------------------------ Otlar
export function addGrass(world, count, area, predicate, tint = 0x8a9a5a, size = 1) {
  if (count <= 0) return;
  const g1 = new THREE.PlaneGeometry(1, 1).translate(0, 0.5, 0);
  const g2 = g1.clone().rotateY(Math.PI / 2);
  const geo = mergeGeometries([g1, g2]);
  const mat = new THREE.MeshStandardMaterial({ map: grassBladeTexture(), alphaTest: 0.45, side: THREE.DoubleSide, color: tint, roughness: 1 });
  addWind(mat, 0.12, 'grass');
  const rng = mulberry32(99);
  const items = [];
  let guard = 0;
  while (items.length < count && guard++ < count * 6) {
    const x = (rng() - 0.5) * area, z = (rng() - 0.5) * area;
    if (!predicate(x, z)) continue;
    items.push([x, z, (0.6 + rng() * 0.7) * size, rng() * Math.PI]);
  }
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0);
  for (const group of cells(items, (it) => it)) {
    const mesh = new THREE.InstancedMesh(geo, mat, group.length);
    group.forEach(([x, z, s, r], i) => {
      q.setFromAxisAngle(up, r);
      m.compose(new THREE.Vector3(x, world.heightAt(x, z) - 0.05, z), q, new THREE.Vector3(s * 1.2, s, s * 1.2));
      mesh.setMatrixAt(i, m);
    });
    mesh.receiveShadow = true;
    mesh.computeBoundingSphere();
    world.group.add(mesh);
  }
}

// ------------------------------------------------------------------ Ortak materyaller
let MATS = null;
export function mats() {
  if (MATS) return MATS;
  const brick = stoneBrickTextures();
  const wood = woodTextures();
  const shared = (m) => { m.userData.shared = true; return m; };
  MATS = {
    stone: shared(new THREE.MeshStandardMaterial({ map: brick.map, normalMap: brick.normal, roughness: 0.9, color: 0xb0aaa0 })),
    darkStone: shared(new THREE.MeshStandardMaterial({ map: brick.map, normalMap: brick.normal, roughness: 0.9, color: 0x6a6670 })),
    obsidian: shared(new THREE.MeshStandardMaterial({ map: brick.map, normalMap: brick.normal, roughness: 0.4, metalness: 0.3, color: 0x2a2228 })),
    wood: shared(new THREE.MeshStandardMaterial({ map: wood.map, roughness: 0.85, color: 0xb09070 })),
    darkWood: shared(new THREE.MeshStandardMaterial({ map: wood.map, roughness: 0.9, color: 0x5a4a3a })),
    plaster: shared(new THREE.MeshStandardMaterial({ color: 0xb8a888, roughness: 0.95 })),
    roof: shared(new THREE.MeshStandardMaterial({ map: roofTexture(), roughness: 0.85, color: 0xffffff })),
    slate: shared(new THREE.MeshStandardMaterial({ color: 0x2e3038, roughness: 0.7, metalness: 0.2 })),
    iron: shared(new THREE.MeshStandardMaterial({ color: 0x3a3a40, roughness: 0.5, metalness: 0.9 })),
    gold: shared(new THREE.MeshStandardMaterial({ color: 0xb8902a, roughness: 0.3, metalness: 1 })),
    window: shared(new THREE.MeshBasicMaterial({ color: 0xffb060 })),
    flame: shared(new THREE.MeshBasicMaterial({ color: 0xffa040, transparent: true, opacity: 0.9, blending: THREE.AdditiveBlending, depthWrite: false })),
    cloth: shared(new THREE.MeshStandardMaterial({ map: clothTexture(), color: 0x6a1a1a, roughness: 0.95, side: THREE.DoubleSide })),
  };
  return MATS;
}

function m(geo, mat, cast = true, recv = true) {
  const x = new THREE.Mesh(geo, mat);
  x.castShadow = cast;
  x.receiveShadow = recv;
  return x;
}

function prism(w, h, d) {
  const s = new THREE.Shape();
  s.moveTo(-w / 2, 0); s.lineTo(0, h); s.lineTo(w / 2, 0); s.closePath();
  const g = new THREE.ExtrudeGeometry(s, { depth: d, bevelEnabled: false });
  g.translate(0, 0, -d / 2);
  return g;
}

// ------------------------------------------------------------------ Ev (LOD)
export function addHouse(world, x, z, rot = 0, w = 6, d = 5, opts = {}) {
  const M = mats();
  const y = world.heightAt(x, z);
  const lod = new THREE.LOD();
  // yüksek detay
  const hi = new THREE.Group();
  const found = m(new THREE.BoxGeometry(w + 0.3, 1.2, d + 0.3), M.stone);
  found.position.y = 0.3;
  hi.add(found);
  const walls = m(new THREE.BoxGeometry(w, 2.8, d), M.plaster);
  walls.position.y = 2.3;
  hi.add(walls);
  // ahşap kirişler
  const beamGeo = new THREE.BoxGeometry(0.18, 2.8, 0.18);
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
    const b = m(beamGeo, M.darkWood);
    b.position.set(sx * w / 2, 2.3, sz * d / 2);
    hi.add(b);
  }
  for (const sz of [-1, 1]) {
    const hb = m(new THREE.BoxGeometry(w, 0.18, 0.2), M.darkWood);
    hb.position.set(0, 3.0, sz * d / 2);
    hi.add(hb);
    const diag = m(new THREE.BoxGeometry(0.14, 2.2, 0.16), M.darkWood);
    diag.position.set(-w / 4, 2.25, sz * (d / 2 + 0.01));
    diag.rotation.z = 0.6;
    hi.add(diag);
  }
  const roof = m(prism(w + 1.2, 2.4, d + 1.0), M.roof);
  roof.position.y = 3.7;
  hi.add(roof);
  const chim = m(new THREE.BoxGeometry(0.7, 2.2, 0.7), M.stone);
  chim.position.set(w * 0.25, 5.2, d * 0.15);
  hi.add(chim);
  const door = m(new THREE.BoxGeometry(1.1, 2.0, 0.12), M.darkWood);
  door.position.set(0, 1.9, d / 2 + 0.05);
  hi.add(door);
  for (const sx of [-1, 1]) {
    const win = new THREE.Mesh(new THREE.PlaneGeometry(0.7, 0.6), M.window);
    win.position.set(sx * w * 0.3, 2.6, d / 2 + 0.03);
    hi.add(win);
    const frame = m(new THREE.BoxGeometry(0.85, 0.08, 0.1), M.darkWood);
    frame.position.set(sx * w * 0.3, 2.28, d / 2 + 0.05);
    hi.add(frame);
  }
  lod.addLevel(hi, 0);
  // düşük detay
  const lo = new THREE.Group();
  const lw = m(new THREE.BoxGeometry(w, 3.4, d), M.plaster, false);
  lw.position.y = 1.7;
  lo.add(lw);
  const lr = m(prism(w + 1.2, 2.4, d + 1.0), M.roof, false);
  lr.position.y = 3.7;
  lo.add(lr);
  lod.addLevel(lo, 75);
  lod.position.set(x, y, z);
  lod.rotation.y = rot;
  world.group.add(lod);
  world.physics.addBox(x, z, w / 2 + 0.2, d / 2 + 0.2, rot, y - 1, y + 6);
  // baca dumanı
  const chimWorld = new THREE.Vector3(w * 0.25, 6.4, d * 0.15).applyAxisAngle(new THREE.Vector3(0, 1, 0), rot).add(new THREE.Vector3(x, y, z));
  world.emitters.push({ pos: chimWorld, kind: 'chimney' });
  return lod;
}

// ------------------------------------------------------------------ Duvar & kule
export function addWall(world, x1, z1, x2, z2, h = 5, thick = 1.4, mat = null, crenel = true) {
  const M = mats();
  mat = mat || M.stone;
  const dx = x2 - x1, dz = z2 - z1;
  const len = Math.hypot(dx, dz);
  const ang = Math.atan2(dx, dz);
  const cx = (x1 + x2) / 2, cz = (z1 + z2) / 2;
  const y = Math.min(world.heightAt(x1, z1), world.heightAt(x2, z2), world.heightAt(cx, cz)) - 0.5;
  const parts = [new THREE.BoxGeometry(thick, h, len).translate(0, h / 2, 0)];
  if (crenel) {
    const n = Math.floor(len / 1.6);
    for (let i = 0; i < n; i++) parts.push(new THREE.BoxGeometry(thick * 1.05, 0.8, 0.8).translate(0, h + 0.4, -len / 2 + 0.8 + i * 1.6));
  }
  const geo = mergeGeometries(parts.map((g) => g.toNonIndexed()));
  // UV ölçeği: dokunun uzamasını önle
  const uv = geo.attributes.uv;
  const pos = geo.attributes.position;
  const nrm = geo.attributes.normal;
  for (let i = 0; i < uv.count; i++) {
    const ax = Math.abs(nrm.getX(i)), ay = Math.abs(nrm.getY(i));
    const px = pos.getX(i), py = pos.getY(i), pz = pos.getZ(i);
    if (ax > 0.5) uv.setXY(i, pz / 3, py / 3);
    else if (ay > 0.5) uv.setXY(i, px / 3, pz / 3);
    else uv.setXY(i, px / 3, py / 3);
  }
  const mesh = m(geo, mat);
  mesh.position.set(cx, y, cz);
  mesh.rotation.y = ang;
  world.group.add(mesh);
  world.physics.addBox(cx, cz, thick / 2, len / 2, ang, y - 1, y + h + 1);
  return mesh;
}

export function addTower(world, x, z, r = 3, h = 12, mat = null) {
  const M = mats();
  const y = world.heightAt(x, z) - 0.5;
  const g = new THREE.Group();
  const body = m(new THREE.CylinderGeometry(r, r * 1.1, h, 14, 1), mat || M.stone);
  body.position.y = h / 2;
  // UV düzelt
  const uv = body.geometry.attributes.uv;
  for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * r * 2, uv.getY(i) * h / 3);
  g.add(body);
  const top = m(new THREE.CylinderGeometry(r * 1.2, r * 1.1, 1, 14), mat || M.stone);
  top.position.y = h + 0.5;
  g.add(top);
  const roof = m(new THREE.ConeGeometry(r * 1.35, r * 1.8, 14), M.slate);
  roof.position.y = h + 1 + r * 0.9;
  g.add(roof);
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * Math.PI * 2 + 0.4;
    const win = new THREE.Mesh(new THREE.PlaneGeometry(0.5, 1.0), M.window);
    win.position.set(Math.sin(a) * (r + 0.02), h * 0.7, Math.cos(a) * (r + 0.02));
    win.rotation.y = a;
    g.add(win);
  }
  g.position.set(x, y, z);
  world.group.add(g);
  world.physics.addCircle(x, z, r * 1.1, y - 1, y + h + 2);
  return g;
}

// ------------------------------------------------------------------ Sütun (yıkılabilir)
export function addPillar(world, x, z, h = 7, r = 0.9, mat = null, destructible = false) {
  const M = mats();
  const y = world.heightAt(x, z);
  const geo = new THREE.CylinderGeometry(r, r * 1.1, h, 16, 6);
  const p = geo.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const a = Math.atan2(p.getZ(i), p.getX(i));
    const f = 1 + Math.cos(a * 8) * 0.04;
    p.setX(i, p.getX(i) * f);
    p.setZ(i, p.getZ(i) * f);
    if (p.getY(i) > h / 2 - 0.01) p.setY(i, p.getY(i) - Math.random() * 0.8); // kırık uç
  }
  geo.computeVertexNormals();
  geo.translate(0, h / 2, 0);
  const g = new THREE.Group();
  const body = m(geo, mat || M.stone);
  g.add(body);
  const base = m(new THREE.BoxGeometry(r * 2.6, 0.6, r * 2.6), mat || M.stone);
  base.position.y = 0.3;
  g.add(base);
  g.position.set(x, y, z);
  world.group.add(g);
  const col = world.physics.addCircle(x, z, r * 1.1, y - 1, y + h);
  if (destructible) {
    world.destructibles.push({
      pos: new THREE.Vector3(x, y, z), obj: g, body, col, alive: true, h,
      destroy(game) {
        if (!this.alive) return;
        this.alive = false;
        game.physics.remove(this.col);
        game.effects.debris(this.pos.clone().setY(this.pos.y + 1), 30, 0x3a3236, 8);
        game.effects.smoke(this.pos, 10, 0x4a4248, 3, 1.5);
        game.audio.play('crumble', { volume: 0.8 });
        const dir = Math.random() * Math.PI * 2;
        game.effects.addTimed(null, 1.6, (pp) => {
          const k = Math.min(1, pp * 1.4);
          g.rotation.set(Math.sin(dir) * k * 1.45, 0, Math.cos(dir) * k * 1.45);
          g.position.y = y - pp * 1.2;
          if (pp > 0.6 && !this._landed) { this._landed = true; game.effects.debris(this.pos.clone().add(new THREE.Vector3(Math.cos(dir) * h * 0.6, 0, -Math.sin(dir) * h * 0.6)), 20, 0x3a3236, 6); game.cameraRig.addShake(0.4); }
        });
      },
    });
  }
  return g;
}

// ------------------------------------------------------------------ Meşale / mangal
export function addTorch(world, x, z, opts = {}) {
  const M = mats();
  const y = opts.y ?? world.heightAt(x, z);
  const h = opts.height ?? 2.2;
  const g = new THREE.Group();
  if (!opts.wall) {
    const pole = m(new THREE.CylinderGeometry(0.06, 0.09, h, 6), M.darkWood);
    pole.position.y = h / 2;
    g.add(pole);
  }
  const bowl = m(new THREE.CylinderGeometry(0.28, 0.12, 0.25, 8), M.iron);
  bowl.position.y = h;
  g.add(bowl);
  const flame = new THREE.Mesh(new THREE.ConeGeometry(0.2, 0.6, 8), opts.color ? new THREE.MeshBasicMaterial({ color: opts.color, transparent: true, opacity: 0.9, blending: THREE.AdditiveBlending, depthWrite: false }) : M.flame);
  flame.position.y = h + 0.38;
  g.add(flame);
  g.position.set(x, y, z);
  world.group.add(g);
  const pos = new THREE.Vector3(x, y + h + 0.3, z);
  world.emitters.push({ pos, kind: 'torch', flame, color: opts.color });
  if (world.lightBudget > 0 && opts.light !== false) {
    world.lightBudget--;
    const light = new THREE.PointLight(opts.color || 0xff8a3a, opts.intensity ?? 14, opts.range ?? 16, 1.6);
    light.position.copy(pos);
    world.group.add(light);
    world.flickers.push({ light, base: light.intensity, ph: Math.random() * 10 });
  }
  if (!opts.wall) world.physics.addCircle(x, z, 0.25, y - 1, y + h);
  return g;
}

// ------------------------------------------------------------------ Lav havuzu
export function addLava(world, x, z, r, damage = true) {
  const tex = lavaTexture().clone();
  tex.needsUpdate = true;
  tex.userData.shared = false;
  tex.repeat.set(r / 4, r / 4);
  const geo = new THREE.CircleGeometry(r, 40);
  const p = geo.attributes.position;
  for (let i = 1; i < p.count; i++) {
    const a = Math.atan2(p.getY(i), p.getX(i));
    const f = 1 + Math.sin(a * 3 + x) * 0.12 + Math.sin(a * 7 + z) * 0.06;
    p.setXY(i, p.getX(i) * f, p.getY(i) * f);
  }
  geo.rotateX(-Math.PI / 2);
  const mat = new THREE.MeshStandardMaterial({ map: tex, emissiveMap: tex, emissive: 0xff5a10, emissiveIntensity: 1.6, roughness: 0.6 });
  const mesh = new THREE.Mesh(geo, mat);
  const y = world.heightAt(x, z);
  mesh.position.set(x, y + 0.12, z);
  mesh.receiveShadow = true;
  world.group.add(mesh);
  world.animated.push((dt, t) => { tex.offset.x = t * 0.01; tex.offset.y = Math.sin(t * 0.2) * 0.05; mat.emissiveIntensity = 1.4 + Math.sin(t * 1.5 + x) * 0.25; });
  world.emitters.push({ pos: new THREE.Vector3(x, y + 0.3, z), kind: 'lava', r });
  if (damage) world.hazards.push({ x, z, r: r * 0.85, dps: 0.08, kind: 'lava' });
  if (world.lightBudget > 0) {
    world.lightBudget--;
    const l = new THREE.PointLight(0xff5a10, 30 * Math.min(2, r / 4), r * 4, 1.5);
    l.position.set(x, y + 2, z);
    world.group.add(l);
    world.flickers.push({ light: l, base: l.intensity, ph: x });
  }
  return mesh;
}

// ------------------------------------------------------------------ Kristal kümesi
export function addCrystals(world, x, z, color = 0x7a4cff, n = 5, scale = 1) {
  const g = new THREE.Group();
  const mat = new THREE.MeshStandardMaterial({ color, emissive: color, emissiveIntensity: 1.2, roughness: 0.2, metalness: 0.1, transparent: true, opacity: 0.9 });
  const rng = mulberry32(Math.floor(x * 31 + z * 17));
  for (let i = 0; i < n; i++) {
    const h = (0.8 + rng() * 1.8) * scale;
    const c = m(new THREE.OctahedronGeometry(0.3 * scale, 0), mat);
    c.scale.set(1, h / (0.6 * scale) , 1);
    c.position.set((rng() - 0.5) * 1.4 * scale, h * 0.4, (rng() - 0.5) * 1.4 * scale);
    c.rotation.set((rng() - 0.5) * 0.6, rng() * 3, (rng() - 0.5) * 0.6);
    g.add(c);
  }
  g.position.set(x, world.heightAt(x, z), z);
  world.group.add(g);
  world.physics.addCircle(x, z, 0.8 * scale, -100, 100);
  return g;
}

// ------------------------------------------------------------------ Portal
export function createPortal(world, x, z, locked) {
  const M = mats();
  const y = world.heightAt(x, z);
  const g = new THREE.Group();
  const stoneMat = world.zoneId === 'lair' || world.zoneId === 'volcano' ? M.obsidian : M.darkStone;
  for (const s of [-1, 1]) {
    const pil = m(new THREE.BoxGeometry(1.1, 6, 1.1), stoneMat);
    pil.position.set(s * 2.6, 3, 0);
    g.add(pil);
    const cap = m(new THREE.BoxGeometry(1.4, 0.5, 1.4), stoneMat);
    cap.position.set(s * 2.6, 6.2, 0);
    g.add(cap);
  }
  const arch = m(new THREE.TorusGeometry(2.6, 0.5, 8, 24, Math.PI), stoneMat);
  arch.position.y = 6.2;
  g.add(arch);
  const rune = new THREE.Mesh(new THREE.TorusGeometry(2.6, 0.06, 6, 48, Math.PI), new THREE.MeshBasicMaterial({ color: locked ? 0xff3030 : 0x9a6cff }));
  rune.position.set(0, 6.2, 0.52);
  g.add(rune);
  // girdap
  const uniforms = { uTime: { value: 0 }, uColor: { value: new THREE.Color(locked ? 0xff2a2a : 0x8a4cff) }, uLocked: { value: locked ? 1 : 0 } };
  const disc = new THREE.Mesh(new THREE.PlaneGeometry(4.6, 6.8), new THREE.ShaderMaterial({
    uniforms, transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending,
    vertexShader: `varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix*modelViewMatrix*vec4(position,1.0);} `,
    fragmentShader: `uniform float uTime; uniform vec3 uColor; uniform float uLocked; varying vec2 vUv;
      void main(){ vec2 p = (vUv - vec2(0.5, 0.45)) * vec2(1.0, 1.45);
        float r = length(p); float a = atan(p.y, p.x);
        float sw = sin(a * 5.0 + r * 14.0 - uTime * 3.0) * 0.5 + 0.5;
        float mask = smoothstep(0.52, 0.38, r) * (vUv.y < 0.45 ? smoothstep(0.0, 0.02, vUv.y) : 1.0);
        float core = smoothstep(0.35, 0.0, r);
        vec3 col = uColor * (0.5 + sw * 0.9) + vec3(1.0) * core * 0.35;
        float alpha = mask * (0.45 + sw * 0.4) * (uLocked > 0.5 ? 0.45 : 1.0);
        gl_FragColor = vec4(col, alpha); }`,
  }));
  disc.position.y = 3.6;
  g.add(disc);
  g.position.set(x, y, z);
  g.rotation.y = Math.atan2(-x, -z); // merkeze bak
  world.group.add(g);
  world.animated.push((dt, t) => { uniforms.uTime.value = t; });
  world.emitters.push({ pos: new THREE.Vector3(x, y + 3, z), kind: 'portal', color: locked ? 0xff3030 : 0x9a6cff });
  if (world.lightBudget > 0) {
    world.lightBudget--;
    const l = new THREE.PointLight(locked ? 0xff3030 : 0x8a4cff, 20, 18, 1.6);
    l.position.set(x, y + 3, z);
    world.group.add(l);
  }
  for (const s of [-1, 1]) {
    const px = x + Math.cos(g.rotation.y) * s * 2.6, pz = z - Math.sin(g.rotation.y) * s * 2.6;
    world.physics.addCircle(px, pz, 0.8, y - 1, y + 7);
  }
  return { group: g, uniforms };
}

// ------------------------------------------------------------------ Sandık
export function createChest(world, x, z, rot = 0, golden = false) {
  const M = mats();
  const y = world.heightAt(x, z);
  const g = new THREE.Group();
  const base = m(new THREE.BoxGeometry(1.3, 0.7, 0.85), M.darkWood);
  base.position.y = 0.35;
  g.add(base);
  const bandMat = golden ? M.gold : M.iron;
  for (const sx of [-0.45, 0.45]) {
    const band = m(new THREE.BoxGeometry(0.1, 0.72, 0.88), bandMat);
    band.position.set(sx, 0.36, 0);
    g.add(band);
  }
  const lid = new THREE.Group();
  lid.position.set(0, 0.7, -0.42);
  const lidMesh = m(new THREE.CylinderGeometry(0.42, 0.42, 1.3, 12, 1, false, 0, Math.PI), M.darkWood);
  lidMesh.rotation.z = Math.PI / 2;
  lidMesh.rotation.y = Math.PI / 2;
  lidMesh.position.z = 0.42;
  lidMesh.scale.set(1, 1, 1);
  lid.add(lidMesh);
  const lock = m(new THREE.BoxGeometry(0.18, 0.22, 0.08), M.gold);
  lock.position.set(0, -0.02, 0.86);
  lid.add(lock);
  g.add(lid);
  const glow = new THREE.Mesh(new THREE.CylinderGeometry(0.7, 0.9, 3, 12, 1, true).translate(0, 1.5, 0),
    new THREE.MeshBasicMaterial({ color: golden ? 0xffc040 : 0xffe0a0, transparent: true, opacity: 0.12, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide }));
  g.add(glow);
  g.position.set(x, y, z);
  g.rotation.y = rot;
  world.group.add(g);
  world.physics.addBox(x, z, 0.7, 0.45, rot, y - 1, y + 1);
  return { group: g, lid, glow };
}

// ------------------------------------------------------------------ Toplama noktası
export function createNode(world, x, z, kind) {
  const g = new THREE.Group();
  const y = world.heightAt(x, z);
  let color;
  if (kind === 'moon_herb') {
    color = 0x6affe0;
    const stemMat = new THREE.MeshStandardMaterial({ color: 0x2a5a3a, roughness: 0.8 });
    const bloomMat = new THREE.MeshStandardMaterial({ color: 0x8affe8, emissive: 0x3affd0, emissiveIntensity: 1.5 });
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2, r = 0.25 + (i % 2) * 0.15;
      const st = m(new THREE.CylinderGeometry(0.015, 0.02, 0.6, 4), stemMat);
      st.position.set(Math.cos(a) * r, 0.3, Math.sin(a) * r);
      st.rotation.set(Math.sin(a) * 0.3, 0, Math.cos(a) * 0.3);
      g.add(st);
      const b = m(new THREE.SphereGeometry(0.07, 8, 6), bloomMat, false);
      b.position.set(Math.cos(a) * r * 1.2, 0.62, Math.sin(a) * r * 1.2);
      g.add(b);
    }
  } else if (kind === 'lava_stone') {
    color = 0xff6a2a;
    const rock = m(new THREE.DodecahedronGeometry(0.8, 0), new THREE.MeshStandardMaterial({ color: 0x2a2220, roughness: 0.8, emissive: 0xff4a10, emissiveIntensity: 0.6, emissiveMap: lavaTexture(), flatShading: true }));
    rock.position.y = 0.5;
    rock.scale.set(1, 0.75, 1);
    g.add(rock);
  } else if (kind === 'spider_silk') {
    color = 0xe0e8ff;
    const coc = m(new THREE.SphereGeometry(0.4, 10, 8), new THREE.MeshStandardMaterial({ color: 0xe8ecf4, roughness: 0.9, emissive: 0x404858, emissiveIntensity: 0.5 }));
    coc.scale.set(1, 1.6, 1);
    coc.position.y = 0.7;
    g.add(coc);
  } else {
    color = 0x9a6cff;
    const crystal = m(new THREE.OctahedronGeometry(0.4, 0), new THREE.MeshStandardMaterial({ color: 0x6a3cff, emissive: 0x6a3cff, emissiveIntensity: 1.4 }));
    crystal.scale.set(1, 2, 1);
    crystal.position.y = 0.8;
    g.add(crystal);
  }
  g.position.set(x, y, z);
  world.group.add(g);
  return { group: g, color };
}

// ------------------------------------------------------------------ NPC
export function createNPC(world, x, z, { robe = 0x3a2a4a, hood = true, staff = true, beard = true, facing = 0 } = {}) {
  const rig = buildSkeleton({ hipH: 0.9 });
  const j = rig.joints;
  const robeMat = new THREE.MeshStandardMaterial({ color: robe, roughness: 0.95, map: clothTexture() });
  const skin = new THREE.MeshStandardMaterial({ color: 0xc09070, roughness: 0.7 });
  const hairMat = new THREE.MeshStandardMaterial({ color: 0xd8d8d0, roughness: 1 });
  j.hips.add(latheMesh([[0.18, 0.05], [0.24, -0.3], [0.32, -0.9]], robeMat, { depth: 0.9 }));
  j.spine.add(latheMesh([[0.16, 0], [0.18, 0.15], [0.19, 0.3]], robeMat, { depth: 0.85 }));
  j.chest.add(latheMesh([[0.19, -0.02], [0.22, 0.12], [0.2, 0.26], [0.1, 0.33]], robeMat, { depth: 0.8 }));
  const head = sphereMesh(0.12, skin, 0.9, 1.05, 1, 12);
  head.position.y = 0.11;
  j.head.add(head);
  if (beard) {
    const b = coneMesh(0.09, 0.3, hairMat, 8);
    b.rotation.x = Math.PI;
    b.position.set(0, -0.02, 0.07);
    j.head.add(b);
  }
  if (hood) {
    const h = sphereMesh(0.15, robeMat, 1, 1.1, 1.1, 12);
    h.position.set(0, 0.14, -0.02);
    j.head.add(h);
  }
  for (const s of ['l', 'r']) {
    limb(j[s + 'Shoulder'], 0.32, 0.075, 0.09, robeMat);
    limb(j[s + 'Elbow'], 0.3, 0.09, 0.1, robeMat);
    j[s + 'Hand'].add(sphereMesh(0.045, skin, 1, 1, 1, 8));
  }
  if (staff) {
    const st = cylMesh(0.03, 0.035, 1.9, mats().darkWood, 6);
    st.rotation.x = 1.7;
    st.position.set(0, -0.05, 0.05);
    j.lHand.add(st);
    const orb = sphereMesh(0.08, new THREE.MeshBasicMaterial({ color: 0x8ad0ff }), 1, 1, 1, 10);
    orb.position.set(0, -0.04, 1.0);
    j.lHand.add(orb);
  }
  bakeRig(rig.root, { key: `npc_${robe}_${hood}_${staff}_${beard}` });
  const ch = new ProceduralCharacter(rig);
  ch.animator.extra = { lShoulder: [-0.5, 0, 0.1], lElbow: [-1.2, 0, 0] };
  rig.root.position.set(x, world.heightAt(x, z), z);
  rig.root.rotation.y = facing;
  world.group.add(rig.root);
  world.animated.push((dt) => ch.update(dt));
  world.physics.addCircle(x, z, 0.45, -100, 100);
  return ch;
}

export function addQuestBoard(world, x, z, rot = 0) {
  const M = mats();
  const y = world.heightAt(x, z);
  const g = new THREE.Group();
  for (const s of [-1, 1]) {
    const post = m(new THREE.BoxGeometry(0.18, 2.6, 0.18), M.darkWood);
    post.position.set(s * 1.1, 1.3, 0);
    g.add(post);
  }
  const board = m(new THREE.BoxGeometry(2.4, 1.4, 0.1), M.wood);
  board.position.y = 1.7;
  g.add(board);
  const paper = new THREE.MeshStandardMaterial({ color: 0xe8dcc0, roughness: 1 });
  for (let i = 0; i < 4; i++) {
    const p = m(new THREE.PlaneGeometry(0.42, 0.55), paper, false);
    p.position.set(-0.8 + i * 0.52, 1.7 + (i % 2) * 0.12, 0.06);
    p.rotation.z = (i - 1.5) * 0.06;
    g.add(p);
  }
  const roof = m(prism(2.9, 0.6, 0.6), M.roof);
  roof.position.y = 2.6;
  g.add(roof);
  g.position.set(x, y, z);
  g.rotation.y = rot;
  world.group.add(g);
  world.physics.addBox(x, z, 1.3, 0.2, rot, y - 1, y + 3);
}

export function addMerchantStall(world, x, z, rot = 0) {
  const M = mats();
  const y = world.heightAt(x, z);
  const g = new THREE.Group();
  const table = m(new THREE.BoxGeometry(3, 0.9, 1.2), M.wood);
  table.position.y = 0.45;
  g.add(table);
  for (const sx of [-1.4, 1.4]) for (const sz of [-0.9, 0.6]) {
    const p = m(new THREE.CylinderGeometry(0.06, 0.06, 2.8, 6), M.darkWood);
    p.position.set(sx, 1.4, sz);
    g.add(p);
  }
  const awning = m(new THREE.BoxGeometry(3.4, 0.08, 2.0), new THREE.MeshStandardMaterial({ color: 0x7a1a20, map: clothTexture(), roughness: 1 }));
  awning.position.set(0, 2.8, -0.15);
  awning.rotation.x = 0.18;
  g.add(awning);
  const potColors = [0xff3a3a, 0x3a7aff, 0xff3a3a, 0x3a7aff, 0x7aff5a];
  potColors.forEach((c, i) => {
    const pot = m(new THREE.SphereGeometry(0.11, 8, 6), new THREE.MeshStandardMaterial({ color: c, emissive: c, emissiveIntensity: 0.4, roughness: 0.2 }), false);
    pot.position.set(-1.1 + i * 0.5, 1.02, 0.1);
    g.add(pot);
  });
  g.position.set(x, y, z);
  g.rotation.y = rot;
  world.group.add(g);
  world.physics.addBox(x, z, 1.6, 0.7, rot, y - 1, y + 3);
}

export function addCampfire(world, x, z) {
  const M = mats();
  const y = world.heightAt(x, z);
  const g = new THREE.Group();
  for (let i = 0; i < 5; i++) {
    const log = m(new THREE.CylinderGeometry(0.08, 0.1, 1.1, 6), M.darkWood);
    log.rotation.z = Math.PI / 2 - 0.35;
    log.rotation.y = (i / 5) * Math.PI * 2;
    log.position.y = 0.2;
    g.add(log);
  }
  const stones = new THREE.MeshStandardMaterial({ color: 0x4a4640, roughness: 0.9, flatShading: true });
  for (let i = 0; i < 9; i++) {
    const a = (i / 9) * Math.PI * 2;
    const s = m(new THREE.DodecahedronGeometry(0.18, 0), stones);
    s.position.set(Math.cos(a) * 0.7, 0.08, Math.sin(a) * 0.7);
    g.add(s);
  }
  g.position.set(x, y, z);
  world.group.add(g);
  world.emitters.push({ pos: new THREE.Vector3(x, y + 0.3, z), kind: 'campfire' });
  if (world.lightBudget > 0) {
    world.lightBudget--;
    const l = new THREE.PointLight(0xff7a2a, 30, 22, 1.5);
    l.position.set(x, y + 1.2, z);
    world.group.add(l);
    world.flickers.push({ light: l, base: 30, ph: 3 });
  }
  world.physics.addCircle(x, z, 0.8, y - 1, y + 0.6);
}

export function addBanner(world, x, z, h = 6, color = 0x6a1a1a, rot = 0) {
  const M = mats();
  const y = world.heightAt(x, z);
  const g = new THREE.Group();
  const pole = m(new THREE.CylinderGeometry(0.07, 0.09, h, 6), M.iron);
  pole.position.y = h / 2;
  g.add(pole);
  const geo = new THREE.PlaneGeometry(1.2, 2.6, 4, 8).translate(0.65, -1.3, 0);
  const banner = m(geo, new THREE.MeshStandardMaterial({ color, map: clothTexture(), side: THREE.DoubleSide, roughness: 1 }));
  banner.position.y = h - 0.2;
  g.add(banner);
  g.position.set(x, y, z);
  g.rotation.y = rot;
  world.group.add(g);
  const base = Float32Array.from(geo.attributes.position.array);
  world.animated.push((dt, t) => {
    const p = geo.attributes.position;
    for (let i = 0; i < p.count; i++) {
      const bx = base[i * 3];
      p.setZ(i, Math.sin(t * 2.5 + bx * 3 + x) * 0.12 * bx);
    }
    p.needsUpdate = true;
  });
  world.physics.addCircle(x, z, 0.2, y - 1, y + h);
}

export function addBones(world, positions) {
  const bone = new THREE.MeshStandardMaterial({ color: 0xd0c8b0, roughness: 0.7 });
  const skullGeo = new THREE.SphereGeometry(0.16, 8, 6);
  const boneGeo = new THREE.CylinderGeometry(0.03, 0.03, 0.6, 5);
  for (const [x, z] of positions) {
    const y = world.heightAt(x, z);
    const s = new THREE.Mesh(skullGeo, bone);
    s.position.set(x, y + 0.12, z);
    s.scale.set(1, 0.9, 1.1);
    s.castShadow = true;
    world.group.add(s);
    for (let i = 0; i < 3; i++) {
      const b = new THREE.Mesh(boneGeo, bone);
      b.position.set(x + Math.cos(i * 2.1) * 0.4, y + 0.04, z + Math.sin(i * 2.1) * 0.4);
      b.rotation.set(Math.PI / 2, 0, i * 1.3);
      world.group.add(b);
    }
  }
}

export function addFence(world, x1, z1, x2, z2) {
  const M = mats();
  const dx = x2 - x1, dz = z2 - z1;
  const len = Math.hypot(dx, dz);
  const n = Math.max(2, Math.floor(len / 2));
  for (let i = 0; i <= n; i++) {
    const x = x1 + (dx * i) / n, z = z1 + (dz * i) / n;
    const p = m(new THREE.BoxGeometry(0.15, 1.3, 0.15), M.darkWood);
    p.position.set(x, world.heightAt(x, z) + 0.6, z);
    world.group.add(p);
  }
  for (const h of [0.5, 1.0]) {
    const rail = m(new THREE.BoxGeometry(0.08, 0.1, len), M.wood);
    const cx = (x1 + x2) / 2, cz = (z1 + z2) / 2;
    rail.position.set(cx, world.heightAt(cx, cz) + h, cz);
    rail.rotation.y = Math.atan2(dx, dz);
    world.group.add(rail);
  }
  world.physics.addBox((x1 + x2) / 2, (z1 + z2) / 2, 0.15, len / 2, Math.atan2(dx, dz), -100, world.heightAt(x1, z1) + 1.1);
}

export { m as meshOf, prism };

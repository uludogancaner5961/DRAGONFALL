// Performans: prosedürel karakterlerin onlarca parçasını tek bir SkinnedMesh'e
// birleştirir ("rigid skinning"). Her parça bağlı olduğu ebeveyn düğüme %100
// ağırlıkla bağlanır; mevcut Group düğümleri kemik olarak kullanılır, bu yüzden
// animasyon kodu hiç değişmez. Çizim çağrısı sayısı ~50-100'den malzeme sayısına
// (genelde 3-8) düşer. Aynı türdeki karakterler birleşik geometriyi paylaşır.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

const geoCache = new Map();
const _inv = new THREE.Matrix4();
const _m = new THREE.Matrix4();

function prepare(geo, matrix, boneIdx, material) {
  let g = geo.clone();
  g.applyMatrix4(matrix);
  for (const k of Object.keys(g.attributes)) {
    if (!['position', 'normal', 'uv', 'color'].includes(k)) g.deleteAttribute(k);
  }
  const n = g.attributes.position.count;
  if (!g.attributes.normal) g.computeVertexNormals();
  if (!g.attributes.uv) g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(n * 2), 2));
  if (!g.attributes.color) {
    // vertex color kullanan materyalde renksiz parça: materyalin yedek rengi (yoksa beyaz)
    const fb = material && material.vertexColors && material.userData.fallbackColor;
    const col = fb ? new THREE.Color(fb) : new THREE.Color(1, 1, 1);
    const c = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) { c[i * 3] = col.r; c[i * 3 + 1] = col.g; c[i * 3 + 2] = col.b; }
    g.setAttribute('color', new THREE.BufferAttribute(c, 3));
  }
  if (!g.index) {
    const idx = new (n > 65535 ? Uint32Array : Uint16Array)(n);
    for (let i = 0; i < n; i++) idx[i] = i;
    g.setIndex(new THREE.BufferAttribute(idx, 1));
  }
  const si = new Uint16Array(n * 4), sw = new Float32Array(n * 4);
  for (let i = 0; i < n; i++) { si[i * 4] = boneIdx; sw[i * 4] = 1; }
  g.setAttribute('skinIndex', new THREE.BufferAttribute(si, 4));
  g.setAttribute('skinWeight', new THREE.BufferAttribute(sw, 4));
  g.morphAttributes = {};
  return g;
}

/**
 * @param {THREE.Object3D} root  karakterin kök düğümü
 * @param {object} o  { key: önbellek anahtarı, exclude: (mesh) => bool, castShadow }
 * @returns {THREE.SkinnedMesh|null}
 */
export function bakeRig(root, o = {}) {
  const exclude = o.exclude || ((m) => m.userData.noBake);
  root.updateMatrixWorld(true);
  _inv.copy(root.matrixWorld).invert();
  const meshes = [];
  root.traverse((m) => {
    if (!m.isMesh || m.isSkinnedMesh || m.isInstancedMesh || !m.visible || exclude(m)) return;
    if (Array.isArray(m.material)) return;
    meshes.push(m);
  });
  if (meshes.length < 2) return null;
  const bones = [];
  const boneIndex = new Map();
  const matOrder = [];
  const byMat = new Map();
  for (const m of meshes) {
    const bone = m.parent;
    let bi = boneIndex.get(bone);
    if (bi === undefined) { bi = bones.length; bones.push(bone); boneIndex.set(bone, bi); }
    if (!byMat.has(m.material)) { byMat.set(m.material, []); matOrder.push(m.material); }
    byMat.get(m.material).push({ m, bi });
  }
  let geo = o.key ? geoCache.get(o.key) : null;
  if (!geo || geo.userData.boneCount !== bones.length || geo.groups.length !== matOrder.length) {
    const perMat = matOrder.map((mat) => {
      const parts = byMat.get(mat).map(({ m, bi }) => prepare(m.geometry, _m.multiplyMatrices(_inv, m.matrixWorld), bi, mat));
      const merged = mergeGeometries(parts, false);
      parts.forEach((p) => p.dispose());
      return merged;
    });
    geo = mergeGeometries(perMat, true);
    perMat.forEach((p) => p.dispose());
    geo.computeBoundingSphere();
    geo.computeBoundingBox();
    geo.userData.boneCount = bones.length;
    if (o.key) { geo.userData.shared = true; geoCache.set(o.key, geo); }
  }
  for (const m of meshes) {
    m.parent.remove(m);
    if (!m.geometry.userData.shared) m.geometry.dispose();
  }
  const mesh = new THREE.SkinnedMesh(geo, matOrder);
  mesh.castShadow = o.castShadow !== false;
  mesh.receiveShadow = true;
  mesh.name = 'baked';
  root.add(mesh);
  root.updateMatrixWorld(true);
  mesh.bind(new THREE.Skeleton(bones), mesh.matrixWorld);
  // animasyonla taşan pozlar (takla, kanat) kırpılmasın diye geniş sınır küresi
  const bs = geo.boundingSphere.clone();
  bs.radius *= 1.6;
  mesh.boundingSphere = bs;
  return mesh;
}

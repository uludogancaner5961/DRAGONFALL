// Yükseklik fonksiyonundan arazi mesh'i ve mini harita görüntüsü üretimi.
import * as THREE from 'three';
import { groundTextures } from '../core/textures.js';

export function createTerrain({ size, segments = 160, heightFn, colorFn, texRepeat }) {
  const geo = new THREE.PlaneGeometry(size, size, segments, segments);
  geo.rotateX(-Math.PI / 2);
  const pos = geo.attributes.position;
  const colors = new Float32Array(pos.count * 3);
  const c = new THREE.Color();
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), z = pos.getZ(i);
    pos.setY(i, heightFn(x, z));
  }
  geo.computeVertexNormals();
  const nrm = geo.attributes.normal;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), z = pos.getZ(i), y = pos.getY(i);
    const slope = 1 - nrm.getY(i);
    colorFn(x, z, y, slope, c);
    colors[i * 3] = c.r; colors[i * 3 + 1] = c.g; colors[i * 3 + 2] = c.b;
  }
  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  const tex = groundTextures();
  const map = tex.map.clone();
  const normal = tex.normal.clone();
  const rep = texRepeat || size / 7;
  map.repeat.set(rep, rep);
  normal.repeat.set(rep, rep);
  map.needsUpdate = true; normal.needsUpdate = true;
  map.userData.shared = false; normal.userData.shared = false; // kopyalar bölgeyle birlikte atılır
  map.userData.shared = false; normal.userData.shared = false;
  const mat = new THREE.MeshStandardMaterial({
    vertexColors: true, map, normalMap: normal, normalScale: new THREE.Vector2(0.8, 0.8), roughness: 0.95, metalness: 0.0,
  });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.receiveShadow = true;
  mesh.name = 'terrain';
  return mesh;
}

/** Mini harita için üstten renk görüntüsü */
export function terrainMinimap({ size, heightFn, colorFn, res = 160 }) {
  const cv = document.createElement('canvas');
  cv.width = cv.height = res;
  const ctx = cv.getContext('2d');
  const img = ctx.createImageData(res, res);
  const c = new THREE.Color();
  for (let j = 0; j < res; j++) {
    for (let i = 0; i < res; i++) {
      const x = (i / res - 0.5) * size, z = (j / res - 0.5) * size;
      const h = heightFn(x, z);
      const hx = heightFn(x + 1, z) - h, hz = heightFn(x, z + 1) - h;
      const slope = Math.min(1, Math.hypot(hx, hz) * 0.7);
      colorFn(x, z, h, slope * 0.5, c);
      const shade = 1 + (hx - hz) * 0.15;
      const k = (j * res + i) * 4;
      img.data[k] = Math.min(255, c.r * 255 * 1.6 * shade);
      img.data[k + 1] = Math.min(255, c.g * 255 * 1.6 * shade);
      img.data[k + 2] = Math.min(255, c.b * 255 * 1.6 * shade);
      img.data[k + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  return cv;
}

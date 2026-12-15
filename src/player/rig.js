// İnsansı iskelet (rig), prosedürel animasyon motoru ve poz kütüphanesi.
// Oyuncu ve insansı düşmanlar bu iskeleti paylaşır. Gerçek GLB modeli
// eklendiğinde (bkz. core/assets.js) aynı arayüzü uygulayan GLTFCharacter kullanılır.
import * as THREE from 'three';
import { clamp, lerp, wrapAngle } from '../core/utils.js';

export const JOINTS = [
  'hips', 'spine', 'chest', 'neck', 'head',
  'lShoulder', 'lElbow', 'lHand', 'rShoulder', 'rElbow', 'rHand',
  'lHip', 'lKnee', 'lFoot', 'rHip', 'rKnee', 'rFoot',
];

const DEFAULT_PROPS = {
  hipH: 0.95, spine: 0.22, chest: 0.3, neck: 0.12, shoulderW: 0.24, hipW: 0.11,
  upperArm: 0.32, foreArm: 0.3, thigh: 0.46, shin: 0.45,
};

/** Eklem hiyerarşisini kurar. Ölçüler metre cinsindendir (ölçek 1 için ~1.85m). */
export function buildSkeleton(props = {}) {
  const p = { ...DEFAULT_PROPS, ...props };
  const root = new THREE.Group();
  const j = {};
  const mk = (name, parent, x, y, z) => {
    const g = new THREE.Group();
    g.name = name;
    g.position.set(x, y, z);
    parent.add(g);
    j[name] = g;
    return g;
  };
  mk('hips', root, 0, p.hipH, 0);
  mk('spine', j.hips, 0, 0.06, 0);
  mk('chest', j.spine, 0, p.spine, 0);
  mk('neck', j.chest, 0, p.chest, 0);
  mk('head', j.neck, 0, p.neck, 0);
  mk('lShoulder', j.chest, p.shoulderW, p.chest - 0.05, 0);
  mk('lElbow', j.lShoulder, 0, -p.upperArm, 0);
  mk('lHand', j.lElbow, 0, -p.foreArm, 0);
  mk('rShoulder', j.chest, -p.shoulderW, p.chest - 0.05, 0);
  mk('rElbow', j.rShoulder, 0, -p.upperArm, 0);
  mk('rHand', j.rElbow, 0, -p.foreArm, 0);
  mk('lHip', j.hips, p.hipW, -0.02, 0);
  mk('lKnee', j.lHip, 0, -p.thigh, 0);
  mk('lFoot', j.lKnee, 0, -p.shin, 0);
  mk('rHip', j.hips, -p.hipW, -0.02, 0);
  mk('rKnee', j.rHip, 0, -p.thigh, 0);
  mk('rFoot', j.rKnee, 0, -p.shin, 0);
  return { root, joints: j, props: p };
}

// ---------------------------------------------------------------- Mesh yardımcıları
const geoCache = new Map();
function cachedGeo(key, fn) {
  let g = geoCache.get(key);
  if (!g) {
    g = fn();
    g.userData.shared = true;
    geoCache.set(key, g);
  }
  return g;
}

/** Eklemden aşağı (-Y) uzanan konik uzuv + eklem küresi */
export function limb(joint, len, r0, r1, mat, { sphere = true, seg = 10 } = {}) {
  const key = `limb_${len.toFixed(3)}_${r0.toFixed(3)}_${r1.toFixed(3)}_${seg}`;
  const geo = cachedGeo(key, () => {
    const g = new THREE.CylinderGeometry(r0, r1, len, seg, 3);
    g.translate(0, -len / 2, 0);
    return g;
  });
  const m = new THREE.Mesh(geo, mat);
  m.castShadow = true;
  joint.add(m);
  if (sphere) {
    const s = new THREE.Mesh(cachedGeo(`sph_${r0.toFixed(3)}`, () => new THREE.SphereGeometry(r0 * 1.05, 12, 8)), mat);
    s.castShadow = true;
    joint.add(s);
  }
  return m;
}

/** Lathe profilinden gövde parçası (ön-arka basık) */
export function latheMesh(points, mat, { depth = 0.72, seg = 18, key } = {}) {
  const k = key || `lathe_${points.map((p) => p.join(',')).join(';')}_${depth}`;
  const geo = cachedGeo(k, () => {
    const g = new THREE.LatheGeometry(points.map(([x, y]) => new THREE.Vector2(x, y)), seg);
    g.scale(1, 1, depth);
    g.computeVertexNormals();
    return g;
  });
  const m = new THREE.Mesh(geo, mat);
  m.castShadow = true;
  m.receiveShadow = true;
  return m;
}

export function sphereMesh(r, mat, sx = 1, sy = 1, sz = 1, seg = 14) {
  const geo = cachedGeo(`s_${r}_${seg}`, () => new THREE.SphereGeometry(r, seg, Math.max(6, seg * 0.7)));
  const m = new THREE.Mesh(geo, mat);
  m.scale.set(sx, sy, sz);
  m.castShadow = true;
  return m;
}

export function boxMesh(w, h, d, mat) {
  const geo = cachedGeo(`b_${w}_${h}_${d}`, () => new THREE.BoxGeometry(w, h, d));
  const m = new THREE.Mesh(geo, mat);
  m.castShadow = true;
  return m;
}

export function coneMesh(r, h, mat, seg = 8) {
  const geo = cachedGeo(`c_${r}_${h}_${seg}`, () => new THREE.ConeGeometry(r, h, seg));
  const m = new THREE.Mesh(geo, mat);
  m.castShadow = true;
  return m;
}

export function cylMesh(r0, r1, h, mat, seg = 10) {
  const geo = cachedGeo(`cy_${r0}_${r1}_${h}_${seg}`, () => new THREE.CylinderGeometry(r0, r1, h, seg));
  const m = new THREE.Mesh(geo, mat);
  m.castShadow = true;
  return m;
}

export function torusMesh(r, t, mat, arc = Math.PI * 2) {
  const geo = cachedGeo(`t_${r}_${t}_${arc}`, () => new THREE.TorusGeometry(r, t, 8, 20, arc));
  const m = new THREE.Mesh(geo, mat);
  m.castShadow = true;
  return m;
}

/**
 * Kılıç modeli: ekstrüzyonlu bıçak, oluk, siper, kabza, topuz.
 * Bıçak yerel +Z yönündedir; kabza orijindedir.
 */
export function buildSword({ length = 1.05, width = 0.075, bladeMat, guardMat, gripMat, glowColor = null, style = 'long' } = {}) {
  const g = new THREE.Group();
  const key = `sword_${length}_${width}_${style}`;
  const bladeGeo = cachedGeo(key, () => {
    const s = new THREE.Shape();
    const w = width;
    if (style === 'curved') {
      s.moveTo(-w, 0);
      s.quadraticCurveTo(-w * 1.3, length * 0.6, -w * 0.2, length);
      s.quadraticCurveTo(w * 0.9, length * 0.55, w, 0);
    } else if (style === 'great') {
      s.moveTo(-w, 0); s.lineTo(-w * 1.05, length * 0.82); s.lineTo(0, length); s.lineTo(w * 1.05, length * 0.82); s.lineTo(w, 0);
    } else {
      s.moveTo(-w, 0); s.lineTo(-w * 0.8, length * 0.85); s.lineTo(0, length); s.lineTo(w * 0.8, length * 0.85); s.lineTo(w, 0);
    }
    s.closePath();
    const geo = new THREE.ExtrudeGeometry(s, { depth: 0.012, bevelEnabled: true, bevelThickness: 0.008, bevelSize: 0.01, bevelSegments: 1, steps: 1 });
    geo.translate(0, 0, -0.006);
    geo.rotateX(Math.PI / 2); // şekil Y -> Z
    geo.rotateZ(Math.PI / 2); // düz yüz yanlara
    geo.computeVertexNormals();
    return geo;
  });
  const blade = new THREE.Mesh(bladeGeo, bladeMat);
  blade.position.z = 0.1;
  blade.castShadow = true;
  g.add(blade);
  if (glowColor !== null) {
    const edge = new THREE.Mesh(
      cachedGeo(`edge_${length}`, () => new THREE.BoxGeometry(0.008, 0.008, length * 0.9)),
      new THREE.MeshBasicMaterial({ color: glowColor }),
    );
    edge.position.set(0, 0.0, 0.1 + length * 0.45);
    edge.scale.set(1, 6, 1);
    g.add(edge);
    g.userData.edge = edge;
  }
  const guard = new THREE.Mesh(cachedGeo('guard', () => {
    const geo = new THREE.BoxGeometry(0.06, 0.3, 0.05);
    return geo;
  }), guardMat);
  guard.position.z = 0.09;
  guard.castShadow = true;
  g.add(guard);
  const grip = new THREE.Mesh(cachedGeo('grip', () => new THREE.CylinderGeometry(0.022, 0.025, 0.22, 8).rotateX(Math.PI / 2)), gripMat);
  grip.position.z = -0.02;
  g.add(grip);
  const pommel = new THREE.Mesh(cachedGeo('pommel', () => new THREE.SphereGeometry(0.035, 8, 6)), guardMat);
  pommel.position.z = -0.14;
  g.add(pommel);
  // trail için uç noktaları
  const base = new THREE.Object3D(); base.position.z = 0.2; g.add(base);
  const tip = new THREE.Object3D(); tip.position.z = 0.1 + length; g.add(tip);
  g.userData.base = base;
  g.userData.tip = tip;
  g.userData.blade = blade;
  return g;
}

// ---------------------------------------------------------------- Poz kütüphanesi
// Açı kuralları (radyan): omuz.x < 0 kolu öne kaldırır, kalça.x < 0 bacağı öne atar,
// diz.x > 0 bükülür, dirsek.x < 0 bükülür, spine.x > 0 öne eğilir, spine.y > 0 sola döner.
const Z = [0, 0, 0];

const READY = {
  rShoulder: [-0.35, 0, -0.12], rElbow: [-0.65, 0, 0], rHand: [0.25, 0, 0],
  lShoulder: [-0.1, 0, 0.16], lElbow: [-0.45, 0, 0],
  spine: [0.05, 0, 0], head: [0.02, 0, 0],
};

function mergePose(...poses) {
  const out = {};
  for (const p of poses) for (const k in p) out[k] = p[k];
  return out;
}

/** Anahtar kare enterpolasyonu: frames = [[t, pose], ...] */
function kf(t, frames) {
  let i = 0;
  while (i < frames.length - 2 && t > frames[i + 1][0]) i++;
  const [t0, p0] = frames[i];
  const [t1, p1] = frames[Math.min(i + 1, frames.length - 1)];
  let u = t1 > t0 ? clamp((t - t0) / (t1 - t0), 0, 1) : 1;
  u = u * u * (3 - 2 * u);
  const out = {};
  const keys = new Set([...Object.keys(p0), ...Object.keys(p1)]);
  for (const k of keys) {
    const a = p0[k] || (k === 'hipsY' || k === 'hipsZ' ? 0 : Z);
    const b = p1[k] || (k === 'hipsY' || k === 'hipsZ' ? 0 : Z);
    if (typeof a === 'number') out[k] = lerp(a, b, u);
    else out[k] = [lerp(a[0], b[0], u), lerp(a[1], b[1], u), lerp(a[2], b[2], u)];
  }
  return out;
}

const F = (t, pose) => [t, mergePose(READY, pose)];

/** Döngüsel hareket pozları */
export const LOCO = {
  idle(t, style) {
    const b = Math.sin(t * 1.8);
    const heavy = style === 'brute' ? 1 : 0;
    return mergePose(READY, {
      chest: [0.03 * b + heavy * 0.15, 0, 0], head: [0.02 - 0.03 * b, Math.sin(t * 0.4) * 0.15, 0],
      lShoulder: [-0.1 + heavy * -0.2, 0, 0.18 + 0.02 * b + heavy * 0.2], rShoulder: [-0.35 - heavy * 0.1, 0, -0.14 - 0.02 * b - heavy * 0.15],
      lHip: [-0.08, 0, 0.06], rHip: [0.06, 0, -0.06], lKnee: [0.12, 0, 0], rKnee: [0.1, 0, 0],
      hipsY: -0.02 + 0.008 * b - heavy * 0.06, spine: [0.06 + heavy * 0.2, 0, 0],
    });
  },
  walk(t, style) {
    const p = t * Math.PI * 2 * 0.95;
    const s = Math.sin(p), c = Math.cos(p);
    const heavy = style === 'brute' ? 1 : 0;
    return mergePose(READY, {
      lHip: [-s * 0.42, 0, 0.03], rHip: [s * 0.42, 0, -0.03],
      lKnee: [0.08 + 0.55 * Math.max(0, c), 0, 0], rKnee: [0.08 + 0.55 * Math.max(0, -c), 0, 0],
      lFoot: [0.1 * s, 0, 0], rFoot: [-0.1 * s, 0, 0],
      lShoulder: [s * 0.35, 0, 0.14 + heavy * 0.2], rShoulder: [-0.35 - s * 0.15, 0, -0.14 - heavy * 0.15],
      spine: [0.06 + heavy * 0.2, s * 0.05, 0], chest: [0, -s * 0.08, 0],
      hipsY: -0.035 * Math.abs(s) - heavy * 0.05, hips: [0, s * 0.06, 0],
    });
  },
  run(t, style) {
    const p = t * Math.PI * 2 * 1.35;
    const s = Math.sin(p), c = Math.cos(p);
    const heavy = style === 'brute' ? 1 : 0;
    return mergePose(READY, {
      lHip: [-s * 0.72 - 0.1, 0, 0.04], rHip: [s * 0.72 - 0.1, 0, -0.04],
      lKnee: [0.2 + 1.15 * Math.max(0, c), 0, 0], rKnee: [0.2 + 1.15 * Math.max(0, -c), 0, 0],
      lFoot: [0.25 * Math.max(0, c), 0, 0], rFoot: [0.25 * Math.max(0, -c), 0, 0],
      lShoulder: [s * 0.65, 0, 0.2], lElbow: [-1.1, 0, 0],
      rShoulder: [-0.25 - s * 0.35, 0, -0.2], rElbow: [-0.9, 0, 0], rHand: [0.4, 0, 0],
      spine: [0.28 + heavy * 0.15, s * 0.08, 0], chest: [0, -s * 0.14, 0], head: [-0.18, 0, 0],
      hipsY: -0.07 * Math.abs(s) + 0.02 - heavy * 0.05, hips: [0, s * 0.1, 0],
    });
  },
  jump(t) {
    return mergePose(READY, {
      lHip: [-0.85, 0, 0.08], lKnee: [1.25, 0, 0], rHip: [-0.15, 0, -0.06], rKnee: [0.55, 0, 0],
      lShoulder: [-0.6, 0, 0.6], lElbow: [-0.5, 0, 0], rShoulder: [-0.7, 0, -0.45],
      spine: [0.12, 0, 0], hipsY: 0.05,
    });
  },
  fall(t) {
    return mergePose(READY, {
      lHip: [-0.4, 0, 0.12], lKnee: [0.6, 0, 0], rHip: [0.1, 0, -0.12], rKnee: [0.4, 0, 0],
      lShoulder: [-0.3, 0, 0.9], rShoulder: [-0.5, 0, -0.8], spine: [0.0, 0, 0],
    });
  },
  // Uçan / süzülen (hayalet vb.)
  hover(t) {
    const b = Math.sin(t * 2);
    return mergePose(READY, {
      lHip: [-0.3, 0, 0.05], rHip: [-0.1, 0, -0.05], lKnee: [0.5, 0, 0], rKnee: [0.7, 0, 0],
      lShoulder: [-0.2, 0, 0.4 + b * 0.1], rShoulder: [-0.4, 0, -0.4 - b * 0.1], hipsY: 0.1 * b,
    });
  },
};

/** Tek seferlik animasyonlar: p = 0..1 */
export const ACTIONS = {
  // Yatay kesik (sağdan sola) – kol öne uzanır, gövde döner
  attack1: (p) => kf(p, [
    F(0, {}),
    F(0.28, { spine: [0.05, -1.05, 0], chest: [0, -0.3, 0], rShoulder: [-1.3, 0, -0.45], rElbow: [-0.35, 0, 0], rHand: [1.55, 0, 0], lShoulder: [-0.5, 0, 0.5], lHip: [-0.3, 0, 0], rHip: [0.25, 0, 0], lKnee: [0.35, 0, 0], hipsY: -0.06 }),
    F(0.5, { spine: [0.15, 0.85, 0], chest: [0, 0.35, 0], rShoulder: [-1.5, 0, 0.05], rElbow: [-0.05, 0, 0], rHand: [1.45, 0, 0], lShoulder: [0.2, 0, 0.45], lHip: [-0.55, 0, 0], rHip: [0.35, 0, 0], lKnee: [0.4, 0, 0], hipsY: -0.1 }),
    F(0.7, { spine: [0.12, 1.05, 0], chest: [0, 0.3, 0], rShoulder: [-1.1, 0, 0.35], rElbow: [-0.5, 0, 0], rHand: [1.0, 0, 0], lShoulder: [0.1, 0, 0.4], lHip: [-0.45, 0, 0], rHip: [0.3, 0, 0], lKnee: [0.35, 0, 0], hipsY: -0.08 }),
    F(1, {}),
  ]),
  // Yukarıdan aşağı dikey kesik
  attack2: (p) => kf(p, [
    F(0, {}),
    F(0.3, { spine: [-0.25, -0.35, 0], rShoulder: [-2.85, 0, -0.15], rElbow: [-0.9, 0, 0], rHand: [0.55, 0, 0], lShoulder: [-0.8, 0, 0.3], lHip: [-0.1, 0, 0], rHip: [0.25, 0, 0] }),
    F(0.52, { spine: [0.45, 0.1, 0], rShoulder: [-0.85, 0, -0.05], rElbow: [-0.1, 0, 0], rHand: [1.2, 0, 0], lShoulder: [0.3, 0, 0.35], lHip: [-0.65, 0, 0], rHip: [0.45, 0, 0], lKnee: [0.55, 0, 0], rKnee: [0.3, 0, 0], hipsY: -0.14 }),
    F(0.72, { spine: [0.4, 0.15, 0], rShoulder: [-0.5, 0, 0], rElbow: [-0.2, 0, 0], rHand: [1.3, 0, 0], lHip: [-0.6, 0, 0], rHip: [0.4, 0, 0], lKnee: [0.5, 0, 0], hipsY: -0.12 }),
    F(1, {}),
  ]),
  // Dönen bitirici kesik (360°)
  attack3: (p) => kf(p, [
    F(0, {}),
    F(0.2, { hips: [0, 0.6, 0], spine: [0.1, 0.4, 0], rShoulder: [-1.45, 0, -0.6], rElbow: [-0.2, 0, 0], rHand: [1.5, 0, 0], lShoulder: [-0.3, 0, 1.0], hipsY: -0.12, lKnee: [0.5, 0, 0], rKnee: [0.5, 0, 0] }),
    F(0.45, { hips: [0, -2.6, 0], spine: [0.15, -0.2, 0], rShoulder: [-1.5, 0, -0.3], rElbow: [-0.05, 0, 0], rHand: [1.5, 0, 0], lShoulder: [-0.2, 0, 1.1], hipsY: -0.18, lKnee: [0.6, 0, 0], rKnee: [0.6, 0, 0] }),
    F(0.68, { hips: [0, -6.0, 0], spine: [0.2, -0.3, 0], rShoulder: [-1.4, 0, 0.1], rElbow: [-0.1, 0, 0], rHand: [1.4, 0, 0], lShoulder: [-0.2, 0, 0.9], hipsY: -0.2, lHip: [-0.5, 0, 0], lKnee: [0.6, 0, 0] }),
    F(1, { hips: [0, -2 * Math.PI, 0] }),
  ]),
  // Ağır saldırı: iki elle yerden darbe
  heavy: (p) => kf(p, [
    F(0, {}),
    F(0.42, { spine: [-0.35, 0, 0], rShoulder: [-3.0, 0, 0.1], rElbow: [-0.7, 0, 0], rHand: [0.45, 0, 0], lShoulder: [-2.85, 0, -0.35], lElbow: [-0.8, 0, 0], lHip: [-0.3, 0, 0], rHip: [0.2, 0, 0], lKnee: [0.5, 0, 0], rKnee: [0.4, 0, 0], hipsY: -0.08, head: [-0.2, 0, 0] }),
    F(0.58, { spine: [0.75, 0, 0], rShoulder: [-0.75, 0, 0.1], rElbow: [-0.05, 0, 0], rHand: [1.35, 0, 0], lShoulder: [-0.8, 0, -0.2], lElbow: [-0.1, 0, 0], lHip: [-0.95, 0, 0], rHip: [0.55, 0, 0], lKnee: [1.1, 0, 0], rKnee: [0.8, 0, 0], hipsY: -0.32 }),
    F(0.82, { spine: [0.7, 0, 0], rShoulder: [-0.6, 0, 0.1], rElbow: [-0.1, 0, 0], rHand: [1.4, 0, 0], lShoulder: [-0.7, 0, -0.2], lHip: [-0.9, 0, 0], rHip: [0.5, 0, 0], lKnee: [1.0, 0, 0], rKnee: [0.8, 0, 0], hipsY: -0.3 }),
    F(1, {}),
  ]),
  // Hızlı saplama
  thrust: (p) => kf(p, [
    F(0, {}),
    F(0.35, { spine: [0, -0.5, 0], rShoulder: [-0.5, 0, -0.35], rElbow: [-1.9, 0, 0], rHand: [1.7, 0, 0], lShoulder: [-0.9, 0, 0.4], rHip: [0.2, 0, 0], lKnee: [0.2, 0, 0] }),
    F(0.55, { spine: [0.35, 0.25, 0], rShoulder: [-1.55, 0, 0], rElbow: [0, 0, 0], rHand: [1.55, 0, 0], lShoulder: [0.4, 0, 0.3], lHip: [-0.75, 0, 0], rHip: [0.45, 0, 0], lKnee: [0.65, 0, 0], hipsY: -0.14 }),
    F(0.75, { spine: [0.3, 0.2, 0], rShoulder: [-1.4, 0, 0], rHand: [1.5, 0, 0], lHip: [-0.6, 0, 0], rHip: [0.35, 0, 0], lKnee: [0.5, 0, 0], hipsY: -0.1 }),
    F(1, {}),
  ]),
  // Goblin saplaması (kısa, alçak)
  stab: (p) => kf(p, [
    F(0, {}),
    F(0.35, { spine: [0.3, -0.4, 0], rShoulder: [-0.3, 0, -0.3], rElbow: [-1.6, 0, 0], rHand: [1.5, 0, 0], hipsY: -0.08, lKnee: [0.5, 0, 0], rKnee: [0.5, 0, 0] }),
    F(0.55, { spine: [0.6, 0.3, 0], rShoulder: [-1.4, 0, 0], rElbow: [-0.1, 0, 0], rHand: [1.6, 0, 0], lHip: [-0.8, 0, 0], rHip: [0.5, 0, 0], lKnee: [0.8, 0, 0], hipsY: -0.16 }),
    F(1, {}),
  ]),
  slash: (p) => ACTIONS.attack1(p),
  overhead: (p) => ACTIONS.attack2(p),
  slam: (p) => ACTIONS.heavy(p),
  sweep: (p) => kf(p, [
    F(0, {}),
    F(0.4, { spine: [0.1, -1.2, 0], rShoulder: [-1.2, 0, -0.7], rElbow: [-0.2, 0, 0], rHand: [1.5, 0, 0], lShoulder: [-1.1, 0, -0.2], lElbow: [-0.6, 0, 0], hipsY: -0.1, lKnee: [0.4, 0, 0], rKnee: [0.4, 0, 0] }),
    F(0.62, { spine: [0.2, 1.1, 0], rShoulder: [-1.45, 0, 0.2], rElbow: [0, 0, 0], rHand: [1.45, 0, 0], lShoulder: [-1.2, 0, 0.4], hipsY: -0.15, lHip: [-0.5, 0, 0], lKnee: [0.5, 0, 0] }),
    F(1, {}),
  ]),
  // Büyü: sol el ileri
  cast: (p) => kf(p, [
    F(0, {}),
    F(0.35, { spine: [-0.1, -0.3, 0], lShoulder: [-1.1, 0, 0.6], lElbow: [-1.4, 0, 0], lHand: [0, 0, 0], rShoulder: [-0.2, 0, -0.3], head: [-0.1, 0, 0] }),
    F(0.55, { spine: [0.2, 0.2, 0], lShoulder: [-1.55, 0, 0.05], lElbow: [-0.05, 0, 0], lHand: [-0.3, 0, 0], rShoulder: [-0.2, 0, -0.4], lHip: [-0.45, 0, 0], lKnee: [0.35, 0, 0], hipsY: -0.06 }),
    F(0.8, { spine: [0.15, 0.15, 0], lShoulder: [-1.45, 0, 0.1], lElbow: [-0.1, 0, 0], lHip: [-0.4, 0, 0], lKnee: [0.3, 0, 0], hipsY: -0.05 }),
    F(1, {}),
  ]),
  // Büyü: iki kol yukarı (alan etkisi)
  castUp: (p) => kf(p, [
    F(0, {}),
    F(0.35, { spine: [0.35, 0, 0], lShoulder: [-0.4, 0, 0.3], lElbow: [-1.6, 0, 0], rShoulder: [-0.4, 0, -0.3], rElbow: [-1.6, 0, 0], hipsY: -0.2, lKnee: [0.6, 0, 0], rKnee: [0.6, 0, 0], lHip: [-0.4, 0, 0], rHip: [-0.4, 0, 0] }),
    F(0.55, { spine: [-0.3, 0, 0], lShoulder: [-2.6, 0, 0.6], lElbow: [-0.1, 0, 0], rShoulder: [-2.6, 0, -0.6], rElbow: [-0.1, 0, 0], head: [-0.4, 0, 0], hipsY: 0.02 }),
    F(0.8, { spine: [-0.25, 0, 0], lShoulder: [-2.4, 0, 0.8], rShoulder: [-2.4, 0, -0.8], head: [-0.3, 0, 0] }),
    F(1, {}),
  ]),
  // Kaçınma takla (ileri yuvarlanma)
  dodge: (p) => {
    const roll = clamp((p - 0.08) / 0.8, 0, 1);
    const r = roll * roll * (3 - 2 * roll);
    const tuck = Math.sin(clamp(p / 0.92, 0, 1) * Math.PI);
    return mergePose(READY, {
      hips: [r * Math.PI * 2, 0, 0],
      hipsY: -0.5 * tuck,
      spine: [0.9 * tuck, 0, 0], head: [0.5 * tuck, 0, 0],
      lHip: [-1.6 * tuck, 0, 0.1], rHip: [-1.5 * tuck, 0, -0.1], lKnee: [2.1 * tuck, 0, 0], rKnee: [2.0 * tuck, 0, 0],
      lShoulder: [-0.9 * tuck, 0, 0.3], rShoulder: [-0.9 * tuck - 0.3, 0, -0.3], lElbow: [-1.4 * tuck, 0, 0], rElbow: [-1.2 * tuck - 0.3, 0, 0],
    });
  },
  // Geri kaçınma (düşman / kilitliyken)
  backstep: (p) => kf(p, [
    F(0, {}),
    F(0.3, { spine: [-0.3, 0, 0], lHip: [-0.6, 0, 0], rHip: [0.5, 0, 0], lKnee: [0.4, 0, 0], rKnee: [0.8, 0, 0], hipsY: -0.1, lShoulder: [-0.6, 0, 0.6] }),
    F(1, {}),
  ]),
  hit: (p) => kf(p, [
    F(0, {}),
    F(0.25, { spine: [-0.4, 0.25, 0.1], head: [-0.4, 0.2, 0], lShoulder: [-0.6, 0, 0.8], rShoulder: [-0.2, 0, -0.6], hipsY: -0.06, lKnee: [0.3, 0, 0], rKnee: [0.3, 0, 0] }),
    F(1, {}),
  ]),
  death: (p) => kf(p, [
    F(0, {}),
    F(0.25, { spine: [-0.3, 0.2, 0], head: [-0.5, 0, 0], lKnee: [0.8, 0, 0], rKnee: [0.9, 0, 0], lHip: [-0.4, 0, 0], rHip: [-0.3, 0, 0], hipsY: -0.3, lShoulder: [-0.6, 0, 0.8] }),
    F(0.6, { hips: [-1.35, 0, 0.1], hipsY: -0.62, spine: [-0.15, 0, 0], head: [-0.2, 0.4, 0], lHip: [-0.3, 0, 0.2], rHip: [0.1, 0, -0.1], lKnee: [0.6, 0, 0], rKnee: [0.2, 0, 0], lShoulder: [-1.8, 0, 1.0], rShoulder: [-1.6, 0, -1.2], lElbow: [-0.6, 0, 0] }),
    F(1, { hips: [-1.55, 0, 0.1], hipsY: -0.7, spine: [-0.05, 0, 0], head: [-0.1, 0.6, 0], lHip: [-0.15, 0, 0.25], rHip: [0.05, 0, -0.15], lKnee: [0.3, 0, 0], rKnee: [0.15, 0, 0], lShoulder: [-2.4, 0, 1.2], rShoulder: [-2.2, 0, -1.3], lElbow: [-0.3, 0, 0], rElbow: [-0.3, 0, 0] }),
  ]),
  roar: (p) => kf(p, [
    F(0, {}),
    F(0.3, { spine: [0.4, 0, 0], head: [0.3, 0, 0], lShoulder: [-0.3, 0, 0.2], rShoulder: [-0.3, 0, -0.2], hipsY: -0.1 }),
    F(0.55, { spine: [-0.35, 0, 0], chest: [-0.2, 0, 0], head: [-0.6, 0, 0], lShoulder: [-0.8, 0, 1.3], rShoulder: [-0.8, 0, -1.3], lElbow: [-0.6, 0, 0], rElbow: [-0.6, 0, 0], hipsY: -0.05 }),
    F(0.85, { spine: [-0.3, 0, 0], head: [-0.5, 0, 0], lShoulder: [-0.7, 0, 1.2], rShoulder: [-0.7, 0, -1.2] }),
    F(1, {}),
  ]),
  // Gölge askerinin yerden yükselişi (diz çökmüş -> ayağa)
  rise: (p) => kf(p, [
    [0, mergePose(READY, { hipsY: -0.55, lHip: [-1.5, 0, 0], lKnee: [1.6, 0, 0], rHip: [0.2, 0, 0], rKnee: [2.2, 0, 0], spine: [0.6, 0, 0], head: [0.5, 0, 0], rShoulder: [-0.2, 0, -0.2], lShoulder: [-0.6, 0, 0.1] })],
    [0.6, mergePose(READY, { hipsY: -0.5, lHip: [-1.4, 0, 0], lKnee: [1.5, 0, 0], rHip: [0.2, 0, 0], rKnee: [2.1, 0, 0], spine: [0.3, 0, 0], head: [-0.2, 0, 0] })],
    F(1, {}),
  ]),
  kneel: (p) => mergePose(READY, { hipsY: -0.5, lHip: [-1.5, 0, 0], lKnee: [1.6, 0, 0], rHip: [0.2, 0, 0], rKnee: [2.2, 0, 0], spine: [0.5, 0, 0], head: [0.4, 0, 0], rShoulder: [-0.3, 0, -0.2], rElbow: [-0.3, 0, 0] }),
};

/**
 * Prosedürel animatör: döngüsel hareket durumları arasında yumuşak geçiş,
 * üstüne tek seferlik aksiyon katmanı (saldırı, isabet, ölüm...).
 */
export class HumanoidAnimator {
  constructor(rig, style = 'normal') {
    this.rig = rig;
    this.style = style;
    this.loco = 'idle';
    this.prevLoco = 'idle';
    this.locoBlend = 1;
    this.time = 0;
    this.locoSpeed = 1;
    this.action = null; // {name, dur, t, hold, fadeIn, fadeOut}
    this.lastActionPose = null;
    this.actionWeight = 0;
    this.baseHipY = rig.joints.hips.position.y;
    this.extra = null; // ek poz (ör. kilitli bakış)
  }

  setLoco(name, speed = 1) {
    if (name !== this.loco) {
      this.prevLoco = this.loco;
      this.loco = name;
      this.locoBlend = 0;
    }
    this.locoSpeed = speed;
  }

  play(name, dur, { hold = false, fadeIn = 0.06, fadeOut = 0.14 } = {}) {
    this.action = { name, dur, t: 0, hold, fadeIn, fadeOut };
  }

  stop() {
    this.action = null;
  }

  get progress() {
    return this.action ? clamp(this.action.t / this.action.dur, 0, 1) : 1;
  }

  get busy() {
    return !!this.action && (this.action.hold || this.action.t < this.action.dur);
  }

  update(dt) {
    this.time += dt * this.locoSpeed;
    this.locoBlend = Math.min(1, this.locoBlend + dt * 7);
    const cur = LOCO[this.loco](this.time, this.style);
    let pose = cur;
    if (this.locoBlend < 1) {
      const prev = LOCO[this.prevLoco](this.time, this.style);
      pose = blendPoses(prev, cur, this.locoBlend);
    }
    if (this.action) {
      const a = this.action;
      a.t += dt;
      const p = clamp(a.t / a.dur, 0, 1);
      const fn = ACTIONS[a.name] || ACTIONS.attack1;
      const ap = fn(p);
      let w = 1;
      if (a.fadeIn > 0) w = Math.min(1, a.t / a.fadeIn);
      if (!a.hold && a.t > a.dur - a.fadeOut) w = Math.min(w, Math.max(0, (a.dur - a.t) / a.fadeOut));
      pose = blendPoses(pose, ap, w);
      if (!a.hold && a.t >= a.dur) this.action = null;
    }
    if (this.extra) pose = { ...pose, ...this.extra };
    this.apply(pose);
  }

  apply(pose) {
    const j = this.rig.joints;
    for (const name of JOINTS) {
      const r = pose[name] || Z;
      j[name].rotation.set(r[0], r[1], r[2]);
    }
    j.hips.position.y = this.baseHipY + (pose.hipsY || 0);
    j.hips.position.z = pose.hipsZ || 0;
  }
}

function blendPoses(a, b, w) {
  if (w >= 1) return b;
  if (w <= 0) return a;
  const out = {};
  const keys = new Set([...Object.keys(a), ...Object.keys(b)]);
  for (const k of keys) {
    const va = a[k] ?? (k === 'hipsY' || k === 'hipsZ' ? 0 : Z);
    const vb = b[k] ?? (k === 'hipsY' || k === 'hipsZ' ? 0 : Z);
    if (typeof va === 'number') out[k] = lerp(va, vb, w);
    else if (k === 'hips') {
      // kalça tam tur dönebilir (takla, dönen kesik) – kısa yoldan karıştır
      out[k] = [va[0] + wrapAngle(vb[0] - va[0]) * w, va[1] + wrapAngle(vb[1] - va[1]) * w, va[2] + wrapAngle(vb[2] - va[2]) * w];
    } else out[k] = [lerp(va[0], vb[0], w), lerp(va[1], vb[1], w), lerp(va[2], vb[2], w)];
  }
  return out;
}

/**
 * Prosedürel karakter görünümü – GLTFCharacter ile aynı arayüz.
 * name -> (aksiyon adı, süre) eşlemesi oyun kodunda yapılır.
 */
export class ProceduralCharacter {
  constructor(rig, { style = 'normal', weapon = null, cape = null, onUpdate = null } = {}) {
    this.rig = rig;
    this.root = rig.root;
    this.animator = new HumanoidAnimator(rig, style);
    this.weapon = weapon;
    this.cape = cape;
    this.onUpdate = onUpdate;
    this.weaponSocket = rig.joints.rHand;
    this.isGLTF = false;
  }
  play(name, opts = {}) {
    if (LOCO[name]) this.animator.setLoco(name, opts.speed || 1);
    else this.animator.play(name, opts.duration || 0.5, opts);
  }
  setSpeed(s) {
    this.animator.locoSpeed = s;
  }
  update(dt, ctx) {
    this.animator.update(dt);
    if (this.onUpdate) this.onUpdate(dt, ctx);
  }
}

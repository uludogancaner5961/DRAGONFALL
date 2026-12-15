// Düşman modelleri (prosedürel, özgün tasarımlar). Her biri aynı görünüm
// arayüzünü döndürür: { root, play(), update(), materials[], weapon?, eyes? }
// public/assets/models/manifest.json içinde aynı anahtarla GLB tanımlanırsa
// Enemy sınıfı otomatik olarak onu kullanır.
import * as THREE from 'three';
import {
  buildSkeleton, limb, latheMesh, sphereMesh, boxMesh, cylMesh, torusMesh, coneMesh, buildSword,
  ProceduralCharacter,
} from '../player/rig.js';
import { metalRoughness, clothTexture } from '../core/textures.js';
import { rand } from '../core/utils.js';
import { bakeRig } from '../core/bake.js';

function std(color, o = {}) {
  return new THREE.MeshStandardMaterial({ color, roughness: 0.8, metalness: 0.05, ...o });
}
function glowMat(color) {
  const m = new THREE.MeshBasicMaterial({ color });
  m.userData.glow = true;
  return m;
}
export function collectMaterials(root) {
  const set = new Set();
  root.traverse((o) => {
    if (!o.isMesh || !o.material) return;
    for (const m of Array.isArray(o.material) ? o.material : [o.material]) if (m.isMeshStandardMaterial) set.add(m);
  });
  return [...set];
}
function eyePair(parent, color, y, z, sep, r = 0.025) {
  const m = glowMat(color);
  m.userData.eye = true;
  const eyes = [];
  for (const s of [-1, 1]) {
    const e = sphereMesh(r, m, 1, 0.7, 0.5, 8);
    e.position.set(s * sep, y, z);
    e.castShadow = false;
    e.userData.eye = true;
    parent.add(e);
    eyes.push(e);
  }
  return { mat: m, meshes: eyes };
}
function tatteredCape(parent, w, h, color, y, z) {
  const geo = new THREE.PlaneGeometry(w, h, 5, 8);
  geo.translate(0, -h / 2, 0);
  const pos = geo.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const yy = pos.getY(i);
    if (yy < -h * 0.85) pos.setY(i, yy + rand(0, h * 0.18)); // yırtık uçlar
    pos.setZ(i, -Math.pow(-yy / h, 2) * 0.15);
  }
  geo.computeVertexNormals();
  const m = new THREE.Mesh(geo, std(color, { side: THREE.DoubleSide, roughness: 0.95, map: clothTexture() }));
  m.castShadow = true;
  const pivot = new THREE.Group(); // animasyon kemiği
  pivot.position.set(0, y, z);
  pivot.add(m);
  parent.add(pivot);
  return pivot;
}

function wrap(rig, opts, key) {
  bakeRig(rig.root, { key });
  const ch = new ProceduralCharacter(rig, opts);
  ch.materials = collectMaterials(rig.root);
  return ch;
}

// ============================================================ GOBLIN
export function createGoblin() {
  const rig = buildSkeleton({ hipH: 0.6, spine: 0.15, chest: 0.21, neck: 0.07, shoulderW: 0.17, hipW: 0.085, upperArm: 0.27, foreArm: 0.25, thigh: 0.29, shin: 0.29 });
  const j = rig.joints;
  const skin = std(0x56703a, { roughness: 0.75 });
  const leather = std(0x3a2a1a);
  const cloth = std(0x4a3a28, { map: clothTexture() });
  const metal = std(0x6a5a4a, { metalness: 0.7, roughness: 0.6 });
  j.hips.add(latheMesh([[0.1, 0.03], [0.13, -0.04], [0.17, -0.18]], cloth, { depth: 0.85 }));
  const belly = latheMesh([[0.09, 0], [0.13, 0.08], [0.12, 0.17]], skin, { depth: 0.9 });
  j.spine.add(belly);
  const chest = latheMesh([[0.12, -0.02], [0.15, 0.08], [0.14, 0.17], [0.08, 0.22]], skin, { depth: 0.8 });
  chest.rotation.x = 0.35;
  j.chest.add(chest);
  const strap = torusMesh(0.13, 0.015, leather);
  strap.rotation.set(0.3, 0, 0.8);
  strap.position.y = 0.1;
  j.chest.add(strap);
  // baş: büyük kafa, sivri kulak, uzun burun
  const head = sphereMesh(0.15, skin, 1, 0.92, 1.05, 14);
  head.position.set(0, 0.11, 0.04);
  j.head.add(head);
  const nose = coneMesh(0.035, 0.13, skin, 6);
  nose.rotation.x = Math.PI / 2;
  nose.position.set(0, 0.09, 0.2);
  j.head.add(nose);
  for (const s of [-1, 1]) {
    const ear = coneMesh(0.05, 0.26, skin, 5);
    ear.position.set(s * 0.17, 0.15, 0.0);
    ear.rotation.set(0, 0, -s * 1.25);
    ear.scale.z = 0.4;
    j.head.add(ear);
  }
  const jaw = boxMesh(0.16, 0.04, 0.1, skin);
  jaw.position.set(0, 0.0, 0.1);
  j.head.add(jaw);
  for (const s of [-1, 1]) {
    const tooth = coneMesh(0.012, 0.04, std(0xe0d8b0), 4);
    tooth.position.set(s * 0.05, 0.035, 0.15);
    j.head.add(tooth);
  }
  const eyes = eyePair(j.head, 0xffd040, 0.14, 0.17, 0.06, 0.024);
  for (const side of ['l', 'r']) {
    limb(j[side + 'Shoulder'], 0.27, 0.042, 0.035, skin);
    limb(j[side + 'Elbow'], 0.25, 0.035, 0.03, skin);
    j[side + 'Hand'].add(sphereMesh(0.04, skin, 1, 1, 1.2, 8));
    limb(j[side + 'Hip'], 0.29, 0.06, 0.045, skin);
    limb(j[side + 'Knee'], 0.29, 0.045, 0.035, skin);
    const foot = boxMesh(0.08, 0.05, 0.17, skin);
    foot.position.set(0, -0.02, 0.05);
    j[side + 'Foot'].add(foot);
  }
  const shoulderPad = sphereMesh(0.08, metal, 1.2, 0.7, 1.1, 8);
  shoulderPad.position.set(0.02, 0.02, 0);
  j.lShoulder.add(shoulderPad);
  const blade = buildSword({ length: 0.5, width: 0.05, style: 'curved', bladeMat: std(0x7a6a5a, { metalness: 0.8, roughness: 0.55 }), guardMat: leather, gripMat: leather });
  blade.position.set(0, -0.05, 0.02);
  j.rHand.add(blade);
  const ch = wrap(rig, { weapon: blade }, 'goblin');
  ch.eyes = eyes;
  return ch;
}

// ============================================================ İSKELET SAVAŞÇI
function skeletonBody(rig, { bone, eyeColor, armor = true, shield = true, rust }) {
  const j = rig.joints;
  const p = rig.props;
  // omurga ve kaburga
  const col = cylMesh(0.03, 0.035, p.spine + 0.06, bone, 6);
  col.position.y = (p.spine + 0.06) / 2 - 0.03;
  j.spine.add(col);
  const pelvis = torusMesh(0.12, 0.035, bone);
  pelvis.rotation.x = Math.PI / 2;
  pelvis.scale.set(1, 0.7, 1);
  j.hips.add(pelvis);
  for (let i = 0; i < 5; i++) {
    const r = 0.15 - Math.abs(i - 1.5) * 0.015;
    const rib = torusMesh(r, 0.014, bone, Math.PI * 1.55);
    rib.rotation.set(Math.PI / 2, 0, Math.PI * 0.72);
    rib.scale.set(1, 0.75, 1);
    rib.position.set(0, 0.05 + i * 0.05, 0.01);
    j.chest.add(rib);
  }
  const sternum = boxMesh(0.03, 0.24, 0.02, bone);
  sternum.position.set(0, 0.14, 0.11);
  j.chest.add(sternum);
  const clav = cylMesh(0.018, 0.018, p.shoulderW * 2, bone, 5);
  clav.rotation.z = Math.PI / 2;
  clav.position.y = p.chest - 0.04;
  j.chest.add(clav);
  const neck = cylMesh(0.022, 0.025, 0.12, bone, 5);
  neck.position.y = 0.05;
  j.neck.add(neck);
  // kafatası
  const skull = sphereMesh(0.12, bone, 0.92, 1.0, 1.05, 14);
  skull.position.y = 0.12;
  j.head.add(skull);
  const jaw = boxMesh(0.13, 0.05, 0.11, bone);
  jaw.position.set(0, 0.03, 0.05);
  j.head.add(jaw);
  const sockets = std(0x050404, { roughness: 1 });
  for (const s of [-1, 1]) {
    const so = sphereMesh(0.03, sockets, 1, 1, 0.6, 8);
    so.position.set(s * 0.045, 0.13, 0.1);
    j.head.add(so);
  }
  const eyes = eyePair(j.head, eyeColor, 0.13, 0.118, 0.045, 0.014);
  // kollar ve bacaklar (kemik)
  for (const side of ['l', 'r']) {
    limb(j[side + 'Shoulder'], p.upperArm, 0.028, 0.024, bone);
    limb(j[side + 'Elbow'], p.foreArm, 0.024, 0.02, bone);
    j[side + 'Hand'].add(sphereMesh(0.035, bone, 1, 1.3, 1, 6));
    limb(j[side + 'Hip'], p.thigh, 0.035, 0.028, bone);
    limb(j[side + 'Knee'], p.shin, 0.028, 0.022, bone);
    const foot = boxMesh(0.06, 0.04, 0.16, bone);
    foot.position.set(0, -0.02, 0.05);
    j[side + 'Foot'].add(foot);
  }
  if (armor) {
    const helm = sphereMesh(0.135, rust, 1, 0.75, 1.1, 12);
    helm.position.y = 0.18;
    j.head.add(helm);
    const pad = sphereMesh(0.1, rust, 1.2, 0.75, 1.1, 10);
    pad.position.set(0.02, 0.02, 0);
    j.lShoulder.add(pad);
    const belt = torusMesh(0.14, 0.02, std(0x3a2a1a));
    belt.rotation.x = Math.PI / 2;
    belt.position.y = 0.05;
    j.hips.add(belt);
    j.hips.add(latheMesh([[0.13, 0.04], [0.17, -0.12], [0.22, -0.3]], std(0x2a2420, { map: clothTexture(), side: THREE.DoubleSide })));
  }
  if (shield) {
    const sh = new THREE.Group();
    const wood = cylMesh(0.3, 0.3, 0.04, std(0x4a3420, { roughness: 0.9 }), 16);
    wood.rotation.z = Math.PI / 2;
    sh.add(wood);
    const rim = torusMesh(0.3, 0.02, rust);
    rim.rotation.y = Math.PI / 2;
    sh.add(rim);
    const boss = sphereMesh(0.07, rust, 0.6, 1, 1, 8);
    boss.position.x = 0.03;
    sh.add(boss);
    sh.position.set(0.08, -0.15, 0.05);
    j.lElbow.add(sh);
  }
  return eyes;
}

export function createSkeleton() {
  const rig = buildSkeleton({ hipH: 0.92, thigh: 0.45, shin: 0.44 });
  const bone = std(0xd6ccb2, { roughness: 0.7 });
  const rust = std(0x5a4636, { metalness: 0.6, roughness: 0.7, roughnessMap: metalRoughness() });
  const eyes = skeletonBody(rig, { bone, eyeColor: 0x4ad0ff, rust });
  const sword = buildSword({ length: 0.85, width: 0.065, bladeMat: std(0x8a7a6a, { metalness: 0.8, roughness: 0.5 }), guardMat: rust, gripMat: std(0x2a1a10) });
  sword.position.set(0, -0.05, 0.02);
  rig.joints.rHand.add(sword);
  const ch = wrap(rig, { weapon: sword }, 'skeleton');
  ch.eyes = eyes;
  return ch;
}

// ============================================================ ORC
export function createOrc() {
  const rig = buildSkeleton({ hipH: 1.1, spine: 0.3, chest: 0.42, neck: 0.1, shoulderW: 0.4, hipW: 0.17, upperArm: 0.42, foreArm: 0.4, thigh: 0.52, shin: 0.5 });
  const j = rig.joints;
  const skin = std(0x4b5c33, { roughness: 0.7 });
  const leather = std(0x3a2618);
  const metal = std(0x4a4440, { metalness: 0.8, roughness: 0.5, roughnessMap: metalRoughness() });
  j.hips.add(latheMesh([[0.25, 0.05], [0.3, -0.08], [0.36, -0.36]], std(0x3a2c20, { map: clothTexture(), side: THREE.DoubleSide }), { depth: 0.85 }));
  const belt = torusMesh(0.27, 0.05, leather);
  belt.rotation.x = Math.PI / 2;
  belt.position.y = 0.06;
  j.hips.add(belt);
  j.spine.add(latheMesh([[0.25, 0], [0.33, 0.12], [0.32, 0.28], [0.3, 0.36]], skin, { depth: 0.85 }));
  j.chest.add(latheMesh([[0.3, -0.02], [0.4, 0.12], [0.44, 0.28], [0.36, 0.4], [0.16, 0.46]], skin, { depth: 0.78 }));
  // baş
  const head = sphereMesh(0.19, skin, 1.05, 0.95, 1.05, 14);
  head.position.set(0, 0.12, 0.08);
  j.head.add(head);
  const brow = boxMesh(0.3, 0.06, 0.1, skin);
  brow.position.set(0, 0.17, 0.2);
  j.head.add(brow);
  const jaw = boxMesh(0.28, 0.1, 0.2, skin);
  jaw.position.set(0, 0.02, 0.15);
  j.head.add(jaw);
  for (const s of [-1, 1]) {
    const tusk = coneMesh(0.025, 0.14, std(0xe8dcb0, { roughness: 0.5 }), 6);
    tusk.position.set(s * 0.09, 0.1, 0.24);
    tusk.rotation.set(-0.3, 0, s * 0.2);
    j.head.add(tusk);
    const ear = coneMesh(0.05, 0.14, skin, 5);
    ear.position.set(s * 0.2, 0.15, 0.02);
    ear.rotation.set(0, 0, -s * 1.3);
    j.head.add(ear);
  }
  const eyes = eyePair(j.head, 0xff3020, 0.14, 0.25, 0.075, 0.022);
  // kollar/bacaklar
  for (const side of ['l', 'r']) {
    limb(j[side + 'Shoulder'], 0.42, 0.11, 0.09, skin);
    limb(j[side + 'Elbow'], 0.4, 0.09, 0.075, skin);
    const wrapM = cylMesh(0.09, 0.085, 0.14, leather, 10);
    wrapM.position.y = -0.3;
    j[side + 'Elbow'].add(wrapM);
    j[side + 'Hand'].add(sphereMesh(0.08, skin, 1, 1, 1.2, 8));
    limb(j[side + 'Hip'], 0.52, 0.13, 0.1, std(0x2e261c, { map: clothTexture() }));
    limb(j[side + 'Knee'], 0.5, 0.1, 0.08, skin);
    const foot = boxMesh(0.16, 0.08, 0.28, leather);
    foot.position.set(0, -0.03, 0.07);
    j[side + 'Foot'].add(foot);
  }
  // dikenli omuzluk
  const pauldron = sphereMesh(0.2, metal, 1.2, 0.8, 1.1, 12);
  pauldron.position.set(-0.03, 0.05, 0);
  j.rShoulder.add(pauldron);
  for (let i = 0; i < 3; i++) {
    const spike = coneMesh(0.035, 0.18, metal, 6);
    spike.position.set(-0.1 - i * 0.02, 0.16, -0.08 + i * 0.08);
    spike.rotation.z = 0.5;
    j.rShoulder.add(spike);
  }
  // dev balta-satır
  const axe = new THREE.Group();
  const handle = cylMesh(0.035, 0.04, 1.3, std(0x3a2414), 8);
  handle.rotation.x = Math.PI / 2;
  handle.position.z = 0.35;
  axe.add(handle);
  const shape = new THREE.Shape();
  shape.moveTo(0, 0); shape.lineTo(0.45, -0.1); shape.quadraticCurveTo(0.6, 0.2, 0.45, 0.5); shape.lineTo(0, 0.35); shape.closePath();
  const bladeGeo = new THREE.ExtrudeGeometry(shape, { depth: 0.04, bevelEnabled: false });
  bladeGeo.translate(0, 0, -0.02);
  const bl = new THREE.Mesh(bladeGeo, metal);
  bl.rotation.set(0, -Math.PI / 2, Math.PI / 2);
  bl.position.set(0, 0.03, 0.75);
  bl.castShadow = true;
  axe.add(bl);
  axe.position.set(0, -0.08, 0.02);
  j.rHand.add(axe);
  const base = new THREE.Object3D(); base.position.z = 0.6; axe.add(base);
  const tip = new THREE.Object3D(); tip.position.set(0, 0.5, 0.9); axe.add(tip);
  axe.userData = { base, tip };
  const ch = wrap(rig, { style: 'brute', weapon: axe }, 'orc');
  ch.eyes = eyes;
  return ch;
}

// ============================================================ GÖLGE ŞÖVALYESİ
export function createShadowKnight({ scale = 1.12, eyeColor = 0xb46bff, cracks = 0x8a3cff } = {}) {
  const rig = buildSkeleton({ hipH: 1.0, spine: 0.24, chest: 0.33, shoulderW: 0.27, upperArm: 0.34, foreArm: 0.32, thigh: 0.48, shin: 0.47 });
  const j = rig.joints;
  const rough = metalRoughness();
  const armor = std(0x15141b, { metalness: 0.9, roughness: 0.35, roughnessMap: rough });
  const armor2 = std(0x24222c, { metalness: 0.85, roughness: 0.45 });
  const crackMat = glowMat(cracks);
  j.hips.add(latheMesh([[0.17, 0.04], [0.21, -0.06], [0.27, -0.24], [0.31, -0.42]], std(0x0e0c12, { side: THREE.DoubleSide, map: clothTexture() }), { depth: 0.82 }));
  j.spine.add(latheMesh([[0.14, 0], [0.17, 0.1], [0.18, 0.24], [0.19, 0.3]], armor2, { depth: 0.78 }));
  j.chest.add(latheMesh([[0.19, -0.02], [0.23, 0.08], [0.26, 0.2], [0.25, 0.27], [0.18, 0.33], [0.08, 0.36]], armor, { depth: 0.74 }));
  // parlayan çatlaklar
  for (let i = 0; i < 4; i++) {
    const c = boxMesh(0.01, rand(0.08, 0.16), 0.01, crackMat);
    c.position.set(rand(-0.12, 0.12), rand(0.08, 0.24), 0.19);
    c.rotation.z = rand(-0.6, 0.6);
    c.castShadow = false;
    j.chest.add(c);
  }
  const core = sphereMesh(0.04, crackMat, 1, 1, 0.5, 8);
  core.position.set(0, 0.18, 0.2);
  j.chest.add(core);
  // miğfer
  const helm = sphereMesh(0.15, armor, 1, 1.15, 1.12, 16);
  helm.position.y = 0.13;
  j.head.add(helm);
  const visor = boxMesh(0.2, 0.05, 0.08, armor2);
  visor.position.set(0, 0.13, 0.12);
  j.head.add(visor);
  for (const s of [-1, 1]) {
    const horn = coneMesh(0.035, 0.35, armor, 6);
    horn.position.set(s * 0.12, 0.28, -0.04);
    horn.rotation.set(-0.7, 0, -s * 0.35);
    j.head.add(horn);
  }
  const eyes = eyePair(j.head, eyeColor, 0.14, 0.16, 0.05, 0.02);
  for (const side of ['l', 'r']) {
    const s = side === 'l' ? 1 : -1;
    const pad = sphereMesh(0.15, armor, 1.15, 0.85, 1.15, 12);
    pad.position.set(s * 0.04, 0.04, 0);
    j[side + 'Shoulder'].add(pad);
    const spike = coneMesh(0.03, 0.2, armor2, 5);
    spike.position.set(s * 0.1, 0.15, 0);
    spike.rotation.z = -s * 0.5;
    j[side + 'Shoulder'].add(spike);
    limb(j[side + 'Shoulder'], 0.34, 0.065, 0.055, armor2);
    limb(j[side + 'Elbow'], 0.32, 0.055, 0.045, armor);
    j[side + 'Hand'].add(sphereMesh(0.055, armor, 1, 1.1, 1.2, 8));
    limb(j[side + 'Hip'], 0.48, 0.09, 0.07, armor2);
    j[side + 'Knee'].add(sphereMesh(0.08, armor, 1, 1, 1.2, 8));
    limb(j[side + 'Knee'], 0.47, 0.07, 0.055, armor, { sphere: false });
    const boot = boxMesh(0.12, 0.1, 0.27, armor);
    boot.position.set(0, -0.035, 0.05);
    j[side + 'Foot'].add(boot);
  }
  const cape = tatteredCape(j.chest, 0.62, 1.35, 0x140a1e, 0.3, -0.19);
  const sword = buildSword({ length: 1.45, width: 0.1, style: 'great', bladeMat: std(0x1a1820, { metalness: 1, roughness: 0.25, emissive: cracks, emissiveIntensity: 0.05 }), guardMat: armor, gripMat: std(0x1a1014), glowColor: cracks });
  sword.position.set(0, -0.06, 0.02);
  j.rHand.add(sword);
  rig.root.scale.setScalar(scale);
  let t = 0;
  const ch = wrap(rig, {
    weapon: sword,
    onUpdate: (dt) => {
      t += dt;
      cape.rotation.x = 0.1 + Math.sin(t * 2.2) * 0.06;
      crackMat.color.setHSL(0.76, 1, 0.45 + Math.sin(t * 3) * 0.12);
    },
  }, 'sk_' + scale + '_' + eyeColor);
  ch.eyes = eyes;
  return ch;
}

// ============================================================ EJDERHA MUHAFIZI
export function createDragonGuard() {
  const rig = buildSkeleton({ hipH: 1.0, spine: 0.27, chest: 0.37, neck: 0.18, shoulderW: 0.32, hipW: 0.14, upperArm: 0.36, foreArm: 0.34, thigh: 0.48, shin: 0.5 });
  const j = rig.joints;
  const scale = std(0x7a2a1a, { roughness: 0.55, metalness: 0.2 });
  const belly = std(0xb08a50, { roughness: 0.7 });
  const bronze = std(0x8a6a2a, { metalness: 0.9, roughness: 0.35, roughnessMap: metalRoughness() });
  j.hips.add(latheMesh([[0.2, 0.04], [0.25, -0.08], [0.3, -0.3]], std(0x3a1010, { side: THREE.DoubleSide, map: clothTexture() }), { depth: 0.85 }));
  j.spine.add(latheMesh([[0.18, 0], [0.22, 0.12], [0.23, 0.3]], belly, { depth: 0.82 }));
  j.chest.add(latheMesh([[0.23, -0.02], [0.3, 0.12], [0.31, 0.26], [0.22, 0.37], [0.1, 0.4]], bronze, { depth: 0.75 }));
  // ejderha başı: uzun burun, boynuzlar
  const skull = sphereMesh(0.16, scale, 1, 0.9, 1.1, 12);
  skull.position.y = 0.1;
  j.head.add(skull);
  const snout = latheMesh([[0.0, 0.0], [0.08, 0.05], [0.1, 0.18], [0.12, 0.3]], scale, { depth: 0.7, seg: 10 });
  snout.rotation.x = -Math.PI / 2;
  snout.position.set(0, 0.06, 0.42);
  j.head.add(snout);
  for (const s of [-1, 1]) {
    const horn = coneMesh(0.04, 0.42, std(0x2a2018), 6);
    horn.position.set(s * 0.1, 0.22, -0.1);
    horn.rotation.set(-1.1, 0, -s * 0.3);
    j.head.add(horn);
  }
  const crest = coneMesh(0.08, 0.2, scale, 4);
  crest.position.set(0, 0.25, -0.05);
  crest.rotation.x = -0.6;
  crest.scale.x = 0.25;
  j.head.add(crest);
  const eyes = eyePair(j.head, 0xffa010, 0.14, 0.2, 0.09, 0.022);
  for (const side of ['l', 'r']) {
    const s = side === 'l' ? 1 : -1;
    const pad = sphereMesh(0.17, bronze, 1.2, 0.8, 1.1, 12);
    pad.position.set(s * 0.04, 0.04, 0);
    j[side + 'Shoulder'].add(pad);
    limb(j[side + 'Shoulder'], 0.36, 0.085, 0.07, scale);
    limb(j[side + 'Elbow'], 0.34, 0.07, 0.06, scale);
    const br = cylMesh(0.08, 0.07, 0.18, bronze, 10);
    br.position.y = -0.2;
    j[side + 'Elbow'].add(br);
    j[side + 'Hand'].add(sphereMesh(0.07, scale, 1, 1.1, 1.3, 8));
    limb(j[side + 'Hip'], 0.48, 0.11, 0.085, scale);
    limb(j[side + 'Knee'], 0.5, 0.085, 0.07, scale);
    const foot = boxMesh(0.14, 0.08, 0.3, scale);
    foot.position.set(0, -0.03, 0.08);
    j[side + 'Foot'].add(foot);
    for (let k = -1; k <= 1; k++) {
      const claw = coneMesh(0.02, 0.08, std(0x1a1410), 4);
      claw.rotation.x = Math.PI / 2;
      claw.position.set(k * 0.045, -0.04, 0.24);
      j[side + 'Foot'].add(claw);
    }
  }
  // kuyruk
  const tail = new THREE.Group();
  j.hips.add(tail);
  tail.position.set(0, -0.05, -0.15);
  let parent = tail;
  const segs = [];
  for (let i = 0; i < 6; i++) {
    const r = 0.11 * (1 - i / 7);
    const seg = new THREE.Group();
    seg.position.set(0, 0, i === 0 ? 0 : -0.24);
    const m = cylMesh(r, r * 0.8, 0.26, scale, 8);
    m.rotation.x = Math.PI / 2;
    m.position.z = -0.12;
    seg.add(m);
    parent.add(seg);
    parent = seg;
    segs.push(seg);
  }
  // teber (halberd)
  const hal = new THREE.Group();
  const pole = cylMesh(0.03, 0.035, 2.4, std(0x2a1a10), 8);
  pole.rotation.x = Math.PI / 2;
  pole.position.z = 0.5;
  hal.add(pole);
  const shape = new THREE.Shape();
  shape.moveTo(0, -0.1); shape.quadraticCurveTo(0.45, -0.2, 0.5, 0.15); shape.quadraticCurveTo(0.35, 0.3, 0, 0.25); shape.closePath();
  const bgeo = new THREE.ExtrudeGeometry(shape, { depth: 0.03, bevelEnabled: false });
  const bm = new THREE.Mesh(bgeo, bronze);
  bm.rotation.set(0, -Math.PI / 2, Math.PI / 2);
  bm.position.set(0, 0.02, 1.45);
  hal.add(bm);
  const spear = coneMesh(0.05, 0.4, bronze, 6);
  spear.rotation.x = Math.PI / 2;
  spear.position.z = 1.9;
  hal.add(spear);
  hal.position.set(0, -0.06, -0.2);
  j.rHand.add(hal);
  const base = new THREE.Object3D(); base.position.z = 1.2; hal.add(base);
  const tip = new THREE.Object3D(); tip.position.z = 2.05; hal.add(tip);
  hal.userData = { base, tip };
  rig.root.scale.setScalar(1.45);
  let t = 0;
  const ch = wrap(rig, {
    style: 'brute', weapon: hal,
    onUpdate: (dt) => {
      t += dt;
      segs.forEach((s, i) => { s.rotation.y = Math.sin(t * 1.6 - i * 0.6) * 0.18; s.rotation.x = 0.12 + (i === 0 ? 0.25 : 0); });
    },
  }, 'dragonGuard');
  ch.eyes = eyes;
  return ch;
}

// ============================================================ MORVATH (Zindan bossu)
export function createMorvath() {
  const rig = buildSkeleton({ hipH: 0.95, spine: 0.25, chest: 0.34, shoulderW: 0.28, upperArm: 0.36, foreArm: 0.34, thigh: 0.46, shin: 0.46 });
  const j = rig.joints;
  const bone = std(0xb8ad94, { roughness: 0.65 });
  const gold = std(0xb8902a, { metalness: 1, roughness: 0.3 });
  const darkMetal = std(0x2a2830, { metalness: 0.85, roughness: 0.45, roughnessMap: metalRoughness() });
  const eyes = skeletonBody(rig, { bone, eyeColor: 0x6aff7a, rust: darkMetal, shield: false });
  // taç
  const crown = torusMesh(0.13, 0.018, gold);
  crown.rotation.x = Math.PI / 2;
  crown.position.y = 0.25;
  j.head.add(crown);
  for (let i = 0; i < 7; i++) {
    const a = (i / 7) * Math.PI * 2;
    const sp = coneMesh(0.025, 0.14, gold, 4);
    sp.position.set(Math.cos(a) * 0.13, 0.31, Math.sin(a) * 0.13);
    j.head.add(sp);
  }
  // yeşil ruh çekirdeği
  const soulMat = glowMat(0x50ff70);
  const soul = new THREE.Group();
  soul.position.set(0, 0.14, 0);
  const soulM = sphereMesh(0.07, soulMat, 1, 1, 1, 10);
  soulM.castShadow = false;
  soul.add(soulM);
  j.chest.add(soul);
  const cape = tatteredCape(j.chest, 0.8, 1.6, 0x2a0a30, 0.33, -0.16);
  for (const side of ['l', 'r']) {
    const s = side === 'l' ? 1 : -1;
    const pad = sphereMesh(0.15, darkMetal, 1.2, 0.8, 1.1, 10);
    pad.position.set(s * 0.04, 0.03, 0);
    j[side + 'Shoulder'].add(pad);
    const trim = torusMesh(0.14, 0.015, gold);
    trim.rotation.x = Math.PI / 2;
    trim.position.set(s * 0.04, -0.03, 0);
    j[side + 'Shoulder'].add(trim);
  }
  const sword = buildSword({ length: 1.7, width: 0.12, style: 'great', bladeMat: std(0x3a4038, { metalness: 0.9, roughness: 0.35, emissive: 0x30ff50, emissiveIntensity: 0.035 }), guardMat: gold, gripMat: std(0x1a1010), glowColor: 0x50ff70 });
  sword.position.set(0, -0.06, 0.02);
  j.rHand.add(sword);
  rig.root.scale.setScalar(2.2);
  let t = 0;
  const ch = wrap(rig, {
    weapon: sword,
    onUpdate: (dt) => {
      t += dt;
      soul.scale.setScalar(1 + Math.sin(t * 4) * 0.2);
      cape.rotation.x = 0.1 + Math.sin(t * 1.8) * 0.05;
    },
  }, 'morvath');
  ch.eyes = eyes;
  ch.soulMat = soulMat;
  return ch;
}

// ============================================================ DEV ÖRÜMCEK
class SpiderView {
  constructor({ size = 1, color = 0x2a2226, mark = 0xc01818 } = {}) {
    this.root = new THREE.Group();
    const body = new THREE.Group();
    this.body = body;
    this.root.add(body);
    body.position.y = 0.75 * size;
    const chitin = std(color, { roughness: 0.45, metalness: 0.25 });
    const hair = std(0x1a1416, { roughness: 1 });
    const markMat = new THREE.MeshStandardMaterial({ color: mark, emissive: mark, emissiveIntensity: 0.6 });
    const ceph = sphereMesh(0.42 * size, chitin, 1, 0.7, 1.15, 16);
    ceph.position.z = 0.25 * size;
    body.add(ceph);
    const abd = new THREE.Group();
    abd.position.set(0, 0.2 * size, -0.55 * size);
    body.add(abd);
    this.abdomen = abd;
    const abm = sphereMesh(0.68 * size, hair, 1, 0.85, 1.2, 18);
    abd.add(abm);
    const shell = sphereMesh(0.6 * size, chitin, 0.92, 0.8, 1.12, 16);
    shell.position.y = 0.1 * size;
    abd.add(shell);
    for (let i = 0; i < 3; i++) {
      const m = boxMesh(0.12 * size, 0.03 * size, 0.28 * size, markMat);
      m.position.set(0, 0.6 * size - i * 0.02, 0.1 * size - i * 0.28 * size);
      m.rotation.x = -0.25 + i * 0.25;
      m.castShadow = false;
      abd.add(m);
    }
    // gözler
    const eyeM = glowMat(0xff2a1a);
    this.eyes = { mat: eyeM, meshes: [] };
    const eyePos = [[-0.09, 0.2, 0.68], [0.09, 0.2, 0.68], [-0.17, 0.16, 0.6], [0.17, 0.16, 0.6], [-0.05, 0.26, 0.62], [0.05, 0.26, 0.62]];
    for (const [x, y, z] of eyePos) {
      const e = sphereMesh(0.035 * size, eyeM, 1, 1, 1, 6);
      e.position.set(x * size, y * size, z * size);
      e.castShadow = false;
      body.add(e);
      this.eyes.meshes.push(e);
    }
    // dişler
    this.fangs = [];
    for (const s of [-1, 1]) {
      const f = new THREE.Group();
      f.position.set(s * 0.1 * size, -0.05 * size, 0.62 * size);
      const fm = coneMesh(0.05 * size, 0.28 * size, std(0x0a0808, { roughness: 0.3 }), 6);
      fm.rotation.x = Math.PI;
      fm.position.y = -0.12 * size;
      f.add(fm);
      body.add(f);
      this.fangs.push(f);
    }
    // 8 bacak
    this.legs = [];
    for (let i = 0; i < 4; i++) {
      for (const s of [-1, 1]) {
        const leg = new THREE.Group();
        const z = (0.45 - i * 0.27) * size;
        leg.position.set(s * 0.3 * size, 0, z);
        const aL = -0.9 + i * 0.6;
        leg.rotation.y = s > 0 ? aL : Math.PI - aL;
        body.add(leg);
        const femurHolder = new THREE.Group();
        femurHolder.rotation.z = 0.9; // yukarı doğru
        leg.add(femurHolder);
        const femurGeo = new THREE.CylinderGeometry(0.06 * size, 0.045 * size, 0.85 * size, 6);
        femurGeo.translate(0, -0.425 * size, 0);
        const femur = new THREE.Mesh(femurGeo, chitin);
        femur.rotation.z = Math.PI / 2; // +X yönünde uzanır
        femur.castShadow = true;
        femurHolder.add(femur);
        const knee = new THREE.Group();
        knee.position.set(0.85 * size, 0, 0);
        femurHolder.add(knee);
        knee.add(sphereMesh(0.06 * size, chitin, 1, 1, 1, 6));
        const tibiaJ = new THREE.Group();
        tibiaJ.rotation.z = -2.3;
        knee.add(tibiaJ);
        const tibiaGeo = new THREE.CylinderGeometry(0.045 * size, 0.012 * size, 1.45 * size, 6);
        tibiaGeo.translate(0, -0.725 * size, 0);
        const tibia = new THREE.Mesh(tibiaGeo, chitin);
        tibia.rotation.z = Math.PI / 2;
        tibia.castShadow = true;
        tibiaJ.add(tibia);
        const fur = coneMesh(0.07 * size, 0.3 * size, hair, 5);
        fur.rotation.z = -Math.PI / 2;
        fur.position.x = 0.35 * size;
        femurHolder.add(fur);
        this.legs.push({ leg, femurJ: femurHolder, tibiaJ, side: s, phase: (i % 2 === 0 ? 0 : Math.PI) + (s > 0 ? Math.PI : 0), baseY: leg.rotation.y });
      }
    }
    bakeRig(this.root, { key: 'spider_' + size + '_' + color });
    this.materials = collectMaterials(this.root);
    this.loco = 'idle';
    this.locoSpeed = 1;
    this.t = 0;
    this.action = null;
    this.size = size;
    this.isGLTF = false;
  }
  play(name, opts = {}) {
    if (name === 'idle' || name === 'walk' || name === 'run') {
      this.loco = name;
      this.locoSpeed = opts.speed || 1;
    } else {
      this.action = { name, dur: opts.duration || 0.6, t: 0, hold: opts.hold };
    }
  }
  setSpeed(s) { this.locoSpeed = s; }
  update(dt) {
    const moving = this.loco !== 'idle';
    const freq = this.loco === 'run' ? 9 : this.loco === 'walk' ? 5 : 0;
    this.t += dt * (freq || 1) * this.locoSpeed;
    const b = this.body;
    b.rotation.set(0, 0, 0);
    b.position.y = 0.75 * this.size + (moving ? Math.abs(Math.sin(this.t)) * 0.05 : Math.sin(this.t * 0.8) * 0.02);
    for (const L of this.legs) {
      const ph = this.t + L.phase;
      L.femurJ.rotation.z = 0.9 + (moving ? Math.max(0, Math.sin(ph)) * 0.35 : 0);
      L.leg.rotation.y = L.baseY + (moving ? Math.cos(ph) * 0.25 * L.side : 0);
      L.tibiaJ.rotation.z = -2.3;
    }
    this.abdomen.rotation.x = Math.sin(this.t * 0.6) * 0.05;
    for (const f of this.fangs) f.rotation.x = Math.sin(this.t * 2) * 0.1;
    const a = this.action;
    if (a) {
      a.t += dt;
      const p = Math.min(1, a.t / a.dur);
      const bell = Math.sin(p * Math.PI);
      if (a.name === 'bite' || a.name === 'attack1' || a.name === 'stab') {
        b.rotation.x = -0.5 * Math.sin(Math.min(1, p / 0.45) * Math.PI * 0.5) + (p > 0.45 ? 0.8 * Math.sin((p - 0.45) / 0.55 * Math.PI) : 0);
        b.position.z = p > 0.45 ? Math.sin((p - 0.45) / 0.55 * Math.PI) * 0.6 : -0.15 * p;
        for (let k = 0; k < 2; k++) { const L = this.legs[k]; L.femurJ.rotation.z = 0.9 + bell * 1.0; }
        for (const f of this.fangs) f.rotation.x = -bell * 0.7;
      } else if (a.name === 'spit') {
        b.rotation.x = -0.3 * bell;
        this.abdomen.rotation.x = 0.4 * bell;
        this.abdomen.scale.setScalar(1 + bell * 0.15);
      } else if (a.name === 'hit') {
        b.rotation.z = Math.sin(p * Math.PI * 3) * 0.15 * (1 - p);
        b.position.y -= bell * 0.1;
      } else if (a.name === 'death') {
        b.rotation.z = p * Math.PI * 0.95; // sırtüstü
        b.position.y = 0.75 * this.size * (1 - p * 0.6);
        for (const L of this.legs) { L.femurJ.rotation.z = 0.9 + p * 0.8; L.tibiaJ.rotation.z = -2.3 - p * 0.8; }
      } else if (a.name === 'roar') {
        b.rotation.x = -0.6 * bell;
        for (let k = 0; k < 2; k++) this.legs[k].femurJ.rotation.z = 0.9 + bell * 1.2;
      }
      if (p >= 1 && !a.hold) { this.action = null; this.abdomen.scale.setScalar(1); b.position.z = 0; }
    }
  }
}

export function createSpider() {
  return new SpiderView({ size: 1.0 });
}

// ============================================================ Gölge görünümü (müttefik gölge askerleri)
const shadowMats = {};
export function applyShadowLook(view, eyeColor = 0x7aa0ff) {
  if (!shadowMats.body) {
    shadowMats.body = new THREE.MeshStandardMaterial({ color: 0x0c0818, emissive: 0x2a1270, emissiveIntensity: 0.55, roughness: 0.55, metalness: 0.3, transparent: true, opacity: 0.92 });
    shadowMats.edge = new THREE.MeshBasicMaterial({ color: 0x6a4cff });
    shadowMats.edge.userData.shared = true;
  }
  const eye = new THREE.MeshBasicMaterial({ color: eyeColor });
  const body = shadowMats.body.clone();
  const map = (m) => (m.userData && m.userData.eye ? eye : m.userData && m.userData.glow ? shadowMats.edge : body);
  view.root.traverse((o) => {
    if (!o.isMesh) return;
    o.material = Array.isArray(o.material) ? o.material.map(map) : map(o.material);
  });
  view.materials = collectMaterials(view.root);
  view.eyes = { mat: eye, meshes: [] };
  return view;
}

export const MODEL_FACTORIES = {
  goblin: createGoblin,
  skeleton: createSkeleton,
  orc: createOrc,
  spider: createSpider,
  shadowKnight: createShadowKnight,
  dragonGuard: createDragonGuard,
  morvath: createMorvath,
  commander: () => createShadowKnight({ scale: 1.5, eyeColor: 0xff3a5a, cracks: 0xff2a4a }),
};

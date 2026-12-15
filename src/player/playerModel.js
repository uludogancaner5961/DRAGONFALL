// Oyuncu karakteri: "Gölge Avcısı" – kara zırhlı şövalye, kızıl pelerin,
// mavi parlayan vizör. Tamamen prosedürel; GLB eklenirse onun yerine geçer.
import * as THREE from 'three';
import { buildSkeleton, limb, latheMesh, sphereMesh, boxMesh, cylMesh, torusMesh, coneMesh, buildSword, ProceduralCharacter } from './rig.js';
import { metalRoughness, clothTexture } from '../core/textures.js';
import { RARITIES } from '../config.js';
import { bakeRig } from '../core/bake.js';

export function createKnight() {
  const rig = buildSkeleton({});
  const j = rig.joints;
  const rough = metalRoughness();
  const armor = new THREE.MeshStandardMaterial({ color: 0x2f333b, metalness: 0.85, roughness: 0.42, roughnessMap: rough });
  const armorDark = new THREE.MeshStandardMaterial({ color: 0x1b1d22, metalness: 0.8, roughness: 0.5, roughnessMap: rough });
  const trim = new THREE.MeshStandardMaterial({ color: 0x9a7434, metalness: 0.95, roughness: 0.3 });
  const leather = new THREE.MeshStandardMaterial({ color: 0x2e2119, roughness: 0.85, metalness: 0.05 });
  const cloth = new THREE.MeshStandardMaterial({ color: 0x1c1418, roughness: 0.95, map: clothTexture() });
  const glow = new THREE.MeshBasicMaterial({ color: 0x7fc8ff });

  // --- Kalça / kemer / etek
  const belt = torusMesh(0.165, 0.032, leather);
  belt.rotation.x = Math.PI / 2;
  belt.scale.set(1, 0.78, 1);
  belt.position.y = 0.04;
  j.hips.add(belt);
  const buckle = boxMesh(0.07, 0.06, 0.02, trim);
  buckle.position.set(0, 0.04, 0.135);
  j.hips.add(buckle);
  const skirt = latheMesh([[0.16, 0.04], [0.19, -0.05], [0.24, -0.2], [0.27, -0.3]], cloth, { depth: 0.8 });
  skirt.material = cloth;
  j.hips.add(skirt);
  for (const side of [-1, 1]) {
    const tasset = boxMesh(0.16, 0.2, 0.02, armorDark);
    tasset.position.set(side * 0.12, -0.08, 0.13);
    tasset.rotation.set(-0.15, side * 0.35, 0);
    j.hips.add(tasset);
  }

  // --- Gövde
  const abdomen = latheMesh([[0.13, 0], [0.155, 0.08], [0.16, 0.2], [0.17, 0.28]], cloth, { depth: 0.78 });
  j.spine.add(abdomen);
  const breast = latheMesh([[0.17, -0.02], [0.205, 0.07], [0.235, 0.17], [0.228, 0.25], [0.17, 0.31], [0.07, 0.335]], armor, { depth: 0.74 });
  j.chest.add(breast);
  const ridge = boxMesh(0.025, 0.26, 0.03, trim);
  ridge.position.set(0, 0.15, 0.172);
  ridge.rotation.x = -0.08;
  j.chest.add(ridge);
  const gorget = cylMesh(0.1, 0.13, 0.08, armorDark, 12);
  gorget.position.y = 0.3;
  j.chest.add(gorget);
  // sırt plakası rünü (hafif parlayan)
  const rune = new THREE.Mesh(new THREE.RingGeometry(0.035, 0.05, 6), new THREE.MeshBasicMaterial({ color: 0x4a7dff, side: THREE.DoubleSide }));
  rune.position.set(0, 0.17, -0.168);
  rune.rotation.y = Math.PI;
  j.chest.add(rune);

  // --- Baş / miğfer
  const neck = cylMesh(0.05, 0.055, 0.12, leather, 8);
  neck.position.y = 0.05;
  j.neck.add(neck);
  const helm = sphereMesh(0.14, armor, 1, 1.12, 1.1, 18);
  helm.position.y = 0.12;
  j.head.add(helm);
  const face = latheMesh([[0.0, -0.08], [0.11, -0.06], [0.135, 0.02], [0.12, 0.1]], armorDark, { depth: 0.9, seg: 14 });
  face.position.set(0, 0.07, 0.02);
  face.scale.set(0.95, 1, 1.12);
  j.head.add(face);
  const slit = boxMesh(0.16, 0.014, 0.02, glow);
  slit.position.set(0, 0.13, 0.142);
  slit.castShadow = false;
  j.head.add(slit);
  const crest = boxMesh(0.02, 0.1, 0.26, trim);
  crest.position.set(0, 0.27, -0.01);
  j.head.add(crest);
  for (const side of [-1, 1]) {
    const horn = coneMesh(0.028, 0.2, armorDark, 6);
    horn.position.set(side * 0.13, 0.2, -0.02);
    horn.rotation.set(-0.5, 0, -side * 0.9);
    j.head.add(horn);
  }

  // --- Kollar
  for (const side of ['l', 'r']) {
    const s = side === 'l' ? 1 : -1;
    const sh = j[side + 'Shoulder'];
    const pauldron = sphereMesh(0.13, armor, 1.1, 0.85, 1.15, 14);
    pauldron.position.set(s * 0.04, 0.03, 0);
    sh.add(pauldron);
    const pTrim = torusMesh(0.12, 0.012, trim);
    pTrim.rotation.set(Math.PI / 2, 0, 0);
    pTrim.position.set(s * 0.04, -0.03, 0);
    pTrim.scale.set(1.1, 1.15, 1);
    sh.add(pTrim);
    limb(sh, 0.3, 0.058, 0.05, armorDark);
    const el = j[side + 'Elbow'];
    limb(el, 0.28, 0.048, 0.04, leather);
    const bracer = cylMesh(0.055, 0.05, 0.16, armor, 10);
    bracer.position.y = -0.16;
    el.add(bracer);
    const hand = sphereMesh(0.048, leather, 1, 1.1, 1.2, 10);
    hand.position.y = -0.03;
    j[side + 'Hand'].add(hand);
  }

  // --- Bacaklar
  for (const side of ['l', 'r']) {
    limb(j[side + 'Hip'], 0.46, 0.085, 0.065, cloth);
    const thighPlate = cylMesh(0.09, 0.075, 0.24, armorDark, 10);
    thighPlate.position.y = -0.16;
    thighPlate.scale.set(1, 1, 0.9);
    j[side + 'Hip'].add(thighPlate);
    const knee = sphereMesh(0.075, armor, 1, 1, 1.15, 10);
    knee.position.z = 0.02;
    j[side + 'Knee'].add(knee);
    limb(j[side + 'Knee'], 0.45, 0.068, 0.052, armor, { sphere: false });
    const boot = boxMesh(0.11, 0.1, 0.25, leather);
    boot.position.set(0, -0.035, 0.05);
    j[side + 'Foot'].add(boot);
    const toe = sphereMesh(0.056, armorDark, 1, 0.8, 1.2, 8);
    toe.position.set(0, -0.04, 0.16);
    j[side + 'Foot'].add(toe);
  }

  // --- Pelerin (vertex animasyonlu)
  const capeGeo = new THREE.PlaneGeometry(0.56, 1.2, 6, 14);
  capeGeo.translate(0, -0.6, 0);
  const capeMat = new THREE.MeshStandardMaterial({ color: 0x5c0f18, roughness: 0.92, side: THREE.DoubleSide, map: clothTexture() });
  const cape = new THREE.Mesh(capeGeo, capeMat);
  cape.castShadow = true;
  cape.userData.noBake = true; // köşe animasyonlu
  cape.position.set(0, 0.29, -0.17);
  cape.rotation.x = 0.05;
  j.chest.add(cape);
  const capeBase = Float32Array.from(capeGeo.attributes.position.array);

  // --- Kılıç
  const swordMats = {
    blade: new THREE.MeshStandardMaterial({ color: 0xb8bcc4, metalness: 1, roughness: 0.22, emissive: 0x000000 }),
    guard: new THREE.MeshStandardMaterial({ color: 0x5a4a3a, metalness: 0.8, roughness: 0.45 }),
    grip: leather,
  };
  const sword = buildSword({ length: 1.0, width: 0.07, bladeMat: swordMats.blade, guardMat: swordMats.guard, gripMat: swordMats.grip, glowColor: 0xffffff });
  sword.position.set(0, -0.055, 0.02);
  j.rHand.add(sword);
  sword.userData.edge.visible = false;
  sword.userData.edge.userData.noBake = true;
  bakeRig(rig.root, { key: 'knight' });

  let capeTime = 0;
  const character = new ProceduralCharacter(rig, {
    weapon: sword,
    onUpdate: (dt, ctx) => {
      // pelerin: hız ve zamana bağlı dalgalanma
      capeTime += dt;
      const speed = ctx?.speed || 0;
      const pos = capeGeo.attributes.position;
      const arr = pos.array;
      const flow = Math.min(1, speed / 7);
      for (let i = 0; i < pos.count; i++) {
        const bx = capeBase[i * 3], by = capeBase[i * 3 + 1];
        const d = -by / 1.2; // 0 üst, 1 alt
        const wave = Math.sin(capeTime * (3 + flow * 6) + d * 5 + bx * 3) * (0.03 + flow * 0.08) * d;
        arr[i * 3] = bx * (1 + d * 0.25);
        arr[i * 3 + 1] = by + d * d * flow * 0.35;
        arr[i * 3 + 2] = -(d * d * (0.12 + flow * 0.65)) + wave - (ctx?.airborne ? 0.2 * d : 0);
      }
      pos.needsUpdate = true;
      capeGeo.computeVertexNormals();
    },
  });

  // Silah görünümünü nadirliğe göre değiştir
  character.setWeaponLook = (rarityId) => {
    const r = RARITIES.find((x) => x.id === rarityId) || RARITIES[0];
    const idx = RARITIES.indexOf(r);
    const edge = sword.userData.edge;
    if (idx >= 2) {
      edge.visible = true;
      edge.material.color.setHex(r.glow);
      swordMats.blade.emissive.setHex(r.glow);
      swordMats.blade.emissiveIntensity = 0.06 * idx;
    } else {
      edge.visible = false;
      swordMats.blade.emissive.setHex(0x000000);
    }
    swordMats.blade.color.setHex(idx >= 4 ? 0x2a2630 : idx >= 3 ? 0x50485a : 0xb8bcc4);
    swordMats.guard.color.setHex(idx >= 3 ? 0x9a7434 : 0x5a4a3a);
    character.trailColor = new THREE.Color(idx >= 2 ? r.glow : 0x9fc8ff);
  };
  character.trailColor = new THREE.Color(0x9fc8ff);
  character.visorMat = glow;
  character.capeMat = capeMat;
  character.armorMats = [armor, armorDark];
  return character;
}

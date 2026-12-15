// Çevrimiçi bölgeler: "Kızıl Kale Şehri" (lobi) ve "Düello Arenası".
// Şehir düzeni ortak kurallardaki LOBBY sabitleriyle kurulur; sunucu aynı
// değerlerle güvenli şehir / serbest PvP alanını ve satıcı mesafesini doğrular.
import * as THREE from 'three';
import { Noise2D, mulberry32, smoothstep, lerp, clamp } from '../core/utils.js';
import {
  addTrees, addRocks, addGrass, addHouse, addWall, addTower, addTorch, addMerchantStall, createNPC, addBanner, addFence, mats, meshOf,
} from './props.js';
import { LOBBY, DUEL, VENDORS } from '../shared/rules.js';
import { clothTexture } from '../core/textures.js';

const C = (r, g, b) => new THREE.Color(r, g, b);
const ROAD_W = 4.5;

function segDist(px, pz, ax, az, bx, bz) {
  const dx = bx - ax, dz = bz - az;
  const t = clamp(((px - ax) * dx + (pz - az) * dz) / (dx * dx + dz * dz), 0, 1);
  return Math.hypot(px - (ax + dx * t), pz - (az + dz * t));
}

// ================================================================== Antrenman kuklası
// Ölümsüz hedef: hasar sayılarını görmek ve kombo denemek için (sunucuya bir şey göndermez).
class TrainingDummy {
  constructor(game, x, z) {
    this.game = game;
    this.name = 'Antrenman Kuklası';
    this.level = 1;
    this.position = new THREE.Vector3(x, game.world.heightAt(x, z), z);
    this.radius = 0.55;
    this.height = 1.9;
    this.lockHeight = 1.4;
    this.maxHp = 99999;
    this.hp = this.maxHp;
    this.def = 0;
    this.xp = 0;
    this.dead = false;
    this.targetable = true;
    this.extractable = false;
    this.bleeds = false;
    this.sound = 'hit';
    this.state = 'idle';
    this.isDummy = true;
    this.wobble = 0;
    this.dps = 0;
    this.dpsT = 0;
    this.barTime = 0;
    const M = mats();
    const root = new THREE.Group();
    const post = meshOf(new THREE.CylinderGeometry(0.09, 0.11, 2.4, 6), M.darkWood);
    post.position.y = 1.2;
    root.add(post);
    const body = new THREE.Group();
    body.position.y = 0.5;
    const sackMat = new THREE.MeshStandardMaterial({ color: 0x9a7a4a, roughness: 1, map: clothTexture() });
    const sack = meshOf(new THREE.CylinderGeometry(0.32, 0.36, 0.95, 10), sackMat);
    sack.position.y = 0.95;
    body.add(sack);
    const arm = meshOf(new THREE.CylinderGeometry(0.07, 0.07, 1.5, 6), M.darkWood);
    arm.rotation.z = Math.PI / 2;
    arm.position.y = 1.25;
    body.add(arm);
    const head = meshOf(new THREE.SphereGeometry(0.22, 10, 8), sackMat);
    head.position.y = 1.65;
    body.add(head);
    for (const k of [0, 1]) {
      const rope = meshOf(new THREE.TorusGeometry(0.34, 0.025, 4, 14), M.darkWood);
      rope.rotation.x = Math.PI / 2;
      rope.position.y = 0.7 + k * 0.5;
      body.add(rope);
    }
    const target = new THREE.Mesh(new THREE.RingGeometry(0.06, 0.13, 16), new THREE.MeshBasicMaterial({ color: 0xc02020, side: THREE.DoubleSide }));
    target.position.set(0, 1.05, 0.37);
    body.add(target);
    root.add(body);
    root.position.copy(this.position);
    root.rotation.y = Math.atan2(LOBBY.plaza[0] - x, LOBBY.plaza[1] - z);
    this.root = root;
    this.body = body;
    game.world.group.add(root);
    game.physics.addCircle(x, z, 0.45, this.position.y - 1, this.position.y + 2.5);
  }

  takeDamage(amount) {
    this.hp -= amount;
    if (this.hp < this.maxHp * 0.2) this.hp = this.maxHp;
    this.wobble = Math.min(1.2, this.wobble + 0.5 + amount / 200);
    this.dps += amount;
    this.barTime = 3;
  }

  update(dt) {
    this.wobble = Math.max(0, this.wobble - dt * 1.6);
    const t = performance.now() / 1000;
    this.body.rotation.x = Math.sin(t * 14) * this.wobble * 0.18;
    this.body.rotation.z = Math.cos(t * 11) * this.wobble * 0.1;
    this.barTime = Math.max(0, this.barTime - dt);
    this.dpsT += dt;
    if (this.dpsT >= 3) {
      if (this.dps > 0) this.game.ui.floating.spawn(`${Math.round(this.dps / 3)} HPS`, this.position.clone().setY(this.position.y + 2.6), 'xp');
      this.dps = 0;
      this.dpsT = 0;
    }
  }

  dispose() {
    this.root.parent && this.root.parent.remove(this.root);
  }
}

// ================================================================== Yardımcı yapılar
function addFountain(world, game, x, z) {
  const M = mats();
  const y = world.heightAt(x, z);
  const g = new THREE.Group();
  const basin = meshOf(new THREE.CylinderGeometry(5.2, 5.6, 0.9, 28, 1, true), M.stone);
  basin.position.y = 0.45;
  g.add(basin);
  const rim = meshOf(new THREE.TorusGeometry(5.3, 0.32, 6, 32), M.stone);
  rim.rotation.x = Math.PI / 2;
  rim.position.y = 0.9;
  g.add(rim);
  const waterMat = new THREE.MeshStandardMaterial({ color: 0x1a3a5a, roughness: 0.08, metalness: 0.2, emissive: 0x0a2a4a, emissiveIntensity: 0.6, transparent: true, opacity: 0.88 });
  const water = new THREE.Mesh(new THREE.CircleGeometry(5.15, 28), waterMat);
  water.rotation.x = -Math.PI / 2;
  water.position.y = 0.72;
  g.add(water);
  const pillar = meshOf(new THREE.CylinderGeometry(0.6, 0.9, 3.2, 10), M.darkStone);
  pillar.position.y = 1.6;
  g.add(pillar);
  const bowl = meshOf(new THREE.CylinderGeometry(1.8, 0.7, 0.6, 16), M.stone);
  bowl.position.y = 3.3;
  g.add(bowl);
  // tepede dönen ejderha pulu kristali
  const gem = new THREE.Mesh(new THREE.OctahedronGeometry(0.7, 0), new THREE.MeshStandardMaterial({ color: 0xff4a3a, emissive: 0xff2a10, emissiveIntensity: 1.4, roughness: 0.2, metalness: 0.4 }));
  gem.position.y = 4.6;
  g.add(gem);
  g.position.set(x, y, z);
  world.group.add(g);
  world.physics.addCircle(x, z, 5.6, y - 1, y + 1.2);
  world.animated.push((dt, t) => {
    gem.rotation.y = t * 0.8;
    gem.position.y = 4.6 + Math.sin(t * 1.6) * 0.15;
    waterMat.emissiveIntensity = 0.5 + Math.sin(t * 2) * 0.12;
    const q = game.effects.quality;
    if (Math.random() < dt * 22 * q) {
      const a = Math.random() * Math.PI * 2;
      game.effects.alpha.spawn(x + Math.cos(a) * 1.4, y + 3.5, z + Math.sin(a) * 1.4, Math.cos(a) * 1.6, 2.2, Math.sin(a) * 1.6, 0.55, 0.7, 0.9, 0.12, 0.9, 1, 0, 0);
    }
    if (Math.random() < dt * 4 * q) game.effects.add.spawn(x, y + 4.6, z, (Math.random() - 0.5) * 0.6, 0.8, (Math.random() - 0.5) * 0.6, 1.6, 0.4, 0.2, 0.14, 1.2, -0.2, 0.2, 0);
  });
  if (world.lightBudget > 0) {
    world.lightBudget--;
    const l = new THREE.PointLight(0xff5a3a, 18, 16, 1.6);
    l.position.set(x, y + 4.8, z);
    world.group.add(l);
  }
}

function addMonument(world, x, z) {
  const M = mats();
  const y = world.heightAt(x, z);
  const g = new THREE.Group();
  const step1 = meshOf(new THREE.BoxGeometry(6, 0.6, 6), M.stone);
  step1.position.y = 0.3;
  g.add(step1);
  const step2 = meshOf(new THREE.BoxGeometry(4.4, 0.6, 4.4), M.stone);
  step2.position.y = 0.9;
  g.add(step2);
  const obelisk = meshOf(new THREE.CylinderGeometry(0.7, 1.3, 8, 4), M.obsidian);
  obelisk.rotation.y = Math.PI / 4;
  obelisk.position.y = 5.2;
  g.add(obelisk);
  const crown = meshOf(new THREE.TorusGeometry(0.9, 0.14, 6, 16), M.gold);
  crown.rotation.x = Math.PI / 2;
  crown.position.y = 9.4;
  g.add(crown);
  const flame = new THREE.Mesh(new THREE.OctahedronGeometry(0.5, 0), new THREE.MeshBasicMaterial({ color: 0xffc84a }));
  flame.position.y = 10.1;
  g.add(flame);
  // altın şeritler
  for (let i = 0; i < 3; i++) {
    const band = meshOf(new THREE.CylinderGeometry(1.0 - i * 0.12, 1.05 - i * 0.12, 0.18, 4), M.gold);
    band.rotation.y = Math.PI / 4;
    band.position.y = 2.6 + i * 2.2;
    g.add(band);
  }
  g.position.set(x, y, z);
  world.group.add(g);
  world.physics.addBox(x, z, 3, 3, 0, y - 1, y + 10);
  world.animated.push((dt, t) => { flame.rotation.y = t * 1.5; crown.rotation.z = t * 0.4; });
  if (world.lightBudget > 0) {
    world.lightBudget--;
    const l = new THREE.PointLight(0xffc060, 14, 14, 1.6);
    l.position.set(x, y + 10, z);
    world.group.add(l);
  }
}

function addWeaponRack(world, x, z, rot) {
  const M = mats();
  const y = world.heightAt(x, z);
  const g = new THREE.Group();
  const bar = meshOf(new THREE.BoxGeometry(2.4, 0.12, 0.12), M.darkWood);
  bar.position.y = 1.5;
  g.add(bar);
  for (const sx of [-1.1, 1.1]) {
    const leg = meshOf(new THREE.BoxGeometry(0.12, 1.6, 0.4), M.darkWood);
    leg.position.set(sx, 0.8, 0);
    g.add(leg);
  }
  for (let i = 0; i < 5; i++) {
    const blade = meshOf(new THREE.BoxGeometry(0.07, 1.3, 0.02), M.iron);
    blade.position.set(-0.8 + i * 0.4, 0.95, 0.12);
    blade.rotation.z = (i - 2) * 0.05;
    g.add(blade);
    const guard = meshOf(new THREE.BoxGeometry(0.26, 0.05, 0.05), M.gold);
    guard.position.set(-0.8 + i * 0.4, 1.62, 0.12);
    g.add(guard);
  }
  g.position.set(x, y, z);
  g.rotation.y = rot;
  world.group.add(g);
  world.physics.addBox(x, z, 1.3, 0.3, rot, y - 1, y + 2);
}

function addArmorStand(world, x, z, rot) {
  const M = mats();
  const y = world.heightAt(x, z);
  const g = new THREE.Group();
  const pole = meshOf(new THREE.CylinderGeometry(0.06, 0.06, 1.8, 6), M.darkWood);
  pole.position.y = 0.9;
  g.add(pole);
  const chest = meshOf(new THREE.CylinderGeometry(0.34, 0.26, 0.7, 10), M.iron);
  chest.position.y = 1.45;
  g.add(chest);
  for (const s of [-1, 1]) {
    const pad = meshOf(new THREE.SphereGeometry(0.17, 8, 6), M.iron);
    pad.position.set(s * 0.36, 1.75, 0);
    pad.scale.set(1.1, 0.8, 1.1);
    g.add(pad);
  }
  const helm = meshOf(new THREE.SphereGeometry(0.17, 10, 8), M.iron);
  helm.position.y = 2.05;
  g.add(helm);
  const base = meshOf(new THREE.CylinderGeometry(0.35, 0.4, 0.12, 10), M.darkWood);
  base.position.y = 0.06;
  g.add(base);
  g.position.set(x, y, z);
  g.rotation.y = rot;
  world.group.add(g);
  world.physics.addCircle(x, z, 0.45, y - 1, y + 2.2);
}

function addSign(world, x, z, rot, text, color = '#e8c070') {
  const M = mats();
  const y = world.heightAt(x, z);
  const g = new THREE.Group();
  for (const s of [-1, 1]) {
    const post = meshOf(new THREE.CylinderGeometry(0.08, 0.1, 2.6, 6), M.darkWood);
    post.position.set(s * 1.3, 1.3, 0);
    g.add(post);
  }
  const cv = document.createElement('canvas');
  cv.width = 512; cv.height = 160;
  const c = cv.getContext('2d');
  c.fillStyle = '#2a1c14'; c.fillRect(0, 0, 512, 160);
  c.strokeStyle = '#6a4a2a'; c.lineWidth = 10; c.strokeRect(5, 5, 502, 150);
  c.fillStyle = color;
  c.font = 'bold 44px Cinzel, Georgia, serif';
  c.textAlign = 'center'; c.textBaseline = 'middle';
  const lines = text.split('\n');
  lines.forEach((ln, i) => c.fillText(ln, 256, 80 + (i - (lines.length - 1) / 2) * 50));
  const tex = new THREE.CanvasTexture(cv);
  tex.colorSpace = THREE.SRGBColorSpace;
  const board = new THREE.Mesh(new THREE.BoxGeometry(3, 0.95, 0.1), [M.darkWood, M.darkWood, M.darkWood, M.darkWood, new THREE.MeshBasicMaterial({ map: tex }), new THREE.MeshBasicMaterial({ map: tex })]);
  board.position.y = 2.1;
  g.add(board);
  g.position.set(x, y, z);
  g.rotation.y = rot;
  world.group.add(g);
  world.physics.addBox(x, z, 1.5, 0.2, rot, y - 1, y + 2.6);
}

/** Zemin halkası (ör. serbest PvP sınırı) */
function groundRing(world, x, z, r, color, width = 0.5) {
  const ring = new THREE.Mesh(new THREE.RingGeometry(r - width / 2, r + width / 2, 96), new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.75, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide }));
  ring.rotation.x = -Math.PI / 2;
  ring.position.set(x, world.heightAt(x, z) + 0.06, z);
  world.group.add(ring);
  return ring;
}

// ================================================================== ŞEHİR (LOBİ)
export function lobby(world, game) {
  const N = new Noise2D(909);
  const half = world.half;
  const city = LOBBY.city;
  const pv = LOBBY.freePvp;
  const [px, pz] = LOBBY.plaza;
  const roads = [
    [[0, city.maxZ + 6], [0, city.minZ - 4], [0, pv.z + pv.r]],
    [[city.minX + 4, pz], [city.maxX - 4, pz]],
  ];
  const roadDist = (x, z) => Math.min(segDist(x, z, 0, city.maxZ + 6, 0, pv.z + pv.r), segDist(x, z, city.minX + 4, pz, city.maxX - 4, pz));
  const inCityBox = (x, z, pad = 0) => x > city.minX - pad && x < city.maxX + pad && z > city.minZ - pad && z < city.maxZ + pad;
  world.heightFn = (x, z) => {
    let h = N.fbm(x * 0.01, z * 0.01, 4) * 9 + N.fbm(x * 0.04, z * 0.04, 2) * 0.8;
    // şehir ve arena düz
    const cityK = smoothstep(14, 0, Math.max(city.minX - x, x - city.maxX, city.minZ - z, z - city.maxZ, -999));
    h = lerp(h, 0.3, cityK);
    h = lerp(h, 0.2, smoothstep(pv.r + 18, pv.r + 4, Math.hypot(x - pv.x, z - pv.z)));
    h = lerp(h, h * 0.2 + 0.25, smoothstep(8, 3, roadDist(x, z)));
    const m = Math.max(Math.abs(x), Math.abs(z)) / half;
    return h + smoothstep(0.8, 1.0, m) * 26;
  };
  world.colorFn = (x, z, h, slope, c) => {
    const n = N.noise(x * 0.09, z * 0.09) * 0.5 + 0.5;
    c.copy(C(0.1 + n * 0.05, 0.14 + n * 0.06, 0.07));
    // şehir zemini: toprak + taş
    if (inCityBox(x, z, 2)) c.lerp(C(0.2, 0.17, 0.13), 0.55 + n * 0.2);
    // taş yollar ve meydan (parke deseni)
    const tile = (Math.floor(x * 0.9) + Math.floor(z * 0.9)) & 1;
    const cob = C(0.3 + tile * 0.04 + n * 0.05, 0.29 + tile * 0.03 + n * 0.04, 0.27 + n * 0.03);
    c.lerp(cob, smoothstep(ROAD_W, ROAD_W - 1.4, roadDist(x, z)));
    c.lerp(cob, smoothstep(25, 23, Math.hypot(x - px, z - pz)));
    // serbest PvP arenası: koyu kızıl taş + kum
    const dpv = Math.hypot(x - pv.x, z - pv.z);
    c.lerp(C(0.22 + n * 0.05, 0.1, 0.08), smoothstep(pv.r + 1, pv.r - 1, dpv) * 0.85);
    c.lerp(C(0.32, 0.24, 0.16), smoothstep(14, 10, dpv) * 0.7);
    c.lerp(C(0.27, 0.26, 0.26), smoothstep(0.25, 0.5, slope));
  };
  const rng = mulberry32(919);
  const P = game.preset;
  const M = mats();

  // ---------------------------------------------------------------- surlar, kapılar, kuleler
  const gateHalf = 6;
  const wallH = 7;
  addWall(world, city.minX, city.minZ, -gateHalf, city.minZ, wallH, 1.8);
  addWall(world, gateHalf, city.minZ, city.maxX, city.minZ, wallH, 1.8);
  addWall(world, city.minX, city.maxZ, -gateHalf, city.maxZ, wallH, 1.8);
  addWall(world, gateHalf, city.maxZ, city.maxX, city.maxZ, wallH, 1.8);
  addWall(world, city.minX, city.minZ, city.minX, city.maxZ, wallH, 1.8);
  addWall(world, city.maxX, city.minZ, city.maxX, city.maxZ, wallH, 1.8);
  for (const [x, z] of [[city.minX, city.minZ], [city.maxX, city.minZ], [city.minX, city.maxZ], [city.maxX, city.maxZ]]) addTower(world, x, z, 3.4, 13);
  for (const zg of [city.minZ, city.maxZ]) for (const s of [-1, 1]) addTower(world, s * (gateHalf + 2.2), zg, 2.6, 11);
  for (const zg of [city.minZ, city.maxZ]) for (const s of [-1, 1]) addBanner(world, s * (gateHalf + 5), zg + (zg > 0 ? -2.2 : 2.2), 7, 0x7a1018, zg > 0 ? Math.PI : 0);
  // kapı kemerleri
  for (const zg of [city.minZ, city.maxZ]) {
    const arch = meshOf(new THREE.BoxGeometry(gateHalf * 2 + 1, 1.4, 2.2), M.stone);
    arch.position.set(0, world.heightAt(0, zg) + wallH + 0.2, zg);
    world.group.add(arch);
  }

  // ---------------------------------------------------------------- meydan ve çeşme
  addFountain(world, game, px, pz);
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2 + Math.PI / 8;
    addTorch(world, px + Math.cos(a) * 21, pz + Math.sin(a) * 21, { light: i % 2 === 0, height: 2.8 });
  }
  // yol meşaleleri
  for (const z of [70, 40, -10, -32]) for (const s of [-1, 1]) addTorch(world, s * 5.5, z, { light: false });
  addTorch(world, -5.5, city.minZ - 8, { light: true });
  addTorch(world, 5.5, city.minZ - 8, { light: false });

  // ---------------------------------------------------------------- Şampiyonlar Anıtı (sıralama)
  const [mx, mz] = LOBBY.monument;
  addMonument(world, mx, mz);
  world.addInteractable({
    pos: new THREE.Vector3(mx, world.heightAt(mx, mz), mz), radius: 5.5, marker: 'npc',
    label: () => 'F — Şampiyonlar Anıtı (PvP Sıralaması)',
    action: () => game.onlineUI && game.onlineUI.openLeaderboard(),
  });

  // ---------------------------------------------------------------- satıcılar
  const vendorDefs = [
    ['weapon', { robe: 0x5a2a1a, hood: false, staff: false, beard: true }, (x, z, rot) => addWeaponRack(world, x - Math.sign(x) * 3.2, z - 2.4, rot)],
    ['armor', { robe: 0x2a3a5a, hood: false, staff: false, beard: false }, (x, z, rot) => { addArmorStand(world, x - Math.sign(x) * 3.4, z - 2.2, rot); addArmorStand(world, x - Math.sign(x) * 3.4, z + 2.2, rot); }],
    ['potion', { robe: 0x3a5a3a, hood: true, staff: true, beard: false }, null],
  ];
  for (const [kind, look, extra] of vendorDefs) {
    const [vx, vz] = LOBBY.vendors[kind];
    const rot = Math.atan2(px - vx, pz - vz);
    addMerchantStall(world, vx, vz, rot);
    const back = 1.4;
    createNPC(world, vx - Math.sin(rot) * back, vz - Math.cos(rot) * back, { ...look, facing: rot });
    if (extra) extra(vx, vz, rot);
    addTorch(world, vx + Math.cos(rot) * 2.6, vz - Math.sin(rot) * 2.6, { light: kind !== 'potion', height: 2.4 });
    world.addInteractable({
      pos: new THREE.Vector3(vx, world.heightAt(vx, vz), vz), radius: 4.2, marker: 'shop',
      label: () => `F — ${VENDORS[kind].name}`,
      action: () => game.onlineUI && game.onlineUI.openVendor(kind),
    });
  }

  // ---------------------------------------------------------------- antrenman alanı
  const dz = LOBBY.dummies;
  const cx = dz.reduce((a, d) => a + d[0], 0) / dz.length, cz = dz.reduce((a, d) => a + d[1], 0) / dz.length;
  addFence(world, cx - 13, cz - 12, cx + 13, cz - 12);
  addFence(world, cx + 13, cz - 12, cx + 13, cz + 12);
  addFence(world, cx - 13, cz + 12, cx + 13, cz + 12);
  addSign(world, cx - 15, cz + 4, Math.PI / 2, 'ANTRENMAN\nALANI');
  for (const [x, z] of dz) game.enemies.add(new TrainingDummy(game, x, z));
  addTorch(world, cx - 13, cz - 12, { light: true });

  // ---------------------------------------------------------------- evler
  const houses = [
    [-70, -32], [-70, -8], [-72, 42], [-70, 64], [-50, -36], [-48, 70], [-26, 74], [-52, 48],
    [70, -32], [70, -8], [72, 64], [50, -36], [48, 70], [26, 74], [74, 8],
    [-30, -38], [30, -38], [-46, -12], [44, -12],
  ];
  houses.forEach(([x, z], i) => addHouse(world, x, z, Math.atan2(px - x, pz - z), 6 + (i % 3), 5 + (i % 2)));

  // ---------------------------------------------------------------- serbest PvP arenası (güney kapısı dışı)
  groundRing(world, pv.x, pv.z, pv.r, 0xff2a2a, 0.7);
  groundRing(world, pv.x, pv.z, pv.r - 1.6, 0x8a1010, 0.25);
  // yıkık arena duvarları (boşluklu)
  const segs = 18;
  for (let i = 0; i < segs; i++) {
    const mid = (((i + 0.31) / segs) * 360) % 360;
    if (i % 3 === 0 || Math.abs(mid - 90) < 22) continue; // geçitler (kuzey girişi her zaman açık)
    const a0 = (i / segs) * Math.PI * 2, a1 = ((i + 0.62) / segs) * Math.PI * 2;
    const R = pv.r + 2.5;
    addWall(world, pv.x + Math.cos(a0) * R, pv.z + Math.sin(a0) * R, pv.x + Math.cos(a1) * R, pv.z + Math.sin(a1) * R, 1.6 + (i % 2) * 0.8, 1.2, M.darkStone, false);
  }
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2;
    addTorch(world, pv.x + Math.cos(a) * (pv.r + 4.5), pv.z + Math.sin(a) * (pv.r + 4.5), { light: i % 2 === 0, color: 0xff4a2a, height: 3 });
  }
  for (const s of [-1, 1]) addBanner(world, s * 7, pv.z + pv.r + 6, 6, 0x5a0a10, 0);
  addSign(world, 9, pv.z + pv.r + 10, 0.25, 'SERBEST PvP\nGüvenli bölge değil!', '#ff6a5a');
  addSign(world, -10, city.minZ - 3, -0.2, 'GÜVENLİ ŞEHİR\nPvP yok', '#9ae08a');
  // arena ortasında kırık sütunlar (siper)
  for (const [ox, oz] of [[-12, -6], [11, 8], [-4, 15], [6, -16], [18, -4], [-18, 10]]) {
    const h = 3 + rng() * 3;
    const pil = meshOf(new THREE.CylinderGeometry(0.9, 1.1, h, 10), M.darkStone);
    const x = pv.x + ox, z = pv.z + oz;
    pil.position.set(x, world.heightAt(x, z) + h / 2, z);
    pil.rotation.z = (rng() - 0.5) * 0.15;
    world.group.add(pil);
    world.physics.addCircle(x, z, 1.1, -10, 20);
  }

  // ---------------------------------------------------------------- doğa (sur dışı)
  const ok = (x, z) => !inCityBox(x, z, 10) && Math.hypot(x - pv.x, z - pv.z) > pv.r + 12 && roadDist(x, z) > 8 && Math.abs(x) < half * 0.9 && Math.abs(z) < half * 0.9;
  const trees = [];
  let guard = 0;
  while (trees.length < Math.round(150 * P.trees) && guard++ < 4000) {
    const x = (rng() - 0.5) * half * 1.9, z = (rng() - 0.5) * half * 1.9;
    if (ok(x, z)) trees.push([x, z, 0.9 + rng() * 0.6, rng() * Math.PI * 2]);
  }
  addTrees(world, 'pine', trees.filter((_, i) => i % 3 !== 0));
  addTrees(world, 'oak', trees.filter((_, i) => i % 3 === 0));
  const rocks = [];
  for (let i = 0; i < 40; i++) {
    const x = (rng() - 0.5) * half * 1.9, z = (rng() - 0.5) * half * 1.9;
    if (ok(x, z)) rocks.push([x, z, 0.5 + rng() * 1.8, rng() * 6]);
  }
  addRocks(world, rocks, 0x5a5650);
  addGrass(world, Math.round(5000 * P.grass), half * 1.8, (x, z) => !inCityBox(x, z, 4) && Math.hypot(x - pv.x, z - pv.z) > pv.r + 6 && roadDist(x, z) > 4, 0x7a8a4a);
  // şehir içi çimen öbekleri
  addGrass(world, Math.round(1200 * P.grass), (city.maxX - city.minX) * 0.9, (x, z) => inCityBox(x, z, -6) && roadDist(x, z) > 6 && Math.hypot(x - px, z - pz) > 26, 0x6a7a3a, 0.8);

  return { spawn: new THREE.Vector3(LOBBY.spawn[0], 0, LOBBY.spawn[1]), facing: Math.PI };
}

// ================================================================== DÜELLO ARENASI
export function duelArena(world, game) {
  const N = new Noise2D(515);
  const R = DUEL.r;
  const half = world.half;
  world.heightFn = (x, z) => {
    const d = Math.hypot(x, z);
    let h = 0.2 + N.fbm(x * 0.05, z * 0.05, 2) * 0.08;
    // basamaklı tribünler
    if (d > R + 1) h = 1.6 + Math.floor((d - R - 1) / 2.4) * 1.3;
    const m = Math.max(Math.abs(x), Math.abs(z)) / half;
    return h + smoothstep(0.82, 1, m) * 10;
  };
  world.colorFn = (x, z, h, slope, c) => {
    const d = Math.hypot(x, z);
    const n = N.noise(x * 0.15, z * 0.15) * 0.5 + 0.5;
    c.copy(C(0.36 + n * 0.06, 0.27 + n * 0.05, 0.17 + n * 0.03)); // kum
    c.lerp(C(0.42, 0.12, 0.1), smoothstep(5, 4.4, d) * smoothstep(3.6, 4.2, d) * 0.9); // merkez rün halkası
    if (d > R + 0.6) c.copy(C(0.24 + n * 0.04, 0.22 + n * 0.04, 0.21 + n * 0.03)); // taş tribün
  };
  const M = mats();
  // iç bariyer: alçak duvar halkası (fizik: sunucunun sınırıyla aynı yarıçap)
  const segs = 32;
  for (let i = 0; i < segs; i++) {
    const a0 = (i / segs) * Math.PI * 2, a1 = ((i + 1) / segs) * Math.PI * 2;
    addWall(world, Math.cos(a0) * (R + 0.9), Math.sin(a0) * (R + 0.9), Math.cos(a1) * (R + 0.9), Math.sin(a1) * (R + 0.9), 1.6, 0.9, M.darkStone, false);
  }
  // dış sütunlar ve kemerler
  for (let i = 0; i < 16; i++) {
    const a = (i / 16) * Math.PI * 2;
    const x = Math.cos(a) * (R + 16), z = Math.sin(a) * (R + 16);
    const col = meshOf(new THREE.CylinderGeometry(1.0, 1.2, 12, 10), M.stone);
    col.position.set(x, world.heightAt(x, z) + 6, z);
    world.group.add(col);
    const cap = meshOf(new THREE.BoxGeometry(2.6, 0.8, 2.6), M.stone);
    cap.position.set(x, world.heightAt(x, z) + 12.4, z);
    world.group.add(cap);
  }
  // mangallar
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2 + Math.PI / 8;
    addTorch(world, Math.cos(a) * (R + 2.6), Math.sin(a) * (R + 2.6), { light: i % 2 === 0, height: 2.6, color: i % 2 ? 0xff6a2a : undefined, intensity: 22, range: 24 });
  }
  for (const s of [-1, 1]) {
    addBanner(world, s * 6, (R + 3) * s, 8, 0x7a1018, s > 0 ? Math.PI : 0);
    addBanner(world, -s * 6, (R + 3) * s, 8, 0x1a1a5a, s > 0 ? Math.PI : 0);
  }
  // başlangıç işaretleri
  for (const [x, z] of [DUEL.a, DUEL.b]) groundRing(world, x, z, 1.4, 0xffb040, 0.2);
  groundRing(world, 0, 0, R - 0.3, 0xff3a2a, 0.35);
  return { spawn: new THREE.Vector3(DUEL.a[0], 0, DUEL.a[1]), facing: 0 };
}

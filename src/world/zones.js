// 7 bölgenin kurulumu: arazi fonksiyonları, renkler, nesne yerleşimi,
// düşman doğma noktaları, gizli sandıklar, toplama noktaları, boss tetikleyicileri.
import * as THREE from 'three';
import { Noise2D, mulberry32, smoothstep, lerp, clamp } from '../core/utils.js';
import {
  addTrees, addRocks, addGrass, addHouse, addWall, addTower, addPillar, addTorch, addLava, addCrystals,
  createChest, createNode, createNPC, addQuestBoard, addMerchantStall, addCampfire, addBanner, addBones, addFence, mats, meshOf,
} from './props.js';
import { buildDungeon } from './dungeon.js';
import { lobby, duelArena } from './lobby.js';
import { DragonBoss } from '../bosses/dragonBoss.js';
import { QUESTS, MATERIALS } from '../config.js';
import { generateItem } from '../inventory/items.js';

// ------------------------------------------------------------------ yardımcılar
function segDist(px, pz, ax, az, bx, bz) {
  const dx = bx - ax, dz = bz - az;
  const t = clamp(((px - ax) * dx + (pz - az) * dz) / (dx * dx + dz * dz), 0, 1);
  return Math.hypot(px - (ax + dx * t), pz - (az + dz * t));
}
function pathDist(x, z, pts) {
  let d = Infinity;
  for (let i = 0; i < pts.length - 1; i++) d = Math.min(d, segDist(x, z, pts[i][0], pts[i][1], pts[i + 1][0], pts[i + 1][1]));
  return d;
}
function edgeRise(x, z, half, h = 22, start = 0.78) {
  const m = Math.max(Math.abs(x), Math.abs(z)) / half;
  return smoothstep(start, 1.0, m) * h;
}
/** Reddetme örneklemeli dağıtım */
function scatter(n, half, rng, ok, scaleRange = [0.8, 1.3]) {
  const out = [];
  let guard = 0;
  while (out.length < n && guard++ < n * 12) {
    const x = (rng() - 0.5) * half * 1.9, z = (rng() - 0.5) * half * 1.9;
    if (!ok(x, z)) continue;
    out.push([x, z, scaleRange[0] + rng() * (scaleRange[1] - scaleRange[0]), rng() * Math.PI * 2]);
  }
  return out;
}
const C = (r, g, b) => new THREE.Color(r, g, b);

// ------------------------------------------------------------------ ortak etkileşimler
function addChest(world, game, id, x, z, level, quality = 1, golden = false) {
  const opened = game.state.chestsOpened.includes(id);
  const ch = createChest(world, x, z, Math.random() * 6.28, golden);
  if (opened) { ch.lid.rotation.x = -1.9; ch.glow.visible = false; }
  const pos = new THREE.Vector3(x, world.heightAt(x, z), z);
  const it = world.addInteractable({
    pos, radius: 2.6, marker: 'chest', secret: !golden, opened,
    enabled: () => !it.opened,
    label: () => 'F — Sandığı aç',
    action: () => {
      it.opened = true;
      game.state.chestsOpened.push(id);
      game.audio.play('chest');
      ch.glow.visible = false;
      game.effects.addTimed(null, 0.6, (p) => { ch.lid.rotation.x = -1.9 * (1 - Math.pow(1 - p, 3)); });
      game.effects.magic(pos.clone().setY(pos.y + 1), 0xffd080, 30, 3, 0.3, 1, 2);
      game.effects.flash(pos.clone().setY(pos.y + 1.5), 0xffc060, 25, 0.5, 10);
      game.after(0.35, () => game.loot.dropChest(pos, level, quality));
      game.events.emit('chestOpened', id);
      if (!golden) game.ui.toast('Gizli sandık bulundu!', 'gold');
    },
  });
  return it;
}

function addNode(world, game, kind, x, z) {
  const n = createNode(world, x, z, kind);
  const pos = new THREE.Vector3(x, world.heightAt(x, z), z);
  const it = world.addInteractable({
    pos, radius: 2.4, marker: 'node', harvested: false,
    enabled: () => !it.harvested,
    label: () => `F — Topla: ${MATERIALS[kind].name}`,
    action: () => {
      it.harvested = true;
      game.player.view.play('castUp', { duration: 0.5, once: true });
      game.effects.magic(pos.clone().setY(pos.y + 0.6), n.color, 20, 2, 0.25, 0.8, 1.5);
      game.audio.play('pickup');
      game.effects.addTimed(null, 0.5, (p) => n.group.scale.setScalar(1 - p), () => world.group.remove(n.group));
      game.inventory.addMaterial(kind, kind === 'lava_stone' ? 1 : 1 + (Math.random() < 0.3 ? 1 : 0));
    },
  });
  return it;
}

function addTent(world, x, z, color = 0x5a4430, rot = 0) {
  const y = world.heightAt(x, z);
  const geo = new THREE.ConeGeometry(2.2, 3, 6, 1, true);
  const tent = meshOf(geo, new THREE.MeshStandardMaterial({ color, roughness: 1, side: THREE.DoubleSide, flatShading: true }));
  tent.position.set(x, y + 1.45, z);
  tent.rotation.y = rot;
  world.group.add(tent);
  const pole = meshOf(new THREE.CylinderGeometry(0.05, 0.05, 3.6, 5), mats().darkWood);
  pole.position.set(x, y + 1.8, z);
  world.group.add(pole);
  world.physics.addCircle(x, z, 1.9, y - 1, y + 3);
}

function addWebs(world, x, z) {
  const mat = new THREE.MeshBasicMaterial({ color: 0xd0d8e8, transparent: true, opacity: 0.25, side: THREE.DoubleSide, depthWrite: false });
  for (let i = 0; i < 4; i++) {
    const g = new THREE.CircleGeometry(2.5, 8, 0, Math.PI * 2);
    const w = new THREE.Mesh(g, mat);
    const a = (i / 4) * Math.PI * 2;
    w.position.set(x + Math.cos(a) * 5, world.heightAt(x, z) + 2.5, z + Math.sin(a) * 5);
    w.rotation.y = a;
    world.group.add(w);
  }
}

// ================================================================== KÖY
function village(world, game) {
  const N = new Noise2D(101);
  const half = world.half;
  const path = [[0, 0], [0, -72]];
  world.heightFn = (x, z) => {
    let h = N.fbm(x * 0.012, z * 0.012, 4) * 7 + N.fbm(x * 0.05, z * 0.05, 2) * 0.8;
    const d = Math.hypot(x, z);
    h = lerp(h, 0.4, smoothstep(44, 26, d));
    h = lerp(h, h * 0.25 + 0.3, smoothstep(9, 4, pathDist(x, z, path)));
    h += edgeRise(x, z, half, 24);
    return h;
  };
  world.colorFn = (x, z, h, slope, c) => {
    const n = N.noise(x * 0.08, z * 0.08) * 0.5 + 0.5;
    c.copy(C(0.11 + n * 0.05, 0.15 + n * 0.06, 0.07));
    const dirt = Math.max(smoothstep(30, 14, Math.hypot(x, z)), smoothstep(4.5, 2, pathDist(x, z, path)));
    c.lerp(C(0.26, 0.2, 0.14), dirt * (0.7 + n * 0.3));
    c.lerp(C(0.28, 0.27, 0.27), smoothstep(0.25, 0.5, slope));
  };
  const rng = mulberry32(11);
  const P = game.preset;
  // evler
  const houses = [[-22, -4], [-23, 13], [-9, 24], [12, 24], [24, 10], [22, -9], [-18, -22], [18, -22]];
  houses.forEach(([x, z], i) => addHouse(world, x, z, Math.atan2(-x, -z), 6 + (i % 3), 5 + (i % 2)));
  addCampfire(world, 0, 3);
  createNPC(world, -4.5, 6.5, { robe: 0x3a2a4a, facing: Math.atan2(4.5, -3.5) });
  const elderPos = new THREE.Vector3(-4.5, world.heightAt(-4.5, 6.5), 6.5);
  world.addInteractable({
    pos: elderPos, radius: 3.2, marker: 'npc', label: () => 'F — Yaşlı Thalion ile konuş',
    action: () => game.ui.openDialog('elder'),
  });
  addMerchantStall(world, 9, -3, -0.9);
  createNPC(world, 10.4, -4.2, { robe: 0x6a4a1a, hood: false, staff: false, beard: true, facing: -0.9 - Math.PI });
  world.addInteractable({
    pos: new THREE.Vector3(9, world.heightAt(9, -3), -3), radius: 3.6, marker: 'shop', label: () => 'F — Tüccar Bram (Alışveriş)',
    action: () => game.ui.openPanel('shop'),
  });
  addQuestBoard(world, -9, -7, 0.6);
  world.addInteractable({
    pos: new THREE.Vector3(-9, world.heightAt(-9, -7), -7), radius: 3, marker: 'board', label: () => 'F — İlan Panosu (Yan Görevler)',
    action: () => game.ui.openPanel('board'),
  });
  for (const z of [-18, -36, -54]) for (const x of [-4.5, 4.5]) addTorch(world, x, z, { light: z === -18 });
  addTorch(world, -6, 12); addTorch(world, 7, 10);
  addFence(world, 30, 26, 44, 26); addFence(world, 44, 26, 44, 42); addFence(world, 30, 42, 44, 42);
  // ağaçlar & kayalar
  const ok = (x, z) => Math.hypot(x, z) > 40 && pathDist(x, z, path) > 8 && Math.abs(x) < half * 0.9 && Math.abs(z) < half * 0.9;
  const trees = scatter(Math.round(130 * P.trees), half, rng, ok, [0.9, 1.5]);
  addTrees(world, 'pine', trees.filter((_, i) => i % 3 !== 0));
  addTrees(world, 'oak', trees.filter((_, i) => i % 3 === 0));
  addRocks(world, scatter(30, half, rng, (x, z) => Math.hypot(x, z) > 30 && pathDist(x, z, path) > 6, [0.4, 2.2]), 0x5a5650);
  addGrass(world, Math.round(6000 * P.grass), half * 1.8, (x, z) => Math.hypot(x, z) > 18 && pathDist(x, z, path) > 4 && world.heightAt(x, z) < 12, 0x7a8a4a);
  // gizli sandık & bitkiler
  addChest(world, game, 'v_secret1', -34, 26, 2, 1);
  addNode(world, game, 'moon_herb', 26, 33);
  addNode(world, game, 'moon_herb', -36, -28);
  addNode(world, game, 'moon_herb', 40, -34);
}

// ================================================================== GOBLİN ORMANI
function forest(world, game) {
  const N = new Noise2D(202);
  const half = world.half;
  const paths = [[[0, 100], [0, 40], [-5, 0], [10, -30], [-10, -100]], [[-5, 0], [40, -10], [100, -20]]];
  const clearings = [[-42, 32, 12], [38, 42, 11], [-34, -42, 11], [48, -50, 10], [62, 12, 10], [-66, -8, 10], [-20, -66, 13], [0, 0, 10]];
  const pd = (x, z) => Math.min(pathDist(x, z, paths[0]), pathDist(x, z, paths[1]));
  world.heightFn = (x, z) => {
    let h = N.fbm(x * 0.01, z * 0.01, 4) * 12 + N.ridge(x * 0.025, z * 0.025, 3) * 3;
    for (const [cx, cz, r] of clearings) h = lerp(h, N.fbm(cx * 0.01, cz * 0.01, 4) * 12 * 0.6, smoothstep(r + 6, r * 0.5, Math.hypot(x - cx, z - cz)));
    h = lerp(h, h * 0.55, smoothstep(9, 3, pd(x, z)));
    for (const p of game.zoneDef.portals) h = lerp(h, 0, smoothstep(14, 6, Math.hypot(x - p.pos[0], z - p.pos[1])));
    return h + edgeRise(x, z, half, 26);
  };
  world.colorFn = (x, z, h, slope, c) => {
    const n = N.noise(x * 0.06, z * 0.06) * 0.5 + 0.5;
    c.copy(C(0.06 + n * 0.04, 0.12 + n * 0.06, 0.05 + n * 0.02));
    c.lerp(C(0.22, 0.17, 0.11), smoothstep(4, 1.5, pd(x, z)) * 0.85);
    for (const [cx, cz, r] of clearings) c.lerp(C(0.2, 0.16, 0.1), smoothstep(r * 0.7, r * 0.2, Math.hypot(x - cx, z - cz)) * 0.6);
    c.lerp(C(0.25, 0.26, 0.24), smoothstep(0.25, 0.5, slope));
  };
  const rng = mulberry32(22);
  const P = game.preset;
  const inClear = (x, z, pad = 4) => clearings.some(([cx, cz, r]) => Math.hypot(x - cx, z - cz) < r + pad);
  const nearPortal = (x, z) => game.zoneDef.portals.some((p) => Math.hypot(x - p.pos[0], z - p.pos[1]) < 14);
  const ok = (x, z) => pd(x, z) > 6 && !inClear(x, z) && !nearPortal(x, z) && Math.abs(x) < half * 0.92 && Math.abs(z) < half * 0.92;
  const trees = scatter(Math.round(340 * P.trees), half, rng, ok, [0.9, 1.7]);
  addTrees(world, 'pine', trees.filter((_, i) => i % 2 === 0), { leafTint: 0xb0c0a0 });
  addTrees(world, 'oak', trees.filter((_, i) => i % 2 === 1), { leafTint: 0x90a080 });
  addTrees(world, 'dead', scatter(14, half, rng, ok, [0.8, 1.2]));
  addRocks(world, scatter(50, half, rng, (x, z) => pd(x, z) > 5 && !inClear(x, z, 0), [0.4, 2.5]), 0x4a4a44);
  addGrass(world, Math.round(9000 * P.grass), half * 1.8, (x, z) => pd(x, z) > 3 && world.heightAt(x, z) < 16, 0x5a7a3a, 1.1);
  // goblin kampları
  for (const [cx, cz] of [[-42, 32], [38, 42], [-34, -42], [48, -50]]) {
    addCampfire(world, cx, cz);
    addTent(world, cx + 6, cz + 3, 0x5a4430, 0.4);
    addTent(world, cx - 5, cz + 5, 0x4a3a28, 1.2);
    addTorch(world, cx + 3, cz - 6, { light: false });
    game.enemies.addSpawner({ type: 'goblin', pos: [cx, cz], radius: 7, count: 4, level: 2, eliteChance: 0.06 });
  }
  // örümcek yuvaları
  for (const [cx, cz] of [[62, 12], [-66, -8]]) {
    addWebs(world, cx, cz);
    addBones(world, [[cx + 2, cz + 1], [cx - 3, cz - 2], [cx + 1, cz - 4]]);
    game.enemies.addSpawner({ type: 'spider', pos: [cx, cz], radius: 8, count: 3, level: 3, eliteChance: 0.08 });
    addNode(world, game, 'spider_silk', cx + 5, cz + 4);
  }
  // Goblin Şefi
  addCampfire(world, -20, -66);
  addTent(world, -14, -70, 0x6a2a1a, 0.3); addTent(world, -27, -70, 0x6a2a1a, 2.2);
  addBanner(world, -16, -60, 5, 0x6a1a1a); addBanner(world, -24, -60, 5, 0x6a1a1a);
  game.enemies.addSpawner({ type: 'goblin', pos: [-20, -66], radius: 3, count: 1, level: 5, elite: true, named: 'Goblin Şefi Grukk', respawn: 120 });
  game.enemies.addSpawner({ type: 'goblin', pos: [-20, -62], radius: 8, count: 3, level: 4 });
  game.enemies.addSpawner({ type: 'goblin', pos: [5, 50], radius: 14, count: 3, level: 2 });
  game.enemies.addSpawner({ type: 'goblin', pos: [60, -18], radius: 12, count: 3, level: 3 });
  // zindan girişi harabeleri
  for (const [x, z] of [[92, -30], [92, -10], [84, -34], [84, -6]]) addPillar(world, x, z, 5 + Math.random() * 3, 0.8, mats().darkStone);
  addTorch(world, 92, -24, { color: 0x8a4cff }); addTorch(world, 92, -16, { color: 0x8a4cff });
  // sandıklar & bitkiler
  addChest(world, game, 'f_secret1', -92, 62, 3);
  addChest(world, game, 'f_secret2', 82, 76, 3);
  addChest(world, game, 'f_secret3', -78, -88, 4, 1.3);
  for (const [x, z] of [[-55, 60], [25, 75], [70, -75], [-85, 20], [15, -50], [-48, -78]]) addNode(world, game, 'moon_herb', x, z);
  addCrystals(world, -70, 70, 0x6a8aff, 5);
}

// ================================================================== İSKELET KALESİ
function fortress(world, game) {
  const N = new Noise2D(303);
  const half = world.half;
  const path = [[0, 100], [0, 25], [0, -65], [0, -100]];
  world.heightFn = (x, z) => {
    let h = N.fbm(x * 0.012, z * 0.012, 5) * 10 + Math.abs(N.noise(x * 0.04, z * 0.04)) * 2;
    const inCastle = Math.max(smoothstep(52, 40, Math.abs(x)), 0) * smoothstep(-80, -66, z) * smoothstep(38, 26, z);
    h = lerp(h, 1.5, inCastle);
    h = lerp(h, h * 0.4 + 0.8, smoothstep(9, 4, pathDist(x, z, path)));
    for (const p of game.zoneDef.portals) h = lerp(h, 1, smoothstep(14, 6, Math.hypot(x - p.pos[0], z - p.pos[1])));
    return h + edgeRise(x, z, half, 28);
  };
  world.colorFn = (x, z, h, slope, c) => {
    const n = N.noise(x * 0.07, z * 0.07) * 0.5 + 0.5;
    c.copy(C(0.16 + n * 0.05, 0.16 + n * 0.04, 0.15 + n * 0.04));
    c.lerp(C(0.2, 0.2, 0.12), N.noise(x * 0.02, z * 0.02) * 0.5 + 0.2);
    c.lerp(C(0.24, 0.22, 0.2), smoothstep(4, 1.5, pathDist(x, z, path)) * 0.8);
    c.lerp(C(0.3, 0.3, 0.32), smoothstep(0.25, 0.5, slope));
  };
  const rng = mulberry32(33);
  const M = mats();
  // kale surları (kapılarda boşluk)
  const X = 40, Zs = 25, Zn = -65;
  addWall(world, -X, Zs, -6, Zs, 7); addWall(world, 6, Zs, X, Zs, 7);
  addWall(world, -X, Zn, -6, Zn, 7); addWall(world, 6, Zn, X, Zn, 7);
  addWall(world, -X, Zs, -X, -12, 7); addWall(world, -X, -22, -X, Zn, 7);
  addWall(world, X, Zs, X, Zn, 7);
  for (const [x, z] of [[-X, Zs], [X, Zs], [-X, Zn], [X, Zn]]) addTower(world, x, z, 4, 14);
  addTower(world, -7, Zs, 2.2, 10); addTower(world, 7, Zs, 2.2, 10);
  addTower(world, -7, Zn, 2.2, 10); addTower(world, 7, Zn, 2.2, 10);
  // iç avlu: yıkık iç kale
  addWall(world, -18, -40, -4, -40, 5, 1.2, M.darkStone); addWall(world, 4, -40, 18, -40, 4, 1.2, M.darkStone);
  addWall(world, -18, -40, -18, -55, 6, 1.2, M.darkStone); addWall(world, 18, -40, 18, -50, 3, 1.2, M.darkStone);
  for (const [x, z] of [[-12, -10], [12, -10], [-12, 8], [12, 8], [-12, -28], [12, -28]]) addPillar(world, x, z, 6 + Math.random() * 2, 0.9, M.darkStone);
  for (const [x, z] of [[-4, 22], [4, 22], [-4, -63], [4, -63]]) addTorch(world, x, z, { color: 0x6ac8ff });
  for (const [x, z] of [[-8, -36], [8, -36], [-10, 0], [10, 0]]) addTorch(world, x, z, { color: 0x6ac8ff, light: z === 0 });
  addBanner(world, -20, -2, 7, 0x2a1a3a); addBanner(world, 20, -2, 7, 0x2a1a3a, Math.PI);
  addBanner(world, -3, -42, 6, 0x3a0a14); addBanner(world, 3, -42, 6, 0x3a0a14, Math.PI);
  // dış alan
  const outside = (x, z) => !(Math.abs(x) < 48 && z > -73 && z < 33) && pathDist(x, z, path) > 6 && Math.abs(x) < half * 0.9 && Math.abs(z) < half * 0.9;
  addTrees(world, 'dead', scatter(Math.round(70 * game.preset.trees), half, rng, outside, [0.9, 1.6]), { trunkColor: 0x4a4440 });
  addRocks(world, scatter(55, half, rng, outside, [0.5, 2.6]), 0x4a484e);
  addBones(world, scatter(16, half * 0.6, rng, () => true).map(([x, z]) => [x, z]));
  addGrass(world, Math.round(3000 * game.preset.grass), half * 1.8, (x, z) => outside(x, z), 0x6a6a4a, 0.8);
  // düşmanlar
  game.enemies.addSpawner({ type: 'skeleton', pos: [-30, 60], radius: 10, count: 4, level: 7 });
  game.enemies.addSpawner({ type: 'skeleton', pos: [35, 55], radius: 10, count: 4, level: 7 });
  game.enemies.addSpawner({ type: 'skeleton', pos: [60, -20], radius: 10, count: 3, level: 8 });
  game.enemies.addSpawner({ type: 'skeleton', pos: [-25, 5], radius: 10, count: 4, level: 8, eliteChance: 0.1 });
  game.enemies.addSpawner({ type: 'skeleton', pos: [25, -20], radius: 10, count: 4, level: 8, eliteChance: 0.1 });
  game.enemies.addSpawner({ type: 'shadowKnight', pos: [0, -10], radius: 8, count: 2, level: 8 });
  game.enemies.addSpawner({ type: 'shadowKnight', pos: [-60, -50], radius: 8, count: 2, level: 9 });
  // Gölge Komutanı (mini boss)
  const cmdr = game.enemies.spawn('shadowKnight', new THREE.Vector3(0, 0, -50), { level: 10, elite: true, named: 'Gölge Komutanı', id: 'commander', force: true });
  if (cmdr) {
    cmdr.maxHp = cmdr.hp = Math.round(cmdr.maxHp * 1.6);
    cmdr.miniBoss = true;
    cmdr.root.scale.setScalar(1.15);
  }
  addChest(world, game, 'k_secret1', -34, -59, 8, 1.4);
  addChest(world, game, 'k_secret2', 78, -40, 7);
  addChest(world, game, 'k_secret3', -82, 46, 7);
  addCrystals(world, 70, 70, 0x4ac8ff, 6, 1.2);
}

// ================================================================== VOLKANİK BÖLGE
function volcano(world, game) {
  const N = new Noise2D(404);
  const half = world.half;
  const path = [[0, 100], [10, 40], [-10, -10], [5, -60], [0, -100]];
  const lavas = [[-40, 40, 9], [45, 25, 11], [-55, -30, 13], [40, -45, 8], [-20, -70, 7], [70, 70, 9], [-75, 75, 8], [25, 75, 6]];
  world.heightFn = (x, z) => {
    let h = N.fbm(x * 0.011, z * 0.011, 5) * 14 + N.ridge(x * 0.03, z * 0.03, 3) * 4;
    h = lerp(h, h * 0.35 + 1, smoothstep(10, 4, pathDist(x, z, path)));
    for (const [lx, lz, r] of lavas) h = lerp(h, -0.6, smoothstep(r + 5, r * 0.8, Math.hypot(x - lx, z - lz)));
    for (const p of game.zoneDef.portals) h = lerp(h, 1, smoothstep(14, 6, Math.hypot(x - p.pos[0], z - p.pos[1])));
    return h + edgeRise(x, z, half, 30);
  };
  world.colorFn = (x, z, h, slope, c) => {
    const n = N.noise(x * 0.08, z * 0.08) * 0.5 + 0.5;
    c.copy(C(0.05 + n * 0.03, 0.04 + n * 0.02, 0.04 + n * 0.015));
    for (const [lx, lz, r] of lavas) c.lerp(C(0.35, 0.1, 0.03), smoothstep(r + 6, r, Math.hypot(x - lx, z - lz)) * 0.8);
    c.lerp(C(0.18, 0.14, 0.12), smoothstep(4, 1.5, pathDist(x, z, path)) * 0.6);
    c.lerp(C(0.16, 0.14, 0.14), smoothstep(0.3, 0.55, slope));
  };
  const rng = mulberry32(44);
  for (const [x, z, r] of lavas) addLava(world, x, z, r);
  const ok = (x, z) => pathDist(x, z, path) > 6 && !lavas.some(([lx, lz, r]) => Math.hypot(x - lx, z - lz) < r + 5) && Math.abs(x) < half * 0.9 && Math.abs(z) < half * 0.9;
  addTrees(world, 'dead', scatter(Math.round(40 * game.preset.trees), half, rng, ok, [0.8, 1.4]), { trunkColor: 0x2a2220 });
  addRocks(world, scatter(70, half, rng, ok, [0.5, 3.2]), 0x2a2422);
  for (const [x, z] of scatter(6, half * 0.8, rng, ok)) addCrystals(world, x, z, 0xff4a10, 4, 1.1);
  // ork kampları
  for (const [cx, cz] of [[-30, 15], [35, -5], [-25, -50]]) {
    addCampfire(world, cx, cz);
    addTent(world, cx + 6, cz + 2, 0x3a2418, 0.2); addTent(world, cx - 6, cz - 2, 0x3a2418, 1.8);
    addBanner(world, cx, cz - 7, 6, 0x5a1a0a);
    game.enemies.addSpawner({ type: 'orc', pos: [cx, cz], radius: 8, count: 3, level: 10, eliteChance: 0.1 });
  }
  game.enemies.addSpawner({ type: 'orc', pos: [60, -75], radius: 4, count: 1, level: 12, elite: true, named: 'Savaş Şefi Gorrash', respawn: 150 });
  game.enemies.addSpawner({ type: 'orc', pos: [60, -70], radius: 8, count: 2, level: 11 });
  game.enemies.addSpawner({ type: 'wyvern', pos: [-10, 55], radius: 20, count: 2, level: 11 });
  game.enemies.addSpawner({ type: 'wyvern', pos: [20, -30], radius: 20, count: 2, level: 12 });
  game.enemies.addSpawner({ type: 'spider', pos: [-70, 5], radius: 10, count: 3, level: 10 });
  for (const [x, z] of [[-48, 55], [58, 40], [-70, -45], [52, -30], [-10, -82], [80, 0], [-82, 20], [20, -88], [-30, 82]]) addNode(world, game, 'lava_stone', x, z);
  addChest(world, game, 'vo_secret1', 84, 84, 11, 1.3);
  addChest(world, game, 'vo_secret2', -86, -82, 11, 1.3);
}

// ================================================================== EJDERHA DAĞLARI
function mountains(world, game) {
  const N = new Noise2D(505);
  const half = world.half;
  const path = [[0, 105], [-12, 60], [10, 20], [-6, -20], [0, -60], [0, -108]];
  const arena = [0, -60, 38];
  const ramp = (z) => smoothstep(100, -40, z) * 22;
  world.heightFn = (x, z) => {
    const r = ramp(z);
    let h = N.ridge(x * 0.012, z * 0.012, 5) * 34 + N.fbm(x * 0.03, z * 0.03, 3) * 4 + r;
    const pdist = pathDist(x, z, path);
    h = lerp(h, r + N.fbm(x * 0.02, z * 0.02, 2) * 1.5, smoothstep(16, 6, pdist));
    h = lerp(h, ramp(arena[1]) + 0.5, smoothstep(arena[2] + 10, arena[2] - 4, Math.hypot(x - arena[0], z - arena[1])));
    for (const p of game.zoneDef.portals) h = lerp(h, ramp(p.pos[1]), smoothstep(14, 6, Math.hypot(x - p.pos[0], z - p.pos[1])));
    return h + edgeRise(x, z, half, 30);
  };
  world.colorFn = (x, z, h, slope, c) => {
    const n = N.noise(x * 0.07, z * 0.07) * 0.5 + 0.5;
    c.copy(C(0.62 + n * 0.1, 0.65 + n * 0.1, 0.72 + n * 0.08));
    c.lerp(C(0.3, 0.28, 0.3), smoothstep(0.18, 0.4, slope));
    c.lerp(C(0.42, 0.4, 0.42), smoothstep(5, 2, pathDist(x, z, path)) * 0.5);
  };
  const rng = mulberry32(55);
  const ok = (x, z) => pathDist(x, z, path) > 9 && Math.hypot(x - arena[0], z - arena[1]) > arena[2] + 6 && Math.abs(x) < half * 0.9 && Math.abs(z) < half * 0.9;
  addTrees(world, 'snowpine', scatter(Math.round(150 * game.preset.trees), half, rng, ok, [0.9, 1.6]), { leafTint: 0xffffff });
  addRocks(world, scatter(70, half, rng, ok, [0.6, 3.5]), 0x6a6a74);
  // arena çevresi
  for (let i = 0; i < 10; i++) {
    const a = (i / 10) * Math.PI * 2 + 0.3;
    if (Math.abs(Math.sin(a)) < 0.25 && Math.cos(a) > 0) continue;
    addPillar(world, arena[0] + Math.sin(a) * (arena[2] + 2), arena[1] + Math.cos(a) * (arena[2] + 2), 6 + Math.random() * 4, 1.1, mats().darkStone);
  }
  addBones(world, [[8, -50], [-10, -66], [14, -72], [-4, -48]]);
  game.enemies.addSpawner({ type: 'wyvern', pos: [-25, 70], radius: 20, count: 2, level: 13 });
  game.enemies.addSpawner({ type: 'wyvern', pos: [30, 20], radius: 20, count: 2, level: 14 });
  game.enemies.addSpawner({ type: 'dragonGuard', pos: [-15, 35], radius: 8, count: 2, level: 13 });
  game.enemies.addSpawner({ type: 'dragonGuard', pos: [15, -8], radius: 8, count: 2, level: 14, eliteChance: 0.15 });
  game.enemies.addSpawner({ type: 'dragonGuard', pos: [0, -28], radius: 4, count: 1, level: 15, elite: true, named: 'Pullu Nöbetçi Kaarn', respawn: 150 });
  addChest(world, game, 'm_secret1', 85, 40, 14, 1.5);
  addChest(world, game, 'm_secret2', -88, -30, 14, 1.5);
  addCrystals(world, -70, -70, 0x8ad8ff, 6, 1.3);
  // VYRAX
  // partide boss her zaman kurulur (ortak savaş); tekrar ödülü sunucuda bekleme süresiyle sınırlı
  if (!game.state.bossesDefeated.includes('vyrax') || game.coop) {
    const boss = new DragonBoss(game, 'vyrax', new THREE.Vector3(arena[0], 0, arena[1] - 8));
    boss.facing = 0;
    game.enemies.add(boss);
    world.addTrigger(new THREE.Vector3(arena[0], 0, arena[1]), arena[2] + 6, () => game.startBossFight(boss));
  }
}

// ================================================================== ASTRAGON'UN YUVASI
function lair(world, game) {
  const N = new Noise2D(606);
  const half = world.half;
  const R = 68;
  world.heightFn = (x, z) => {
    const d = Math.hypot(x, z + 5);
    let h = N.fbm(x * 0.03, z * 0.03, 3) * 0.8;
    const outer = N.ridge(x * 0.02, z * 0.02, 4) * 30 + 6;
    h = lerp(h, outer, smoothstep(R + 2, R + 22, d));
    // portal yolu
    h = lerp(h, 0.5, smoothstep(10, 5, Math.abs(x)) * smoothstep(R - 6, R + 4, z + 5) * (z > 0 ? 1 : 0));
    return h + edgeRise(x, z, half, 30, 0.85);
  };
  world.colorFn = (x, z, h, slope, c) => {
    const n = N.noise(x * 0.1, z * 0.1) * 0.5 + 0.5;
    const d = Math.hypot(x, z + 5);
    c.copy(C(0.06 + n * 0.03, 0.045 + n * 0.02, 0.05 + n * 0.02));
    c.lerp(C(0.12, 0.08, 0.08), smoothstep(0.25, 0.5, slope));
  };
  const rng = mulberry32(66);
  const M = mats();
  for (let i = 0; i < 14; i++) {
    const a = (i / 14) * Math.PI * 2;
    if (Math.cos(a) > 0.92) continue; // portal yönü açık
    addPillar(world, Math.sin(a) * 50, -5 + Math.cos(a) * 50, 9 + Math.random() * 5, 1.4, M.obsidian, true);
  }
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2 + 0.5;
    addPillar(world, Math.sin(a) * 28, -5 + Math.cos(a) * 28, 7 + Math.random() * 3, 1.1, M.obsidian, true);
  }
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2 + 0.2;
    addLava(world, Math.sin(a) * 74, -5 + Math.cos(a) * 74, 9, false);
  }
  addRocks(world, scatter(50, half, rng, (x, z) => Math.hypot(x, z + 5) > R + 6, [1.5, 5]), 0x1a1416);
  for (const [x, z] of [[-6, 62], [6, 62], [-6, 40], [6, 40]]) addTorch(world, x, z, { color: 0xff2040, height: 3 });
  addCrystals(world, -40, 30, 0xff1030, 6, 1.6);
  addCrystals(world, 42, -40, 0xff1030, 6, 1.6);
  addBones(world, scatter(20, R * 0.8, rng, () => true).map(([x, z]) => [x, z - 5]));
  world.addCracks(new THREE.Vector3(0, 0, -5), 6);
  // rünlü çemberler (keskin, parlayan halkalar)
  for (const [r, w] of [[30, 0.35], [50, 0.45], [12, 0.25]]) {
    const ring = new THREE.Mesh(new THREE.RingGeometry(r - w, r + w, 128).rotateX(-Math.PI / 2),
      new THREE.MeshBasicMaterial({ color: 0xff2030, transparent: true, opacity: 0.7, blending: THREE.AdditiveBlending, depthWrite: false }));
    ring.position.set(0, world.heightAt(0, -5) + 0.08, -5);
    world.group.add(ring);
    world.animated.push((dt, t) => { ring.material.opacity = 0.45 + Math.sin(t * 1.5 + r) * 0.25; });
  }
  if (!game.state.bossesDefeated.includes('astragon') || game.coop) {
    const boss = new DragonBoss(game, 'astragon', new THREE.Vector3(0, 0, -22));
    boss.facing = 0;
    game.enemies.add(boss);
    world.addTrigger(new THREE.Vector3(0, 0, 0), 48, () => game.startBossFight(boss));
  } else {
    // zafer sonrası: sunak
    const altar = meshOf(new THREE.CylinderGeometry(3, 4, 1.4, 8), M.obsidian);
    altar.position.set(0, world.heightAt(0, -10) + 0.7, -10);
    world.group.add(altar);
    addCrystals(world, 0, -10, 0xffd080, 7, 1.2);
  }
}

// ================================================================== ZİNDAN
function dungeon(world, game) {
  return buildDungeon(world, game);
}

export const ZONE_BUILDERS = { village, forest, dungeon, fortress, volcano, mountains, lair, lobby, duelArena };

// İlan panosu için kullanılabilir (ui tarafında)
export function questBoardEntries(game) {
  return game.quests.available().map((id) => ({ id, ...QUESTS[id] }));
}
export { generateItem };

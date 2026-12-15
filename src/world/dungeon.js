// Lanetli Zindan: iç mekân yerleşimi + dalga sistemi + boss odası.
// Her tamamlamada zindan kademesi artar (düşman seviyesi ve ganimet kalitesi yükselir).
import * as THREE from 'three';
import { addPillar, addTorch, mats, meshOf } from './props.js';
import { stoneTileTextures } from '../core/textures.js';
import { MorvathBoss } from '../bosses/morvath.js';
import { rand, pick } from '../core/utils.js';

const WALL_H = 8;

function wallBox(world, x, z, w, d, mat) {
  const geo = new THREE.BoxGeometry(w, WALL_H, d);
  const uv = geo.attributes.uv;
  const nrm = geo.attributes.normal;
  for (let i = 0; i < uv.count; i++) {
    const ax = Math.abs(nrm.getX(i));
    const sx = ax > 0.5 ? d : w;
    uv.setXY(i, uv.getX(i) * sx / 3, uv.getY(i) * WALL_H / 3);
  }
  const m = meshOf(geo, mat);
  m.position.set(x, WALL_H / 2, z);
  world.group.add(m);
  world.physics.addBox(x, z, w / 2, d / 2, 0, -5, 30);
  return m;
}

export function buildDungeon(world, game) {
  world.heightFn = () => 0;
  const M = mats();
  // zemin
  const tiles = stoneTileTextures();
  const map = tiles.map.clone(); const nm = tiles.normal.clone();
  map.repeat.set(35, 35); nm.repeat.set(35, 35); map.needsUpdate = true; nm.needsUpdate = true;
  map.userData.shared = false; nm.userData.shared = false;
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(140, 140).rotateX(-Math.PI / 2), new THREE.MeshStandardMaterial({ map, normalMap: nm, roughness: 0.85, color: 0x8a8088 }));
  floor.receiveShadow = true;
  world.group.add(floor);
  const W = M.darkStone;
  // giriş odası x[-10,10] z[24,40]
  wallBox(world, 0, 41, 22, 2, W);
  wallBox(world, -11, 32.5, 2, 19, W);
  wallBox(world, 11, 32.5, 2, 19, W);
  // dalga arenası x[-18,18] z[-20,24]
  wallBox(world, -12, 24, 12, 2, W); wallBox(world, 12, 24, 12, 2, W);
  wallBox(world, -19, 2, 2, 46, W); wallBox(world, 19, 2, 2, 46, W);
  wallBox(world, -11.5, -20, 13, 2, W); wallBox(world, 11.5, -20, 13, 2, W);
  // koridor x[-4,4] z[-20,-34]
  wallBox(world, -5, -27.5, 2, 15, W); wallBox(world, 5, -27.5, 2, 15, W);
  // boss odası: çokgen duvar, merkez (0,-56) r=22
  const cz = -56, R = 22, segs = 18;
  for (let i = 0; i < segs; i++) {
    const a0 = (i / segs) * Math.PI * 2, a1 = ((i + 1) / segs) * Math.PI * 2;
    const am = (a0 + a1) / 2;
    if (Math.abs(am - 0) < 0.25 || Math.abs(am - Math.PI * 2) < 0.25) continue; // koridor açıklığı (kuzeyde +Z)
    const x = Math.sin(am) * (R + 1), z = cz + Math.cos(am) * (R + 1);
    const len = 2 * (R + 1) * Math.sin(Math.PI / segs) + 0.6;
    const geo = new THREE.BoxGeometry(len, WALL_H + 2, 2);
    const m = meshOf(geo, W);
    m.position.set(x, (WALL_H + 2) / 2, z);
    m.rotation.y = am;
    world.group.add(m);
    world.physics.addBox(x, z, len / 2, 1, am, -5, 30);
  }
  // sütunlar ve ışıklar
  for (const [x, z] of [[-10, 12], [10, 12], [-10, -8], [10, -8]]) addPillar(world, x, z, 7.5, 0.9, M.darkStone);
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2 + 0.39;
    addPillar(world, Math.sin(a) * 15, cz + Math.cos(a) * 15, 9, 1.0, M.darkStone);
  }
  world.lightBudget = Math.max(world.lightBudget, Math.min(5, world.lightBudget + 2));
  addTorch(world, -8, 38, { color: 0xff8a3a }); addTorch(world, 8, 38, { color: 0xff8a3a, light: false });
  addTorch(world, -17, 18, { color: 0x6aff8a }); addTorch(world, 17, 18, { color: 0x6aff8a, light: false });
  addTorch(world, -17, -14, { color: 0x6aff8a }); addTorch(world, 17, -14, { color: 0x6aff8a, light: false });
  addTorch(world, -3, -32, { color: 0x6aff8a, light: false }); addTorch(world, 3, -32, { color: 0x6aff8a, light: false });
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2 + 0.52;
    addTorch(world, Math.sin(a) * 20, cz + Math.cos(a) * 20, { color: 0x50ff70, height: 2.8, light: i % 2 === 0 });
  }
  // çağırma halkaları
  const circles = [[-12, 16], [12, 16], [-14, 2], [14, 2], [-12, -12], [12, -12], [0, -14], [0, 8]];
  const ringMat = new THREE.MeshBasicMaterial({ color: 0x8a2aff, transparent: true, opacity: 0.5, blending: THREE.AdditiveBlending, depthWrite: false });
  for (const [x, z] of circles) {
    const r = new THREE.Mesh(new THREE.RingGeometry(1.4, 1.8, 6).rotateX(-Math.PI / 2), ringMat);
    r.position.set(x, 0.05, z);
    world.group.add(r);
  }
  // demir parmaklıklı kapı (z=-20)
  const gate = new THREE.Group();
  for (let i = -3; i <= 3; i++) {
    const bar = meshOf(new THREE.CylinderGeometry(0.08, 0.08, 7, 6), M.iron);
    bar.position.set(i * 1.1, 3.5, 0);
    gate.add(bar);
  }
  for (const y of [1.5, 4, 6.5]) {
    const hb = meshOf(new THREE.BoxGeometry(8, 0.15, 0.15), M.iron);
    hb.position.y = y;
    gate.add(hb);
  }
  gate.position.set(0, 0, -20);
  world.group.add(gate);
  const gateCol = world.physics.addBox(0, -20, 4, 0.5, 0, -5, 30);

  // minimap çizimi
  const cv = document.createElement('canvas');
  cv.width = cv.height = 160;
  const ctx = cv.getContext('2d');
  ctx.fillStyle = '#0a080c'; ctx.fillRect(0, 0, 160, 160);
  const S = 160 / 140;
  const tx = (x) => (x + 70) * S, tz = (z) => (z + 70) * S;
  ctx.fillStyle = '#3a3440';
  ctx.fillRect(tx(-10), tz(24), 20 * S, 16 * S);
  ctx.fillRect(tx(-18), tz(-20), 36 * S, 44 * S);
  ctx.fillRect(tx(-4), tz(-34), 8 * S, 14 * S);
  ctx.beginPath(); ctx.arc(tx(0), tz(cz), R * S, 0, Math.PI * 2); ctx.fill();

  const run = new DungeonRun(game, world, { gate, gateCol, circles, chamber: new THREE.Vector3(0, 0, cz) });
  game.dungeonRun = run;
  world.animated.push((dt) => run.update(dt));
  return { minimap: cv };
}

export class DungeonRun {
  constructor(game, world, o) {
    this.game = game;
    this.world = world;
    this.o = o;
    this.tier = game.state.dungeonTier;
    this.level = 3 + this.tier * 2;
    this.state = 'waiting';
    this.wave = 0;
    this.waveEnemies = [];
    this.kills = 0;
    this.startT = game.state.counters.playtime;
    const t = this.tier;
    const basic = t <= 1 ? ['goblin', 'skeleton', 'goblin'] : t === 2 ? ['skeleton', 'spider', 'goblin'] : ['skeleton', 'orc', 'shadowKnight'];
    this.waves = [
      { count: 5 + t, types: basic, elites: 0 },
      { count: 6 + t, types: [...basic, 'spider'], elites: 1 },
      { count: 7 + t, types: t >= 2 ? ['orc', 'skeleton', 'shadowKnight'] : ['skeleton', 'spider', 'orc'], elites: 1 + Math.floor(t / 2) },
    ];
    this.boss = null;
  }

  update(dt) {
    const g = this.game;
    const p = g.player;
    if (!p) return;
    if (this.state === 'waiting' && p.position.z < 21) {
      this.startT = g.state.counters.playtime;
      this.nextWave();
    } else if (this.state === 'wave') {
      const alive = this.waveEnemies.filter((e) => !e.dead).length;
      g.ui.setObjective(`Dalga ${this.wave}/${this.waves.length} — kalan düşman: ${alive}`);
      if (alive === 0) {
        if (this.wave < this.waves.length) {
          this.state = 'pause';
          this.pauseT = 3;
          g.ui.toast(`Dalga ${this.wave} temizlendi!`, 'quest');
          g.audio.play('quest');
        } else {
          this.openGate();
        }
      }
    } else if (this.state === 'pause') {
      this.pauseT -= dt;
      if (this.pauseT <= 0) this.nextWave();
    } else if (this.state === 'gateOpen' && p.position.z < -36) {
      this.state = 'boss';
      g.ui.setObjective('');
      this.boss = new MorvathBoss(g, new THREE.Vector3(0, 0, -62), this.level + 2);
      this.boss.facing = 0;
      g.enemies.add(this.boss);
      g.startBossFight(this.boss);
    }
  }

  nextWave() {
    const g = this.game;
    const w = this.waves[this.wave];
    this.wave++;
    this.state = 'wave';
    g.ui.bossPhase(`DALGA ${this.wave}`);
    g.audio.play('roar', { pitch: 1.4, volume: 0.5 });
    this.waveEnemies = [];
    for (let i = 0; i < w.count; i++) {
      const [x, z] = this.o.circles[i % this.o.circles.length];
      const pos = new THREE.Vector3(x + rand(-1, 1), 0, z + rand(-1, 1));
      const elite = i < w.elites;
      g.after(i * 0.25, () => {
        g.effects.pillar(pos.clone(), 0x8a2aff, 1.4, 6, 0.9);
        g.effects.darkSmoke(pos.clone(), 8, 1);
        const e = g.enemies.spawn(pick(w.types), pos, { level: this.level + (elite ? 1 : 0), elite, force: true });
        if (e) {
          e.target = g.player;
          e.setState('chase');
          e.noRespawn = true;
          this.waveEnemies.push(e);
        }
      });
    }
    // hepsi doğana kadar dalga bitmiş sayılmasın
    this.state = 'spawning';
    g.after(w.count * 0.25 + 0.2, () => { this.state = 'wave'; });
  }

  openGate() {
    const g = this.game;
    this.state = 'gateOpen';
    g.ui.setObjective('Kral\'ın odasına ilerle');
    g.ui.toast('Demir kapı açıldı — Çürümüş Kral seni bekliyor…', 'boss');
    g.audio.play('gate');
    g.physics.remove(this.o.gateCol);
    const gate = this.o.gate;
    g.effects.addTimed(null, 2.5, (p) => { gate.position.y = p * 7.5; });
    g.cameraRig.addShake(0.4);
  }

  onBossDefeated() {
    const g = this.game;
    const secs = Math.round(g.state.counters.playtime - this.startT);
    const tier = this.tier;
    g.state.dungeonTier = Math.min(10, tier + 1);
    g.state.counters.dungeons++;
    g.events.emit('dungeonCleared', tier);
    // ödül sandığı
    g.after(3, () => {
      const pos = new THREE.Vector3(0, 0, -50);
      g.loot.dropChest(pos, this.level + 2, 1.6 + tier * 0.2);
      g.effects.pillar(pos.clone(), 0xffd080, 2, 12, 2);
      g.ui.showReward({
        title: 'ZİNDAN TAMAMLANDI',
        subtitle: `Lanetli Zindan — Kademe ${tier}`,
        lines: [
          ['Süre', `${Math.floor(secs / 60)}:${String(secs % 60).padStart(2, '0')}`],
          ['Kademe', `${tier} → ${tier + 1}`],
          ['Düşman Seviyesi', `${this.level}`],
          ['Ödül', 'Kral\'ın hazinesi yere saçıldı'],
        ],
      });
    });
  }
}

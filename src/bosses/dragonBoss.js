// Ejderha bossları: VYRAX (Kızıl Fırtına) ve ASTRAGON (Kadim Kara Ejderha).
//
// GERÇEK UÇUŞ: ejderha havada hız vektörüyle uçar (dönüş hızı sınırlı), dönüşlerde
// gövdesini yatırır, tırmanırken kanat çırpar, alçalırken süzülür; boynu oyuncuyu izler.
// Yerde gölgesi büyüyüp küçülür, alçak uçuşta toz kaldırır.
//
// VYRAX: ateş nefesi · kuyruk savurma · havadan ateş topu yağmuru · alçak geçişte nefes ·
//        kanat darbesi · hızlı dalış · iniş şok dalgası (+ ısırık, yer sarsma). 2. aşamada agresifleşir.
// ASTRAGON: karanlık nefes · meteor yağmuru · karanlık nova · havadan karanlık enerji topları ·
//        devasa kanat darbesi · kuyruk · havadan dalış · çevresel yıkım · geniş alanlı boşluk dalgası.
//        3 aşama: (1) yer savaşı (2) havalanma + karanlık enerji (3) öfke + özel yetenekler;
//        her aşamada müzik ve atmosfer değişir.
//
// Yapay zekâ ortak beyni kullanır (bossBrain.js): sınırlı sersemleme, baskı altında karşı
// saldırı (kombo keser), yana/arkaya geçme, geri çekilme, tekrar etmeyen durum puanlı seçim.
import * as THREE from 'three';
import { Combatant } from '../enemies/enemy.js';
import { createVyrax, createAstragon } from './dragonModel.js';
import { BossBrain } from './bossBrain.js';
import { BOSSES, bossStatsForLevel } from '../config.js';
import { rand, clamp, lerp, lerpAngle, wrapAngle, disposeObject } from '../core/utils.js';

const _v = new THREE.Vector3();
const _w = new THREE.Vector3();

// Ejderhaya özgü uçuş ve davranış ayarları
const CFG = {
  vyrax: {
    flyH: 11, orbitR: 30, flySpeed: 19, turn: 1.8, lowH: 4.2, hoverH: 6.5, hoverDist: 13, diveH: 28, diveR: 6.5,
    firstFlight: 14, flightEvery: [24, 15, 11], airMoves: [2, 3, 4], flank: 14, cd: [1.3, 0.95, 0.65],
  },
  astragon: {
    flyH: 22, orbitR: 48, flySpeed: 22, turn: 1.15, lowH: 9, hoverH: 13, hoverDist: 21, diveH: 40, diveR: 11,
    firstFlight: Infinity, flightEvery: [Infinity, 20, 14], airMoves: [0, 3, 4], flank: 9, cd: [1.4, 1.0, 0.7],
  },
};

// Aşama atmosferleri (Astragon) ve müzikleri
const PHASE_FX = {
  astragon: {
    2: { music: 'final2', atmo: { fog: 0x1a0a24, fogDensity: 0.012, skyTop: 0x05020a, skyHorizon: 0x4a1a5a, sun: 0xa060ff, sunIntensity: 1.6, hemiSky: 0x6a4aa0, cloudColor: 0x3a1a4a, exposure: 1.0 } },
    3: { music: 'final3', atmo: { fog: 0x2a0606, fogDensity: 0.013, skyTop: 0x0a0202, skyHorizon: 0x8a1010, sun: 0xff4020, sunIntensity: 2.2, hemiSky: 0xa04040, cloudColor: 0x5a0a0a, exposure: 1.08, lightning: true } },
  },
  vyrax: {
    2: { music: 'boss2', atmo: { skyHorizon: 0x9a3a1a, fog: 0x3a2018, sun: 0xff8a4a } },
  },
};

// Yere düşen yuvarlak gölge dokusu (tek sefer üretilir)
let shadowTex = null;
function blobShadowTexture() {
  if (shadowTex) return shadowTex;
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const x = c.getContext('2d');
  const gr = x.createRadialGradient(64, 64, 4, 64, 64, 62);
  gr.addColorStop(0, 'rgba(0,0,0,0.85)');
  gr.addColorStop(0.55, 'rgba(0,0,0,0.45)');
  gr.addColorStop(1, 'rgba(0,0,0,0)');
  x.fillStyle = gr;
  x.fillRect(0, 0, 128, 128);
  shadowTex = new THREE.CanvasTexture(c);
  shadowTex.userData.shared = true;
  return shadowTex;
}

export class DragonBoss extends Combatant {
  constructor(game, id, pos) {
    super(game);
    const B = BOSSES[id];
    this.bossId = id;
    this.B = B;
    this.C = CFG[id];
    this.isBoss = true;
    this.isDragon = true;
    this.name = B.name;
    this.title = B.title;
    this.level = B.level;
    const st = bossStatsForLevel(id, this.level);
    this.maxHp = this.hp = st.hp;
    this.dmg = st.dmg;
    this.def = st.def;
    this.xp = st.xp;
    this.goldRange = B.gold;
    this.extractable = true;
    this.radius = B.radius;
    this.height = B.height;
    this.lockHeight = B.height * 0.6;
    this.speed = B.speed;
    this.bloodColor = id === 'astragon' ? 0x40000a : 0x8a1010;
    this.S = id === 'astragon' ? 2.6 : 1.15; // model ölçeği
    const view = game.assets.createCharacter(id) || (id === 'astragon' ? createAstragon() : createVyrax());
    this.setupMaterials(view);
    this.root.add(view.root);
    this.position.copy(pos);
    this.position.y = game.physics.groundHeight(pos.x, pos.z);
    this.facing = Math.atan2(-pos.x, -pos.z);
    this.mode = 'dormant';
    this.phase = 1;
    this.atk = null;
    this.atkCd = 2;
    this.airTimer = this.C.firstFlight;
    this.airLeft = 0;
    this.modeT = 0;
    this.hazards = [];
    this.metrics = { far: 0, near: 0, dodges: 0, total: 0, style: 'balanced' };
    this._lastPlayerState = null;
    this.brain = new BossBrain(this, { poise: this.maxHp * 0.07, immuneAfter: 14, counterEvery: id === 'astragon' ? 7 : 6, pressureLimit: 0.03 });
    this.move = null;
    this.prefer = null;
    // uçuş durumu
    this.flySpeed = 0;
    this.vy = 0;
    this.turnRate = 0;
    this.orbitDir = 1;
    this.cataclysmCd = 0;
    // yerdeki gölge
    this.shadow = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial({ map: blobShadowTexture(), transparent: true, depthWrite: false, opacity: 0.5 }));
    this.shadow.rotation.x = -Math.PI / 2;
    this.shadow.renderOrder = 2;
    game.scene.add(this.shadow);
    this.root.position.copy(this.position);
    this.root.rotation.y = this.facing;
    this.auraT = 0;
    game.scene.add(this.root);
  }

  get breathColor() {
    return this.bossId === 'astragon' ? 0xff2a40 : 0xff6a20;
  }

  /** Saldırı sırasında süper zırh (duruşu çok az düşer); toparlanma anları savunmasız */
  get superArmor() {
    return !!this.atk && this.atk.name !== 'stagger' && this.atk.name !== 'recover';
  }

  get canFly() {
    return Number.isFinite(this.C.flightEvery[this.phase - 1]);
  }

  wake() {
    if (this.mode !== 'dormant') return;
    if (this.puppet) { this.mode = 'ground'; this.game.coop?.requestWake(this); return; }
    this.mode = 'ground';
    this.atkCd = 1.5;
    this.startAttack('roar'); // giriş kükremesi
  }

  onDamaged(amount, opts = {}) {
    if (this.mode === 'dormant' || this.dead) return;
    if (!this.brain.hit(amount, opts)) return;
    // duruş kırıldı: yerde kısa sersemleme, havadaysa yere çakılma
    const gh = this.game.physics.groundHeight(this.position.x, this.position.z);
    if (this.mode === 'air' || this.position.y - gh > 2) this.startAttack('fall');
    else this.startAttack('stagger');
  }

  // ------------------------------------------------------------------ Ana döngü
  update(dt) {
    const g = this.game;
    this.updateStatus(dt);
    this.modeT += dt;
    const view = this.view;
    const P = view.p || {};
    this.updateHazards(dt);
    if (this.dead) {
      this.updateDeath(dt);
      this.updateShadow();
      return;
    }
    if (this.mode === 'dormant') {
      P.flap = 0; P.walk = 0;
      view.update(dt);
      this.updateShadow();
      return;
    }
    this.trackBehaviour(dt);
    this.checkPhase();
    const target = this.pickTarget();
    this.curTarget = target;
    const tp = target.position;
    const dx = tp.x - this.position.x, dz = tp.z - this.position.z;
    const dist = Math.hypot(dx, dz);
    const angTo = Math.atan2(dx, dz);
    const rel = wrapAngle(angTo - this.facing);
    this.atkCd -= dt;
    this.airTimer -= dt;
    this.cataclysmCd -= dt;
    this.brain.update(dt, target, dist - this.radius, 6 * this.S);

    // Astragon karanlık aura
    if (this.bossId === 'astragon') {
      this.auraT += dt;
      if (Math.random() < dt * 20) g.effects.darkSmoke(_v.set(this.position.x + rand(-6, 6), this.position.y + rand(0, 4), this.position.z + rand(-6, 6)), 1, 2.2);
      if (Math.random() < dt * 12) g.effects.add.spawn(this.position.x + rand(-7, 7), this.position.y + rand(1, 8), this.position.z + rand(-7, 7), 0, 1.5, 0, 2.2, 0.15, 0.25, rand(0.3, 0.7), 1.2, -0.5, 0.5, 0.5);
    }

    if (this.atk) {
      this.updateAttack(dt, tp, dist, rel);
    } else if (this.puppet) {
      // kukla: karar yok; host'un duyurduğu saldırıyı bekler
    } else if (this.mode === 'ground') {
      this.groundThink(dt, tp, dist, rel, angTo);
    } else if (this.mode === 'air') {
      this.airThink(dt, tp);
    }
    if (this.puppet) this.applyNet(dt, P);

    // zemin / sınır
    const gh = g.physics.groundHeight(this.position.x, this.position.z);
    // yerdeyken zemine otur (kalkış ve düşme kendi yüksekliğini yönetir)
    const airborneAtk = this.atk && (this.atk.name === 'takeoff' || this.atk.name === 'fall');
    if ((this.mode === 'ground' || this.mode === 'dormant') && !airborneAtk) this.position.y = gh;
    else this.position.y = Math.max(this.position.y, gh);
    const lim = g.physics.half - this.radius - 4;
    this.position.x = clamp(this.position.x, -lim, lim);
    this.position.z = clamp(this.position.z, -lim, lim);
    // oyuncuyu gövdeden it (yalnızca yerel oyuncu)
    if (this.mode === 'ground' && !target.dead && target === g.player) {
      const pdx = tp.x - this.position.x, pdz = tp.z - this.position.z;
      const pd = Math.hypot(pdx, pdz);
      const rr = this.radius * 0.85 + target.radius;
      if (pd < rr && pd > 0.01) {
        target.position.x = this.position.x + (pdx / pd) * rr;
        target.position.z = this.position.z + (pdz / pd) * rr;
      }
    }
    // alçak uçuşta oyuncu yakın dövüşle vurabilir
    this.flyingLow = this.position.y - gh < this.height * 0.9;
    if (this.mode === 'air') this.flightFx(dt, gh);
    this.root.position.copy(this.position);
    this.root.rotation.y = this.facing;
    view.update(dt);
    this.updateShadow(gh);
  }

  /** Hedef: tek oyunculu → oyuncu; ortak host → yakın/tank üye (en az 4 sn sabit); kukla → host'un hedefi */
  pickTarget() {
    const g = this.game;
    const p = g.player;
    if (this.puppet) return this.target && !this.target.dead ? this.target : p;
    const others = g.coop ? g.coop.targets() : null;
    if (!others || !others.length) return p;
    this._tgtT = (this._tgtT || 0) - 1 / 60;
    if (this.target && !this.target.dead && this._tgtT > 0 && (this.target === p || others.includes(this.target))) return this.target;
    let best = p.dead ? null : p, bd = best ? this.position.distanceTo(p.position) * (g.coop.myRole === 'tank' ? 0.5 : 1) : Infinity;
    for (const r of others) {
      const d = this.position.distanceTo(r.position) * (r.role === 'tank' ? 0.5 : 1);
      if (d < bd) { bd = d; best = r; }
    }
    this.target = best || p;
    this._tgtT = 4;
    return this.target;
  }

  /** Kukla: host'tan gelen konum/kip/duruş */
  applyNet(dt, P) {
    const n = this.netPos;
    if (!n) return;
    const k = 1 - Math.exp(-dt * 8);
    this.position.x += (n.x - this.position.x) * k;
    this.position.z += (n.z - this.position.z) * k;
    this.position.y += (n.y - this.position.y) * k;
    this.facing = lerpAngle(this.facing, n.r, k);
    if (n.st === 1) this.mode = 'air';
    else if (n.st === 2) this.mode = 'ground';
    if (n.roll != null) {
      P.bodyRoll = lerp(P.bodyRoll || 0, n.roll, k);
      P.bodyPitch = lerp(P.bodyPitch || 0, n.pitch, k);
      P.glide = lerp(P.glide || 0, n.glide, k);
    }
    if (!this.atk) { P.flap = this.mode === 'air' ? 1 : 0; P.walk = this.mode === 'air' ? 0 : Math.min(1, Math.hypot(n.x - this.position.x, n.z - this.position.z) * 2); }
  }

  netAttack(name, o = {}) { this.startAttack(name, { net: true, counter: !!o.counter }); }

  updateShadow(gh) {
    const g = this.game;
    const s = this.shadow;
    if (gh === undefined) gh = g.physics.groundHeight(this.position.x, this.position.z);
    const alt = Math.max(0, this.position.y - gh);
    s.position.set(this.position.x, gh + 0.12, this.position.z);
    s.scale.setScalar(this.radius * 2.8 * (1 + alt * 0.012));
    s.material.opacity = (this.dead ? 0.35 : clamp(0.6 - alt * 0.009, 0.2, 0.6));
  }

  /** Uçarken: alçakta toz, kanat izinde kıvılcım/duman */
  flightFx(dt, gh) {
    const g = this.game;
    const alt = this.position.y - gh;
    const q = g.effects.quality;
    if (alt < 14 && Math.random() < dt * 10 * q) g.effects.smoke(_v.set(this.position.x + rand(-4, 4), gh + 0.2, this.position.z + rand(-4, 4)), 1, 0x7a7060, 2.5 * this.S, 1.6);
    if (Math.random() < dt * 18 * q) {
      const c = this.bossId === 'astragon' ? [1.6, 0.1, 0.25] : [2, 0.7, 0.15];
      g.effects.add.spawn(this.position.x + rand(-2, 2) * this.S, this.position.y + rand(1, 3) * this.S, this.position.z + rand(-2, 2) * this.S, 0, -0.5, 0, c[0], c[1], c[2], rand(0.15, 0.35) * this.S, rand(0.6, 1.1), 0.3, 0.6, 0.4);
    }
  }

  // Oyuncu davranışını izle (adaptif boss)
  trackBehaviour(dt) {
    const p = this.game.player;
    const m = this.metrics;
    const d = this.position.distanceTo(p.position) - this.radius;
    m.total += dt;
    if (d > 14) m.far += dt; else if (d < 6) m.near += dt;
    if (p.state === 'dodge' && this._lastPlayerState !== 'dodge') m.dodges++;
    this._lastPlayerState = p.state;
    // 20 sn'lik kayan pencere
    if (m.total > 20) { m.far *= 0.5; m.near *= 0.5; m.dodges *= 0.5; m.total *= 0.5; }
    if (this.bossId !== 'astragon' || m.total < 8) return;
    let style = 'balanced';
    if (m.far / m.total > 0.55) style = 'ranged';
    else if (m.near / m.total > 0.5) style = 'melee';
    if (m.dodges / m.total > 0.35) style = 'evasive';
    if (style !== m.style) {
      m.style = style;
      const msg = {
        ranged: 'Astragon mesafeni fark etti: uzak menzil saldırılarına geçiyor!',
        melee: 'Astragon yakın dövüşüne karşı gövdesini ve kuyruğunu kullanıyor!',
        evasive: 'Astragon kaçınmalarını okuyor: geniş alan saldırıları geliyor!',
        balanced: 'Astragon dengeli saldırılara döndü.',
      }[style];
      this.game.ui.toast(msg, 'boss');
    }
  }

  checkPhase() {
    const g = this.game;
    const hpPct = this.hp / this.maxHp;
    const next = hpPct < 0.33 ? 3 : hpPct < (this.bossId === 'astragon' ? 0.66 : 0.6) ? 2 : 1;
    if (next <= this.phase) return;
    this.phase = next;
    const msgs = this.bossId === 'astragon'
      ? { 2: 'ASTRAGON göklere yükseliyor! Karanlık enerji yuvayı sarıyor!', 3: 'ASTRAGON ÖFKELENDİ — Kadim karanlık serbest kaldı!' }
      : { 2: 'VYRAX öfkeyle havalanıyor — daha hızlı ve saldırgan!', 3: 'VYRAX çılgına döndü!' };
    g.ui.bossPhase(msgs[next]);
    g.audio.play('roar', { pitch: this.bossId === 'astragon' ? 0.55 : 0.8, volume: 1 });
    g.cameraRig.addShake(1.2);
    const fx = PHASE_FX[this.bossId][next];
    if (fx) {
      g.audio.music(fx.music);
      g.world.shiftAtmosphere(fx.atmo, 4);
    }
    if (this.bossId === 'astragon') {
      // çevresel yıkım: yuva parçalanır
      g.world.destroyNear(this.position, 60, 3);
      g.world.addCracks(this.position, 8);
      g.effects.pillar(this.position.clone(), next === 3 ? 0xff1030 : 0x9a20ff, 8, 40, 2.5);
      if (next === 3) { this.speed *= 1.25; this.brain.counterEvery *= 0.75; }
    } else if (next === 2) {
      this.speed *= 1.15;
      this.brain.counterEvery *= 0.8;
    }
    // aşama geçişinde havalan (Astragon 2. aşama: zorunlu uçuş); saldırı sürüyorsa hemen ardından
    if (this.canFly && this.mode === 'ground') {
      this.airTimer = 0;
      if (!this.atk) this.startAttack('takeoff');
      else this.prefer = 'takeoff';
    } else if (this.mode === 'ground' && !this.atk) this.startAttack('roar');
  }

  // ------------------------------------------------------------------ Yer davranışı
  groundThink(dt, tp, dist, rel, angTo) {
    const S = this.S;
    const P = this.view.p;
    const B = this.brain;
    P.flap = 0; P.glide = 0; P.bodyRoll = 0; P.bodyPitch = 0;
    P.neckYaw = clamp(rel, -1, 1) * 0.8;
    P.neckPitch = 0;
    const reach = this.radius + 6 * S;

    // 1) Baskı altında karşı saldırı (oyuncunun kombosunu keser)
    if (!this.move && B.wantsCounter() && dist < reach) {
      B.usedCounter();
      const behind = Math.abs(rel) > 1.7;
      let k = behind ? 'tail' : 'wing';
      if (this.bossId === 'astragon' && this.phase >= 2 && Math.random() < 0.45) k = 'nova';
      if (this.canFly && this.phase >= 2 && this.airTimer < 6 && Math.random() < 0.3) k = 'takeoff'; // havalanarak sıyrıl
      B.remember(k);
      this.startAttack(k, { counter: true });
      return;
    }

    // 2) Yana / arkaya geçme ve geri çekilme manevraları
    if (this.move) {
      this.updateMove(dt, tp);
    } else if (B.moveCd <= 0 && dist < reach && this.atkCd > 0) {
      B.moveCd = rand(5, 9) * (this.phase === 3 ? 0.7 : 1);
      const hurt = B.pressure > this.maxHp * 0.015;
      this.startMove(hurt && Math.random() < 0.55 ? 'retreat' : 'flank', angTo);
    } else {
      // yaklaş ve dön
      const meleeR = this.radius + 3.5 * S;
      let walk = 0;
      if (Math.abs(rel) > 0.35 || dist > meleeR) {
        this.facing = lerpAngle(this.facing, angTo, 1 - Math.exp(-dt * (this.phase === 3 ? 2.4 : 1.6)));
      }
      if (dist > meleeR * 0.9) {
        const sp = this.speed * (dist > 30 ? 1.25 : 0.75) * (this.phase === 3 ? 1.2 : 1);
        this.position.x += Math.sin(this.facing) * sp * dt;
        this.position.z += Math.cos(this.facing) * sp * dt;
        walk = clamp(sp / this.speed, 0, 1);
      }
      P.walk = walk;
    }
    if (this.atkCd <= 0 && !this.move) this.chooseGroundAttack(dist, rel);
  }

  startMove(kind, angTo) {
    const side = Math.random() < 0.5 ? 1 : -1;
    const ang = kind === 'retreat' ? angTo + Math.PI + rand(-0.4, 0.4) : angTo + side * Math.PI * 0.55;
    this.move = { kind, t: 0, dur: kind === 'retreat' ? 1.0 : 0.85, dir: new THREE.Vector3(Math.sin(ang), 0, Math.cos(ang)) };
    this.view.play('takeoff', { duration: this.move.dur });
    this.game.audio.play('wing', { volume: 0.9, pitch: this.bossId === 'astragon' ? 0.45 : 0.7 });
    this.game.effects.smoke(this.position.clone(), 10, 0x7a7060, 3 * this.S, 2);
  }

  updateMove(dt, tp) {
    const m = this.move;
    const g = this.game;
    const P = this.view.p;
    m.t += dt;
    const k = m.t / m.dur;
    const sp = (m.kind === 'retreat' ? 1.25 : 1) * this.C.flank * Math.sin(Math.min(1, k) * Math.PI);
    this.position.x += m.dir.x * sp * dt;
    this.position.z += m.dir.z * sp * dt;
    // kanat destekli sıçrama
    this.position.y = g.physics.groundHeight(this.position.x, this.position.z);
    P.flap = Math.sin(Math.min(1, k) * Math.PI);
    P.walk = 0.6;
    this.facing = lerpAngle(this.facing, Math.atan2(tp.x - this.position.x, tp.z - this.position.z), 1 - Math.exp(-dt * 5));
    if (Math.random() < dt * 12) g.effects.smoke(_v.copy(this.position), 1, 0x7a7060, 2.5 * this.S, 1.4);
    if (k >= 1) {
      this.move = null;
      P.flap = 0;
      if (m.kind === 'flank') this.atkCd = Math.min(this.atkCd, 0.15); // yeni açıdan hemen saldır
      else { this.prefer = this.bossId === 'astragon' && this.phase >= 2 ? 'meteor' : 'breath'; this.atkCd = Math.min(this.atkCd, 0.3); }
    }
  }

  // ------------------------------------------------------------------ Saldırı seçimi (yer)
  chooseGroundAttack(dist, rel) {
    const S = this.S;
    const ar = Math.abs(rel);
    const front = ar < 0.7, behind = ar > 1.8;
    const close = dist < this.radius + 4.5 * S;
    const mid = dist > this.radius + 1 && dist < this.radius + 17 * S;
    const astra = this.bossId === 'astragon';
    const sc = {
      bite: front && close ? 3 : 0,
      tail: !front && dist < this.radius + 7 * S ? (behind ? 5 : 3) : 0,
      wing: close ? 1.4 : 0,
      stomp: close ? 1.3 : 0,
      breath: front && mid ? 2.2 + (dist > this.radius + 8 * S ? 1.5 : 0) : 0,
      takeoff: this.canFly && this.airTimer <= 0 ? 3.5 + (dist > this.radius + 22 * S ? 3 : 0) : 0,
    };
    if (astra) {
      if (this.phase >= 2) { sc.meteor = 1.4; sc.nova = close ? 1.6 : 0.4; }
      if (this.phase >= 3) { sc.voidWave = 1.7; sc.cataclysm = this.cataclysmCd <= 0 ? 1.4 : 0; }
      const st = this.metrics.style;
      if (st === 'ranged') { sc.breath *= 1.8; sc.meteor = (sc.meteor || 0.6) * 2; sc.takeoff += this.canFly ? 1.2 : 0; }
      if (st === 'melee') { sc.tail *= 1.6; sc.stomp *= 2; sc.nova = (sc.nova || 0) * 1.6; }
      if (st === 'evasive') { sc.meteor = (sc.meteor || 0.8) * 2; sc.voidWave = (sc.voidWave || 0) * 1.8; }
    } else if (this.phase >= 2) {
      sc.breath *= 1.3; sc.tail *= 1.2;
    }
    if (this.prefer && sc[this.prefer] !== undefined) {
      const k = this.prefer;
      this.prefer = null;
      this.brain.remember(k);
      return this.startAttack(k);
    }
    const k = this.brain.pick(sc);
    if (k) this.startAttack(k);
  }

  startAttack(name, opts = {}) {
    const g = this.game;
    if (this.puppet && !opts.net) return;
    if (this.netId && !this.puppet) g.coop?.onMobAttack(this, name, opts);
    const S = this.S;
    const speed = this.phase === 3 ? 0.8 : this.phase === 2 && this.bossId === 'vyrax' ? 0.88 : 1;
    const durs = {
      bite: 1.1, tail: 1.6, wing: 1.3, stomp: 1.6, breath: 3.2, roar: 2.2, takeoff: 1.9, meteor: 2.6, nova: 2.6, stagger: 2.0,
      land: 3.5, fireRain: 3.4, darkOrbs: 3.0, hoverBreath: 5.5, strafe: 7, dive: 7, airMeteor: 2.8, recover: 1.5, fall: 3,
      voidWave: 4.2, cataclysm: 3.6,
    };
    const fixed = name === 'stagger' || name === 'roar' || name === 'recover' || name === 'fall';
    let dur = (durs[name] || 1.2) * (fixed ? 1 : speed);
    if (opts.counter) dur *= 0.78;
    this.atk = { name, t: 0, dur, hitDone: false, step: 0, counter: !!opts.counter };
    this.move = null;
    const v = this.view;
    const fwd = _v.set(Math.sin(this.facing), 0, Math.cos(this.facing));
    if (opts.counter) {
      // karşı saldırı uyarısı: göz parlaması + "!" → kaçınmak için kısa pencere
      g.ui.floating.spawn('!', _w.copy(this.position).setY(this.position.y + this.height + 1), 'alert');
      g.audio.play('growl', { pitch: this.bossId === 'astragon' ? 0.4 : 0.6, volume: 1 });
      v.p.glow = 0.6;
      setTimeout(() => { if (v.p) v.p.glow = 0; }, 400);
    }
    switch (name) {
      case 'bite': v.play('bite', { duration: dur }); break;
      case 'tail':
        v.play('tail', { duration: dur });
        g.effects.telegraph({ pos: this.position.clone(), radius: this.radius + 6.5 * S, dur: dur * 0.45, color: 0xff4020 });
        break;
      case 'wing': {
        v.play('wing', { duration: dur });
        const R = this.radius + (this.bossId === 'astragon' ? 7 : 4.5) * S;
        g.effects.telegraph({ pos: this.position.clone(), radius: R, dur: dur * 0.45, color: 0xffa040 });
        break;
      }
      case 'stomp':
        v.play('stomp', { duration: dur });
        g.effects.telegraph({ pos: this.position.clone().addScaledVector(fwd, this.radius * 0.6), radius: this.radius + 5 * S, dur: dur * 0.55, color: 0xff3020 });
        break;
      case 'breath':
        v.play('charge', { duration: dur * 0.3 });
        g.effects.telegraph({ pos: this.position.clone().addScaledVector(fwd, this.radius * 0.5), shape: 'cone', length: this.radius + 17 * S, arc: 0.8, angle: this.facing, dur: dur * 0.3, color: this.breathColor });
        g.audio.play('growl', { pitch: 0.5, volume: 0.8 });
        break;
      case 'roar':
        v.play('roar', { duration: dur });
        g.audio.play('roar', { pitch: this.bossId === 'astragon' ? 0.55 : 0.85, volume: 1 });
        break;
      case 'takeoff':
        v.play('takeoff', { duration: dur });
        g.audio.play('wing', { volume: 1, pitch: 0.6 });
        this.flySpeed = 0;
        this.vy = 0;
        break;
      case 'meteor':
      case 'airMeteor':
        v.play('roar', { duration: dur * 0.6 });
        g.audio.play('roar', { pitch: 0.5 });
        g.ui.toast('Gökyüzü yanıyor — meteorlar düşüyor!', 'danger');
        break;
      case 'nova':
        v.play('charge', { duration: dur * 0.6 });
        g.effects.telegraph({ pos: this.position.clone(), radius: this.radius + 14, dur: dur * 0.6, color: 0xa010ff });
        g.ui.toast('Karanlık Nova! Patlama anında kaçın (Shift)!', 'danger');
        break;
      case 'voidWave':
        v.play('charge', { duration: dur * 0.3 });
        g.ui.toast('Boşluk Dalgası! Halkalar yaklaşınca ZIPLA ya da kaçın!', 'danger');
        g.audio.play('shadow', { pitch: 0.35, volume: 1 });
        break;
      case 'cataclysm':
        v.play('roar', { duration: dur * 0.5 });
        g.audio.play('roar', { pitch: 0.45, volume: 1 });
        g.ui.toast('Çevresel yıkım! Yer yarılıyor — işaretli alanlardan çık!', 'danger');
        this.cataclysmCd = 22;
        break;
      case 'stagger':
        v.play('hit', { duration: dur });
        g.ui.floating.spawn('SERSEMLEDİ', _v.copy(this.position).setY(this.position.y + this.height), 'perfect');
        break;
      case 'recover':
        v.play('hit', { duration: dur });
        break;
      case 'fall':
        g.ui.floating.spawn('DÜŞÜYOR!', _v.copy(this.position).setY(this.position.y + this.height), 'perfect');
        g.audio.play('roar', { pitch: this.bossId === 'astragon' ? 0.5 : 0.7, volume: 1 });
        this.vy = 0;
        break;
      case 'land':
        break;
      default: break;
    }
  }

  // ------------------------------------------------------------------ Uçuş yardımcıları
  /** Hedef noktaya doğru gerçek uçuş: sınırlı dönüş hızı, yatış, tırmanma/süzülme */
  steer(dt, tx, ty, tz, speed, turn = this.C.turn) {
    const g = this.game;
    const P = this.view.p;
    const want = Math.atan2(tx - this.position.x, tz - this.position.z);
    const diff = wrapAngle(want - this.facing);
    const step = clamp(diff, -turn * dt, turn * dt);
    this.facing += step;
    this.turnRate = lerp(this.turnRate, step / Math.max(dt, 1e-4), 1 - Math.exp(-dt * 4));
    this.flySpeed = lerp(this.flySpeed, speed, 1 - Math.exp(-dt * 1.4));
    this.position.x += Math.sin(this.facing) * this.flySpeed * dt;
    this.position.z += Math.cos(this.facing) * this.flySpeed * dt;
    const gh = g.physics.groundHeight(this.position.x, this.position.z);
    const wantY = Math.max(ty, gh + 2.5);
    const vy = clamp((wantY - this.position.y) * 1.4, -16, 11);
    this.vy = lerp(this.vy, vy, 1 - Math.exp(-dt * 3));
    this.position.y += this.vy * dt;
    this.flyPose(dt);
  }

  /** Havada asılı kal (güçlü kanat çırpma), oyuncuya dön */
  hoverAt(dt, tx, ty, tz, lookX, lookZ, minClear = 2.5) {
    const g = this.game;
    const k = 1 - Math.exp(-dt * 1.6);
    this.position.x += (tx - this.position.x) * k;
    this.position.z += (tz - this.position.z) * k;
    const gh = g.physics.groundHeight(this.position.x, this.position.z);
    this.vy = lerp(this.vy, clamp((Math.max(ty, gh + minClear) - this.position.y) * 1.6, -10, 8), 1 - Math.exp(-dt * 3));
    this.position.y += this.vy * dt;
    const want = Math.atan2(lookX - this.position.x, lookZ - this.position.z);
    const prev = this.facing;
    this.facing = lerpAngle(this.facing, want, 1 - Math.exp(-dt * 3));
    this.turnRate = lerp(this.turnRate, wrapAngle(this.facing - prev) / Math.max(dt, 1e-4), 1 - Math.exp(-dt * 4));
    this.flySpeed = lerp(this.flySpeed, 0, k);
    this.flyPose(dt, true);
  }

  flyPose(dt, hovering = false) {
    const P = this.view.p;
    const k = 1 - Math.exp(-dt * 4);
    P.flap = 1;
    P.legsTuck = 1;
    P.walk = 0;
    P.bodyRoll = lerp(P.bodyRoll, clamp(-this.turnRate * 0.5, -0.8, 0.8), k);
    P.bodyPitch = lerp(P.bodyPitch, hovering ? 0.12 : clamp(-this.vy * 0.04, -0.45, 0.55), k);
    // tırmanırken ve havada dururken çırp, hızlı düz uçuşta / alçalırken süzül
    const glide = !hovering && this.vy < 2 && this.flySpeed > this.C.flySpeed * 0.7 ? 1 : 0;
    P.glide = lerp(P.glide, glide, 1 - Math.exp(-dt * 2));
    P.flapSpeed = hovering ? 1.25 : this.vy > 3 ? 1.5 : 1;
    // boyun oyuncuyu izler
    const tp = this.game.player.position;
    const rel = wrapAngle(Math.atan2(tp.x - this.position.x, tp.z - this.position.z) - this.facing);
    P.neckYaw = clamp(rel, -1.1, 1.1) * 0.8;
    const hd = Math.hypot(tp.x - this.position.x, tp.z - this.position.z);
    P.neckPitch = clamp(Math.atan2(this.position.y - tp.y, hd) * 0.9, 0, 0.9);
  }

  /** Oyuncunun çevresinde daire çiz (yön zaman zaman değişir) */
  orbit(dt, tp, R = this.C.orbitR, H = this.C.flyH, speed = this.C.flySpeed) {
    const a = Math.atan2(this.position.x - tp.x, this.position.z - tp.z) + this.orbitDir * 0.55;
    const gh = this.game.physics.groundHeight(tp.x, tp.z);
    const bob = Math.sin(this.modeT * 0.7) * H * 0.18;
    this.steer(dt, tp.x + Math.sin(a) * R, gh + H + bob, tp.z + Math.cos(a) * R, speed);
  }

  airThink(dt, tp) {
    this.orbit(dt, tp);
    if (this.atkCd > 0) return;
    if (Math.random() < 0.3) this.orbitDir *= -1;
    if (this.airLeft <= 0) {
      // uçuşu bitir: Vyrax bazen dalışla iner
      this.startAttack(this.bossId === 'vyrax' && Math.random() < 0.5 ? 'dive' : 'land');
      return;
    }
    this.airLeft--;
    const astra = this.bossId === 'astragon';
    const k = this.brain.pick(astra
      ? { darkOrbs: 2.4, strafe: 1.6, hoverBreath: 1.8, airMeteor: 1.5, dive: this.phase >= 3 ? 2.2 : 0 }
      : { fireRain: 2.5, strafe: 2.2, hoverBreath: 1.8, dive: this.phase >= 2 ? 2.4 : 1.4 });
    this.startAttack(k);
  }

  // ------------------------------------------------------------------ Saldırı güncellemesi
  updateAttack(dt, tp, dist, rel) {
    const g = this.game;
    const a = this.atk;
    const S = this.S;
    const v = this.view;
    const P = v.p;
    const C = this.C;
    a.t += dt;
    const p = a.t / a.dur;
    if (this.mode === 'ground') P.walk = 0;
    const fwd = new THREE.Vector3(Math.sin(this.facing), 0, Math.cos(this.facing));
    const once = (key, at, fn) => { if (!a[key] && p >= at) { a[key] = true; fn(); } };
    const ko = a.counter ? { interrupt: true } : {};
    let done = p >= 1;
    switch (a.name) {
      case 'bite': {
        if (p < 0.4) this.facing = lerpAngle(this.facing, Math.atan2(tp.x - this.position.x, tp.z - this.position.z), 1 - Math.exp(-dt * 3));
        P.neckYaw = clamp(rel, -0.8, 0.8) * 0.5;
        once('hit', 0.55, () => {
          const head = v.head.getWorldPosition(new THREE.Vector3());
          g.audio.play('bite', { volume: 0.9, pitch: 0.7 });
          for (const al of g.combat.alliesInRadius(head, 3.2 * S * 0.8)) g.combat.damageAlly(al, Math.round(this.dmg * 1.3), this, { knockback: 6, knockDir: fwd, ...ko });
        });
        break;
      }
      case 'tail': {
        const hitR = this.radius + 6.5 * S;
        once('hit', 0.5, () => {
          g.audio.play('swingHeavy', { pitch: 0.5, volume: 1 });
          g.cameraRig.addShake(0.5);
          for (const al of g.combat.alliesInRadius(this.position, hitR)) {
            const kd = new THREE.Vector3(al.position.x - this.position.x, 0, al.position.z - this.position.z).normalize();
            g.combat.damageAlly(al, Math.round(this.dmg * 1.2), this, { knockback: 12, knockDir: kd, knockUp: 5, ...ko });
          }
          const tip = v.tailTip.getWorldPosition(new THREE.Vector3());
          tip.y = g.physics.groundHeight(tip.x, tip.z);
          g.effects.debris(tip, 12, 0x3a3430, 6);
        });
        break;
      }
      case 'wing': {
        // kanat darbesi (Astragon: devasa, daha geniş ve daha güçlü)
        const R = this.radius + (this.bossId === 'astragon' ? 7 : 4.5) * S;
        once('hit', 0.5, () => {
          g.audio.play('wing', { volume: 1, pitch: 0.5 });
          g.effects.shockwave(this.position, 0xd8c8a0, R, 0.5);
          g.effects.smoke(this.position, 16, 0x7a7060, 3, 2);
          g.cameraRig.addShake(this.bossId === 'astragon' ? 0.9 : 0.5);
          for (const al of g.combat.alliesInRadius(this.position, R)) {
            const kd = new THREE.Vector3(al.position.x - this.position.x, 0, al.position.z - this.position.z).normalize();
            g.combat.damageAlly(al, Math.round(this.dmg * (this.bossId === 'astragon' ? 1.0 : 0.7)), this, { knockback: 16, knockDir: kd, knockUp: 4, ...ko });
          }
        });
        break;
      }
      case 'stomp': {
        once('hit', 0.58, () => {
          const c = this.position.clone().addScaledVector(fwd, this.radius * 0.6);
          c.y = g.physics.groundHeight(c.x, c.z);
          g.audio.play('slam', { volume: 1, pitch: 0.6 });
          g.effects.shockwave(c, 0xff7a3a, this.radius + 5 * S, 0.6);
          g.effects.debris(c, 30, 0x3a3028, 10);
          g.effects.flash(c.clone().setY(c.y + 2), 0xff7040, 40, 0.4, 25);
          g.cameraRig.addShake(1.1);
          for (const al of g.combat.alliesInRadius(c, this.radius + 5 * S)) {
            const kd = new THREE.Vector3(al.position.x - c.x, 0, al.position.z - c.z).normalize();
            g.combat.damageAlly(al, Math.round(this.dmg * 1.5), this, { knockback: 10, knockDir: kd, knockUp: 7 });
          }
          if (this.bossId === 'astragon') { g.world.destroyNear(c, this.radius + 10, 2); g.world.addCracks(c, 3); }
        });
        break;
      }
      case 'breath': {
        const charge = 0.3;
        if (p < charge) {
          this.facing = lerpAngle(this.facing, Math.atan2(tp.x - this.position.x, tp.z - this.position.z), 1 - Math.exp(-dt * 2.5));
        } else {
          if (!a.started) { a.started = true; v.play('breath', { duration: a.dur * (1 - charge), hold: false }); g.audio.play('breath', { volume: 1, pitch: this.bossId === 'astragon' ? 0.7 : 1 }); }
          // yavaşça oyuncuyu takip eden nefes
          this.facing = lerpAngle(this.facing, Math.atan2(tp.x - this.position.x, tp.z - this.position.z), 1 - Math.exp(-dt * 0.55));
          this.emitBreath(dt, 1);
        }
        break;
      }
      case 'roar': {
        once('hit', 0.35, () => {
          g.effects.shockwave(this.position, 0xffffff, 30, 0.8);
          g.cameraRig.addShake(1.4);
          // kükreme yakındakileri geri iter
          for (const al of g.combat.alliesInRadius(this.position, this.radius + 6)) {
            const kd = new THREE.Vector3(al.position.x - this.position.x, 0, al.position.z - this.position.z).normalize();
            g.combat.damageAlly(al, 1, this, { knockback: 12, knockDir: kd, silentDodge: true });
          }
        });
        break;
      }
      case 'stagger':
      case 'recover':
        P.flap = 0; P.glide = 0;
        P.bodyPitch = lerp(P.bodyPitch, 0.18, 1 - Math.exp(-dt * 4)); // yorgun, başı önde
        break;

      // ---------------------------------------------------------- KALKIŞ
      case 'takeoff': {
        const gh = g.physics.groundHeight(this.position.x, this.position.z);
        P.legsTuck = clamp((p - 0.3) * 2, 0, 1);
        if (p < 0.25) {
          // çömel, kanatları aç
          P.flap = 0.3; P.glide = 1;
          P.bodyPitch = lerp(P.bodyPitch, 0.2, 1 - Math.exp(-dt * 6));
          this.position.y = gh;
        } else {
          // güçlü çırpışlarla öne doğru tırman
          once('gust', 0.25, () => {
            g.cameraRig.addShake(0.7);
            g.effects.shockwave(this.position, 0xd8c8a0, this.radius + 7, 0.5);
            g.effects.smoke(this.position, 24, 0x7a7060, 3.5 * S, 2.4);
            g.audio.play('wing', { volume: 1, pitch: 0.5 });
            for (const al of g.combat.alliesInRadius(this.position, this.radius + 6)) {
              const kd = new THREE.Vector3(al.position.x - this.position.x, 0, al.position.z - this.position.z).normalize();
              g.combat.damageAlly(al, 1, this, { knockback: 10, knockDir: kd, silentDodge: true });
            }
          });
          const k = (p - 0.25) / 0.75;
          const ahead = this.position.clone().addScaledVector(fwd, 30);
          this.steer(dt, ahead.x, gh + C.flyH * Math.min(1, k * 1.4), ahead.z, C.flySpeed * 0.6 * k);
          P.glide = 0;
          P.flapSpeed = 1.6;
        }
        if (done) {
          this.mode = 'air';
          this.modeT = 0;
          this.airLeft = C.airMoves[this.phase - 1] || 2;
          if (this.metrics.style === 'ranged') this.airLeft++;
          this.atkCd = 0.8;
        }
        break;
      }

      // ---------------------------------------------------------- İNİŞ + şok dalgası
      case 'land': {
        if (!a.spot) {
          // oyuncunun yakınına, ejderhanın geldiği taraftan in
          const away = Math.atan2(this.position.x - tp.x, this.position.z - tp.z);
          const R = this.radius + 9 * S;
          a.spot = new THREE.Vector3(tp.x + Math.sin(away) * R, 0, tp.z + Math.cos(away) * R);
          a.phaseT = 0;
        }
        const gh = g.physics.groundHeight(a.spot.x, a.spot.z);
        const hd = Math.hypot(a.spot.x - this.position.x, a.spot.z - this.position.z);
        if (!a.descend) {
          this.steer(dt, a.spot.x, gh + Math.min(C.flyH, 6 + hd * 0.25), a.spot.z, clamp(hd * 0.9, 6, C.flySpeed));
          if (hd < 6 || p > 0.55) {
            a.descend = true;
            a.dT = 0;
            v.play('land', { duration: 1.4 });
            g.effects.telegraph({ pos: _v.set(this.position.x, gh, this.position.z).clone(), radius: this.radius + 7, dur: 1.0, color: 0xffa050 });
          }
          done = false;
        } else {
          a.dT += dt;
          const k = clamp(a.dT / 1.1, 0, 1);
          this.hoverAt(dt, this.position.x, lerp(this.position.y, g.physics.groundHeight(this.position.x, this.position.z), k * k), this.position.z, tp.x, tp.z, 0);
          P.legsTuck = 1 - k;
          P.flapSpeed = 1.5;
          const ghHere = g.physics.groundHeight(this.position.x, this.position.z);
          if (k >= 1 || this.position.y - ghHere < 0.6) {
            this.position.y = ghHere;
            g.audio.play('slam', { volume: 1, pitch: 0.5 });
            g.effects.shockwave(this.position, 0xffa050, this.radius + 7, 0.6);
            g.effects.debris(this.position, 40, 0x3a3028, 12);
            g.effects.smoke(this.position, 20, 0x7a7060, 4 * S, 2);
            g.cameraRig.addShake(1.3);
            for (const al of g.combat.alliesInRadius(this.position, this.radius + 7)) {
              const kd = new THREE.Vector3(al.position.x - this.position.x, 0, al.position.z - this.position.z).normalize();
              g.combat.damageAlly(al, Math.round(this.dmg * 1.4), this, { knockback: 12, knockDir: kd, knockUp: 6 });
            }
            if (this.bossId === 'astragon') { g.world.destroyNear(this.position, this.radius + 12, 2); g.world.addCracks(this.position, 4); }
            this.toGround();
            this.atk = null;
            this.startAttack('recover'); // iniş sonrası kısa savunmasız an
            return;
          }
          done = false;
        }
        break;
      }

      // ---------------------------------------------------------- HAVADAN ATEŞ TOPU YAĞMURU (Vyrax)
      case 'fireRain': {
        this.orbit(dt, tp, C.orbitR * 0.85);
        const n = this.phase === 3 ? 10 : this.phase === 2 ? 8 : 6;
        if (p > 0.15 && a.step < n && p >= 0.15 + (a.step / n) * 0.75) {
          a.step++;
          const pt = a.step === 1 ? tp.clone() : tp.clone().add(new THREE.Vector3(rand(-8, 8), 0, rand(-8, 8)));
          pt.y = g.physics.groundHeight(pt.x, pt.z);
          this.fireballAt(pt, { radius: 3.6, speed: 34 });
        }
        break;
      }

      // ---------------------------------------------------------- HAVADAN KARANLIK ENERJİ TOPLARI (Astragon)
      case 'darkOrbs': {
        this.orbit(dt, tp, C.orbitR * 0.8);
        const n = this.phase === 3 ? 6 : 4;
        if (p > 0.2 && a.step < n && p >= 0.2 + (a.step / n) * 0.6) {
          a.step++;
          this.darkOrb(tp);
        }
        break;
      }

      // ---------------------------------------------------------- HAVADA DURUP NEFES (süpürme)
      case 'hoverBreath': {
        if (!a.spot) {
          const away = Math.atan2(this.position.x - tp.x, this.position.z - tp.z);
          a.spot = new THREE.Vector3(tp.x + Math.sin(away) * C.hoverDist, 0, tp.z + Math.cos(away) * C.hoverDist);
          a.stage = 0;
          a.st = 0;
        }
        const gh = g.physics.groundHeight(a.spot.x, a.spot.z);
        a.st += dt;
        if (a.stage === 0) {
          this.steer(dt, a.spot.x, gh + C.hoverH + 4, a.spot.z, C.flySpeed * 0.8);
          if (Math.hypot(a.spot.x - this.position.x, a.spot.z - this.position.z) < 6 || a.st > 2.5) {
            a.stage = 1; a.st = 0;
            // süpürme çizgisi: oyuncunun bir yanından diğer yanına
            const toP = Math.atan2(tp.x - this.position.x, tp.z - this.position.z);
            const perp = new THREE.Vector3(Math.cos(toP), 0, -Math.sin(toP));
            const sweep = 9 + S * 2;
            a.from = tp.clone().addScaledVector(perp, -sweep);
            a.to = tp.clone().addScaledVector(perp, sweep);
            a.from.y = g.physics.groundHeight(a.from.x, a.from.z);
            a.to.y = g.physics.groundHeight(a.to.x, a.to.z);
            g.effects.telegraph({ pos: a.from.clone(), shape: 'rect', width: 4.5 + S, length: sweep * 2, angle: Math.atan2(perp.x, perp.z), dur: 0.9, color: this.breathColor });
            v.play('charge', { duration: 0.9 });
            g.audio.play('growl', { pitch: 0.5, volume: 0.9 });
          }
        } else if (a.stage === 1) {
          this.hoverAt(dt, a.spot.x, gh + C.hoverH, a.spot.z, tp.x, tp.z);
          if (a.st > 0.9) { a.stage = 2; a.st = 0; v.play('breath', { duration: 2.2 }); g.audio.play('breath', { volume: 1, pitch: this.bossId === 'astragon' ? 0.7 : 1 }); }
        } else if (a.stage === 2) {
          const k = clamp(a.st / 2.2, 0, 1);
          const aim = a.from.clone().lerp(a.to, k);
          this.hoverAt(dt, a.spot.x, gh + C.hoverH, a.spot.z, aim.x, aim.z);
          const mouth = v.mouthWorld(new THREE.Vector3());
          this.emitBreath(dt, 0.9, false, aim.sub(mouth).normalize());
          if (k >= 1) { a.stage = 3; done = true; }
        }
        if (a.stage < 3) done = false;
        break;
      }

      // ---------------------------------------------------------- ALÇAK GEÇİŞTE NEFES
      case 'strafe': {
        if (!a.stage) {
          const away = Math.atan2(this.position.x - tp.x, this.position.z - tp.z);
          a.start = new THREE.Vector3(tp.x + Math.sin(away) * 40, 0, tp.z + Math.cos(away) * 40);
          a.stage = 1;
          a.st = 0;
        }
        a.st += dt;
        if (a.stage === 1) {
          // geniş bir dönüşle başlangıç noktasına git
          const gh = g.physics.groundHeight(a.start.x, a.start.z);
          this.steer(dt, a.start.x, gh + C.flyH, a.start.z, C.flySpeed);
          if (Math.hypot(a.start.x - this.position.x, a.start.z - this.position.z) < 10 || a.st > 3.5) {
            a.stage = 2; a.st = 0;
            const dir = new THREE.Vector3(tp.x - this.position.x, 0, tp.z - this.position.z).normalize();
            a.dir = dir;
            a.from = this.position.clone();
            a.len = Math.hypot(tp.x - this.position.x, tp.z - this.position.z) + 34;
            const tStart = tp.clone().addScaledVector(dir, -16);
            tStart.y = g.physics.groundHeight(tStart.x, tStart.z);
            g.effects.telegraph({ pos: tStart, shape: 'rect', width: 7 * (S / 1.15) * (this.bossId === 'astragon' ? 0.6 : 1), length: 36, angle: Math.atan2(dir.x, dir.z), dur: 1.1, color: this.breathColor });
            g.audio.play('roar', { pitch: 0.9, volume: 0.6 });
          }
        } else if (a.stage === 2) {
          // düz hatta alçalarak geç, aşağı doğru nefes
          this.facing = lerpAngle(this.facing, Math.atan2(a.dir.x, a.dir.z), 1 - Math.exp(-dt * 5));
          const ahead = this.position.clone().addScaledVector(a.dir, 20);
          this.steer(dt, ahead.x, g.physics.groundHeight(this.position.x, this.position.z) + C.lowH, ahead.z, C.flySpeed * 1.25, C.turn * 2);
          const trav = Math.hypot(this.position.x - a.from.x, this.position.z - a.from.z) / a.len;
          if (trav > 0.25 && trav < 0.9) {
            if (!a.started) { a.started = true; v.play('breath', { duration: 2.4 }); g.audio.play('breath', { volume: 1 }); }
            this.emitBreath(dt, 0.8, true);
          }
          if (trav >= 1 || a.st > 6) { a.stage = 3; a.st = 0; }
        } else {
          // tırmanarak çık
          const ahead = this.position.clone().addScaledVector(a.dir, 30);
          this.steer(dt, ahead.x, g.physics.groundHeight(this.position.x, this.position.z) + C.flyH, ahead.z, C.flySpeed);
          if (a.st > 1.2) done = true;
        }
        done = a.stage === 3 && a.st > 1.2;
        break;
      }

      // ---------------------------------------------------------- DALIŞ
      case 'dive': {
        if (!a.stage) { a.stage = 1; a.st = 0; }
        a.st += dt;
        const gh0 = g.physics.groundHeight(tp.x, tp.z);
        if (a.stage === 1) {
          // yüksel: oyuncunun üstünden geçecek şekilde
          const away = Math.atan2(this.position.x - tp.x, this.position.z - tp.z);
          this.steer(dt, tp.x + Math.sin(away) * 18, gh0 + C.diveH, tp.z + Math.cos(away) * 18, C.flySpeed);
          if (this.position.y > gh0 + C.diveH - 4 || a.st > 3.5) {
            a.stage = 2; a.st = 0;
            a.target = tp.clone();
            a.target.y = gh0;
            g.effects.telegraph({ pos: a.target.clone(), radius: C.diveR, dur: 1.45, color: 0xff2a10 });
            g.audio.play('roar', { pitch: this.bossId === 'astragon' ? 0.5 : 0.95, volume: 1 });
          }
        } else if (a.stage === 2) {
          // nişan al (kısa duraksama)
          this.hoverAt(dt, this.position.x, this.position.y, this.position.z, a.target.x, a.target.z);
          if (a.st > 0.55) { a.stage = 3; a.st = 0; a.from = this.position.clone(); }
        } else if (a.stage === 3) {
          // pike: hedef noktaya düz çizgi
          const to = _v.copy(a.target).sub(this.position);
          const d = to.length();
          const sp = 46;
          this.facing = Math.atan2(to.x, to.z);
          this.position.addScaledVector(to.normalize(), Math.min(d, sp * dt));
          P.bodyPitch = lerp(P.bodyPitch, 0.9, 1 - Math.exp(-dt * 8));
          P.glide = 1; P.flap = 1; P.legsTuck = 1;
          if (Math.random() < 0.8) g.effects.add.spawn(this.position.x, this.position.y + 2, this.position.z, 0, 0, 0, 2, 0.6, 0.2, 0.5 * S, 0.5, 0, 0.5, 0.5);
          if (d < 1.5 || a.st > 2) {
            this.position.copy(a.target);
            g.audio.play('slam', { volume: 1, pitch: 0.45 });
            g.audio.play('explosion', { volume: 0.8, pitch: 0.7 });
            g.effects.shockwave(this.position, 0xff6a30, C.diveR + 3, 0.6);
            g.effects.debris(this.position, 50, 0x3a3028, 14);
            g.effects.flash(this.position.clone().setY(this.position.y + 3), this.breathColor, 80, 0.5, 40);
            g.cameraRig.addShake(1.6);
            for (const al of g.combat.alliesInRadius(this.position, C.diveR)) {
              const kd = new THREE.Vector3(al.position.x - this.position.x, 0, al.position.z - this.position.z).normalize();
              g.combat.damageAlly(al, Math.round(this.dmg * 1.9), this, { knockback: 14, knockDir: kd, knockUp: 8 });
            }
            this.addHazard(this.position.clone(), C.diveR * 0.6, 4, this.dmg * 0.25);
            if (this.bossId === 'astragon') { g.world.destroyNear(this.position, C.diveR + 6, 3); g.world.addCracks(this.position, 5); }
            this.toGround();
            this.atk = null;
            this.startAttack('recover');
            return;
          }
        }
        done = false;
        break;
      }

      // ---------------------------------------------------------- DÜŞME (havada duruşu kırılırsa)
      case 'fall': {
        this.vy -= 32 * dt;
        this.position.y += this.vy * dt;
        this.position.x += Math.sin(this.facing) * this.flySpeed * 0.5 * dt;
        this.position.z += Math.cos(this.facing) * this.flySpeed * 0.5 * dt;
        P.glide = 0; P.flapSpeed = 2.2;
        P.bodyRoll = Math.sin(a.t * 9) * 0.5;
        const gh = g.physics.groundHeight(this.position.x, this.position.z);
        if (this.position.y <= gh) {
          this.position.y = gh;
          g.audio.play('slam', { volume: 1, pitch: 0.4 });
          g.effects.debris(this.position, 45, 0x3a3028, 13);
          g.effects.shockwave(this.position, 0xd8c8a0, this.radius + 5, 0.6);
          g.cameraRig.addShake(1.4);
          this.toGround();
          this.atk = null;
          this.startAttack('stagger');
          this.atk.dur = 2.8; // yere çakılınca uzun savunmasızlık
          return;
        }
        done = false;
        break;
      }

      // ---------------------------------------------------------- METEOR YAĞMURU (yer / hava)
      case 'meteor':
      case 'airMeteor': {
        if (this.mode === 'air') this.hoverAt(dt, this.position.x, g.physics.groundHeight(this.position.x, this.position.z) + C.flyH, this.position.z, tp.x, tp.z);
        once('m1', 0.35, () => this.meteorRain(tp, this.phase === 3 ? 14 : 10));
        break;
      }

      // ---------------------------------------------------------- KARANLIK NOVA
      case 'nova': {
        once('hit', 0.62, () => {
          const R = this.radius + 14;
          g.audio.play('shadow', { pitch: 0.4, volume: 1 });
          g.audio.play('slam', { pitch: 0.4, volume: 1 });
          g.effects.shockwave(this.position, 0xa010ff, R, 0.7);
          g.effects.sphereBurst(this.position.clone().setY(this.position.y + 4), 0x8000ff, R * 0.7, 0.7);
          g.effects.flash(this.position.clone().setY(this.position.y + 5), 0xa010ff, 120, 0.8, 60);
          g.cameraRig.addShake(1.5);
          for (const al of g.combat.alliesInRadius(this.position, R)) {
            const kd = new THREE.Vector3(al.position.x - this.position.x, 0, al.position.z - this.position.z).normalize();
            g.combat.damageAlly(al, Math.round(this.dmg * 2.0), this, { knockback: 14, knockDir: kd, knockUp: 6, ...ko });
          }
          g.world.destroyNear(this.position, R, 3);
        });
        break;
      }

      // ---------------------------------------------------------- BOŞLUK DALGASI (geniş alan, zıplayarak/kaçınarak atlatılır)
      case 'voidWave': {
        const waves = this.phase === 3 ? 3 : 2;
        const speedW = 16;
        if (!a.rings) a.rings = [];
        for (let i = 0; i < waves; i++) {
          once('w' + i, 0.28 + i * 0.16, () => {
            a.rings.push({ r: 0.3, hit: false, c: this.position.clone() });
            g.effects.shockwave(this.position, 0x9a20ff, 60, (60 - this.radius) / speedW, 0.3, true);
            g.audio.play('shadow', { pitch: 0.5, volume: 0.9 });
            g.cameraRig.addShake(0.6);
          });
        }
        const pl = g.player;
        for (const r of a.rings) {
          r.r += speedW * dt;
          if (r.hit || pl.dead) continue;
          const d = Math.hypot(pl.position.x - r.c.x, pl.position.z - r.c.z);
          const grounded = pl.position.y - g.physics.groundHeight(pl.position.x, pl.position.z) < 0.7;
          if (Math.abs(d - r.r) < 1.3 && grounded) {
            r.hit = true;
            const kd = new THREE.Vector3(pl.position.x - r.c.x, 0, pl.position.z - r.c.z).normalize();
            g.combat.damageAlly(pl, Math.round(this.dmg * 1.3), this, { knockback: 9, knockDir: kd, knockUp: 4 });
          }
        }
        break;
      }

      // ---------------------------------------------------------- ÇEVRESEL YIKIM (yer yarılması)
      case 'cataclysm': {
        once('c', 0.3, () => {
          const n = 8;
          for (let i = 0; i < n; i++) {
            const pt = i === 0 ? tp.clone() : tp.clone().add(new THREE.Vector3(rand(-18, 18), 0, rand(-18, 18)));
            pt.y = g.physics.groundHeight(pt.x, pt.z);
            g.after(i * 0.22, () => {
              if (this.dead || g.zoneId !== 'lair') return;
              g.effects.telegraph({ pos: pt.clone(), radius: 4.2, dur: 1.1, color: 0xff1030 });
              g.after(1.1, () => {
                if (this.dead || g.zoneId !== 'lair') return;
                g.effects.pillar(pt.clone(), 0xff2040, 3.5, 14, 0.9);
                g.effects.debris(pt, 26, 0x2a2420, 12);
                g.effects.fire(pt, 20, 2, 6, 1.4);
                g.audio.play('explosion', { volume: 0.7, pitch: 0.6 });
                g.cameraRig.addShake(0.5);
                g.world.destroyNear(pt, 6, 2);
                g.world.addCracks(pt, 2);
                for (const al of g.combat.alliesInRadius(pt, 4.2)) g.combat.damageAlly(al, Math.round(this.dmg * 1.25), this, { knockback: 6, knockDir: new THREE.Vector3(al.position.x - pt.x, 0, al.position.z - pt.z).normalize(), knockUp: 9 });
                this.addHazard(pt.clone(), 3, 5, this.dmg * 0.22);
              });
            });
          }
        });
        break;
      }
      default: break;
    }
    if (done && this.atk === a) {
      this.atk = null;
      const base = C.cd[this.phase - 1];
      this.atkCd = base + rand(0, 0.7);
      if (a.name === 'stagger' || a.name === 'recover') this.atkCd = Math.min(this.atkCd, 0.5);
      if (this.mode === 'air' && ['strafe', 'hoverBreath', 'fireRain', 'darkOrbs', 'airMeteor'].includes(a.name)) this.atkCd = rand(1.2, 2.2) * (this.phase === 3 ? 0.7 : 1);
    }
  }

  toGround() {
    this.mode = 'ground';
    this.modeT = 0;
    this.flySpeed = 0;
    this.vy = 0;
    this.turnRate = 0;
    const P = this.view.p;
    P.flap = 0; P.glide = 0; P.legsTuck = 0; P.bodyRoll = 0; P.bodyPitch = 0; P.flapSpeed = 1;
    const every = this.C.flightEvery[this.phase - 1];
    this.airTimer = Number.isFinite(every) ? every * rand(0.85, 1.15) : Infinity;
  }

  // ------------------------------------------------------------------ Saldırı yardımcıları
  emitBreath(dt, power = 1, down = false, dirOverride = null) {
    const g = this.game;
    const v = this.view;
    const mouth = v.mouthWorld(new THREE.Vector3());
    let dir;
    if (dirOverride) dir = dirOverride.clone();
    else if (down) dir = new THREE.Vector3(Math.sin(this.facing) * 0.6, -1, Math.cos(this.facing) * 0.6).normalize();
    else { dir = v.mouthDir(new THREE.Vector3()); dir.y = Math.min(dir.y, -0.12); dir.normalize(); }
    const col = new THREE.Color(this.breathColor);
    const big = this.S > 2 ? 2.2 : 1;
    const n = Math.ceil(16 * g.effects.quality * (big > 1 ? 1.5 : 1));
    const range = (this.radius + 17 * this.S);
    for (let i = 0; i < n; i++) {
      const sp = rand(18, 30) * big;
      const jx = rand(-0.14, 0.14), jy = rand(-0.07, 0.07), jz = rand(-0.14, 0.14);
      const h = Math.random();
      g.effects.add.spawn(mouth.x, mouth.y, mouth.z, (dir.x + jx) * sp, (dir.y + jy) * sp, (dir.z + jz) * sp,
        col.r * 1.1, col.g * 0.9 + 0.25 * h, col.b * 0.8 + 0.05, rand(0.35, 0.75) * big, range / sp * rand(0.7, 1.0), -2, 0.5, 1.4);
    }
    // koyu duman (alevin içine derinlik)
    if (Math.random() < 0.5) {
      const t = mouth.clone().addScaledVector(dir, rand(4, range * 0.7));
      g.effects.smoke(t, 1, this.bossId === 'astragon' ? 0x200810 : 0x2a1a14, 2.2 * big, 1.5);
    }
    if (Math.random() < 0.25) g.effects.flash(mouth.clone().addScaledVector(dir, 6), this.breathColor, 22, 0.15, 22);
    g.cameraRig.addShake(0.05);
    // hasar: ağızdan çıkan koni içi kontrol (0.15 sn aralıklarla) – uçarken de geçerli
    this._breathTick = (this._breathTick || 0) - dt;
    if (this._breathTick <= 0) {
      this._breathTick = 0.15;
      for (const al of g.combat.alliesInRadius(mouth, range * 1.15)) {
        const to = new THREE.Vector3(al.position.x - mouth.x, al.position.y + 1 - mouth.y, al.position.z - mouth.z);
        const d = to.length();
        if (d > range * 1.1) continue;
        to.normalize();
        if (to.dot(dir) > 0.88) {
          g.combat.damageAlly(al, Math.round(this.dmg * 0.32 * power), this, { silentDodge: true });
        }
      }
      // yerde yanan alevler bırak
      if (Math.random() < 0.35) {
        const t = mouth.clone().addScaledVector(dir, rand(6, range * 0.8));
        t.y = g.physics.groundHeight(t.x, t.z);
        this.addHazard(t, 2.2 * Math.min(2, this.S), 4, this.dmg * 0.25);
      }
    }
  }

  addHazard(pos, r, dur, dps) {
    this.hazards.push({ pos, r, t: dur, dps, tick: 0 });
  }

  updateHazards(dt) {
    const g = this.game;
    for (let i = this.hazards.length - 1; i >= 0; i--) {
      const h = this.hazards[i];
      h.t -= dt;
      if (Math.random() < dt * 14 * g.effects.quality) {
        const a = Math.random() * Math.PI * 2, d = Math.random() * h.r;
        g.effects.fire(_v.set(h.pos.x + Math.cos(a) * d, h.pos.y + 0.1, h.pos.z + Math.sin(a) * d), 1, 0.2, 2, 0.7);
      }
      h.tick -= dt;
      if (h.tick <= 0) {
        h.tick = 0.5;
        for (const al of g.combat.alliesInRadius(h.pos, h.r)) g.combat.damageAlly(al, Math.round(h.dps * 0.5), this, { silentDodge: true });
      }
      if (h.t <= 0) this.hazards.splice(i, 1);
    }
  }

  /** Ağızdan belirli bir yer noktasına ateş topu (yerde uyarı halkasıyla) */
  fireballAt(point, { radius = 3.5, speed = 32 } = {}) {
    const g = this.game;
    const from = this.view.mouthWorld(new THREE.Vector3());
    const dir = point.clone().sub(from);
    const travel = dir.length() / speed;
    dir.normalize();
    const dmg = Math.round(this.dmg * 0.9);
    const col = this.breathColor;
    g.effects.telegraph({ pos: point.clone(), radius, dur: travel, color: 0xff5a20 });
    g.audio.play('fireball', { volume: 0.8, pitch: 0.7 });
    g.projectiles.spawn({
      pos: from, dir, speed, radius: 1.0, life: travel + 0.5, owner: 'enemy', color: col, size: 0.9 * (this.S > 2 ? 1.5 : 1),
      onHit: (al) => g.combat.damageAlly(al, dmg, this, { knockback: 6, knockDir: dir.clone() }),
      onExpire: (pos) => this.explodeAt(pos, col, dmg, radius),
    });
  }

  explodeAt(pos, col, dmg, radius = 3.5) {
    const g = this.game;
    g.effects.fire(pos, 24, 1.5, 4, 1.4);
    g.effects.shockwave(pos, col, radius + 0.5, 0.4);
    g.effects.flash(pos, col, 40, 0.3, 14);
    g.audio.play('explosion', { volume: 0.6 });
    for (const al of g.combat.alliesInRadius(pos, radius)) g.combat.damageAlly(al, Math.round(dmg * 0.6), this, { knockback: 5, knockDir: new THREE.Vector3(al.position.x - pos.x, 0, al.position.z - pos.z).normalize() });
    this.addHazard(pos.clone(), 2.5, 3, this.dmg * 0.2);
  }

  /** Astragon: yavaşça oyuncuya dönen karanlık enerji topu (kaçınılabilir) */
  darkOrb(target) {
    const g = this.game;
    const from = this.view.mouthWorld(new THREE.Vector3());
    const dir = target.clone().setY(target.y + 1).sub(from).normalize();
    const dmg = Math.round(this.dmg * 1.0);
    g.audio.play('shadow', { volume: 0.8, pitch: 0.6 });
    g.effects.flash(from, 0x9a20ff, 40, 0.3, 20);
    g.projectiles.spawn({
      pos: from, dir, speed: 15, radius: 1.3, life: 6, owner: 'enemy', color: 0x9a20ff, size: 1.6,
      homing: { target: this.curTarget || g.player, turn: this.phase === 3 ? 1.1 : 0.8 },
      onHit: (al) => g.combat.damageAlly(al, dmg, this, { knockback: 8, knockDir: dir.clone(), knockUp: 3 }),
      onExpire: (pos) => {
        g.effects.sphereBurst(pos, 0x8000ff, 4, 0.5);
        g.effects.shockwave(pos, 0x9a20ff, 4.5, 0.45);
        g.audio.play('explosion', { volume: 0.6, pitch: 0.6 });
        for (const al of g.combat.alliesInRadius(pos, 4)) g.combat.damageAlly(al, Math.round(dmg * 0.6), this, { knockback: 6, knockDir: new THREE.Vector3(al.position.x - pos.x, 0, al.position.z - pos.z).normalize() });
      },
    });
  }

  meteorRain(tp, count) {
    const g = this.game;
    for (let i = 0; i < count; i++) {
      const delay = i * 0.18;
      const target = tp.clone().add(new THREE.Vector3(rand(-14, 14), 0, rand(-14, 14)));
      if (i === 0) target.copy(tp);
      target.y = g.physics.groundHeight(target.x, target.z);
      g.after(delay, () => {
        if (this.dead || g.zoneId !== 'lair') return;
        g.effects.telegraph({ pos: target, radius: 4, dur: 1.3, color: 0xff2a10 });
        const start = target.clone().add(new THREE.Vector3(rand(-10, 10), 45, rand(-10, 10)));
        const dir = target.clone().sub(start).normalize();
        g.after(0.3, () => {
          if (g.zoneId !== 'lair') return;
          g.projectiles.spawn({
            pos: start, dir, speed: 45, radius: 1.2, life: 3, owner: 'enemy', color: 0xff3a10, size: 1.3, kind: 'meteor',
            onHit: () => {},
            onExpire: (pos) => {
              g.effects.fire(pos, 30, 2, 5, 1.6);
              g.effects.debris(pos, 20, 0x2a2420, 9);
              g.effects.shockwave(pos, 0xff5020, 4.5, 0.45);
              g.effects.flash(pos.clone().setY(pos.y + 2), 0xff4010, 50, 0.4, 18);
              g.cameraRig.addShake(0.5);
              g.audio.play('explosion', { volume: 0.7 });
              for (const al of g.combat.alliesInRadius(pos, 4.2)) g.combat.damageAlly(al, Math.round(this.dmg * 1.1), this, { knockback: 8, knockDir: new THREE.Vector3(al.position.x - pos.x, 0, al.position.z - pos.z).normalize(), knockUp: 5 });
              g.world.destroyNear(pos, 5, 1);
              this.addHazard(pos.clone(), 3, 4, this.dmg * 0.2);
            },
          });
        });
      });
    }
  }

  // ------------------------------------------------------------------ Ölüm
  die(opts) {
    if (this.dead) return;
    this.dead = true;
    this.targetable = false;
    this.atk = null;
    this.deathT = 0;
    this.hazards.length = 0;
    this.view.play('death', { duration: 3, hold: true });
    this.game.audio.play('roar', { pitch: 0.4, volume: 1 });
    // aşama atmosferini bölgenin normaline döndür
    if (this.game.zoneDef) this.game.world.shiftAtmosphere(this.game.zoneDef.atmosphere, 6);
    this.game.events.emit('enemyKilled', this, 'player');
    this.game.events.emit('bossDefeated', this);
  }

  updateDeath(dt) {
    const g = this.game;
    this.deathT += dt;
    const gh = g.physics.groundHeight(this.position.x, this.position.z);
    if (this.position.y > gh) {
      this.position.y = Math.max(gh, this.position.y - dt * 14);
      if (this.position.y === gh) {
        g.effects.debris(this.position, 50, 0x3a3028, 14);
        g.cameraRig.addShake(1.5);
        g.audio.play('slam', { pitch: 0.4 });
      }
    }
    const P = this.view.p;
    P.flap = 0; P.glide = 0; P.legsTuck = 0; P.bodyRoll = 0; P.bodyPitch = 0;
    this.root.position.copy(this.position);
    this.view.update(dt);
    if (Math.random() < dt * 10) g.effects.darkSmoke(this.position.clone().add(new THREE.Vector3(rand(-4, 4), 0, rand(-4, 4))), 2, 2);
  }

  dispose() {
    this.root.parent && this.root.parent.remove(this.root);
    disposeObject(this.root);
    this.shadow.parent && this.shadow.parent.remove(this.shadow);
    this.shadow.geometry.dispose();
    this.shadow.material.dispose();
  }
}

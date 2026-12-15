// Ejderha bossları: VYRAX (Kızıl Fırtına) ve ASTRAGON (Kadim Kara Ejderha).
// Yerde: ısırık, kuyruk savurma, kanat darbesi, yer sarsma, ateş nefesi
// Havada: daire çizme, ateş topu yaylımı, alçak geçişte nefes, iniş darbesi
// Astragon ek: meteor yağmuru, karanlık nova, çevresel yıkım, oyuncu
// davranışına uyum sağlayan saldırı seçimi (uzak/yakın/kaçınma eğilimi).
import * as THREE from 'three';
import { Combatant } from '../enemies/enemy.js';
import { createVyrax, createAstragon } from './dragonModel.js';
import { BOSSES } from '../config.js';
import { rand, clamp, lerpAngle, wrapAngle, pick, disposeObject } from '../core/utils.js';

const _v = new THREE.Vector3();
const _w = new THREE.Vector3();

export class DragonBoss extends Combatant {
  constructor(game, id, pos) {
    super(game);
    const B = BOSSES[id];
    this.bossId = id;
    this.B = B;
    this.isBoss = true;
    this.isDragon = true;
    this.name = B.name;
    this.title = B.title;
    this.level = id === 'astragon' ? 20 : 15;
    const l = this.level - 1;
    this.maxHp = this.hp = Math.round(B.hp * (1 + 0.28 * l));
    this.dmg = Math.round(B.dmg * (1 + 0.14 * l));
    this.def = B.def;
    this.xp = B.xp;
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
    this.airTimer = 0;
    this.modeT = 0;
    this.hazards = [];
    this.staggerDmg = 0;
    this.staggerWindow = 0;
    this.metrics = { far: 0, near: 0, dodges: 0, total: 0, style: 'balanced' };
    this._lastPlayerState = null;
    this.flyH = this.S * 8;
    this.root.position.copy(this.position);
    this.root.rotation.y = this.facing;
    this.auraT = 0;
    game.scene.add(this.root);
  }

  get breathColor() {
    return this.bossId === 'astragon' ? 0xff2a40 : 0xff6a20;
  }

  wake() {
    if (this.mode !== 'dormant') return;
    this.mode = 'ground';
    this.atkCd = 1.5;
  }

  onDamaged(amount) {
    this.staggerDmg += amount;
    if (this.staggerWindow <= 0) this.staggerWindow = 5;
    if (this.mode === 'ground' && this.staggerDmg > this.maxHp * 0.07 && !this.atk) {
      this.staggerDmg = 0;
      this.startAttack('stagger');
    }
  }

  // ------------------------------------------------------------------ Ana döngü
  update(dt) {
    const g = this.game;
    this.updateStatus(dt);
    this.modeT += dt;
    this.staggerWindow -= dt;
    if (this.staggerWindow <= 0) this.staggerDmg = 0;
    const view = this.view;
    const P = view.p || {};
    this.updateHazards(dt);
    if (this.dead) {
      this.updateDeath(dt);
      return;
    }
    if (this.mode === 'dormant') {
      P.flap = 0; P.walk = 0;
      view.update(dt);
      return;
    }
    this.trackBehaviour(dt);
    this.checkPhase();
    const target = g.player;
    const tp = target.position;
    const dx = tp.x - this.position.x, dz = tp.z - this.position.z;
    const dist = Math.hypot(dx, dz);
    const angTo = Math.atan2(dx, dz);
    const rel = wrapAngle(angTo - this.facing);
    this.atkCd -= dt;
    this.airTimer -= dt;

    // Astragon karanlık aura
    if (this.bossId === 'astragon') {
      this.auraT += dt;
      if (Math.random() < dt * 20) g.effects.darkSmoke(_v.set(this.position.x + rand(-6, 6), this.position.y + rand(0, 4), this.position.z + rand(-6, 6)), 1, 2.2);
      if (Math.random() < dt * 12) g.effects.add.spawn(this.position.x + rand(-7, 7), this.position.y + rand(1, 8), this.position.z + rand(-7, 7), 0, 1.5, 0, 2.2, 0.15, 0.25, rand(0.3, 0.7), 1.2, -0.5, 0.5, 0.5);
    }

    if (this.atk) {
      this.updateAttack(dt, tp, dist, rel);
    } else if (this.mode === 'ground') {
      // boyun oyuncuya baksın
      P.neckYaw = clamp(rel, -1, 1) * 0.8;
      P.neckPitch = 0;
      P.flap = 0;
      const meleeR = this.radius + 3.5 * this.S;
      let walk = 0;
      if (Math.abs(rel) > 0.35 || dist > meleeR) {
        this.facing = lerpAngle(this.facing, angTo, 1 - Math.exp(-dt * (this.phase === 3 ? 2.2 : 1.5)));
      }
      if (dist > meleeR * 0.9) {
        const sp = this.speed * (dist > 30 ? 1.2 : 0.7) * (this.phase === 3 ? 1.2 : 1);
        this.position.x += Math.sin(this.facing) * sp * dt;
        this.position.z += Math.cos(this.facing) * sp * dt;
        walk = clamp(sp / this.speed, 0, 1);
      }
      P.walk = walk;
      if (this.atkCd <= 0) this.chooseGroundAttack(dist, rel);
    } else if (this.mode === 'air') {
      this.updateAir(dt, tp, dist);
    }

    // zemin / sınır
    const gh = g.physics.groundHeight(this.position.x, this.position.z);
    if (this.mode === 'ground' || this.mode === 'dormant') this.position.y = gh;
    const lim = g.physics.half - this.radius - 4;
    this.position.x = clamp(this.position.x, -lim, lim);
    this.position.z = clamp(this.position.z, -lim, lim);
    // oyuncuyu gövdeden it
    if (this.mode === 'ground' && !target.dead) {
      const pdx = tp.x - this.position.x, pdz = tp.z - this.position.z;
      const pd = Math.hypot(pdx, pdz);
      const rr = this.radius * 0.85 + target.radius;
      if (pd < rr && pd > 0.01) {
        target.position.x = this.position.x + (pdx / pd) * rr;
        target.position.z = this.position.z + (pdz / pd) * rr;
      }
    }
    this.flyingLow = this.position.y - gh < 4;
    this.root.position.copy(this.position);
    this.root.rotation.y = this.facing;
    view.update(dt);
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
    if (next > this.phase) {
      this.phase = next;
      const msgs = this.bossId === 'astragon'
        ? { 2: 'ASTRAGON göklere yükseliyor! Yuva parçalanıyor!', 3: 'ASTRAGON ÖFKELENDİ — Kadim karanlık serbest kaldı!' }
        : { 2: 'VYRAX havalanıyor!', 3: 'VYRAX öfkeyle kükrüyor!' };
      g.ui.bossPhase(msgs[next]);
      g.audio.play('roar', { pitch: this.bossId === 'astragon' ? 0.55 : 0.8, volume: 1 });
      g.cameraRig.addShake(1.2);
      if (this.bossId === 'astragon') {
        g.world.destroyNear(this.position, 60, 3);
        g.world.addCracks(this.position, 8);
        g.effects.pillar(this.position.clone(), 0xff1030, 8, 40, 2.5);
      }
      if (this.mode === 'ground' && !this.atk) this.startAttack(next === 2 ? 'takeoff' : 'roar');
      if (next === 3 && this.bossId === 'astragon') this.speed *= 1.25;
    }
  }

  // ------------------------------------------------------------------ Saldırı seçimi
  chooseGroundAttack(dist, rel) {
    const S = this.S;
    const front = Math.abs(rel) < 0.7;
    const W = {};
    const close = dist < this.radius + 4.5 * S;
    if (front && close) W.bite = 3;
    if (!front && dist < this.radius + 7 * S) W.tail = 4;
    if (close) { W.stomp = 1.5; W.wing = 1.2; }
    if (front && dist > this.radius + 1 && dist < this.radius + 16 * S) W.breath = 2.2;
    if (this.phase >= 2 && this.airTimer <= 0) W.takeoff = 2.5;
    if (this.bossId === 'astragon') {
      if (this.phase >= 2) W.meteor = 1.6;
      if (this.phase >= 3) W.nova = 1.8;
      const st = this.metrics.style;
      if (st === 'ranged') { W.breath = (W.breath || 1) * 2; W.meteor = (W.meteor || 0.6) * 2; W.takeoff = (W.takeoff || 0) + 1.2; }
      if (st === 'melee') { W.tail = (W.tail || 1) * 2; W.stomp = (W.stomp || 1) * 2; W.nova = (W.nova || 0) * 1.6 + (this.phase >= 2 ? 1 : 0); }
      if (st === 'evasive') { W.meteor = (W.meteor || 0.8) * 2.2; W.breath = (W.breath || 0.5) * 1.4; }
    }
    if (dist > this.radius + 22 * S && this.phase >= 2) W.takeoff = (W.takeoff || 0) + 3;
    const keys = Object.keys(W);
    if (!keys.length) return;
    let r = Math.random() * keys.reduce((s, k) => s + W[k], 0);
    for (const k of keys) { r -= W[k]; if (r <= 0) { this.startAttack(k); return; } }
  }

  startAttack(name) {
    const g = this.game;
    const S = this.S;
    const speed = this.phase === 3 ? 0.8 : 1;
    const durs = { bite: 1.1, tail: 1.6, wing: 1.3, stomp: 1.6, breath: 3.2, roar: 2.2, takeoff: 1.8, meteor: 2.6, nova: 2.6, stagger: 2.4, land: 1.6, fireballs: 2.6, strafe: 4.2 };
    const dur = (durs[name] || 1.2) * (name === 'stagger' || name === 'roar' ? 1 : speed);
    this.atk = { name, t: 0, dur, hitDone: false, step: 0 };
    const v = this.view;
    const fwd = _v.set(Math.sin(this.facing), 0, Math.cos(this.facing));
    switch (name) {
      case 'bite': v.play('bite', { duration: dur }); break;
      case 'tail':
        v.play('tail', { duration: dur });
        g.effects.telegraph({ pos: this.position.clone(), radius: this.radius + 6.5 * S, dur: dur * 0.4, color: 0xff4020 });
        break;
      case 'wing':
        v.play('wing', { duration: dur });
        g.effects.telegraph({ pos: this.position.clone(), radius: this.radius + 4 * S, dur: dur * 0.45, color: 0xffa040 });
        break;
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
        break;
      case 'meteor':
        v.play('roar', { duration: dur * 0.6 });
        g.audio.play('roar', { pitch: 0.5 });
        g.ui.toast('Gökyüzü yanıyor — meteorlar düşüyor!', 'danger');
        break;
      case 'nova':
        v.play('charge', { duration: dur * 0.6 });
        g.effects.telegraph({ pos: this.position.clone(), radius: this.radius + 14, dur: dur * 0.6, color: 0xa010ff });
        g.ui.toast('Karanlık Nova! Patlama anında kaçın (Shift)!', 'danger');
        break;
      case 'stagger':
        v.play('hit', { duration: dur });
        g.ui.floating.spawn('SERSEMLEDİ', _v.copy(this.position).setY(this.position.y + this.height), 'perfect');
        break;
      case 'land':
        v.play('land', { duration: dur });
        break;
      case 'fireballs':
        v.play('charge', { duration: dur * 0.3 });
        break;
      case 'strafe': break;
      default: break;
    }
  }

  // ------------------------------------------------------------------ Saldırı güncellemesi
  updateAttack(dt, tp, dist, rel) {
    const g = this.game;
    const a = this.atk;
    const S = this.S;
    const v = this.view;
    const P = v.p;
    a.t += dt;
    const p = a.t / a.dur;
    P.walk = 0;
    const fwd = new THREE.Vector3(Math.sin(this.facing), 0, Math.cos(this.facing));
    const once = (key, at, fn) => { if (!a[key] && p >= at) { a[key] = true; fn(); } };
    switch (a.name) {
      case 'bite': {
        if (p < 0.4) this.facing = lerpAngle(this.facing, Math.atan2(tp.x - this.position.x, tp.z - this.position.z), 1 - Math.exp(-dt * 3));
        P.neckYaw = clamp(rel, -0.8, 0.8) * 0.5;
        once('hit', 0.55, () => {
          const head = v.head.getWorldPosition(new THREE.Vector3());
          g.audio.play('bite', { volume: 0.9, pitch: 0.7 });
          for (const al of g.combat.alliesInRadius(head, 3.2 * S * 0.8)) g.combat.damageAlly(al, Math.round(this.dmg * 1.3), this, { knockback: 6, knockDir: fwd });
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
            g.combat.damageAlly(al, Math.round(this.dmg * 1.2), this, { knockback: 12, knockDir: kd, knockUp: 5 });
          }
          const tip = v.tailTip.getWorldPosition(new THREE.Vector3());
          tip.y = g.physics.groundHeight(tip.x, tip.z);
          g.effects.debris(tip, 12, 0x3a3430, 6);
        });
        break;
      }
      case 'wing': {
        once('hit', 0.5, () => {
          g.audio.play('wing', { volume: 1, pitch: 0.5 });
          g.effects.shockwave(this.position, 0xd8c8a0, this.radius + 4 * S, 0.5);
          g.effects.smoke(this.position, 16, 0x7a7060, 3, 2);
          g.cameraRig.addShake(0.5);
          for (const al of g.combat.alliesInRadius(this.position, this.radius + 4 * S)) {
            const kd = new THREE.Vector3(al.position.x - this.position.x, 0, al.position.z - this.position.z).normalize();
            g.combat.damageAlly(al, Math.round(this.dmg * 0.7), this, { knockback: 16, knockDir: kd, knockUp: 4 });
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
      case 'takeoff': {
        P.flap = clamp(p * 1.5, 0, 1);
        P.legsTuck = p;
        const gh = g.physics.groundHeight(this.position.x, this.position.z);
        this.position.y = gh + this.flyH * Math.pow(clamp((p - 0.2) / 0.8, 0, 1), 1.5);
        if (p > 0.15 && p < 0.6 && Math.random() < 0.6) g.effects.smoke(_v.copy(this.position).setY(gh), 3, 0x7a7060, 3, 2);
        once('gust', 0.25, () => {
          g.cameraRig.addShake(0.6);
          for (const al of g.combat.alliesInRadius(this.position, this.radius + 6)) {
            const kd = new THREE.Vector3(al.position.x - this.position.x, 0, al.position.z - this.position.z).normalize();
            g.combat.damageAlly(al, 1, this, { knockback: 10, knockDir: kd, silentDodge: true });
          }
        });
        if (p >= 1) {
          this.mode = 'air';
          this.modeT = 0;
          this.airPlan = this.bossId === 'astragon' ? ['fireballs', 'strafe', 'meteor', 'fireballs'] : ['fireballs', 'strafe', 'fireballs'];
          if (this.metrics.style === 'ranged') this.airPlan.push('strafe');
        }
        break;
      }
      case 'land': {
        const gh = g.physics.groundHeight(this.position.x, this.position.z);
        this.position.y = gh + this.flyH * (1 - clamp(p / 0.7, 0, 1)) ** 2;
        P.flap = 1 - clamp((p - 0.5) / 0.5, 0, 1);
        P.legsTuck = 1 - clamp(p / 0.6, 0, 1);
        once('hit', 0.7, () => {
          g.audio.play('slam', { volume: 1, pitch: 0.5 });
          g.effects.shockwave(this.position, 0xffa050, this.radius + 7, 0.6);
          g.effects.debris(this.position, 40, 0x3a3028, 12);
          g.cameraRig.addShake(1.3);
          for (const al of g.combat.alliesInRadius(this.position, this.radius + 7)) {
            const kd = new THREE.Vector3(al.position.x - this.position.x, 0, al.position.z - this.position.z).normalize();
            g.combat.damageAlly(al, Math.round(this.dmg * 1.4), this, { knockback: 12, knockDir: kd, knockUp: 6 });
          }
          if (this.bossId === 'astragon') { g.world.destroyNear(this.position, this.radius + 12, 2); g.world.addCracks(this.position, 4); }
        });
        if (p >= 1) { this.mode = 'ground'; this.airTimer = this.phase === 3 ? 14 : 22; }
        break;
      }
      case 'meteor': {
        once('m1', 0.35, () => this.meteorRain(tp, this.phase === 3 ? 14 : 10));
        break;
      }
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
            g.combat.damageAlly(al, Math.round(this.dmg * 2.0), this, { knockback: 14, knockDir: kd, knockUp: 6 });
          }
          g.world.destroyNear(this.position, R, 3);
        });
        break;
      }
      case 'stagger': break;
      case 'fireballs': {
        this.hover(dt, tp);
        const n = this.phase === 3 ? 6 : 4;
        const shot = Math.floor((p - 0.3) / 0.6 * n);
        if (p > 0.3 && shot >= a.step && a.step < n) {
          a.step++;
          this.fireball(tp);
        }
        break;
      }
      case 'strafe': {
        // hedef üzerinden alçak geçiş, aşağı doğru nefes
        if (!a.path) {
          const dir = new THREE.Vector3(tp.x - this.position.x, 0, tp.z - this.position.z).normalize();
          a.from = this.position.clone();
          a.to = tp.clone().addScaledVector(dir, 30);
          a.path = dir;
          const lim = g.physics.half - 10;
          a.to.x = clamp(a.to.x, -lim, lim); a.to.z = clamp(a.to.z, -lim, lim);
          g.effects.telegraph({ pos: tp.clone().addScaledVector(dir, -14), shape: 'rect', width: 8 * (this.S / 1.15), length: 34, angle: Math.atan2(dir.x, dir.z), dur: a.dur * 0.35, color: this.breathColor });
          g.audio.play('roar', { pitch: 0.9, volume: 0.6 });
        }
        const k = clamp((p - 0.15) / 0.8, 0, 1);
        const pos = a.from.clone().lerp(a.to, k);
        const gh = g.physics.groundHeight(pos.x, pos.z);
        this.position.x = pos.x; this.position.z = pos.z;
        this.position.y = gh + this.flyH * (0.6 + 0.4 * Math.abs(k - 0.5) * 2);
        this.facing = lerpAngle(this.facing, Math.atan2(a.path.x, a.path.z), 1 - Math.exp(-dt * 4));
        P.neckPitch = 0.6;
        P.flap = 1;
        if (k > 0.2 && k < 0.85) {
          if (!a.started) { a.started = true; v.play('breath', { duration: a.dur * 0.6 }); g.audio.play('breath', { volume: 1 }); }
          this.emitBreath(dt, 0.8, true);
        }
        break;
      }
      default: break;
    }
    if (a.t >= a.dur) {
      this.atk = null;
      const base = this.phase === 3 ? 0.6 : this.phase === 2 ? 0.9 : 1.3;
      this.atkCd = base + rand(0, 0.8);
      if (this.mode === 'air' && a.name !== 'takeoff' && this.airPlan && this.airPlan.length === 0) this.startAttack('land');
    }
  }

  hover(dt, tp) {
    const g = this.game;
    this._orbit = (this._orbit ?? Math.atan2(this.position.x - tp.x, this.position.z - tp.z)) + dt * 0.35;
    const R = 26 + this.radius;
    const want = _w.set(tp.x + Math.sin(this._orbit) * R, 0, tp.z + Math.cos(this._orbit) * R);
    const k = 1 - Math.exp(-dt * 0.9);
    this.position.x += (want.x - this.position.x) * k;
    this.position.z += (want.z - this.position.z) * k;
    const gh = g.physics.groundHeight(this.position.x, this.position.z);
    this.position.y += (gh + this.flyH - this.position.y) * (1 - Math.exp(-dt * 2));
    this.facing = lerpAngle(this.facing, Math.atan2(tp.x - this.position.x, tp.z - this.position.z), 1 - Math.exp(-dt * 3));
    this.view.p.flap = 1;
    this.view.p.legsTuck = 1;
    this.view.p.neckPitch = 0.35;
  }

  updateAir(dt, tp) {
    this.hover(dt, tp);
    if (this.atkCd > 0) return;
    if (this.airPlan && this.airPlan.length) this.startAttack(this.airPlan.shift());
    else this.startAttack('land');
  }

  // ------------------------------------------------------------------ Saldırı yardımcıları
  emitBreath(dt, power = 1, down = false) {
    const g = this.game;
    const v = this.view;
    const mouth = v.mouthWorld(new THREE.Vector3());
    const dir = down ? new THREE.Vector3(Math.sin(this.facing) * 0.6, -1, Math.cos(this.facing) * 0.6).normalize() : v.mouthDir(new THREE.Vector3());
    if (!down) { dir.y = Math.min(dir.y, -0.12); dir.normalize(); }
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
    // hasar: koni içi kontrol (0.15 sn aralıklarla)
    this._breathTick = (this._breathTick || 0) - dt;
    if (this._breathTick <= 0) {
      this._breathTick = 0.15;
      for (const al of g.combat.alliesInRadius(this.position, range + this.radius)) {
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

  fireball(tp) {
    const g = this.game;
    const from = this.view.mouthWorld(new THREE.Vector3());
    const aim = tp.clone().setY(tp.y + 0.5).add(new THREE.Vector3(rand(-2, 2), 0, rand(-2, 2)));
    const dir = aim.sub(from).normalize();
    const dmg = Math.round(this.dmg * 0.9);
    const col = this.breathColor;
    g.audio.play('fireball', { volume: 0.8, pitch: 0.7 });
    g.projectiles.spawn({
      pos: from, dir, speed: 30, radius: 1.0, life: 4, owner: 'enemy', color: col, size: 0.9 * (this.S > 2 ? 1.5 : 1),
      onHit: (al) => g.combat.damageAlly(al, dmg, this, { knockback: 6, knockDir: dir.clone() }),
      onExpire: (pos) => {
        g.effects.fire(pos, 24, 1.5, 4, 1.4);
        g.effects.shockwave(pos, col, 4, 0.4);
        g.effects.flash(pos, col, 40, 0.3, 14);
        g.audio.play('explosion', { volume: 0.6 });
        for (const al of g.combat.alliesInRadius(pos, 3.5)) g.combat.damageAlly(al, Math.round(dmg * 0.6), this, { knockback: 5, knockDir: new THREE.Vector3(al.position.x - pos.x, 0, al.position.z - pos.z).normalize() });
        this.addHazard(pos.clone(), 2.5, 3, this.dmg * 0.2);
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
    this.view.p.flap = 0;
    this.view.p.legsTuck = 0;
    this.root.position.copy(this.position);
    this.view.update(dt);
    if (Math.random() < dt * 10) g.effects.darkSmoke(this.position.clone().add(new THREE.Vector3(rand(-4, 4), 0, rand(-4, 4))), 2, 2);
  }

  dispose() {
    this.root.parent && this.root.parent.remove(this.root);
    disposeObject(this.root);
  }
}

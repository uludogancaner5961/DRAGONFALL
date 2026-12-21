// Oyuncu denetleyicisi: hareket, zıplama, kaçınma, kombo saldırılar,
// ağır saldırı, yetenek kullanımı, hasar alma, ölüm.
import * as THREE from 'three';
import { createKnight } from './playerModel.js';
import { clamp, lerp, lerpAngle, wrapAngle, rand } from '../core/utils.js';

const GRAVITY = 26;
const JUMP_V = 9.2;
const RUN_SPEED = 7.2;
const WALK_SPEED = 2.6;

const COMBO = [
  { anim: 'attack1', dur: 0.5, hit: [0.3, 0.58], range: 3.0, arc: 2.5, mult: 1.0, lunge: [0.12, 0.5, 4.2], shake: 0.15 },
  { anim: 'attack2', dur: 0.56, hit: [0.36, 0.6], range: 3.1, arc: 1.7, mult: 1.15, lunge: [0.2, 0.52, 5.0], shake: 0.2 },
  { anim: 'attack3', dur: 0.74, hit: [0.2, 0.7], range: 3.2, arc: 6.3, mult: 1.6, lunge: [0.1, 0.6, 3.4], shake: 0.3 },
];
const HEAVY = { anim: 'heavy', dur: 0.95, hit: [0.54, 0.62], range: 3.5, arc: 2.3, mult: 2.4, lunge: [0.3, 0.56, 3.5], shock: { radius: 3.4, mult: 1.0 } };

export class Player {
  constructor(game) {
    this.game = game;
    this.isPlayer = true;
    this.radius = 0.42;
    this.height = 1.85;
    this.lockHeight = 1.6;
    this.position = new THREE.Vector3();
    this.velocity = new THREE.Vector3();
    this.facing = 0;
    this.onGround = true;
    this.state = 'normal';
    this.stateTime = 0;
    this.comboIndex = 0;
    this.comboTimer = 0;
    this.queued = null;
    this.hitSet = new Set();
    this.invulnerable = 0;
    this.dodgeCd = 0;
    this.hp = 100;
    this.mp = 50;
    this.dead = false;
    this.poison = null;
    this.speedNow = 0;
    this.stepTimer = 0;
    this.perfectDodgeUsed = false;
    this.def = 0;

    // Görünüm: GLB varsa onu kullan, yoksa prosedürel şövalye
    this.view = game.assets.createCharacter('player') || createKnight();
    this.root = new THREE.Group();
    this.root.add(this.view.root);
    this.trail = game.effects.createTrail();
    this._v = new THREE.Vector3();
    this._f = new THREE.Vector3();
    this._r = new THREE.Vector3();
  }

  get maxHp() { return this.game.stats.derived.maxHp; }
  get maxMp() { return this.game.stats.derived.maxMp; }

  onStatsChanged(d) {
    this.hp = Math.min(this.hp, d.maxHp);
    this.mp = Math.min(this.mp, d.maxMp);
  }

  setWeaponLook(rarity) {
    if (this.view.setWeaponLook) this.view.setWeaponLook(rarity);
  }

  spawn(pos, facing = 0) {
    this.position.copy(pos);
    this.position.y = this.game.physics.groundHeight(pos.x, pos.z);
    this.velocity.set(0, 0, 0);
    this.facing = facing;
    this.state = 'normal';
    this.dead = false;
    this.invulnerable = 1.0;
    this.poison = null;
    this.trail.clear();
    this.view.play('idle');
    this.root.position.copy(this.position);
    this.root.rotation.y = facing;
    this.game.scene.add(this.root);
  }

  fullRestore() {
    this.hp = this.maxHp;
    this.mp = this.maxMp;
  }

  heal(amount, silent = false) {
    if (this.dead) return;
    const before = this.hp;
    this.hp = Math.min(this.maxHp, this.hp + amount);
    if (!silent && this.hp - before >= 1) this.game.ui.floating.spawn(`+${Math.round(this.hp - before)}`, this._v.copy(this.position).setY(this.position.y + 2.1), 'heal');
  }

  // ------------------------------------------------------------------ Hasar
  takeDamage(amount, opts = {}) {
    if (this.dead || this.game.godMode) return;
    this.hp -= amount;
    const g = this.game;
    g.ui.floating.spawn(`-${amount}`, this._v.copy(this.position).setY(this.position.y + 1.9), 'hurt');
    g.effects.blood(this._v.copy(this.position).setY(this.position.y + 1.2), 0x7a0a0a, 10);
    g.cameraRig.addShake(0.35 + Math.min(0.6, amount / this.maxHp));
    g.ui.hurtFlash(Math.min(1, amount / this.maxHp * 4));
    g.audio.play('playerHurt', { volume: 0.8 });
    if (opts.poison) {
      this.poison = { dps: opts.poison.dps, t: opts.poison.dur };
    }
    if (opts.knockback) {
      const dir = opts.knockDir || this._v.set(Math.sin(this.facing + Math.PI), 0, Math.cos(this.facing + Math.PI));
      this.velocity.x += dir.x * opts.knockback;
      this.velocity.z += dir.z * opts.knockback;
      if (opts.knockUp) { this.velocity.y = opts.knockUp; this.onGround = false; }
    }
    if (this.hp <= 0) {
      this.hp = 0;
      this.die();
      return;
    }
    // sersemleme: büyük darbeler saldırıyı keser
    const stagger = amount > this.maxHp * 0.08 || opts.knockback > 6;
    // opts.interrupt: boss karşı saldırısı ağır vuruşu ve büyüyü de keser
    if (stagger && this.state !== 'dodge' && (opts.interrupt || (this.state !== 'heavy' && this.state !== 'cast'))) {
      this.setState('hit');
      this.view.play('hit', { duration: 0.38, once: true });
    }
  }

  // ------------------------------------------------------------------ Çevrimiçi PvP (sunucu yetkili)
  /** Sunucunun hesapladığı hasarın görsel/işitsel geri bildirimi; can değeri sunucudan gelir */
  pvpHurt(amount, crit, hpNow) {
    if (this.dead) return;
    const g = this.game;
    this.hp = Math.max(0, hpNow);
    g.ui.floating.spawn(crit ? `-${amount}!` : `-${amount}`, this._v.copy(this.position).setY(this.position.y + 1.9), 'hurt');
    g.effects.blood(this._v.copy(this.position).setY(this.position.y + 1.2), 0x7a0a0a, crit ? 14 : 9);
    g.cameraRig.addShake(0.3 + Math.min(0.5, amount / this.maxHp));
    g.ui.hurtFlash(Math.min(1, amount / this.maxHp * 4));
    g.audio.play('playerHurt', { volume: 0.8 });
    if (amount > this.maxHp * 0.1 && this.state !== 'heavy' && this.state !== 'cast' && this.state !== 'dodge' && this.hp > 0) {
      this.setState('hit');
      this.view.play('hit', { duration: 0.38, once: true });
    }
  }

  /** PvP ölümü: PvE ölüm akışı (altın kaybı, ölüm ekranı) ÇALIŞMAZ */
  pvpDie(instant = false) {
    if (this.dead) return;
    this.dead = true;
    this.hp = 0;
    this.setState('dead');
    this.view.play('death', { duration: instant ? 0.01 : 1.4, once: true, hold: true });
    this.trail.clear();
    this.game.cameraRig.lockTarget = null;
    if (!instant) this.game.audio.play('playerDeath');
  }

  pvpRevive(pos, facing = 0) {
    this.dead = false;
    this.spawn(pos, facing);
    this.game.effects.pillar(this.position.clone(), 0x9fd8ff, 1.2, 8, 1.2);
  }

  die() {
    this.dead = true;
    this.setState('dead');
    this.view.play('death', { duration: 1.4, once: true, hold: true });
    this.trail.clear();
    this.game.audio.play('playerDeath');
    this.game.events.emit('playerDied');
  }

  onPerfectDodge() {
    if (this.perfectDodgeUsed) return;
    this.perfectDodgeUsed = true;
    const g = this.game;
    g.slowMo(0.35, 0.45);
    this.mp = Math.min(this.maxMp, this.mp + this.maxMp * 0.12);
    g.ui.floating.spawn('MÜKEMMEL KAÇINMA', this._v.copy(this.position).setY(this.position.y + 2.4), 'perfect');
    g.effects.magic(this._v.copy(this.position).setY(this.position.y + 1), 0x9fd8ff, 24, 4);
  }

  setState(s) {
    this.state = s;
    this.stateTime = 0;
    this.hitSet.clear();
  }

  // ------------------------------------------------------------------ Güncelleme
  update(dt) {
    const g = this.game;
    const input = g.input;
    const d = g.stats.derived;
    this.stateTime += dt;
    this.invulnerable = Math.max(0, this.invulnerable - dt);
    this.dodgeCd = Math.max(0, this.dodgeCd - dt);
    this.comboTimer = Math.max(0, this.comboTimer - dt);
    if (this.comboTimer <= 0 && this.state === 'normal') this.comboIndex = 0;

    const online = g.online;
    if (!this.dead && !(online && online.authoritative)) {
      // yenilenme (çevrimiçi şehir/PvP/düelloda can ve mana sunucudan gelir)
      this.mp = Math.min(this.maxMp, this.mp + d.mpRegen * dt);
      if (!g.inCombat) this.hp = Math.min(this.maxHp, this.hp + d.hpRegen * dt * 4);
      else this.hp = Math.min(this.maxHp, this.hp + d.hpRegen * dt);
      if (this.poison) {
        this.poison.t -= dt;
        const dmg = this.poison.dps * dt * (this.maxHp * 0.01) * 4;
        this.hp -= dmg;
        if (Math.random() < dt * 6) g.effects.magic(this._v.copy(this.position).setY(this.position.y + 1.2), 0x6aff4a, 2, 0.8, 0.2, 0.6);
        if (this.hp <= 0) { this.hp = 0; this.die(); }
        if (this.poison && this.poison.t <= 0) this.poison = null;
      }
    }

    const controls = input.enabled && !this.dead && !g.cinematic && !(online && online.frozen);
    const mv = controls ? input.moveVector() : { x: 0, y: 0, analog: false };
    const cam = g.cameraRig;
    const fwd = cam.forward(this._f), right = cam.right(this._r);
    const wish = this._v.set(fwd.x * mv.y + right.x * mv.x, 0, fwd.z * mv.y + right.z * mv.x);
    const wishLen = Math.min(1, wish.length());
    if (wishLen > 0.001) wish.divideScalar(wish.length());

    const lock = cam.lockTarget;
    // ------------------------------------------------ Eylem girdileri
    if (controls) {
      if (input.pressed('attack')) this.queued = 'attack';
      if (input.pressed('heavy')) this.queued = 'heavy';
      if (input.pressed('dodge')) this.queued = 'dodge';
      for (let i = 0; i < 3; i++) if (input.pressed('skill' + (i + 1))) this.queued = 'skill' + i;
      if (input.pressed('jump') && this.onGround && this.state === 'normal') {
        this.velocity.y = JUMP_V;
        this.onGround = false;
        g.audio.play('jump', { volume: 0.4 });
      }
      if (input.pressed('potionHp')) g.inventory.usePotion('hp_potion');
      if (input.pressed('potionMp')) g.inventory.usePotion('mp_potion');
    }

    // Kuyruktaki eylemi uygun zamanda başlat
    const canAct = this.state === 'normal' || this.state === 'hit' && this.stateTime > 0.25;
    const inAttack = this.state === 'attack';
    const atkDef = inAttack ? COMBO[this.comboIndex] : null;
    const atkProgress = atkDef ? this.stateTime / (atkDef.dur / d.attackSpeed) : 0;
    if (this.queued && !this.dead) {
      const q = this.queued;
      if (q === 'dodge' && this.dodgeCd <= 0 && (canAct || (inAttack && atkProgress > 0.3) || (this.state === 'cast' && this.stateTime > 0.25))) {
        this.startDodge(wishLen > 0.1 ? wish : null);
        this.queued = null;
      } else if (q === 'attack' && (canAct || (inAttack && atkProgress > 0.55))) {
        if (inAttack) this.comboIndex = (this.comboIndex + 1) % COMBO.length;
        else if (this.comboTimer <= 0) this.comboIndex = 0;
        else this.comboIndex = (this.comboIndex + 1) % COMBO.length;
        this.startAttack(COMBO[this.comboIndex], 'attack');
        this.queued = null;
      } else if (q === 'heavy' && (canAct || (inAttack && atkProgress > 0.6))) {
        this.startAttack(HEAVY, 'heavy');
        this.queued = null;
      } else if (q.startsWith('skill') && (canAct || (inAttack && atkProgress > 0.5))) {
        const idx = +q.slice(5);
        g.skills.tryCast(idx);
        this.queued = null;
      } else if (this.state === 'dead') this.queued = null;
      // çok eski kuyruğu temizle
      if (this.queued && this.state === 'normal' && q !== 'dodge') this.queued = null;
    }

    // ------------------------------------------------ Durum mantığı
    const speedMul = d.moveSpeed;
    let targetVX = 0, targetVZ = 0;
    if (this.state === 'normal') {
      const walk = input.isDown('walk') || (mv.analog && wishLen < 0.55);
      const spd = (walk ? WALK_SPEED : RUN_SPEED) * speedMul * (mv.analog ? Math.max(0.35, wishLen) : 1);
      targetVX = wish.x * spd * (wishLen > 0.05 ? 1 : 0);
      targetVZ = wish.z * spd * (wishLen > 0.05 ? 1 : 0);
      if (lock && !lock.dead) {
        const want = Math.atan2(lock.position.x - this.position.x, lock.position.z - this.position.z);
        this.facing = lerpAngle(this.facing, want, 1 - Math.exp(-dt * 12));
      } else if (wishLen > 0.05) {
        this.facing = lerpAngle(this.facing, Math.atan2(wish.x, wish.z), 1 - Math.exp(-dt * 14));
      }
    } else if (this.state === 'attack' || this.state === 'heavy') {
      this.updateAttack(dt, wish, wishLen);
    } else if (this.state === 'dodge') {
      const p = this.stateTime / this.dodgeDur;
      const sp = this.dodgeSpeed * (1 - p * 0.6);
      targetVX = this.dodgeDir.x * sp;
      targetVZ = this.dodgeDir.z * sp;
      if (p > 0.15 && p < 0.7 && Math.random() < 0.5) g.effects.smoke(this._v.copy(this.position), 1, 0x6a6058, 0.6, 0.4);
      if (p >= 1) this.setState('normal');
    } else if (this.state === 'hit') {
      if (this.stateTime > 0.38) this.setState('normal');
    } else if (this.state === 'cast') {
      g.skills.updateCast(dt);
    }

    // yatay hız (dodge ve normal için hedef; saldırılarda lunge doğrudan)
    if (this.state === 'normal' || this.state === 'dodge' || this.state === 'hit' || this.state === 'dead') {
      const accel = this.onGround ? (this.state === 'dodge' ? 30 : 16) : 4;
      this.velocity.x = lerp(this.velocity.x, targetVX, 1 - Math.exp(-dt * accel));
      this.velocity.z = lerp(this.velocity.z, targetVZ, 1 - Math.exp(-dt * accel));
    }

    // yerçekimi
    this.velocity.y -= GRAVITY * dt;
    this.position.x += this.velocity.x * dt;
    this.position.z += this.velocity.z * dt;
    this.position.y += this.velocity.y * dt;
    // engeller
    g.physics.resolve(this.position, this.radius, this.height);
    // zemin
    const gh = g.physics.groundHeight(this.position.x, this.position.z);
    if (this.position.y <= gh) {
      if (!this.onGround && this.velocity.y < -12) {
        g.effects.smoke(this._v.copy(this.position), 3, 0x6a6058, 0.8, 0.5);
        g.audio.play('land', { volume: 0.4 });
      }
      this.position.y = gh;
      this.velocity.y = 0;
      this.onGround = true;
    } else if (this.position.y > gh + 0.25) {
      this.onGround = false;
    } else if (this.velocity.y <= 0) {
      // küçük eğimlerde zemine yapış
      this.position.y = gh;
      this.velocity.y = 0;
      this.onGround = true;
    }

    // ------------------------------------------------ Animasyon
    const hs = Math.hypot(this.velocity.x, this.velocity.z);
    this.speedNow = hs;
    if (this.state === 'normal') {
      if (!this.onGround) this.view.play(this.velocity.y > 0 ? 'jump' : 'fall');
      else if (hs > 4.2) this.view.play('run', { speed: clamp(hs / RUN_SPEED, 0.7, 1.4) });
      else if (hs > 0.4) this.view.play('walk', { speed: clamp(hs / WALK_SPEED, 0.6, 1.6) });
      else this.view.play('idle');
      // adım sesleri / toz
      if (this.onGround && hs > 0.5) {
        this.stepTimer -= dt * hs;
        if (this.stepTimer <= 0) {
          this.stepTimer = hs > 4 ? 2.6 : 1.6;
          g.audio.play('step', { volume: 0.18, pitch: rand(0.85, 1.15) });
          if (hs > 4 && g.zoneDef && g.zoneDef.outdoor) g.effects.smoke(this._v.copy(this.position), 1, 0x5a5048, 0.45, 0.3);
        }
      }
    }
    this.root.position.copy(this.position);
    this.root.rotation.y = this.facing;
    this.view.update(dt, { speed: hs, airborne: !this.onGround });

    // kılıç izi
    const w = this.view.weapon;
    const trailOn = (this.state === 'attack' || this.state === 'heavy') && this._trailWindow;
    if (w) this.trail.update(dt, w.userData.base, w.userData.tip, trailOn, this.view.trailColor);
  }

  // ------------------------------------------------------------------ Saldırı
  autoAim(range = 5) {
    const g = this.game;
    const lock = g.cameraRig.lockTarget;
    if (lock && !lock.dead) {
      this.facing = Math.atan2(lock.position.x - this.position.x, lock.position.z - this.position.z);
      return lock;
    }
    // giriş yönü veya kamera ileri yönüne yakın en iyi hedef
    const mv = g.input.moveVector();
    let baseDir = this.facing;
    if (Math.abs(mv.x) + Math.abs(mv.y) > 0.1) {
      const f = g.cameraRig.forward(this._f), r = g.cameraRig.right(this._r);
      baseDir = Math.atan2(f.x * mv.y + r.x * mv.x, f.z * mv.y + r.z * mv.x);
    }
    let best = null, bestScore = Infinity;
    const pool = g.online ? [...g.enemies.list, ...g.online.pvpTargets()] : g.enemies.list;
    for (const e of pool) {
      if (e.dead || !e.targetable) continue;
      const dx = e.position.x - this.position.x, dz = e.position.z - this.position.z;
      const dd = Math.hypot(dx, dz) - e.radius;
      if (dd > range) continue;
      const ang = Math.abs(wrapAngle(Math.atan2(dx, dz) - baseDir));
      if (ang > 1.4) continue;
      const score = dd + ang * 2.5;
      if (score < bestScore) { bestScore = score; best = e; }
    }
    this.facing = best ? Math.atan2(best.position.x - this.position.x, best.position.z - this.position.z) : baseDir;
    return best;
  }

  startAttack(def, kind) {
    const g = this.game;
    this.autoAim(def === HEAVY ? 6 : 5);
    this.setState(kind);
    this.atk = def;
    this.atkDur = def.dur / g.stats.derived.attackSpeed;
    this.comboTimer = this.atkDur + 0.45;
    this.view.play(def.anim, { duration: this.atkDur, once: true });
    this.velocity.x *= 0.2; this.velocity.z *= 0.2;
    this._swung = false;
    this._netHit = false;
    if (g.online) g.online.onAction(def.anim, this.atkDur);
    this._shocked = false;
  }

  updateAttack(dt, wish, wishLen) {
    const g = this.game;
    const def = this.atk;
    const p = this.stateTime / this.atkDur;
    // ileri hamle (lunge)
    const [l0, l1, ls] = def.lunge;
    let fwdSpeed = 0;
    if (p > l0 && p < l1) {
      // hedef çok yakınsa hamleyi azalt
      const near = g.combat.enemiesInArc(this.position, this.facing, 1.4, 1.2).length > 0;
      fwdSpeed = near ? ls * 0.15 : ls;
    }
    this.velocity.x = Math.sin(this.facing) * fwdSpeed;
    this.velocity.z = Math.cos(this.facing) * fwdSpeed;
    // ufak yön düzeltmesi
    if (p < def.hit[0] && wishLen > 0.1 && !g.cameraRig.lockTarget) {
      this.facing = lerpAngle(this.facing, Math.atan2(wish.x, wish.z), 1 - Math.exp(-dt * 4));
    }
    this._trailWindow = p > def.hit[0] - 0.08 && p < def.hit[1] + 0.05;
    if (p > def.hit[0] - 0.06 && !this._swung) {
      this._swung = true;
      g.audio.play(this.state === 'heavy' ? 'swingHeavy' : 'swing', { pitch: rand(0.9, 1.1) });
    }
    // çevrimiçi PvP: vuruş anında sunucuya bildir (isabet ve hasarı sunucu hesaplar)
    if (!this._netHit && p >= def.hit[0] && g.online) {
      this._netHit = true;
      g.online.onMelee(this.state === 'heavy' ? 'heavy' : def.anim, this.facing);
    }
    if (p >= def.hit[0] && p <= def.hit[1]) {
      const targets = g.combat.enemiesInArc(this.position, this.facing, def.range, def.arc);
      for (const e of targets) {
        if (this.hitSet.has(e)) continue;
        this.hitSet.add(e);
        const dmg = g.combat.rollPlayerDamage({ atk: def.mult });
        const kdir = this._v.set(e.position.x - this.position.x, 0, e.position.z - this.position.z).normalize();
        g.combat.hitEnemy(e, dmg, {
          knockback: this.state === 'heavy' ? 7 : this.comboIndex === 2 ? 4 : 1.5,
          knockDir: kdir.clone(), stagger: this.state === 'heavy' ? 1 : 0.5, source: 'player',
        });
        g.events.emit('playerHit', e);
      }
    }
    // ağır saldırı yer darbesi
    if (def.shock && !this._shocked && p >= def.hit[0]) {
      this._shocked = true;
      const pos = this._v.set(this.position.x + Math.sin(this.facing) * 2, this.position.y, this.position.z + Math.cos(this.facing) * 2);
      pos.y = g.physics.groundHeight(pos.x, pos.z);
      g.effects.shockwave(pos, 0xffc070, def.shock.radius, 0.45);
      g.effects.debris(pos, 16, 0x4a4038, 6);
      g.effects.flash(pos.clone().setY(pos.y + 1), 0xffa050, 25, 0.25, 10);
      g.cameraRig.addShake(0.7);
      g.audio.play('slam');
      for (const e of g.combat.enemiesInRadius(pos, def.shock.radius)) {
        if (this.hitSet.has(e)) continue;
        this.hitSet.add(e);
        const dmg = g.combat.rollPlayerDamage({ atk: def.shock.mult });
        g.combat.hitEnemy(e, dmg, { knockback: 6, knockDir: new THREE.Vector3(e.position.x - pos.x, 0, e.position.z - pos.z).normalize(), stagger: 1, source: 'player' });
      }
    }
    if (p >= 1) {
      this._trailWindow = false;
      this.setState('normal');
    }
  }

  startDodge(dir) {
    const g = this.game;
    const lock = g.cameraRig.lockTarget;
    if (!dir) {
      // giriş yoksa: kilitliyken geri, değilse ileri
      const a = lock ? this.facing + Math.PI : this.facing;
      dir = this._v.set(Math.sin(a), 0, Math.cos(a));
    }
    this.dodgeDir = dir.clone().normalize();
    this.dodgeDur = 0.55;
    this.dodgeSpeed = 11 * Math.min(1.2, g.stats.derived.moveSpeed);
    if (!lock) this.facing = Math.atan2(this.dodgeDir.x, this.dodgeDir.z);
    this.setState('dodge');
    this.invulnerable = 0.42;
    this.perfectDodgeUsed = false;
    this.dodgeCd = 0.62;
    this._trailWindow = false;
    // kilitliyken yana/geri kaçınmada takla yerine geri adım
    const rel = Math.abs(wrapAngle(Math.atan2(this.dodgeDir.x, this.dodgeDir.z) - this.facing));
    const dodgeAnim = lock && rel > 0.8 ? 'backstep' : 'dodge';
    this.view.play(dodgeAnim, { duration: this.dodgeDur, once: true });
    if (g.online) g.online.onDodge(dodgeAnim, this.dodgeDur);
    g.audio.play('dodge', { volume: 0.6 });
  }
}

// Düşman varlıkları ve yapay zekâ.
// Combatant: ortak can/hasar/durum/ölüm mantığı (bosslar da kullanır)
// Enemy: algılama, devriye, takip, saldırı (yakın/uzak), elit, uçan wyvern
import * as THREE from 'three';
import { ENEMY_TYPES, ELITE, enemyStatsForLevel } from '../config.js';
import { MODEL_FACTORIES } from './enemyModels.js';
import { createWyvern } from '../bosses/dragonModel.js';
import { rand, clamp, lerpAngle, wrapAngle, chance, pick, disposeObject } from '../core/utils.js';

const _v = new THREE.Vector3();
const _w = new THREE.Vector3();

// Saldırı tanımları
export const ATTACKS = {
  stab: { anim: 'stab', dur: 0.62, hitAt: 0.52, range: 1.9, arc: 1.5, mult: 1.0 },
  slash: { anim: 'attack1', dur: 0.9, hitAt: 0.5, range: 2.4, arc: 2.3, mult: 1.0 },
  overhead: { anim: 'attack2', dur: 1.05, hitAt: 0.52, range: 2.5, arc: 1.5, mult: 1.3 },
  thrust: { anim: 'thrust', dur: 0.85, hitAt: 0.55, range: 3.2, arc: 0.9, mult: 1.15, lunge: 7 },
  slam: { anim: 'heavy', dur: 1.35, hitAt: 0.58, range: 3.4, arc: 6.3, mult: 1.6, aoe: 3.3, tele: 'circle', knock: 7 },
  sweep: { anim: 'sweep', dur: 1.25, hitAt: 0.62, range: 4.0, arc: 3.2, mult: 1.35, tele: 'cone', knock: 6 },
  bite: { anim: 'bite', dur: 0.8, hitAt: 0.55, range: 2.4, arc: 1.5, mult: 1.0, poison: true },
  spit: { anim: 'spit', dur: 0.85, fireAt: 0.55, ranged: 'poison' },
  fireball: { anim: 'charge', dur: 1.0, fireAt: 0.7, ranged: 'fire' },
  dive: { anim: 'bite', dur: 0.9, hitAt: 0.55, range: 3.2, arc: 2.0, mult: 1.2 },
};

/** Ortak savaşan sınıfı */
export class Combatant {
  constructor(game) {
    this.game = game;
    this.position = new THREE.Vector3();
    this.velocity = new THREE.Vector3();
    this.facing = 0;
    this.dead = false;
    this.targetable = true;
    this.radius = 0.5;
    this.height = 1.8;
    this.lockHeight = 1.5;
    this.hp = 100;
    this.maxHp = 100;
    this.def = 0;
    this.evasion = 0.05; // bosslar ve özel düşmanlar için varsayılan kaçınma
    this.flashT = 0;
    this.burn = null;
    this.stun = 0;
    this.barTime = 0;
    this.root = new THREE.Group();
    this.isBoss = false;
    this.isElite = false;
    this.bloodColor = 0x6a0d10;
  }

  setupMaterials(view) {
    this.view = view;
    this.mats = view.materials || [];
    for (const m of this.mats) {
      m.userData.baseEmissive = m.emissive ? m.emissive.clone() : null;
      m.userData.baseEI = m.emissiveIntensity ?? 1;
    }
  }

  takeDamage(amount, opts = {}) {
    if (this.dead || this.netId) return; // ortak canavarın canı sunucudadır (bkz. net/coop.js)
    this.hp -= amount;
    this.flashT = 0.14;
    this.barTime = 6;
    this.lastHitBy = opts.source || 'player';
    if (this.hp <= 0) {
      this.hp = 0;
      this.die(opts);
      return;
    }
    this.onDamaged && this.onDamaged(amount, opts);
  }

  applyBurn(dps, dur) {
    if (this.dead) return;
    if (this.netId && this.game.coop) { // ortak canavar: yanma hasarını sunucu hesaplar, burada yalnızca görüntü
      this.game.coop.dot(this, dps, dur);
      this.burn = { dps: 0, t: dur, tick: Infinity };
      return;
    }
    this.burn = { dps, t: dur, tick: 0 };
  }

  applyStun(t) {
    if (this.dead || this.isBoss) return;
    this.stun = Math.max(this.stun, t);
  }

  updateStatus(dt) {
    // vuruş parlaması
    if (this.flashT > 0 || this._flashing) {
      this.flashT = Math.max(0, this.flashT - dt);
      const k = this.flashT / 0.14;
      for (const m of this.mats) {
        if (!m.emissive) continue;
        if (k > 0) {
          m.emissive.setRGB(1, 0.9, 0.85);
          m.emissiveIntensity = k * 0.9;
        } else {
          if (m.userData.baseEmissive) m.emissive.copy(m.userData.baseEmissive);
          m.emissiveIntensity = m.userData.baseEI;
        }
      }
      this._flashing = k > 0;
    }
    if (this.burn) {
      this.burn.t -= dt;
      this.burn.tick -= dt;
      if (Math.random() < dt * 10) this.game.effects.fire(_v.copy(this.position).setY(this.position.y + this.height * 0.5), 1, this.radius, 2, 0.5);
      if (this.burn.tick <= 0) {
        this.burn.tick = 0.5;
        const dmg = Math.max(1, Math.round(this.burn.dps * 0.5));
        this.hp -= dmg;
        this.barTime = 6;
        this.game.ui.floating.spawn(`${dmg}`, _v.copy(this.position).setY(this.position.y + this.height), 'burn');
        if (this.hp <= 0) { this.hp = 0; this.die({ source: 'player' }); }
      }
      if (this.burn && this.burn.t <= 0) this.burn = null;
    }
    if (this.barTime > 0) this.barTime -= dt;
  }

  die() {}
}

/** Standart düşman */
export class Enemy extends Combatant {
  constructor(game, typeId, { level = 1, elite = false, pos, spawner = null, named = null } = {}) {
    super(game);
    const T = ENEMY_TYPES[typeId];
    this.type = typeId;
    this.T = T;
    this.level = level;
    this.isElite = elite;
    this.spawner = spawner;
    this.named = named;
    const st = enemyStatsForLevel(T, level);
    const em = elite ? ELITE : { hp: 1, dmg: 1, xp: 1, gold: 1, scale: 1 };
    this.maxHp = this.hp = Math.round(st.hp * em.hp);
    this.dmg = Math.round(st.dmg * em.dmg);
    this.def = st.def;
    this.evasion = st.evasion;
    this.xp = Math.round(st.xp * em.xp);
    this.goldRange = [T.gold[0] * em.gold * (1 + level * 0.2), T.gold[1] * em.gold * (1 + level * 0.2)];
    this.name = named || (elite ? `Elit ${T.name}` : T.name);
    this.speed = T.speed * (elite ? 1.08 : 1);
    this.radius = T.radius * em.scale;
    this.height = T.height * em.scale;
    this.lockHeight = this.height * 0.75;
    this.aggro = T.aggro;
    this.attackCd = rand(0.5, 1.2);
    this.rangedCd = rand(1, 3);
    this.flying = !!T.flying;
    this.extractable = !!T.extractable || elite;
    this.sound = T.sound;
    this.bloodColor = typeId === 'skeleton' ? 0xd8d0c0 : typeId === 'spider' ? 0x3a8a2a : typeId === 'shadowKnight' ? 0x5a2aaa : 0x6a0d10;
    this.bleeds = true;

    // görünüm: GLB > prosedürel
    let view = game.assets.createCharacter(named === 'Gölge Komutanı' ? 'commander' : typeId);
    if (!view) {
      if (typeId === 'wyvern') view = createWyvern();
      else view = (MODEL_FACTORIES[named === 'Gölge Komutanı' ? 'commander' : typeId] || MODEL_FACTORIES.goblin)();
    }
    if (elite) view.root.scale.multiplyScalar(em.scale);
    this.setupMaterials(view);
    this.root.add(view.root);
    if (elite) this.addEliteAura();

    this.position.copy(pos);
    this.position.y = game.physics.groundHeight(pos.x, pos.z) + (this.flying ? 6 : 0);
    this.home = pos.clone();
    this.facing = rand(-Math.PI, Math.PI);
    this.state = 'idle';
    this.stateT = rand(0, 2);
    this.patrolTarget = null;
    this.target = null;
    this.atk = null;
    this.hitDone = false;
    this.airPhase = true;
    this.airT = rand(4, 7);
    this.animAcc = 0;
    this.deathT = 0;
    this.root.position.copy(this.position);
    game.scene.add(this.root);
  }

  addEliteAura() {
    const geo = new THREE.RingGeometry(this.radius * 1.4, this.radius * 1.9, 32);
    geo.rotateX(-Math.PI / 2);
    const mat = new THREE.MeshBasicMaterial({ color: 0xff5a20, transparent: true, opacity: 0.6, blending: THREE.AdditiveBlending, depthWrite: false });
    this.aura = new THREE.Mesh(geo, mat);
    this.aura.position.y = 0.08;
    this.root.add(this.aura);
  }

  // ------------------------------------------------------------------ AI
  pickTarget() {
    const g = this.game;
    const p = g.player;
    let best = null, bd = Infinity;
    if (p && !p.dead) {
      const d = this.position.distanceTo(p.position);
      if (d < this.aggro || (this.state !== 'idle' && this.state !== 'patrol' && d < this.aggro * 2.2)) { best = p; bd = d * (this.lastHitBy === 'shadow' ? 1.5 : 1); }
    }
    if (best === p && g.coop?.myRole === 'tank') bd *= 0.5;
    for (const s of g.shadows.active) {
      if (s.dead) continue;
      const d = this.position.distanceTo(s.position);
      if (d < this.aggro && d < bd) { best = s; bd = d; }
    }
    // ortak oyun (host): diğer parti üyeleri de hedef; tank rolü öncelikli
    for (const r of g.coop?.targets() || []) {
      const d = this.position.distanceTo(r.position);
      if (!(d < this.aggro || (this.state !== 'idle' && this.state !== 'patrol' && d < this.aggro * 2.2))) continue;
      const w = d * (r.role === 'tank' ? 0.5 : 1);
      if (w < bd) { best = r; bd = w; }
    }
    return best;
  }

  /** Kukla: host'un duyurduğu saldırıyı oynat */
  netAttack(name, o = {}) {
    Enemy.prototype.startAttack.call(this, name, { ...o, net: true });
  }

  /** Kukla güncellemesi: yapay zekâ yok; konum host'tan, saldırı (ve yerel oyuncuya isabeti) yerelde */
  puppetUpdate(dt, distToCam) {
    const g = this.game;
    if (this.state === 'attack') this.updateAttack(dt);
    else if (this.state === 'hit' && this.stateT > 0.42) this.setState('chase');
    const n = this.netPos;
    const gh = g.physics.groundHeight(this.position.x, this.position.z);
    if (n) {
      const k = 1 - Math.exp(-dt * 10);
      const px = this.position.x, pz = this.position.z;
      this.position.x += (n.x - px) * k;
      this.position.z += (n.z - pz) * k;
      this.position.y = this.flying ? this.position.y + (n.y - this.position.y) * k : gh;
      this.facing = lerpAngle(this.facing, n.r, k);
      this.velocity.set((this.position.x - px) / Math.max(dt, 1e-3), 0, (this.position.z - pz) / Math.max(dt, 1e-3));
      if (this.state !== 'attack' && this.state !== 'hit') this.state = n.st === 0 ? 'idle' : 'chase';
      if (this.flying) {
        this.airPhase = n.st === 2;
        this.flyingLow = this.position.y - gh < 3.5;
        if (this.view.p) { this.view.p.flap = this.position.y - gh > 1 ? 1 : 0; this.view.p.bodyPitch = this.airPhase ? 0.15 : 0; }
      }
    }
    this.animate(dt, distToCam);
  }

  onDamaged(amount, opts) {
    if (this.state === 'idle' || this.state === 'patrol') this.alert();
    // boss: sersemleme yalnızca duruş kırılınca (bkz. bossBrain.js)
    if (this.brain) {
      if (this.brain.hit(amount, opts) && this.onPoiseBreak) this.onPoiseBreak();
      return;
    }
    if (opts.knockback && !this.isBoss) {
      const resist = this.type === 'orc' || this.type === 'dragonGuard' ? 0.35 : this.isElite ? 0.5 : 1;
      const dir = opts.knockDir || _v.set(Math.sin(this.facing + Math.PI), 0, Math.cos(this.facing + Math.PI));
      this.velocity.x += dir.x * opts.knockback * resist;
      this.velocity.z += dir.z * opts.knockback * resist;
    }
    // sersemleme: saldırı hazırlığını keser (elitler daha dirençli)
    const stagger = (opts.stagger || 0) * (this.isElite ? 0.4 : 1) * (this.type === 'orc' || this.type === 'dragonGuard' ? 0.5 : 1);
    if (stagger >= 0.5 && this.state !== 'attack' || stagger >= 0.9) {
      if (!this.flying || !this.airPhase) {
        this.setState('hit');
        this.view.play('hit', { duration: 0.4, once: true });
      }
    }
    if (Math.random() < 0.3) this.game.audio.play('enemyHurt', { pitch: (this.T.voice || 1) * rand(0.9, 1.1), volume: 0.5 });
  }

  alert() {
    if (this.dead) return;
    this.target = this.pickTarget() || this.game.player;
    this.setState('alert');
    this.game.ui.floating.spawn('!', _v.copy(this.position).setY(this.position.y + this.height + 0.4), 'alert');
    if (chance(0.5) || this.isElite) {
      this.view.play('roar', { duration: 0.7, once: true });
      this.game.audio.play('growl', { pitch: (this.T.voice || 1) * rand(0.9, 1.1), volume: 0.6 });
    }
    // grup aggro: yakındaki dostlarını uyandır
    for (const e of this.game.enemies.list) {
      if (e !== this && !e.dead && (e.state === 'idle' || e.state === 'patrol') && e.position.distanceTo(this.position) < 10) {
        e.target = this.target;
        e.setState('chase');
      }
    }
  }

  setState(s) {
    this.state = s;
    this.stateT = 0;
  }

  update(dt, distToCam) {
    const g = this.game;
    this.updateStatus(dt);
    if (this.dead) {
      this.updateDeath(dt);
      return;
    }
    this.stateT += dt;
    this.attackCd -= dt;
    this.rangedCd -= dt;
    if (this.puppet) return this.puppetUpdate(dt, distToCam);
    if (this.stun > 0) {
      this.stun -= dt;
      if (Math.random() < dt * 4) g.effects.magic(_v.copy(this.position).setY(this.position.y + this.height), 0xbfe8ff, 2, 0.5, 0.15, 0.4);
    }

    const p = g.player;
    const T = this.T;
    let moveX = 0, moveZ = 0, moveSpeed = 0;
    // hedef geçerliliği
    if (this.target && (this.target.dead || (this.target.isPlayer && this.target.dead))) this.target = null;

    if (this.stun > 0) {
      // hareket yok
    } else if (this.state === 'idle' || this.state === 'patrol') {
      this._percT = (this._percT || 0) - dt;
      const t = this._percT <= 0 ? this.pickTarget() : null;
      if (this._percT <= 0) this._percT = 0.2;
      if (t && (t !== p || g.physics.lineOfSight(this.position, p.position) || this.position.distanceTo(p.position) < 6)) {
        this.target = t;
        this.alert();
      } else if (this.state === 'idle') {
        if (this.stateT > 2.5 + Math.random() * 3) {
          const a = rand(0, Math.PI * 2), r = rand(2, this.spawner ? this.spawner.radius : 8);
          this.patrolTarget = new THREE.Vector3(this.home.x + Math.cos(a) * r, 0, this.home.z + Math.sin(a) * r);
          this.setState('patrol');
        }
      } else {
        const dx = this.patrolTarget.x - this.position.x, dz = this.patrolTarget.z - this.position.z;
        const d = Math.hypot(dx, dz);
        if (d < 0.8 || this.stateT > 8) this.setState('idle');
        else { moveX = dx / d; moveZ = dz / d; moveSpeed = this.speed * 0.35; }
      }
    } else if (this.state === 'alert') {
      if (this.stateT > 0.6) this.setState('chase');
      if (this.target) this.faceTo(this.target.position, dt, 6);
    } else if (this.state === 'chase') {
      if (!this.target) this.target = this.pickTarget();
      if (!this.target) {
        this.setState('return');
      } else {
        const tp = this.target.position;
        const dx = tp.x - this.position.x, dz = tp.z - this.position.z;
        const d = Math.hypot(dx, dz);
        const reach = (this.T.attackRange || 2) + (this.target.radius || 0.4);
        // leash
        if (this.position.distanceTo(this.home) > 55 && d > 12) this.setState('return');
        else if (this.flying && this.airPhase) {
          this.updateAir(dt, tp, d);
          moveSpeed = 0;
        } else {
          // uzak saldırı
          if (T.ranged && this.rangedCd <= 0 && d > 5 && d < T.ranged.range && g.physics.lineOfSight(this.position, tp)) {
            this.startAttack(this.type === 'wyvern' ? 'fireball' : 'spit');
          } else if (T.dash && d > 5 && d < 11 && this.attackCd <= 0 && chance(dt * 1.2)) {
            this.startAttack('thrust', { dash: true });
          } else if (d <= reach && this.attackCd <= 0) {
            this.startAttack(pick(this.T.attacks.filter((a) => a !== 'spit' && a !== 'fireball' && a !== 'dive')) || 'slash');
          } else if (d > reach * 0.85) {
            moveX = dx / d; moveZ = dz / d;
            moveSpeed = this.speed * (d > 8 ? 1 : 0.75);
          } else {
            // menzil içinde bekle: hafif çember çiz
            const side = (this._circle ??= chance(0.5) ? 1 : -1);
            moveX = -dz / d * side * 0.5; moveZ = dx / d * side * 0.5;
            moveSpeed = this.speed * 0.3;
          }
          this.faceTo(tp, dt, 8);
        }
        if (this.flying) {
          this.airT -= dt;
          if (this.airT <= 0) {
            this.airPhase = !this.airPhase;
            this.airT = this.airPhase ? rand(6, 9) : rand(5, 7);
            if (this.airPhase) { this.view.play('takeoff', { duration: 1 }); g.audio.play('wing', { volume: 0.7 }); }
            else this.view.play('land', { duration: 1 });
          }
        }
      }
    } else if (this.state === 'attack') {
      this.updateAttack(dt);
    } else if (this.state === 'hit') {
      if (this.stateT > 0.42) this.setState('chase');
    } else if (this.state === 'return') {
      const dx = this.home.x - this.position.x, dz = this.home.z - this.position.z;
      const d = Math.hypot(dx, dz);
      if (!this.netId) this.hp = Math.min(this.maxHp, this.hp + this.maxHp * 0.3 * dt);
      if (d < 1.5) { this.setState('idle'); this.target = null; }
      else { moveX = dx / d; moveZ = dz / d; moveSpeed = this.speed; this.faceTo(this.home, dt, 6); }
      const t = this.pickTarget();
      if (t && this.position.distanceTo(t.position) < this.aggro * 0.6) { this.target = t; this.setState('chase'); }
    }

    // ayrışma (diğer düşmanlarla iç içe geçmesin)
    for (const e of g.enemies.list) {
      if (e === this || e.dead) continue;
      const dx = this.position.x - e.position.x, dz = this.position.z - e.position.z;
      const rr = this.radius + e.radius;
      const d2 = dx * dx + dz * dz;
      if (d2 < rr * rr && d2 > 1e-6) {
        const d = Math.sqrt(d2);
        const push = (rr - d) * 0.5;
        this.position.x += (dx / d) * push;
        this.position.z += (dz / d) * push;
      }
    }
    // oyuncuyla iç içe geçme
    if (p && !p.dead && !this.flying) {
      const dx = this.position.x - p.position.x, dz = this.position.z - p.position.z;
      const rr = this.radius + p.radius;
      const d2 = dx * dx + dz * dz;
      if (d2 < rr * rr && d2 > 1e-6) {
        const d = Math.sqrt(d2);
        this.position.x += (dx / d) * (rr - d);
        this.position.z += (dz / d) * (rr - d);
      }
    }

    // hareket entegrasyonu
    const tvx = moveX * moveSpeed, tvz = moveZ * moveSpeed;
    const k = 1 - Math.exp(-dt * 8);
    if (this.state !== 'attack') {
      this.velocity.x += (tvx - this.velocity.x) * k;
      this.velocity.z += (tvz - this.velocity.z) * k;
    } else {
      this.velocity.x *= Math.exp(-dt * 6);
      this.velocity.z *= Math.exp(-dt * 6);
    }
    this.position.x += this.velocity.x * dt;
    this.position.z += this.velocity.z * dt;
    if (!this.flying) g.physics.resolve(this.position, this.radius, this.height);
    else {
      const lim = g.physics.half - 3;
      this.position.x = clamp(this.position.x, -lim, lim);
      this.position.z = clamp(this.position.z, -lim, lim);
    }
    const gh = g.physics.groundHeight(this.position.x, this.position.z);
    if (this.flying) {
      const wantY = gh + (this.airPhase && this.state !== 'idle' && this.state !== 'patrol' ? (this._diveY ?? 6.5) : 0);
      this.position.y += (wantY - this.position.y) * (1 - Math.exp(-dt * (this._diveY != null ? 6 : 2)));
      this.flyingLow = this.position.y - gh < 3.5;
      if (this.view.p) {
        this.view.p.flap = this.position.y - gh > 1 ? 1 : 0;
        this.view.p.walk = this.position.y - gh < 1 ? Math.min(1, Math.hypot(this.velocity.x, this.velocity.z) / 4) : 0;
        this.view.p.bodyPitch = this.airPhase ? 0.15 : 0;
      }
    } else this.position.y = gh;
    this.animate(dt, distToCam);
  }

  animate(dt, distToCam) {
    // animasyon
    const hs = Math.hypot(this.velocity.x, this.velocity.z);
    if (this.state !== 'attack' && this.state !== 'hit' && this.state !== 'alert') {
      if (hs > this.speed * 0.6) this.view.play('run', { speed: clamp(hs / this.speed, 0.6, 1.4) });
      else if (hs > 0.3) this.view.play('walk', { speed: clamp(hs / (this.speed * 0.4), 0.6, 1.6) });
      else this.view.play('idle');
    }
    this.root.position.copy(this.position);
    this.root.rotation.y = this.facing;
    if (this.aura) this.aura.rotation.y += dt;
    // animasyon LOD: uzaktaysa daha seyrek güncelle
    this.animAcc += dt;
    // görüş dışındaki düşmanların animasyonu seyrek güncellenir (CPU tasarrufu)
    const every = !this.inView && distToCam > 10 ? 0.25 : distToCam > 70 ? 0.15 : distToCam > 40 ? 0.05 : 0;
    if (this.animAcc >= every) {
      this.view.update(this.animAcc, { speed: hs });
      this.animAcc = 0;
    }
  }

  faceTo(pos, dt, rate = 8) {
    const want = Math.atan2(pos.x - this.position.x, pos.z - this.position.z);
    this.facing = lerpAngle(this.facing, want, 1 - Math.exp(-dt * rate));
  }

  // Uçuş fazı (wyvern): hedef etrafında daire, ateş topu, dalış
  updateAir(dt, tp, d) {
    const g = this.game;
    this._orbit = (this._orbit ?? rand(0, 6.28)) + dt * 0.5;
    const R = 11;
    const want = _w.set(tp.x + Math.cos(this._orbit) * R, 0, tp.z + Math.sin(this._orbit) * R);
    const dx = want.x - this.position.x, dz = want.z - this.position.z;
    const dd = Math.hypot(dx, dz) || 1;
    const sp = this.speed;
    this.velocity.x += ((dx / dd) * sp - this.velocity.x) * (1 - Math.exp(-dt * 2));
    this.velocity.z += ((dz / dd) * sp - this.velocity.z) * (1 - Math.exp(-dt * 2));
    this.facing = lerpAngle(this.facing, Math.atan2(this.velocity.x, this.velocity.z), 1 - Math.exp(-dt * 4));
    if (this.rangedCd <= 0 && d < 24) {
      this.startAttack('fireball');
    } else if (this.attackCd <= 0 && d < 16 && chance(dt * 0.5)) {
      // dalış
      this._diveY = 0.8;
      this.airT = Math.max(this.airT, 2.5);
      this.startAttack('dive');
    }
  }

  startAttack(name, opts = {}) {
    const a = ATTACKS[name];
    if (!a || (this.puppet && !opts.net)) return;
    if (this.netId && !this.puppet) this.game.coop?.onMobAttack(this, name, opts);
    const speedMul = this.isElite ? 0.9 : 1;
    const sc = this.attackScale || 1;
    this.atk = { ...a, name, dur: a.dur * speedMul, dash: opts.dash, range: (a.range || 0) * sc, aoe: a.aoe ? a.aoe * sc : 0, offset: 1.2 * sc };
    this.hitDone = false;
    this.fired = false;
    this.setState('attack');
    this.view.play(a.anim, { duration: this.atk.dur, once: true });
    if (this.target) this.faceTo(this.target.position, 1, 100);
    const g = this.game;
    if (a.tele && this.target) {
      const A = this.atk;
      if (a.tele === 'circle') g.effects.telegraph({ pos: this.position.clone().addScaledVector(_v.set(Math.sin(this.facing), 0, Math.cos(this.facing)), A.offset), radius: A.aoe, dur: A.dur * a.hitAt, color: 0xff3a1a });
      else g.effects.telegraph({ pos: this.position.clone(), shape: 'cone', length: A.range, arc: a.arc, angle: this.facing, dur: A.dur * a.hitAt, color: 0xff3a1a });
    }
    if (opts.dash) {
      g.effects.darkSmoke(this.position.clone(), 8, 0.9);
      g.audio.play('dash', { volume: 0.5, pitch: 0.8 });
    }
    if (name === 'fireball' || name === 'spit') this.rangedCd = (this.T.ranged?.cd || 3) + rand(0, 1.5);
  }

  updateAttack(dt) {
    const g = this.game;
    const a = this.atk;
    const p = this.stateT / a.dur;
    // saldırı hazırlığında hedefe dön
    if (p < (a.hitAt || a.fireAt || 0.5) * 0.7 && this.target) this.faceTo(this.target.position, dt, 5);
    // atılma
    if (a.lunge && p > 0.35 && p < 0.6) {
      const ls = a.dash ? 14 : a.lunge;
      this.velocity.x = Math.sin(this.facing) * ls;
      this.velocity.z = Math.cos(this.facing) * ls;
      if (a.dash && Math.random() < 0.5) g.effects.darkSmoke(this.position.clone(), 1, 0.6);
    }
    if (a.ranged && !this.fired && p >= a.fireAt) {
      this.fired = true;
      this.fireProjectile(a.ranged);
    }
    if (a.hitAt && !this.hitDone && p >= a.hitAt) {
      this.hitDone = true;
      g.audio.play(a.anim === 'heavy' ? 'swingHeavy' : 'swing', { volume: 0.5, pitch: rand(0.7, 0.9) });
      const dmg = Math.round(this.dmg * a.mult * rand(0.9, 1.1));
      const origin = this.position;
      if (a.aoe) {
        const c = this.position.clone().addScaledVector(_v.set(Math.sin(this.facing), 0, Math.cos(this.facing)), a.offset || 1.2);
        g.effects.shockwave(c, 0xff8a40, a.aoe, 0.4);
        g.effects.debris(c, 10, 0x4a4038, 5);
        g.cameraRig.addShake(0.35);
        g.audio.play('slam', { volume: 0.7 });
        for (const al of g.combat.alliesInRadius(c, a.aoe)) {
          g.combat.damageAlly(al, dmg, this, { knockback: a.knock || 5, knockDir: _w.set(al.position.x - c.x, 0, al.position.z - c.z).normalize().clone() });
        }
      } else {
        for (const al of g.combat.alliesInRadius(origin, a.range + 0.3)) {
          const ang = Math.atan2(al.position.x - origin.x, al.position.z - origin.z);
          if (Math.abs(wrapAngle(ang - this.facing)) > a.arc / 2 && origin.distanceTo(al.position) > 1.0) continue;
          if (Math.abs(al.position.y - this.position.y) > 2.5) continue;
          g.combat.damageAlly(al, dmg, this, {
            knockback: a.knock || 2.5, knockDir: _w.set(Math.sin(this.facing), 0, Math.cos(this.facing)).clone(),
            poison: a.poison && this.T.poison ? this.T.poison : null,
          });
        }
      }
    }
    if (p >= 1) {
      this.attackCd = this.T.attackCd * rand(0.8, 1.3) * (this.isElite ? 0.8 : 1);
      this._diveY = undefined;
      this.setState('chase');
    }
  }

  fireProjectile(kind) {
    const g = this.game;
    if (!this.target) return;
    const tp = this.target.position;
    let from;
    if (this.view.mouthWorld) from = this.view.mouthWorld(new THREE.Vector3());
    else from = this.position.clone().setY(this.position.y + this.height * 0.6).addScaledVector(_v.set(Math.sin(this.facing), 0, Math.cos(this.facing)), this.radius + 0.3);
    const aim = tp.clone().setY(tp.y + 1.0);
    // basit öngörü
    if (this.target.velocity) aim.addScaledVector(this.target.velocity, 0.25);
    const dir = aim.sub(from).normalize();
    const dmg = Math.round(this.dmg * (kind === 'fire' ? 1.2 : 0.8));
    if (kind === 'poison') {
      g.audio.play('spit', { volume: 0.6 });
      g.projectiles.spawn({
        pos: from, dir, speed: 16, radius: 0.45, life: 2, owner: 'enemy', color: 0x6aff3a, size: 0.28,
        onHit: (al) => g.combat.damageAlly(al, dmg, this, { poison: this.T.poison }),
        onExpire: (pos) => g.effects.magic(pos, 0x6aff3a, 10, 2, 0.25, 0.5),
      });
    } else {
      g.audio.play('fireball', { volume: 0.6 });
      g.projectiles.spawn({
        pos: from, dir, speed: 19, radius: 0.7, life: 3, owner: 'enemy', color: 0xff6a20, size: 0.55,
        onHit: (al) => g.combat.damageAlly(al, dmg, this, { knockback: 4, knockDir: dir.clone() }),
        onExpire: (pos) => {
          g.effects.fire(pos, 14, 0.8, 3, 1);
          g.effects.flash(pos, 0xff6a20, 25, 0.3, 10);
          for (const al of g.combat.alliesInRadius(pos, 2.2)) g.combat.damageAlly(al, Math.round(dmg * 0.5), this, {});
        },
      });
    }
  }

  // ------------------------------------------------------------------ Ölüm
  die(opts = {}) {
    if (this.dead) return;
    this.dead = true;
    this.targetable = false;
    this.state = 'dead';
    this.deathT = 0;
    this.burn = null;
    const g = this.game;
    this.view.play('death', { duration: this.flying ? 1.2 : 1.0, once: true, hold: true });
    g.audio.play('enemyDeath', { pitch: (this.T?.voice || 1) * rand(0.9, 1.1), volume: 0.7 });
    if (this.aura) this.aura.visible = false;
    g.events.emit('enemyKilled', this, opts.source || this.lastHitBy || 'player');
  }

  updateDeath(dt) {
    this.deathT += dt;
    const g = this.game;
    if (this.flying) {
      const gh = g.physics.groundHeight(this.position.x, this.position.z);
      this.position.y = Math.max(gh, this.position.y - dt * 9);
      this.root.position.y = this.position.y;
      if (this.view.p) { this.view.p.flap = 0; }
    }
    this.view.update(dt, { speed: 0 });
    if (this.deathT > 1.6) {
      const k = Math.min(1, (this.deathT - 1.6) / 1.0);
      if (!this._fading) {
        this._fading = true;
        for (const m of this.mats) { m.transparent = true; m.depthWrite = false; }
        g.effects.darkSmoke(this.position.clone(), 6, 0.8);
      }
      for (const m of this.mats) m.opacity = 1 - k;
      this.root.position.y = this.position.y - k * 0.5;
      if (k >= 1) this.removed = true;
    }
  }

  dispose() {
    this.root.parent && this.root.parent.remove(this.root);
    this.view.dispose && this.view.dispose();
    disposeObject(this.root); // paylaşılmayan geometri/materyalleri serbest bırak
  }
}

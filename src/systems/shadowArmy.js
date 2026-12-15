// Gölge Ordusu: güçlü düşmanlar yenildiğinde gölgelerini "YÜKSEL" komutuyla
// çıkar, savaşta çağır, seviyelerini geliştir. (Özgün sistem)
import * as THREE from 'three';
import { SHADOW_CLASSES, ENEMY_TYPES, BOSSES } from '../config.js';
import { MODEL_FACTORIES, applyShadowLook } from '../enemies/enemyModels.js';
import { DragonView } from '../bosses/dragonModel.js';
import { ATTACKS } from '../enemies/enemy.js';
import { rand, clamp, lerpAngle, wrapAngle, uid, pick, disposeObject } from '../core/utils.js';

const _v = new THREE.Vector3();

const SHADOW_NAMES = ['Kael', 'Iron', 'Vesk', 'Morr', 'Tusk', 'Nyx', 'Graven', 'Sable', 'Ash', 'Rook', 'Dusk', 'Bane', 'Hollow', 'Thorn'];

export class ShadowSoldier {
  constructor(game, data, pos) {
    this.game = game;
    this.data = data;
    this.isShadow = true;
    this.position = pos.clone();
    this.velocity = new THREE.Vector3();
    this.facing = game.player.facing;
    this.dead = false;
    const cls = SHADOW_CLASSES[data.type] || SHADOW_CLASSES.skeleton;
    const T = ENEMY_TYPES[data.type] || null;
    const pl = game.state.level;
    const lv = data.level;
    this.flying = data.type === 'wyvern' || data.type === 'vyrax' || data.type === 'astragon';
    this.maxHp = this.hp = Math.round(90 * cls.hp * (1 + 0.25 * (lv - 1)) * (1 + pl * 0.1));
    this.dmgBase = cls.dmg * (1 + 0.15 * (lv - 1));
    this.speed = 6.5 * cls.speed;
    this.def = 5 + pl;
    this.radius = T ? T.radius : 1;
    this.height = T ? T.height : 2;
    this.attacks = T ? T.attacks.filter((a) => ATTACKS[a] && !ATTACKS[a].ranged && a !== 'dive') : ['slash'];
    if (!this.attacks.length) this.attacks = ['slash'];
    this.attackCd = rand(0.3, 1);
    this.state = 'rise';
    this.stateT = 0;
    this.life = 30;
    this.offset = new THREE.Vector3();
    // görünüm
    if (this.flying) {
      this.view = new DragonView({ wyvern: true, scale: data.type === 'astragon' ? 0.9 : data.type === 'vyrax' ? 0.7 : 0.5, colors: { back: 0x0c0818, belly: 0x2a1650, membrane: 0x1a0a40, horn: 0x050308, eye: 0x7aa0ff, ridge: 0x05030a } });
      this.view.skinMat.emissive = new THREE.Color(0x2a1270);
      this.view.skinMat.emissiveIntensity = 0.5;
      this.radius = 1.5; this.height = 3;
    } else {
      const f = MODEL_FACTORIES[data.type === 'morvath' ? 'morvath' : data.type] || MODEL_FACTORIES.skeleton;
      this.view = applyShadowLook(f());
      if (data.type === 'morvath') this.view.root.scale.setScalar(1.3);
    }
    this.root = new THREE.Group();
    this.root.add(this.view.root);
    // ayak altı gölge halkası
    const ring = new THREE.Mesh(new THREE.RingGeometry(this.radius * 0.9, this.radius * 1.3, 24).rotateX(-Math.PI / 2),
      new THREE.MeshBasicMaterial({ color: 0x6a3cff, transparent: true, opacity: 0.45, blending: THREE.AdditiveBlending, depthWrite: false }));
    ring.position.y = 0.05;
    this.root.add(ring);
    this.root.position.copy(this.position);
    game.scene.add(this.root);
    if (this.view.play) this.view.play(this.flying ? 'idle' : 'rise', { duration: 1.2, once: true });
    game.effects.darkSmoke(this.position, 10, 1.2);
    game.effects.pillar(this.position.clone(), 0x6a3cff, 0.9, 5, 0.9);
  }

  get damage() {
    return Math.round(this.game.stats.derived.attack * 0.45 * this.dmgBase + this.game.stats.derived.magic * 0.2);
  }

  takeDamage(amount) {
    if (this.dead) return;
    this.hp -= amount;
    this.game.ui.floating.spawn(`${amount}`, _v.copy(this.position).setY(this.position.y + this.height), 'shadowHurt');
    if (this.hp <= 0) this.dissolve();
  }

  dissolve() {
    if (this.dead) return;
    this.dead = true;
    this.game.effects.darkSmoke(this.position.clone(), 14, 1.3);
    this.game.effects.magic(this.position.clone().setY(this.position.y + 1), 0x6a3cff, 20, 2);
    this.root.parent && this.root.parent.remove(this.root);
    disposeObject(this.root);
  }

  update(dt) {
    if (this.dead) return;
    const g = this.game;
    this.life -= dt;
    this.stateT += dt;
    if (this.life <= 0) return this.dissolve();
    const p = g.player;
    let moveX = 0, moveZ = 0, sp = 0;
    if (this.state === 'rise') {
      if (this.stateT > 1.1) this.state = 'follow';
    } else {
      // hedef: oyuncunun yakınındaki en yakın düşman
      if (!this.target || this.target.dead || this.target.position.distanceTo(p.position) > 22) {
        this.target = g.enemies.nearestTo(this.position, 18, (e) => e.position.distanceTo(p.position) < 20);
      }
      this.attackCd -= dt;
      if (this.state === 'attack') {
        this.updateAttack(dt);
      } else if (this.target) {
        const tp = this.target.position;
        const dx = tp.x - this.position.x, dz = tp.z - this.position.z;
        const d = Math.hypot(dx, dz);
        const reach = (this.flying ? 14 : 2.3) + this.target.radius;
        this.facing = lerpAngle(this.facing, Math.atan2(dx, dz), 1 - Math.exp(-dt * 8));
        if (d > reach) { moveX = dx / d; moveZ = dz / d; sp = this.speed; }
        else if (this.attackCd <= 0) this.startAttack();
      } else {
        // oyuncuyu takip et (formasyon)
        const idx = g.shadows.active.indexOf(this);
        const ang = p.facing + Math.PI + (idx - (g.shadows.active.length - 1) / 2) * 0.6;
        const want = _v.set(p.position.x + Math.sin(ang) * 3.2, 0, p.position.z + Math.cos(ang) * 3.2);
        const dx = want.x - this.position.x, dz = want.z - this.position.z;
        const d = Math.hypot(dx, dz);
        if (d > 1) { moveX = dx / d; moveZ = dz / d; sp = Math.min(this.speed * 1.3, d * 2.5); this.facing = lerpAngle(this.facing, Math.atan2(dx, dz), 1 - Math.exp(-dt * 8)); }
        else this.facing = lerpAngle(this.facing, p.facing, 1 - Math.exp(-dt * 3));
        if (d > 40) { this.position.copy(want); g.effects.darkSmoke(this.position.clone(), 6, 1); }
      }
    }
    const k = 1 - Math.exp(-dt * 8);
    this.velocity.x += (moveX * sp - this.velocity.x) * k;
    this.velocity.z += (moveZ * sp - this.velocity.z) * k;
    this.position.x += this.velocity.x * dt;
    this.position.z += this.velocity.z * dt;
    if (!this.flying) g.physics.resolve(this.position, this.radius, this.height);
    const gh = g.physics.groundHeight(this.position.x, this.position.z);
    this.position.y = this.flying ? this.position.y + (gh + 6 - this.position.y) * (1 - Math.exp(-dt * 2)) : gh;
    this.root.position.copy(this.position);
    this.root.rotation.y = this.facing;
    const hs = Math.hypot(this.velocity.x, this.velocity.z);
    if (this.flying) {
      this.view.p.flap = 1;
      this.view.p.legsTuck = 1;
    } else if (this.state !== 'attack' && this.state !== 'rise') {
      this.view.play(hs > 3.5 ? 'run' : hs > 0.3 ? 'walk' : 'idle', { speed: 1 });
    }
    this.view.update(dt, { speed: hs });
  }

  startAttack() {
    this.state = 'attack';
    this.stateT = 0;
    this.hitDone = false;
    if (this.flying) {
      this.atk = { dur: 1.0, hitAt: 0.6, flying: true };
      this.view.play('charge', { duration: 1 });
    } else {
      const a = ATTACKS[pick(this.attacks)];
      this.atk = { ...a };
      this.view.play(a.anim, { duration: a.dur, once: true });
    }
  }

  updateAttack(dt) {
    const g = this.game;
    const a = this.atk;
    const p = this.stateT / a.dur;
    if (!this.hitDone && p >= a.hitAt) {
      this.hitDone = true;
      if (a.flying && this.target) {
        const from = this.view.mouthWorld(new THREE.Vector3());
        const dir = this.target.position.clone().setY(this.target.position.y + 1).sub(from).normalize();
        g.projectiles.spawn({
          pos: from, dir, speed: 28, radius: 0.9, life: 2, owner: 'player', color: 0x7a4cff, size: 0.6,
          onHit: (e) => g.combat.hitEnemy(e, { amount: this.damage * 1.4, crit: Math.random() < 0.15 }, { source: 'shadow', color: 0x7a4cff }),
          onExpire: (pos) => g.effects.magic(pos, 0x7a4cff, 14, 3),
        });
      } else {
        const range = (a.range || 2.4) + 0.5;
        for (const e of g.combat.enemiesInArc(this.position, this.facing, range, a.arc || 2)) {
          const dmg = { amount: Math.round(this.damage * (a.mult || 1) * rand(0.9, 1.1)), crit: Math.random() < 0.12 };
          if (dmg.crit) dmg.amount = Math.round(dmg.amount * 1.6);
          g.combat.hitEnemy(e, dmg, { source: 'shadow', color: 0x8a6cff, knockback: 1.5, knockDir: new THREE.Vector3(Math.sin(this.facing), 0, Math.cos(this.facing)), stagger: 0.4 });
          if (e.dead) g.shadows.giveXP(this.data, 20);
        }
      }
    }
    if (p >= 1) {
      this.state = 'follow';
      this.attackCd = rand(0.6, 1.2);
    }
  }
}

export class ShadowArmy {
  constructor(game) {
    this.game = game;
    this.active = [];
    this.pending = null;
  }

  get list() {
    return this.game.state.shadows;
  }

  reset() {
    for (const s of this.active) s.dissolve();
    this.active.length = 0;
    this.clearPending();
  }

  clearPending() {
    if (this.pending && this.pending.mist) this.pending.mist.parent?.remove(this.pending.mist);
    this.pending = null;
    this.game.ui.setExtractPrompt(null);
  }

  /** Çıkarılabilir düşman öldü: gölge çıkarma fırsatı */
  offerExtraction(enemy) {
    if (!enemy.extractable) return;
    this.clearPending();
    const type = enemy.bossId || (enemy.named === 'Gölge Komutanı' ? 'shadowKnight' : enemy.type);
    const pos = enemy.position.clone();
    pos.y = this.game.physics.groundHeight(pos.x, pos.z);
    const mist = new THREE.Mesh(new THREE.CylinderGeometry(enemy.radius * 1.5, enemy.radius * 2, 0.6, 24, 1, true),
      new THREE.MeshBasicMaterial({ color: 0x6a3cff, transparent: true, opacity: 0.35, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide }));
    mist.position.copy(pos).setY(pos.y + 0.3);
    this.game.scene.add(mist);
    this.pending = {
      type, name: enemy.named || enemy.name, pos, t: enemy.isBoss ? 30 : 10, attempts: 3, mist,
      boss: enemy.isBoss, radius: Math.max(3, enemy.radius + 2),
    };
  }

  update(dt) {
    const g = this.game;
    for (let i = this.active.length - 1; i >= 0; i--) {
      const s = this.active[i];
      s.update(dt);
      if (s.dead) this.active.splice(i, 1);
    }
    const pd = this.pending;
    if (pd) {
      pd.t -= dt;
      if (Math.random() < dt * 20) g.effects.darkSmoke(_v.set(pd.pos.x + rand(-1, 1), pd.pos.y, pd.pos.z + rand(-1, 1)), 1, 0.9);
      pd.mist.rotation.y += dt;
      const near = g.player.position.distanceTo(pd.pos) < pd.radius + 2;
      g.ui.setExtractPrompt(near ? pd : null);
      if (pd.t <= 0) this.clearPending();
    }
  }

  /** F tuşu ile çıkarım denemesi; true dönerse etkileşim tüketildi */
  tryExtract() {
    const g = this.game;
    const pd = this.pending;
    if (!pd) return false;
    if (g.player.position.distanceTo(pd.pos) > pd.radius + 2) return false;
    const chanceOk = pd.boss ? 0.5 : 0.55 + g.stats.derived.int * 0.005;
    g.player.view.play('castUp', { duration: 0.9, once: true });
    g.audio.play('arise');
    g.ui.ariseText();
    g.effects.pillar(pd.pos.clone(), 0x6a3cff, 2, 14, 1.4);
    g.effects.darkSmoke(pd.pos.clone(), 24, 1.6);
    g.cameraRig.addShake(0.5);
    if (Math.random() < chanceOk || pd.attempts === 1 && pd.boss) {
      const cls = SHADOW_CLASSES[pd.type] || { cls: 'Savaşçı' };
      const nm = pd.boss ? (BOSSES[pd.type]?.name || pd.name) : `${pick(SHADOW_NAMES)}`;
      const data = { id: uid(), type: pd.type, name: nm, cls: cls.cls, level: 1, xp: 0 };
      this.list.push(data);
      g.ui.toast(`Yeni gölge askeri: ${nm} (${cls.cls})`, 'shadow');
      g.events.emit('shadowExtracted', data);
      // kısa süreli gösteri: gölge yükselir ve oyuncuya katılır
      const s = new ShadowSoldier(g, data, pd.pos);
      s.life = 12;
      this.active.push(s);
      this.clearPending();
    } else {
      pd.attempts--;
      g.ui.floating.spawn('ÇIKARIM BAŞARISIZ', _v.copy(pd.pos).setY(pd.pos.y + 2.5), 'fail');
      if (pd.attempts <= 0) { g.ui.toast('Gölge dağıldı…', 'warn'); this.clearPending(); }
      else g.ui.toast(`Gölge direniyor… kalan deneme: ${pd.attempts}`, 'warn');
    }
    return true;
  }

  summonArmy(count, duration) {
    const g = this.game;
    const p = g.player;
    // mevcutları dağıt
    for (const s of this.active) s.dissolve();
    this.active.length = 0;
    let roster = [...this.list].sort((a, b) => this.power(b) - this.power(a)).slice(0, count);
    if (!roster.length) {
      roster = Array.from({ length: Math.min(2, count) }, (_, i) => ({ id: 'tmp' + i, type: 'skeleton', name: 'Gölge Er', cls: 'Savaşçı', level: 1, xp: 0, temp: true }));
    }
    roster.forEach((data, i) => {
      const ang = p.facing + Math.PI + (i - (roster.length - 1) / 2) * 0.7;
      const pos = new THREE.Vector3(p.position.x + Math.sin(ang) * 3, 0, p.position.z + Math.cos(ang) * 3);
      pos.y = g.physics.groundHeight(pos.x, pos.z);
      g.after(i * 0.15, () => {
        if (p.dead) return;
        const s = new ShadowSoldier(g, data, pos);
        s.life = duration;
        this.active.push(s);
      });
    });
    g.ui.toast(`${roster.length} gölge savaşçısı çağrıldı`, 'shadow');
  }

  power(d) {
    const c = SHADOW_CLASSES[d.type] || { hp: 1, dmg: 1 };
    return (c.hp + c.dmg) * (1 + 0.2 * d.level);
  }

  giveXP(data, amount) {
    if (data.temp) return;
    const real = this.list.find((x) => x.id === data.id);
    if (!real) return;
    real.xp += amount;
    while (real.xp >= real.level * 100) {
      real.xp -= real.level * 100;
      real.level++;
      this.game.ui.toast(`${real.name} gölgesi seviye ${real.level} oldu`, 'shadow');
    }
  }

  upgradeCost(d) {
    return { essence: d.level, gold: 40 * d.level };
  }

  upgrade(id) {
    const g = this.game;
    const d = this.list.find((x) => x.id === id);
    if (!d) return false;
    const c = this.upgradeCost(d);
    if (g.inventory.countMaterial('shadow_essence') < c.essence || g.state.gold < c.gold) {
      g.ui.toast(`Gerekli: ${c.essence} Gölge Özü ve ${c.gold} altın`, 'warn');
      return false;
    }
    g.inventory.removeMaterial('shadow_essence', c.essence);
    g.state.gold -= c.gold;
    d.level++;
    g.audio.play('levelUp', { volume: 0.5, pitch: 1.4 });
    g.ui.toast(`${d.name} seviye ${d.level}`, 'shadow');
    return true;
  }

  release(id) {
    const i = this.list.findIndex((x) => x.id === id);
    if (i >= 0) this.list.splice(i, 1);
  }
}

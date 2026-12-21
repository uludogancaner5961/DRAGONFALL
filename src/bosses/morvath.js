// Zindan bossu: MORVATH, Çürümüş Kral.
// Faz 1: ağır kombolar, yer çatlağı, alan darbesi
// Faz 2 (%50): yeşil ruh alevi, iskelet çağırma, ruh novası, daha hızlı
// Yapay zekâ: duruş/sersemleme sınırı, baskı altında karşı saldırı (kombo keser),
// oyuncunun yanına kayma, geri sıçrayıp uzaktan saldırma, duruma göre saldırı seçimi.
import * as THREE from 'three';
import { Enemy } from '../enemies/enemy.js';
import { BossBrain } from './bossBrain.js';
import { createMorvath } from '../enemies/enemyModels.js';
import { BOSSES, bossStatsForLevel } from '../config.js';
import { rand, wrapAngle } from '../core/utils.js';

const _v = new THREE.Vector3();

export class MorvathBoss extends Enemy {
  constructor(game, pos, level, profile = null) {
    // temel düşman altyapısını iskelet tipiyle kur, sonra boss değerlerini uygula
    super(game, 'skeleton', { level, pos, named: 'MORVATH' });
    const B = BOSSES.morvath;
    this.bossId = 'morvath';
    this.B = B;
    this.isBoss = true;
    // zindan profili (bkz. config DUNGEONS.*.boss): ad, unvan, çağrılan tür, renk tonu
    this.title = profile?.title || B.title;
    this.name = profile?.name || B.name;
    this.summonType = profile?.summon || 'skeleton';
    const l = level - 1;
    const st = bossStatsForLevel('morvath', level);
    this.maxHp = this.hp = st.hp;
    this.dmg = st.dmg;
    this.def = st.def;
    this.xp = st.xp;
    this.goldRange = B.gold.map((x) => x * (1 + l * 0.15));
    this.radius = B.radius;
    this.height = B.height;
    this.lockHeight = 3;
    this.speed = B.speed;
    this.aggro = 40;
    this.extractable = true;
    this.bloodColor = 0x50ff70;
    // görünümü değiştir
    this.root.remove(this.view.root);
    const view = game.assets.createCharacter('morvath') || createMorvath();
    this.setupMaterials(view);
    if (profile?.tint) { const c = new THREE.Color(profile.tint); for (const m of this.mats) if (m.color) m.color.lerp(c, 0.45); }
    this.root.add(this.view.root);
    this.phase = 1;
    this.comboLeft = 0;
    this.state = 'dormant';
    this.T = { ...this.T, attackCd: 1.6, attackRange: 3.6, attacks: ['slash'], voice: 0.5 };
    this.attackScale = 1.6;
    this.brain = new BossBrain(this, { poise: this.maxHp * 0.09, immuneAfter: 10, counterEvery: 6 });
    this.prefer = null;
  }

  get superArmor() {
    return this.state === 'attack';
  }

  onPoiseBreak() {
    if (this.dead || this.state === 'dormant') return;
    this.comboLeft = 0;
    this.customAttack('stagger');
    this.game.ui.floating.spawn('SERSEMLEDİ', _v.copy(this.position).setY(this.position.y + this.height), 'perfect');
  }

  wake() {
    if (this.state !== 'dormant') return;
    if (this.puppet) { this.game.coop?.requestWake(this); this.setState('chase'); return; }
    this.target = this.game.player;
    this.setState('chase');
    this.attackCd = 1.5;
  }

  alert() {
    if (this.state === 'dormant') return;
    super.alert();
  }

  update(dt, d) {
    if (this.state === 'dormant') {
      this.updateStatus(dt);
      this.view.update(dt, { speed: 0 });
      this.root.position.copy(this.position);
      this.root.rotation.y = this.facing;
      return;
    }
    // faz geçişi
    if (this.phase === 1 && this.hp < this.maxHp * 0.5 && !this.dead) {
      this.phase = 2;
      this.speed *= 1.25;
      this.setState('attack');
      this.atk = { name: 'phase', anim: 'roar', dur: 1.6, custom: true };
      this.view.play('roar', { duration: 1.6, once: true });
      this.game.audio.play('roar', { pitch: 0.7 });
      this.game.ui.bossPhase('Çürümüş Kral öfkeleniyor!');
      this.game.effects.pillar(this.position.clone(), 0x50ff70, 3, 12, 1.6);
      this.game.cameraRig.addShake(0.8);
    }
    if (this.phase === 2 && !this.dead && Math.random() < dt * 14) {
      this.game.effects.add.spawn(this.position.x + rand(-1, 1), this.position.y + rand(0.5, 4), this.position.z + rand(-1, 1), 0, 2, 0, 0.3, 2, 0.5, rand(0.3, 0.7), 0.8, -1, 1, 0.5);
    }
    if (!this.dead && !this.puppet) this.think(dt);
    super.update(dt, d);
  }

  /** Saldırı dışındaki kararlar: karşı saldırı, yana kayma, geri çekilme, uzak saldırı */
  think(dt) {
    const p = this.game.player;
    const dist = this.position.distanceTo(p.position);
    this.brain.update(dt, p, dist, 5.5);
    if (this.state !== 'chase' || p.dead) return;
    const B = this.brain;
    if (B.wantsCounter() && dist < 6) {
      B.usedCounter();
      this.comboLeft = 0;
      return this.customAttack('counter');
    }
    // dibindeyken ara sıra oyuncunun yanına/arkasına kay, hemen ardından saldır
    if (B.moveCd <= 0 && dist < 5 && Math.random() < dt * 1.5) {
      B.moveCd = rand(5, 9);
      return this.customAttack(Math.random() < 0.35 && this.hp < this.maxHp * 0.7 ? 'retreat' : 'sidestep');
    }
    // orta mesafe: yer çatlağı / nova / çağırma
    if (this.attackCd <= 0 && dist > 5 && dist < 15 && Math.random() < dt * 1.4) {
      const adds = this.game.enemies.list.filter((e) => !e.dead && e !== this).length;
      const k = this.prefer || B.pick({
        crack: 2.5,
        nova: this.phase === 2 && dist < 10 ? 1 : 0,
        summon: this.phase === 2 && adds < 4 ? 0.8 : 0,
      });
      this.prefer = null;
      if (k) this.customAttack(k);
    }
  }

  // Yakın menzilde boss saldırı seçimi (durum puanlı, tekrar etmeyen)
  startAttack(name, opts) {
    if (this.comboLeft > 0) {
      this.comboLeft--;
      return super.startAttack(this.comboLeft % 2 ? 'overhead' : 'slash');
    }
    const p = this.game.player;
    const rel = Math.abs(wrapAngle(Math.atan2(p.position.x - this.position.x, p.position.z - this.position.z) - this.facing));
    const adds = this.game.enemies.list.filter((e) => !e.dead && e !== this).length;
    const k = this.brain.pick({
      combo: 2.2,
      slam: 1.6,
      sweep: rel > 1.2 ? 3 : 1.3, // oyuncu yanda/arkada → geniş savuruş
      crack: 0.5,
      nova: this.phase === 2 ? 1 + (this.brain.pressure > this.maxHp * 0.02 ? 1.5 : 0) : 0,
      summon: this.phase === 2 && adds < 4 ? 0.5 : 0,
    });
    if (k === 'combo') {
      this.comboLeft = this.phase === 2 ? 2 : 1;
      return super.startAttack('slash');
    }
    if (k === 'slam' || k === 'sweep') return super.startAttack(k);
    return this.customAttack(k);
  }

  updateAttack(dt) {
    if (this.atk && this.atk.custom) return this.updateAttackCustom(dt);
    super.updateAttack(dt);
    if (this.state === 'chase' && this.comboLeft > 0) this.attackCd = 0.12; // kombo devamı bekletmesiz
  }

  netAttack(name, o = {}) {
    if (this.state === 'dormant') this.setState('chase');
    if (['summon', 'nova', 'crack', 'counter', 'stagger', 'sidestep', 'retreat'].includes(name)) this.customAttack(name, true);
    else super.netAttack(name, o);
  }

  customAttack(kind, net = false) {
    const g = this.game;
    if (this.puppet && !net) return;
    if (this.netId && !this.puppet) g.coop?.onMobAttack(this, kind);
    const durs = { summon: 1.8, nova: 2.0, crack: 1.3, counter: 0.85, stagger: 1.3, sidestep: 0.5, retreat: 0.6 };
    const anims = { summon: 'castUp', nova: 'castUp', crack: 'overhead', counter: 'sweep', stagger: 'hit', sidestep: 'dodge', retreat: 'dodge' };
    const fast = kind === 'stagger' || kind === 'counter' ? 1 : this.phase === 2 ? 0.9 : 1;
    this.atk = { name: kind, anim: anims[kind], dur: durs[kind] * fast, custom: true };
    this.fired = false;
    this.setState('attack');
    const anim = anims[kind] === 'overhead' ? 'attack2' : anims[kind];
    this.view.play(anim, { duration: this.atk.dur, once: true });
    if (this.target && kind !== 'stagger') this.faceTo(this.target.position, 1, 100);
    if (kind === 'counter') {
      // kısa ama okunabilir uyarı: kırmızı halka + "!" → oyuncu kaçınabilir
      g.effects.telegraph({ pos: this.position.clone(), radius: 4.8, dur: this.atk.dur * 0.5, color: 0xff2a2a });
      g.ui.floating.spawn('!', _v.copy(this.position).setY(this.position.y + this.height + 0.3), 'alert');
      g.audio.play('growl', { pitch: 0.5, volume: 0.9 });
    } else if (kind === 'sidestep' || kind === 'retreat') {
      const p = g.player.position;
      const toP = Math.atan2(p.x - this.position.x, p.z - this.position.z);
      const side = Math.random() < 0.5 ? 1 : -1;
      const ang = kind === 'retreat' ? toP + Math.PI : toP + side * Math.PI * 0.62;
      this.atk.dir = new THREE.Vector3(Math.sin(ang), 0, Math.cos(ang));
      g.effects.darkSmoke(this.position.clone(), 10, 1);
      g.audio.play('dash', { volume: 0.6, pitch: 0.7 });
      if (kind === 'retreat') this.prefer = 'crack';
    }
    if (kind === 'crack') {
      g.effects.telegraph({ pos: this.position.clone(), shape: 'rect', width: 2.6, length: 16, angle: this.facing, dur: this.atk.dur * 0.55, color: 0x50ff70 });
    } else if (kind === 'nova') {
      g.effects.telegraph({ pos: this.position.clone(), radius: 11, dur: this.atk.dur * 0.6, color: 0x50ff70 });
      g.ui.toast('Ruh Novası! Uzaklaş ya da tam zamanında kaçın!', 'danger');
    }
  }

  updateAttackCustom(dt) {
    const a = this.atk;
    const g = this.game;
    const p = this.stateT / a.dur;
    if (a.dir && p < 0.75) {
      // yana kayma / geri sıçrama
      const sp = a.name === 'retreat' ? 15 : 13;
      this.velocity.x = a.dir.x * sp;
      this.velocity.z = a.dir.z * sp;
      if (Math.random() < 0.5) g.effects.darkSmoke(this.position.clone(), 1, 0.7);
      if (this.target) this.faceTo(this.target.position, dt, 12);
    }
    if (a.name === 'counter' && !this.fired && p > 0.5) {
      this.fired = true;
      g.audio.play('swingHeavy', { pitch: 0.6, volume: 1 });
      g.effects.shockwave(this.position, 0x50ff70, 4.8, 0.4);
      g.cameraRig.addShake(0.6);
      for (const al of g.combat.alliesInRadius(this.position, 4.8)) {
        const kd = new THREE.Vector3(al.position.x - this.position.x, 0, al.position.z - this.position.z).normalize();
        g.combat.damageAlly(al, Math.round(this.dmg * 1.1), this, { knockback: 11, knockDir: kd, knockUp: 4, interrupt: true });
      }
    }
    if (!this.fired && p > 0.55 && (a.name === 'crack' || a.name === 'nova' || a.name === 'summon')) {
      this.fired = true;
      if (a.name === 'crack') {
        const dir = _v.set(Math.sin(this.facing), 0, Math.cos(this.facing)).clone();
        g.cameraRig.addShake(0.7);
        g.audio.play('slam');
        for (let i = 1; i <= 8; i++) {
          const pt = this.position.clone().addScaledVector(dir, i * 2);
          pt.y = g.physics.groundHeight(pt.x, pt.z);
          g.after(i * 0.035, () => {
            g.effects.debris(pt, 6, 0x3a4a30, 5);
            g.effects.magic(pt, 0x50ff70, 8, 2, 0.4, 0.6, 2);
          });
        }
        for (const al of g.combat.alliesInRadius(this.position, 17)) {
          const rel = new THREE.Vector3(al.position.x - this.position.x, 0, al.position.z - this.position.z);
          const along = rel.dot(dir);
          const perp = rel.clone().addScaledVector(dir, -along).length();
          if (along > 0 && along < 16.5 && perp < 1.6) g.combat.damageAlly(al, Math.round(this.dmg * 1.5), this, { knockback: 6, knockDir: dir, knockUp: 6 });
        }
      } else if (a.name === 'nova') {
        g.audio.play('shadow', { pitch: 0.6 });
        g.effects.shockwave(this.position, 0x50ff70, 11, 0.6);
        g.effects.sphereBurst(this.position.clone().setY(this.position.y + 2), 0x50ff70, 8, 0.6);
        g.effects.flash(this.position.clone().setY(this.position.y + 3), 0x50ff70, 80, 0.6, 30);
        g.cameraRig.addShake(0.8);
        for (const al of g.combat.alliesInRadius(this.position, 11)) {
          g.combat.damageAlly(al, Math.round(this.dmg * 1.8), this, { knockback: 9, knockDir: new THREE.Vector3(al.position.x - this.position.x, 0, al.position.z - this.position.z).normalize() });
        }
      } else if (a.name === 'summon') {
        g.audio.play('summon', { pitch: 0.7 });
        for (let i = 0; i < 3; i++) {
          const ang = this.facing + (i - 1) * 0.9;
          const pos = this.position.clone().add(new THREE.Vector3(Math.sin(ang) * 5, 0, Math.cos(ang) * 5));
          g.effects.pillar(pos, 0x50ff70, 1, 5, 1);
          g.effects.debris(pos, 8, 0x3a3428, 4);
          const e = g.enemies.spawn(this.summonType, pos, { level: this.level, noRespawn: true });
          if (e) { e.target = g.player; e.setState('chase'); e.xp = Math.round(e.xp * 0.3); }
        }
      }
    }
    if (p >= 1) {
      // yana kaydıktan sonra hemen saldır; sersemleme ve karşı saldırıdan sonra kısa nefes
      this.attackCd = a.name === 'sidestep' ? 0 : a.name === 'counter' ? 0.9 : 1.2 * (this.phase === 2 ? 0.7 : 1);
      this.velocity.x *= 0.2; this.velocity.z *= 0.2;
      this.setState('chase');
    }
  }

  die(opts) {
    if (this.dead) return;
    super.die(opts);
    this.game.events.emit('bossDefeated', this);
  }
}

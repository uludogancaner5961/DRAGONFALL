// Zindan bossu: MORVATH, Çürümüş Kral.
// Faz 1: ağır kombolar, yer çatlağı, alan darbesi
// Faz 2 (%50): yeşil ruh alevi, iskelet çağırma, ruh novası, daha hızlı
import * as THREE from 'three';
import { Enemy } from '../enemies/enemy.js';
import { createMorvath } from '../enemies/enemyModels.js';
import { BOSSES } from '../config.js';
import { rand } from '../core/utils.js';

const _v = new THREE.Vector3();

export class MorvathBoss extends Enemy {
  constructor(game, pos, level) {
    // temel düşman altyapısını iskelet tipiyle kur, sonra boss değerlerini uygula
    super(game, 'skeleton', { level, pos, named: 'MORVATH' });
    const B = BOSSES.morvath;
    this.bossId = 'morvath';
    this.B = B;
    this.isBoss = true;
    this.title = B.title;
    this.name = B.name;
    const l = level - 1;
    this.maxHp = this.hp = Math.round(B.hp * (1 + 0.32 * l));
    this.dmg = Math.round(B.dmg * (1 + 0.16 * l));
    this.def = Math.round(B.def * (1 + 0.15 * l));
    this.xp = Math.round(B.xp * (1 + 0.3 * l));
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
    this.root.add(this.view.root);
    this.phase = 1;
    this.comboLeft = 0;
    this.state = 'dormant';
    this.T = { ...this.T, attackCd: 1.6, attackRange: 3.6, attacks: ['slash'], voice: 0.5 };
    this.attackScale = 1.6;
  }

  wake() {
    if (this.state !== 'dormant') return;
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
    super.update(dt, d);
  }

  // Yakın menzilde boss saldırı seçimi
  startAttack(name, opts) {
    if (name === 'spit' || name === 'fireball' || name === 'thrust') name = 'slash';
    const d = this.target ? this.position.distanceTo(this.target.position) : 3;
    if (this.comboLeft > 0) {
      this.comboLeft--;
      return super.startAttack(this.comboLeft % 2 ? 'overhead' : 'slash');
    }
    const r = Math.random();
    if (this.phase === 2 && r < 0.18 && this.game.enemies.list.filter((e) => !e.dead && e !== this).length < 4) return this.customAttack('summon');
    if (this.phase === 2 && r < 0.38) return this.customAttack('nova');
    if (r < 0.55 && d > 3) return this.customAttack('crack');
    if (r < 0.72) return super.startAttack('slam');
    if (r < 0.85) return super.startAttack('sweep');
    this.comboLeft = this.phase === 2 ? 2 : 1;
    return super.startAttack('slash');
  }

  customAttack(kind) {
    const g = this.game;
    const durs = { summon: 1.8, nova: 2.0, crack: 1.3 };
    const anims = { summon: 'castUp', nova: 'castUp', crack: 'overhead' };
    this.atk = { name: kind, anim: anims[kind], dur: durs[kind] * (this.phase === 2 ? 0.9 : 1), custom: true };
    this.fired = false;
    this.setState('attack');
    this.view.play(anims[kind] === 'overhead' ? 'attack2' : 'castUp', { duration: this.atk.dur, once: true });
    if (this.target) this.faceTo(this.target.position, 1, 100);
    if (kind === 'crack') {
      g.effects.telegraph({ pos: this.position.clone(), shape: 'rect', width: 2.6, length: 16, angle: this.facing, dur: this.atk.dur * 0.55, color: 0x50ff70 });
    } else if (kind === 'nova') {
      g.effects.telegraph({ pos: this.position.clone(), radius: 11, dur: this.atk.dur * 0.6, color: 0x50ff70 });
      g.ui.toast('Ruh Novası! Uzaklaş ya da tam zamanında kaçın!', 'danger');
    }
  }

  updateAttack(dt) {
    const a = this.atk;
    if (!a || !a.custom) return super.updateAttack(dt);
    const g = this.game;
    const p = this.stateT / a.dur;
    if (!this.fired && p > 0.55) {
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
          const e = g.enemies.spawn('skeleton', pos, { level: this.level, noRespawn: true });
          if (e) { e.target = g.player; e.setState('chase'); e.xp = Math.round(e.xp * 0.3); }
        }
      }
    }
    if (p >= 1) {
      this.attackCd = 1.2 * (this.phase === 2 ? 0.7 : 1);
      this.setState('chase');
    }
  }

  die(opts) {
    if (this.dead) return;
    super.die(opts);
    this.game.events.emit('bossDefeated', this);
  }
}

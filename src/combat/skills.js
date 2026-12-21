// Yetenek sistemi: Q/E/R slotları, mana, bekleme süreleri ve 6 yeteneğin
// gerçek hasar/çarpışma mantığı.
import * as THREE from 'three';
import { SKILLS } from '../config.js';
import { rand, wrapAngle } from '../core/utils.js';

const CAST = {
  shadowSlash: { anim: 'attack1', dur: 0.5, fire: 0.26 },
  flameBurst: { anim: 'castUp', dur: 0.72, fire: 0.44 },
  phantomDash: { anim: 'thrust', dur: 0.42, fire: 0.05 },
  lightningStrike: { anim: 'cast', dur: 0.62, fire: 0.34 },
  shadowSummon: { anim: 'castUp', dur: 0.95, fire: 0.52 },
  dragonsWrath: { anim: 'cast', dur: 2.5, fire: 0.25, channel: true },
};

export class SkillSystem {
  constructor(game) {
    this.game = game;
    this.cd = {};
    this.current = null;
    this.channels = [];
    this._v = new THREE.Vector3();
  }

  reset() {
    this.current = null;
    this.channels.length = 0;
  }

  cooldownLeft(id) {
    return this.cd[id] || 0;
  }

  cooldownMax(id) {
    return SKILLS[id].cd;
  }

  tryCast(slot) {
    const g = this.game;
    const s = g.state;
    const id = s.slots[slot];
    const p = g.player;
    if (!id || !s.skills[id]) {
      g.ui.toast('Bu slota yetenek atanmamış (K: Yetenekler)', 'warn');
      return false;
    }
    if ((this.cd[id] || 0) > 0) {
      g.audio.play('error', { volume: 0.4 });
      return false;
    }
    if (g.online && !g.online.canCast(id)) return false;
    const def = SKILLS[id];
    if (p.mp < def.mana) {
      g.ui.floating.spawn('Mana yetersiz', this._v.copy(p.position).setY(p.position.y + 2.2), 'mana');
      g.audio.play('error', { volume: 0.4 });
      return false;
    }
    p.mp -= def.mana;
    this.cd[id] = def.cd;
    const c = CAST[id];
    const lv = s.skills[id];
    if (id !== 'phantomDash') p.autoAim(id === 'lightningStrike' ? 18 : 8);
    p.setState('cast');
    p.velocity.x *= 0.1; p.velocity.z *= 0.1;
    p.view.play(c.anim, { duration: c.dur, once: true, hold: !!c.channel });
    this.current = { id, lv, t: 0, fired: false, def: c, scale: def.scale(lv) };
    if (id === 'phantomDash') p.invulnerable = Math.max(p.invulnerable, 0.45);
    g.audio.play('castStart', { volume: 0.5 });
    g.events.emit('skillCast', id);
    if (g.online) g.online.onAction(c.anim, c.dur);
    return true;
  }

  updateCast(dt) {
    const cur = this.current;
    const p = this.game.player;
    if (!cur) { p.setState('normal'); return; }
    cur.t += dt;
    p.velocity.x *= 0.8; p.velocity.z *= 0.8;
    if (!cur.fired && cur.t >= cur.def.fire) {
      cur.fired = true;
      this['fire_' + cur.id](cur);
      if (this.game.online) this.game.online.onSkillFired(cur.id);
    }
    if (cur.channelUpdate) cur.channelUpdate(dt);
    if (cur.t >= cur.def.dur) {
      this.current = null;
      if (cur.def.channel) p.view.play('idle'), p.view.animator && p.view.animator.stop();
      p.setState('normal');
    }
  }

  update(dt) {
    for (const k in this.cd) if (this.cd[k] > 0) this.cd[k] = Math.max(0, this.cd[k] - dt);
    for (let i = this.channels.length - 1; i >= 0; i--) {
      const ch = this.channels[i];
      ch.t += dt;
      ch.update(dt);
      if (ch.t >= ch.dur) this.channels.splice(i, 1);
    }
    // kesilen yetenek (hasar vb.)
    if (this.current && this.game.player.state !== 'cast') this.current = null;
  }

  chest() {
    const p = this.game.player;
    return new THREE.Vector3(p.position.x, p.position.y + 1.2, p.position.z);
  }

  fwd() {
    const f = this.game.player.facing;
    return new THREE.Vector3(Math.sin(f), 0, Math.cos(f));
  }

  // ------------------------------------------------------------------ Gölge Kesiği
  fire_shadowSlash(cur) {
    const g = this.game;
    const sc = cur.scale;
    const dir = this.fwd();
    const start = this.chest().addScaledVector(dir, 1.0);
    start.y -= 0.2;
    g.effects.flash(start, 0x8a5cff, 20, 0.3, 10);
    g.audio.play('shadow');
    g.projectiles.spawn({
      pos: start, dir, speed: 24, radius: 1.7, life: 0.75, owner: 'player', color: 0x7a4cff,
      kind: 'crescent', size: 2.1 + cur.lv * 0.15, pierce: true, explodeOnGround: false,
      onHit: (e, pos) => {
        const dmg = g.combat.rollPlayerDamage({ atk: sc.atk, mag: sc.mag });
        g.combat.hitEnemy(e, dmg, { color: 0x9a6cff, knockback: 3, knockDir: dir, stagger: 0.6, source: 'player' });
        g.effects.magic(e.position.clone().setY(e.position.y + 1), 0x7a4cff, 14, 3);
      },
    });
  }

  // ------------------------------------------------------------------ Alev Patlaması
  fire_flameBurst(cur) {
    const g = this.game;
    const p = g.player;
    const r = cur.scale.radius;
    const pos = p.position.clone();
    g.effects.shockwave(pos, 0xff7a2a, r, 0.5);
    g.effects.groundBurst(pos, 0xff5010, r, 0.5);
    g.effects.sphereBurst(pos.clone().setY(pos.y + 1), 0xff6a20, r * 0.8, 0.45);
    g.effects.flash(pos.clone().setY(pos.y + 1.5), 0xff6a20, 80, 0.5, r * 4);
    for (let i = 0; i < 60 * g.effects.quality; i++) {
      const a = Math.random() * Math.PI * 2, d = rand(0.5, r);
      g.effects.fire(new THREE.Vector3(pos.x + Math.cos(a) * d, pos.y + 0.3, pos.z + Math.sin(a) * d), 1, 0.2, 3.5, 0.9);
    }
    g.cameraRig.addShake(0.6);
    g.audio.play('fire');
    for (const e of g.combat.enemiesInRadius(pos, r)) {
      const dmg = g.combat.rollPlayerDamage({ atk: cur.scale.atk, mag: cur.scale.mag });
      const dir = new THREE.Vector3(e.position.x - pos.x, 0, e.position.z - pos.z).normalize();
      g.combat.hitEnemy(e, dmg, { color: 0xff7a2a, knockback: 8, knockDir: dir, stagger: 1, source: 'player' });
      e.applyBurn && e.applyBurn(g.stats.derived.magic * 0.25 * cur.lv, 3);
    }
  }

  // ------------------------------------------------------------------ Hayalet Atılma
  fire_phantomDash(cur) {
    const g = this.game;
    const p = g.player;
    const mv = g.input.moveVector();
    let dir = this.fwd();
    if (Math.abs(mv.x) + Math.abs(mv.y) > 0.1) {
      const f = g.cameraRig.forward(new THREE.Vector3()), rr = g.cameraRig.right(new THREE.Vector3());
      dir = new THREE.Vector3(f.x * mv.y + rr.x * mv.x, 0, f.z * mv.y + rr.z * mv.x).normalize();
    } else if (g.cameraRig.lockTarget) {
      const t = g.cameraRig.lockTarget.position;
      dir = new THREE.Vector3(t.x - p.position.x, 0, t.z - p.position.z).normalize();
    }
    p.facing = Math.atan2(dir.x, dir.z);
    const from = p.position.clone();
    const dist = cur.scale.dist;
    // engel kontrolü
    const a = from.clone().setY(from.y + 1), b = a.clone().addScaledVector(dir, dist);
    const t = g.physics.sweep(a, b, 0.3);
    const to = from.clone().addScaledVector(dir, Math.max(0, dist * t - 0.6));
    to.y = g.physics.groundHeight(to.x, to.z);
    // iz efekti
    const steps = 14;
    for (let i = 0; i <= steps; i++) {
      const q = from.clone().lerp(to, i / steps).setY(0);
      q.y = g.physics.groundHeight(q.x, q.z) + 1;
      g.effects.magic(q, 0x9fd8ff, 4, 0.6, 0.35, 0.5, 0.5);
      g.effects.darkSmoke(q.clone().setY(q.y - 0.8), 1, 0.7);
    }
    g.effects.flash(from.clone().setY(from.y + 1), 0x9fd8ff, 30, 0.3, 10);
    g.effects.flash(to.clone().setY(to.y + 1), 0x9fd8ff, 30, 0.3, 10);
    g.audio.play('dash');
    // yol üzerindeki düşmanlar
    const seg = to.clone().sub(from);
    const segLen = seg.length() || 1;
    seg.divideScalar(segLen);
    for (const e of g.enemies.list) {
      if (e.dead || !e.targetable) continue;
      const rel = new THREE.Vector3(e.position.x - from.x, 0, e.position.z - from.z);
      const along = rel.dot(seg);
      if (along < -0.5 || along > segLen + 0.5) continue;
      const perp = rel.clone().addScaledVector(seg, -along).length();
      if (perp < 1.4 + e.radius) {
        const dmg = g.combat.rollPlayerDamage({ atk: cur.scale.atk, critBonus: 0.25 });
        g.combat.hitEnemy(e, dmg, { color: 0x9fd8ff, knockback: 2, knockDir: seg, stagger: 0.7, source: 'player' });
      }
    }
    p.position.copy(to);
    p.velocity.set(0, 0, 0);
    g.cameraRig.fovKick = 8;
  }

  // ------------------------------------------------------------------ Yıldırım
  fire_lightningStrike(cur) {
    const g = this.game;
    const p = g.player;
    let target = g.cameraRig.lockTarget && !g.cameraRig.lockTarget.dead ? g.cameraRig.lockTarget : null;
    if (!target) {
      let best = null, bd = 18;
      for (const e of g.enemies.list) {
        if (e.dead || !e.targetable) continue;
        const dx = e.position.x - p.position.x, dz = e.position.z - p.position.z;
        const d = Math.hypot(dx, dz);
        const ang = Math.abs(wrapAngle(Math.atan2(dx, dz) - p.facing));
        if (d < bd && ang < 1.2) { bd = d; best = e; }
      }
      target = best;
    }
    const strikeAt = (pos, e, delay, power) => {
      this.channels.push({
        t: 0, dur: delay + 0.01, fired: false,
        update: function (dt) {
          if (this.fired || this.t < delay) return;
          this.fired = true;
          const top = pos.clone().add(new THREE.Vector3(rand(-2, 2), 22, rand(-2, 2)));
          g.effects.lightning(top, pos, 0x9fd8ff, 0.35, 0.08);
          g.effects.shockwave(pos, 0x9fd8ff, 3, 0.35);
          g.effects.sparks(pos.clone().setY(pos.y + 0.5), 0xbfe8ff, 26, 9);
          g.cameraRig.addShake(0.4);
          g.audio.play('thunder', { volume: 0.9, pitch: rand(0.9, 1.1) });
          const victims = e ? [e] : g.combat.enemiesInRadius(pos, 2.5);
          for (const v of victims) {
            if (v.dead) continue;
            const dmg = g.combat.rollPlayerDamage({ atk: cur.scale.atk * power, mag: cur.scale.mag * power });
            g.combat.hitEnemy(v, dmg, { color: 0x9fd8ff, stagger: 1, source: 'player' });
            v.applyStun && v.applyStun(0.6);
          }
        },
      });
    };
    if (target) {
      strikeAt(target.position.clone(), target, 0, 1);
      // zincirleme
      const hit = new Set([target]);
      let last = target;
      for (let i = 0; i < cur.scale.chains; i++) {
        let nxt = null, nd = 8;
        for (const e of g.enemies.list) {
          if (e.dead || !e.targetable || hit.has(e)) continue;
          const d = e.position.distanceTo(last.position);
          if (d < nd) { nd = d; nxt = e; }
        }
        if (!nxt) break;
        hit.add(nxt);
        strikeAt(nxt.position.clone(), nxt, 0.12 * (i + 1), 0.7);
        last = nxt;
      }
    } else {
      const pos = p.position.clone().addScaledVector(this.fwd(), 8);
      pos.y = g.physics.groundHeight(pos.x, pos.z);
      strikeAt(pos, null, 0, 1);
    }
  }

  // ------------------------------------------------------------------ Gölge Çağrısı
  fire_shadowSummon(cur) {
    const g = this.game;
    const p = g.player;
    g.effects.pillar(p.position.clone(), 0x6a3cff, 2.5, 10, 1.2);
    g.effects.shockwave(p.position.clone(), 0x6a3cff, 8, 0.8);
    g.effects.darkSmoke(p.position.clone(), 30, 1.5);
    g.audio.play('summon');
    g.cameraRig.addShake(0.4);
    g.shadows.summonArmy(cur.scale.count, cur.scale.duration);
  }

  // ------------------------------------------------------------------ Ejderha Gazabı (kanallı)
  fire_dragonsWrath(cur) {
    const g = this.game;
    const p = g.player;
    g.audio.play('roar', { volume: 0.7, pitch: 1.3 });
    g.audio.play('breath', { volume: 0.9 });
    g.cameraRig.addShake(0.5);
    let tick = 0;
    const range = 12, arc = 0.9;
    cur.channelUpdate = (dt) => {
      if (cur.t > cur.def.dur - 0.2) return;
      tick -= dt;
      const dir = this.fwd();
      const mouth = this.chest().addScaledVector(dir, 0.9);
      mouth.y += 0.2;
      // akış parçacıkları
      const n = Math.ceil(14 * g.effects.quality);
      for (let i = 0; i < n; i++) {
        const spread = rand(-arc / 2, arc / 2) * 0.8;
        const a = p.facing + spread;
        const sp = rand(14, 24);
        const c = Math.random();
        g.effects.add.spawn(mouth.x, mouth.y, mouth.z, Math.sin(a) * sp, rand(-1, 1.5), Math.cos(a) * sp,
          1.3, 0.2 + c * 0.45, 0.12 + c * 0.15, rand(0.3, 0.6), rand(0.35, 0.6), -1, 1.5, 1.2);
      }
      if (Math.random() < 0.3) g.effects.flash(mouth.clone().addScaledVector(dir, 4), 0xff3a20, 20, 0.15, 16);
      g.cameraRig.addShake(0.06);
      if (tick <= 0) {
        tick = 0.16;
        for (const e of g.combat.enemiesInArc(p.position, p.facing, range, arc)) {
          const dmg = g.combat.rollPlayerDamage({ atk: cur.scale.atk * 0.35, mag: cur.scale.mag * 0.5 });
          g.combat.hitEnemy(e, dmg, { color: 0xff3a3a, knockback: 1.5, knockDir: dir, stagger: 0.3, source: 'player', noMiss: true });
          e.applyBurn && e.applyBurn(g.stats.derived.magic * 0.15, 2);
        }
      }
    };
  }
}

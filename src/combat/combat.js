// Savaş çekirdeği: hasar formülleri, kritik, savunma, isabet tespiti,
// vuruş duraklaması (hit-stop), geri itme, zehir.
import * as THREE from 'three';
import { rand, wrapAngle } from '../core/utils.js';
import { missChance } from '../shared/rules.js';

const _v = new THREE.Vector3();

export class Combat {
  constructor(game) {
    this.game = game;
  }

  /** Oyuncu hasarı hesapla */
  rollPlayerDamage({ atk = 1, mag = 0, flat = 0, critBonus = 0 } = {}) {
    const s = this.game.stats.derived;
    let base = s.attack * atk + s.magic * mag + flat;
    base *= rand(0.92, 1.08);
    const crit = Math.random() < s.critChance + critBonus;
    if (crit) base *= s.critDamage;
    // katsayılar: ortak oyunda sunucu hasarı bunlardan kendisi hesaplar
    return { amount: Math.max(1, Math.round(base)), crit, atk, mag, critBonus };
  }

  /** Savunma sonrası hasar */
  mitigate(amount, def) {
    return Math.max(1, Math.round(amount * (100 / (100 + def * 4))));
  }

  /**
   * Düşmana vur.
   * @param {object} enemy
   * @param {{amount:number, crit:boolean}} dmg
   * @param {object} opts {pos, knockback, stagger, color, source:'player'|'shadow', element}
   */
  hitEnemy(enemy, dmg, opts = {}) {
    if (!enemy || enemy.dead) return 0;
    if (enemy.isRemote) return 0; // diğer oyunculara hasarı YALNIZCA sunucu hesaplar
    const g = this.game;
    const hitPos = opts.pos || _v.copy(enemy.position).setY(enemy.position.y + enemy.height * 0.6);
    if (enemy.netId && g.coop) { g.coop.hit(enemy, dmg, opts, hitPos.clone()); return 0; } // ortak canavar: hasar sunucuda
    // DEX isabeti düşmanın kaçınmasına karşı (gölge askerleri ve süreli hasar ıskalamaz)
    if (opts.source !== 'shadow' && !opts.noMiss && Math.random() < missChance(g.stats.derived.accuracy, enemy.evasion)) {
      g.ui.floating.spawn('ISKA', hitPos, 'dodge');
      g.audio.play('swing', { volume: 0.35, pitch: 1.3 });
      return 0;
    }
    const final = this.mitigate(dmg.amount, enemy.def || 0);
    enemy.takeDamage(final, { ...opts, crit: dmg.crit });
    // Efektler
    const col = opts.color ?? (dmg.crit ? 0xffb040 : 0xffe0b0);
    g.effects.impact(hitPos, col, dmg.crit ? 1.4 : 1);
    if (enemy.bleeds !== false) g.effects.blood(hitPos, enemy.bloodColor ?? 0x6a0d10, dmg.crit ? 14 : 8);
    g.ui.floating.spawn(dmg.crit ? `${final}!` : `${final}`, hitPos, dmg.crit ? 'crit' : opts.source === 'shadow' ? 'shadow' : 'normal');
    if (opts.source !== 'shadow') {
      g.hitStop(dmg.crit ? 0.07 : 0.045);
      g.cameraRig.addShake(dmg.crit ? 0.45 : 0.25);
      // can çalma
      const ls = g.stats.derived.lifesteal;
      if (ls > 0 && g.player) g.player.heal(final * ls, true);
    }
    g.audio.play(enemy.sound === 'bone' ? 'hitBone' : 'hit', { volume: dmg.crit ? 1 : 0.8, pitch: rand(0.9, 1.1) });
    return final;
  }

  /** Oyuncuya vur */
  hitPlayer(amount, source, opts = {}) {
    const p = this.game.player;
    if (!p || p.dead) return false;
    if (p.invulnerable > 0) {
      if (!opts.silentDodge) this.game.ui.floating.spawn('KAÇINDI', _v.copy(p.position).setY(p.position.y + 2), 'dodge');
      p.onPerfectDodge && p.onPerfectDodge(source);
      return false;
    }
    const d = this.game.stats.derived;
    const coop = this.game.coop;
    if (coop) { amount *= coop.incomingMult(); coop.onHurt(); }
    const final = Math.max(1, Math.round(this.mitigate(amount, d.defense) * (1 - (d.damageReduction || 0))));
    p.takeDamage(final, { source, ...opts });
    return true;
  }

  /** Bir yay (arc) içindeki düşmanları bulur */
  enemiesInArc(origin, facing, range, arc, extraFilter) {
    const out = [];
    for (const e of this.game.enemies.list) {
      if (e.dead || !e.targetable) continue;
      const dx = e.position.x - origin.x, dz = e.position.z - origin.z;
      const d = Math.hypot(dx, dz) - e.radius;
      if (d > range) continue;
      if (Math.abs(e.position.y - origin.y) > Math.max(3, e.height + 1) && !e.flyingLow) continue;
      if (d > 0.4) {
        const ang = Math.atan2(dx, dz);
        if (Math.abs(wrapAngle(ang - facing)) > arc / 2) continue;
      }
      if (extraFilter && !extraFilter(e)) continue;
      out.push(e);
    }
    return out;
  }

  enemiesInRadius(pos, r) {
    const out = [];
    for (const e of this.game.enemies.list) {
      if (e.dead || !e.targetable) continue;
      const dx = e.position.x - pos.x, dz = e.position.z - pos.z;
      if (Math.hypot(dx, dz) - e.radius <= r) out.push(e);
    }
    return out;
  }

  /** Düşmanın hedefleyebileceği müttefikler (oyuncu + gölgeler) */
  alliesInRadius(pos, r) {
    const out = [];
    const p = this.game.player;
    if (p && !p.dead) {
      const d = Math.hypot(p.position.x - pos.x, p.position.z - pos.z);
      if (d <= r + p.radius) out.push(p);
    }
    for (const s of this.game.shadows.active) {
      if (s.dead) continue;
      const d = Math.hypot(s.position.x - pos.x, s.position.z - pos.z);
      if (d <= r + s.radius) out.push(s);
    }
    return out;
  }

  /** Düşman saldırısı oyuncu/gölge ayrımı yaparak uygular */
  damageAlly(ally, amount, source, opts = {}) {
    if (ally.isPlayer) return this.hitPlayer(amount, source, opts);
    ally.takeDamage(this.mitigate(amount, ally.def || 0), opts);
    return true;
  }
}

// Sunucu taraflı PvP savaş çözümü. İstemci yalnızca "şu saldırıyı şu yöne yaptım"
// der; hedef seçimi, menzil/açı kontrolü, bekleme süresi, mana, hasar, kritik,
// savunma, can çalma ve ölüm TAMAMEN burada hesaplanır.
import { PVP_ATTACKS, PVP_SKILLS, PVP_DAMAGE_SCALE, SKILLS, mitigate, LOBBY, inFreePvp } from '../../src/shared/rules.js';

const R = 0.45; // oyuncu yarıçapı
const wrap = (a) => { while (a > Math.PI) a -= Math.PI * 2; while (a < -Math.PI) a += Math.PI * 2; return a; };
const rand = (a, b) => a + Math.random() * (b - a);

export class Combat {
  constructor(server) {
    this.server = server;
  }

  /** Bu iki oyuncu şu an birbirine hasar verebilir mi? */
  canHarm(att, vic, now) {
    if (att === vic || att.dead || vic.dead || !att.room || att.room !== vic.room) return false;
    if (att.room === 'lobby') {
      // serbest PvP: ikisi de arenanın içinde olmalı (şehir ve dış alan güvenli)
      return inFreePvp(att.x, att.z) && inFreePvp(vic.x, vic.z) && vic.invulnUntil <= now;
    }
    const duel = this.server.duels.get(att.duelId);
    return !!duel && duel.state === 'fight' && vic.duelId === duel.id && vic.invulnUntil <= now;
  }

  canAttack(att) {
    if (att.dead || !att.room) return false;
    if (att.room === 'lobby') return inFreePvp(att.x, att.z);
    const duel = this.server.duels.get(att.duelId);
    return !!duel && duel.state === 'fight';
  }

  roll(att, { atk = 0, mag = 0, critBonus = 0 }) {
    const d = att.d;
    let dmg = (d.attack * atk + d.magic * mag) * rand(0.92, 1.08);
    const crit = Math.random() < d.critChance + critBonus;
    if (crit) dmg *= d.critDamage;
    return { amount: dmg * PVP_DAMAGE_SCALE, crit };
  }

  others(att) {
    return this.server.inRoom(att.room).filter((s) => s !== att);
  }

  // ------------------------------------------------------------------ Yakın dövüş
  melee(att, kind, facing) {
    const now = Date.now();
    const def = PVP_ATTACKS[kind];
    if (!def || !Number.isFinite(facing)) return;
    if (!this.canAttack(att)) return;
    const gap = def.minGap / att.d.attackSpeed * 1000;
    if (now - att.lastAtk < gap * 0.85) return; // çok hızlı saldırı isteği (hile/otomatik tıklama)
    att.lastAtk = now;
    att.r = facing;
    const hit = new Set();
    for (const v of this.others(att)) {
      if (!this.canHarm(att, v, now)) continue;
      const dx = v.x - att.x, dz = v.z - att.z;
      const dist = Math.hypot(dx, dz) - R;
      if (dist > def.range + 0.6) continue; // küçük gecikme toleransı
      if (dist > 0.5 && Math.abs(wrap(Math.atan2(dx, dz) - facing)) > def.arc / 2 + 0.15) continue;
      hit.add(v);
      this.damage(att, v, this.roll(att, { atk: def.mult }), kind);
    }
    if (def.shock) {
      const cx = att.x + Math.sin(facing) * def.shock.ahead, cz = att.z + Math.cos(facing) * def.shock.ahead;
      for (const v of this.others(att)) {
        if (hit.has(v) || !this.canHarm(att, v, now)) continue;
        if (Math.hypot(v.x - cx, v.z - cz) - R <= def.shock.radius) this.damage(att, v, this.roll(att, { atk: def.shock.mult }), 'shock');
      }
    }
  }

  // ------------------------------------------------------------------ Yetenekler
  skill(att, msg) {
    const now = Date.now();
    const id = msg && msg.id;
    const pdef = PVP_SKILLS[id];
    const lv = att.char.skills?.[id] || 0;
    if (att.dead || !att.room) return { ok: false, reason: 'Şu an yetenek kullanamazsın' };
    if (!pdef) return { ok: false, reason: 'Bu yetenek PvP\'de kullanılamaz' };
    if (lv <= 0) return { ok: false, reason: 'Yetenek öğrenilmemiş' };
    const def = SKILLS[id];
    if ((att.cds[id] || 0) > now) return { ok: false, reason: 'Bekleme süresi' };
    if (att.mp < def.mana) return { ok: false, reason: 'Mana yetersiz' };
    const facing = Number.isFinite(msg.f) ? msg.f : att.r;
    att.mp -= def.mana;
    att.cds[id] = now + def.cd * 1000 - 150;
    att.r = facing;
    const sc = def.scale(lv);
    // Güvenli bölgede (şehir) ya da düello geri sayımında: yalnızca görsel, HASAR YOK
    const harmful = this.canAttack(att);
    const others = harmful ? this.others(att).filter((v) => this.canHarm(att, v, now)) : [];
    const dirX = Math.sin(facing), dirZ = Math.cos(facing);
    const extra = {};
    switch (pdef.kind) {
      case 'line': {
        for (const v of others) {
          const rx = v.x - att.x, rz = v.z - att.z;
          const along = rx * dirX + rz * dirZ;
          const perp = Math.abs(rx * dirZ - rz * dirX);
          if (along > -0.5 && along < pdef.length && perp < pdef.width + R) this.damage(att, v, this.roll(att, { atk: sc.atk, mag: sc.mag }), id);
        }
        break;
      }
      case 'radius': {
        for (const v of others) if (Math.hypot(v.x - att.x, v.z - att.z) - R <= sc.radius) this.damage(att, v, this.roll(att, { atk: sc.atk, mag: sc.mag }), id);
        break;
      }
      case 'dash': {
        // varış noktası istemciden gelir ama uzunluğu ve sınırları sunucuda kısıtlanır
        let ex = Number(msg.end?.[0]), ez = Number(msg.end?.[1]);
        if (!Number.isFinite(ex) || !Number.isFinite(ez)) { ex = att.x + dirX * sc.dist; ez = att.z + dirZ * sc.dist; }
        let dx = ex - att.x, dz = ez - att.z;
        const len = Math.hypot(dx, dz);
        const maxLen = sc.dist + 1;
        if (len > maxLen) { dx = (dx / len) * maxLen; dz = (dz / len) * maxLen; }
        const sx = att.x, sz = att.z;
        const segLen = Math.hypot(dx, dz) || 1;
        for (const v of others) {
          const rx = v.x - sx, rz = v.z - sz;
          const along = (rx * dx + rz * dz) / segLen;
          if (along < -0.5 || along > segLen + 0.5) continue;
          const perp = Math.abs(rx * dz - rz * dx) / segLen;
          if (perp < pdef.width + R) this.damage(att, v, this.roll(att, { atk: sc.atk, critBonus: 0.25 }), id);
        }
        const [cx, cz] = this.server.clampPos(att, sx + dx, sz + dz);
        att.x = cx; att.z = cz; att.dirty = true;
        att.dashUntil = now + 900;
        att.invulnUntil = Math.max(att.invulnUntil, now + 450);
        att.lastMoveAt = now;
        extra.end = [cx, cz];
        break;
      }
      case 'target': {
        let first = null, best = Infinity;
        for (const v of others) {
          const dx = v.x - att.x, dz = v.z - att.z;
          const d = Math.hypot(dx, dz);
          if (d > pdef.range) continue;
          const ang = Math.abs(wrap(Math.atan2(dx, dz) - facing));
          if (ang > pdef.arc) continue;
          const score = (msg.target === v.sid ? -100 : 0) + d + ang * 4;
          if (score < best) { best = score; first = v; }
        }
        const chain = first ? [first] : [];
        let last = first;
        for (let i = 0; i < sc.chains && last; i++) {
          let nxt = null, nd = pdef.chainRange;
          for (const v of others) {
            if (chain.includes(v)) continue;
            const d = Math.hypot(v.x - last.x, v.z - last.z);
            if (d < nd) { nd = d; nxt = v; }
          }
          if (nxt) chain.push(nxt);
          last = nxt;
        }
        chain.forEach((v, i) => this.damage(att, v, this.roll(att, { atk: sc.atk * (i ? 0.7 : 1), mag: sc.mag * (i ? 0.7 : 1) }), id));
        extra.targets = chain.map((v) => v.sid);
        if (!first) extra.point = [att.x + dirX * 8, att.z + dirZ * 8];
        break;
      }
      case 'channel': {
        if (harmful) att.channel = { id, until: now + pdef.duration * 1000, next: now, sc, pdef };
        break;
      }
      default: break;
    }
    // görsel efekt: odadaki herkes görsün
    this.server.toRoom(att.room, 'act', { sid: att.sid, a: 'skill', id, f: facing, lv, ...extra }, att);
    this.server.sendMe(att);
    return { ok: true, extra };
  }

  /** Kanallı yetenekler (Ejderha Gazabı) – sunucu tikinde işlenir */
  tickChannel(att, now) {
    const ch = att.channel;
    if (!ch) return;
    if (now > ch.until || att.dead || !this.canAttack(att)) { att.channel = null; return; }
    if (now < ch.next) return;
    ch.next = now + ch.pdef.tick * 1000;
    for (const v of this.others(att)) {
      if (!this.canHarm(att, v, now)) continue;
      const dx = v.x - att.x, dz = v.z - att.z;
      const d = Math.hypot(dx, dz) - R;
      if (d > ch.pdef.range) continue;
      if (d > 0.5 && Math.abs(wrap(Math.atan2(dx, dz) - att.r)) > ch.pdef.arc / 2 + 0.1) continue;
      this.damage(att, v, this.roll(att, { atk: ch.sc.atk * 0.35, mag: ch.sc.mag * 0.5 }), ch.id);
    }
  }

  dodge(s) {
    const now = Date.now();
    if (s.dead || now < s.dodgeReadyAt) return;
    s.dodgeReadyAt = now + 550;
    s.invulnUntil = Math.max(s.invulnUntil, now + 420);
    s.dashUntil = now + 700;
  }

  // ------------------------------------------------------------------ Hasar ve ölüm
  damage(att, vic, roll, kind) {
    const now = Date.now();
    if (vic.invulnUntil > now) {
      this.server.toRoom(vic.room, 'dodged', { t: vic.sid, a: att.sid });
      return 0;
    }
    const final = mitigate(roll.amount, vic.d.defense, vic.d.damageReduction || 0);
    vic.hp = Math.max(0, vic.hp - final);
    vic.lastHurtAt = now;
    vic.lastHitBy = att.accountId;
    att.lastHurtAt = Math.max(att.lastHurtAt, now - 3000); // saldıran da savaşta sayılır
    if (att.d.lifesteal > 0) att.hp = Math.min(att.d.maxHp, att.hp + final * att.d.lifesteal);
    this.server.toRoom(vic.room, 'hit', { t: vic.sid, a: att.sid, d: final, c: roll.crit ? 1 : 0, hp: Math.round(vic.hp), mx: vic.d.maxHp, k: kind });
    this.server.sendMe(vic);
    if (vic.hp <= 0) this.server.onDeath(vic, att);
    return final;
  }

  respawnPoint() {
    // serbest PvP alanının hemen dışındaki güvenli kapı önü
    return [(Math.random() - 0.5) * 10, LOBBY.freePvp.z + LOBBY.freePvp.r + 8 + Math.random() * 4];
  }
}

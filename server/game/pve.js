// Ortak PvE örnekleri (parti üyeleri aynı bölgede/zindanda).
//
// YETKİ MODELİ
//  - Canavarların CANI, hasar hesabı, ölüm, XP ve ganimet SUNUCUDADIR. İstemci yalnızca
//    "şu canavara şu saldırı katsayısıyla vurdum" der; sunucu menzili (kendi bildiği konumlar),
//    hasar bütçesini, iskayı, kritiği, savunmayı ve rolü hesaplar.
//  - Yapay zekâ (hareket, saldırı seçimi, ejderha uçuşu) örneğin "host" istemcisinde çalışır;
//    host konumları ve saldırı başlangıçlarını yollar, diğerleri aynı canavarları kukla olarak
//    oynatır. Her istemci canavar saldırısının KENDİ oyuncusuna isabetini kendisi hesaplar
//    (PvE'de oyuncu canı zaten istemcidedir). Host düşerse liderlik başka üyeye geçer.
//  - Canavar doğurma sunucuda doğrulanır: tür, bölge/zindan seviye sınırı, boss bölgesi ve
//    bekleme süresi, sayı ve hız sınırı. Can, oyuncu sayısına göre sunucuda ölçeklenir.
import { ENEMY_TYPES, ELITE, BOSSES, ZONES, DUNGEONS, PARTY, PROGRESSION, enemyStatsForLevel, bossStatsForLevel } from '../../src/config.js';
import { applyXP, mitigate, missChance, coopShares, eliteXpMul, dungeonXp } from '../../src/shared/rules.js';
import { rollEnemyLoot, rollChest } from '../../src/inventory/lootRoll.js';
import { refill } from '../validate.js';

const BOSS_ZONE = { vyrax: 'mountains', astragon: 'lair', morvath: 'dungeon' };
const RANGE = { m: 6, s: 26, d: 26, h: 36 }; // yakın dövüş, yetenek, süreli hasar, gölge askeri (m)
const DMG_BUDGET = { rate: 8, cap: 40 }; // saldırı katsayısı / sn (yasal sürekli ≈ 4–5/sn; yetenek zinciri için birikim)
const MAX_MOBS = 80;
const num = (v, lo, hi, d = 0) => (typeof v === 'number' && Number.isFinite(v) ? Math.max(lo, Math.min(hi, v)) : d);
const INV_MAX = 40;

/** Sunucudaki karaktere eşya ekler (istemcideki Inventory.add ile aynı yığma kuralı) */
export function addItem(c, it) {
  if (!it || it.gold) return false;
  c.inventory = c.inventory || [];
  if (it.kind === 'material' || it.kind === 'consumable') {
    const key = it.kind === 'material' ? 'mat' : 'cons';
    const ex = c.inventory.find((x) => x.kind === it.kind && x[key] === it[key]);
    if (ex) { ex.qty += it.qty; return true; }
  }
  if (c.inventory.length >= INV_MAX) return false;
  c.inventory.push(it);
  return true;
}

export class PveManager {
  constructor(gs) {
    this.gs = gs;
    this.instances = new Map();
  }

  online(s) { return !!(s && s.socket && s.socket.connected && !s.disconnectedAt); }
  levelOf(inst) { return inst.dungeon ? DUNGEONS[inst.dungeon].level : ZONES[inst.zone].level; }

  info(m) {
    return { i: m.id, t: m.type, b: m.bossId || 0, l: m.level, e: m.elite ? 1 : 0, mi: m.mini ? 1 : 0, n: m.named || 0,
      x: m.x, y: m.y, z: m.z, r: m.r, hp: Math.round(m.hp), mx: m.maxHp, dm: m.dm };
  }
  alive(inst) { return [...inst.mobs.values()].filter((m) => !m.dead).map((m) => this.info(m)); }

  // ------------------------------------------------------------------ Katılma / ayrılma / host devri
  join(s, m = {}, ack = () => {}) {
    const zone = String(m.zone || '');
    const Z = ZONES[zone];
    if (!Z || Z.online) return ack({ ok: false, reason: 'Geçersiz bölge' });
    if (!s.partyId) return ack({ ok: false, reason: 'Partide değilsin' });
    const dungeon = zone === 'dungeon' ? (DUNGEONS[m.dungeon] ? m.dungeon : 'crypt') : null;
    const key = dungeon ? `dng:${s.partyId}:${dungeon}` : `pve:${s.partyId}:${zone}`;
    if (s.inst && s.inst.key !== key) this.leave(s);
    let inst = this.instances.get(key);
    if (!inst) {
      inst = { key, partyId: s.partyId, zone, dungeon, host: null, members: new Set(), mobs: new Map(), spawnLog: [], dstate: null, bossCd: {} };
      this.instances.set(key, inst);
    }
    inst.members.add(s);
    s.inst = inst;
    s.zone = zone;
    this.gs.joinRoom(s, key);
    if (Array.isArray(m.p) && m.p.length === 3 && m.p.every((v) => Number.isFinite(v))) [s.x, s.y, s.z] = m.p;
    s.lastActiveAt = Date.now();
    let fresh = false;
    if (!inst.host || !inst.members.has(inst.host) || !this.online(inst.host)) {
      inst.host = s;
      fresh = inst.mobs.size === 0;
    }
    const players = [...inst.members].filter((x) => x !== s && x.room === key).map((x) => x.publicInfo());
    ack({ ok: true, host: inst.host === s, fresh, hostSid: inst.host.sid, mobs: this.alive(inst), d: inst.dstate, n: inst.members.size, players });
    this.gs.toRoom(key, 'pve:n', inst.members.size);
    this.rescale(inst);
    this.gs.party.broadcastOf(s);
  }

  /** Oyuncu sayısı değişti: henüz hasar almamış canavarların canı yeni sayıya göre (boss dahil) */
  rescale(inst) {
    const n = inst.members.size;
    const out = [];
    for (const m of inst.mobs.values()) {
      if (m.dead || m.hp !== m.maxHp) continue;
      const mx = Math.round(m.hpBase * (1 + PARTY.hpPerMember[m.scale] * (n - 1)));
      if (mx === m.maxHp) continue;
      m.hp = m.maxHp = mx;
      out.push([m.id, mx]);
    }
    if (out.length) this.gs.toRoom(inst.key, 'pve:mx', out);
  }

  leave(s) {
    const inst = s.inst;
    if (!inst) return;
    inst.members.delete(s);
    s.inst = null;
    if (s.room === inst.key) this.gs.leaveRoom(s);
    if (!inst.members.size) { this.instances.delete(inst.key); return; }
    this.gs.toRoom(inst.key, 'pve:n', inst.members.size);
    this.rescale(inst);
    if (inst.host === s) this.migrate(inst);
  }

  migrate(inst) {
    const p = this.gs.party.parties.get(inst.partyId);
    const list = [...inst.members].filter((m) => this.online(m));
    const h = list.find((m) => p && m.accountId === p.leader) || list[0] || [...inst.members][0];
    inst.host = h;
    this.gs.toRoom(inst.key, 'pve:host', { sid: h.sid, mobs: this.alive(inst), d: inst.dstate });
  }

  /** Soket koptu: host ise hemen devret (canavarlar donmasın) */
  onDisconnect(s) {
    const inst = s.inst;
    if (inst && inst.host === s && inst.members.size > 1) {
      inst.members.delete(s);
      this.migrate(inst);
      inst.members.add(s); // oturum süresi dolana kadar üye sayılır; geri dönerse yeniden katılır
    }
  }

  onPartyLeft(s) {
    if (!s.inst) return;
    this.leave(s);
    s.socket?.emit('pve:left');
  }

  // ------------------------------------------------------------------ Host → sunucu
  spawn(s, list, ack = () => {}) {
    const inst = s.inst;
    if (!inst || inst.host !== s || !Array.isArray(list)) return ack([]);
    const now = Date.now();
    inst.spawnLog = inst.spawnLog.filter((t) => now - t < 10000);
    const n = inst.members.size;
    const out = [];
    for (const m of list.slice(0, 40)) {
      if (!m || inst.spawnLog.length >= 50 || inst.mobs.size >= MAX_MOBS) break;
      const id = String(m.i || '');
      if (!/^\d{1,6}\.\d{1,7}$/.test(id) || inst.mobs.has(id)) continue;
      if (![m.x, m.y, m.z].every((v) => Number.isFinite(v))) continue;
      const mob = this.makeMob(inst, m, now);
      if (!mob) continue;
      const k = PARTY.hpPerMember[mob.scale] * (n - 1);
      mob.maxHp = mob.hp = Math.round(mob.hpBase * (1 + k));
      mob.dm = Math.round((1 + PARTY.dmgPerMember[mob.scale] * (n - 1)) * 100) / 100;
      Object.assign(mob, { id, x: m.x, y: m.y, z: m.z, r: num(m.r, -10, 10), contrib: new Map(), dead: false });
      inst.mobs.set(id, mob);
      inst.spawnLog.push(now);
      out.push(this.info(mob));
    }
    if (out.length) s.socket?.to(inst.key).emit('pve:spawn', out);
    ack(out.map((o) => [o.i, o.hp, o.mx, o.dm]));
  }

  makeMob(inst, m, now) {
    if (m.b) {
      const b = String(m.b);
      if (!BOSSES[b] || BOSS_ZONE[b] !== inst.zone) return null;
      if ([...inst.mobs.values()].some((x) => x.bossId === b) || (inst.bossCd[b] || 0) > now) return null;
      const B = BOSSES[b];
      const lvl = b === 'morvath' ? this.levelOf(inst) + 2 : B.level;
      const st = bossStatsForLevel(b, lvl);
      return {
        bossId: b, type: b === 'morvath' ? 'skeleton' : null, level: lvl, hpBase: st.hp, def: st.def, eva: 0.05, radius: B.radius,
        goldRange: b === 'morvath' ? B.gold.map((x) => x * (1 + (lvl - 1) * 0.15)) : B.gold, xpWorth: B.xpWorth, scale: 'boss',
        named: inst.dungeon ? DUNGEONS[inst.dungeon].boss.name : null,
      };
    }
    const T = ENEMY_TYPES[m.t];
    const lvl = m.l | 0;
    if (!T || lvl < 1 || lvl > this.levelOf(inst) + 8) return null;
    const st = enemyStatsForLevel(T, lvl);
    const elite = !!m.e, mini = !!m.mi && !!inst.dungeon;
    const eg = elite ? ELITE.gold : 1;
    return {
      type: m.t, level: lvl, elite, mini, def: st.def, eva: st.evasion, radius: T.radius * (elite ? ELITE.scale : 1),
      hpBase: st.hp * (elite ? ELITE.hp : 1) * (mini ? 3 : 1), typeFactor: T.xp / 20, xpMul: eliteXpMul(elite, mini),
      goldRange: [T.gold[0] * eg * (1 + lvl * 0.2), T.gold[1] * eg * (1 + lvl * 0.2)], scale: inst.dungeon ? 'dungeon' : 'field',
      named: typeof m.n === 'string' ? m.n.slice(0, 40) : null,
    };
  }

  /** Konum anlık görüntüsü: [id, x*10, y*10, z*10, açı*100, durum, (boss) roll*100, pitch*100, glide*100] */
  snap(s, arr) {
    const inst = s.inst;
    if (!inst || inst.host !== s || !Array.isArray(arr)) return;
    const out = [];
    for (const e of arr.slice(0, 120)) {
      if (!Array.isArray(e) || e.length < 6 || e.length > 9) continue;
      const mob = inst.mobs.get(String(e[0]));
      if (!mob || mob.dead || !e.slice(1).every((v) => Number.isFinite(v))) continue;
      mob.x = e[1] / 10; mob.y = e[2] / 10; mob.z = e[3] / 10; mob.r = e[4] / 100;
      out.push(e);
    }
    if (out.length) s.socket?.to(inst.key).volatile.emit('pve:s', out);
  }

  /** Saldırı başlangıcı (kuklalar aynı saldırıyı oynatır): {i, n, t(hedef sid), o(atılma)} */
  act(s, m) {
    const inst = s.inst;
    if (!inst || inst.host !== s || !m || typeof m.n !== 'string' || m.n.length > 20) return;
    const mob = inst.mobs.get(String(m.i));
    if (!mob || mob.dead) return;
    s.socket?.to(inst.key).emit('pve:a', { i: mob.id, n: m.n, t: m.t | 0, o: m.o ? 1 : 0 });
  }

  /** Host olmayan biri bossu uyandırdı (arenaya girdi) → host'a ilet */
  wake(s, m) {
    const inst = s.inst;
    const mob = inst && m && inst.mobs.get(String(m.i));
    if (mob && mob.bossId && inst.host !== s) inst.host.socket?.emit('pve:wake', { i: mob.id });
  }

  /** Zindan akışı (host): dalga, kapı, boss odası. Geç katılan / yeni host bu durumu alır. */
  event(s, m) {
    const inst = s.inst;
    if (!inst || !inst.dungeon || inst.host !== s || !m || !['wave', 'gate', 'boss'].includes(m.e)) return;
    inst.dstate = { e: m.e, n: num(m.n, 0, 10) | 0 };
    s.socket?.to(inst.key).emit('pve:ev', inst.dstate);
  }

  hud(s, m) {
    if (!Array.isArray(m) || m.length !== 4 || !m.every((v) => Number.isFinite(v))) return;
    const [hp, mx, mp, mmx] = m.map((v) => Math.max(0, Math.round(v)));
    if (!s.hud || s.hud.hp !== hp || s.hud.mx !== mx || s.hud.mp !== mp || s.hud.mmx !== mmx) { s.hud = { hp, mx, mp, mmx }; s.hudDirty = true; }
  }

  // ------------------------------------------------------------------ Hasar (her üye)
  hit(s, m) {
    const inst = s.inst;
    if (!inst || !m) return;
    const mob = inst.mobs.get(String(m.i));
    if (!mob || mob.dead) return;
    const k = RANGE[m.k] ? m.k : 'm';
    let atk = num(m.a, 0, 5), mag = num(m.g, 0, 5), cb = num(m.b, 0, 0.5);
    if (k === 'h') { atk = 0.3; mag = 0; cb = 0; }
    if (atk + mag <= 0) return;
    if (Math.hypot(s.x - mob.x, s.z - mob.z) - (mob.radius || 1) > RANGE[k] + 4) return;
    // hasar bütçesi: aynı vuruş (w) en çok 10 hedefe, katsayısı bir kez ödenir
    const now = Date.now();
    s.dmgBudget = Math.min(DMG_BUDGET.cap, (s.dmgBudget ?? DMG_BUDGET.cap) + ((now - (s.dmgBudgetAt || now)) / 1000) * DMG_BUDGET.rate);
    s.dmgBudgetAt = now;
    const w = m.w | 0;
    if (s.lastSwing !== w || k === 'd') {
      if (s.dmgBudget < atk + mag) return;
      s.dmgBudget -= atk + mag;
      s.lastSwing = w;
      s.swingTargets = 0;
    }
    if (++s.swingTargets > 10) return;
    s.lastCombatAt = s.lastActiveAt = now;
    const d = s.d;
    const role = s.role;
    let dmg = (d.attack * atk * (role === 'warrior' ? 1.1 : 1) + d.magic * mag * (role === 'mage' ? 1.12 : 1)) * (0.92 + Math.random() * 0.16);
    const crit = Math.random() < d.critChance + cb + (role === 'assassin' && k !== 'h' ? 0.06 : 0);
    if (crit) dmg *= d.critDamage;
    const miss = !m.nm && k !== 'd' && Math.random() < missChance(d.accuracy, mob.eva);
    const final = miss ? 0 : mitigate(dmg, mob.def || 0);
    if (final > 0) {
      mob.hp = Math.max(0, mob.hp - final);
      mob.contrib.set(s.accountId, (mob.contrib.get(s.accountId) || 0) + final);
    }
    this.gs.toRoom(inst.key, 'pve:hp', {
      i: mob.id, hp: Math.round(mob.hp), by: s.sid, d: final, c: crit ? 1 : 0, ms: miss ? 1 : 0,
      st: num(m.st, 0, 1), kb: num(m.kb, 0, 12), f: num(m.f, -10, 10),
    });
    if (mob.hp <= 0) this.kill(inst, mob, s);
  }

  hurt(s) { s.lastCombatAt = s.lastActiveAt = Date.now(); }

  // ------------------------------------------------------------------ Ölüm ve ödüller
  eligible(inst, mob, now) {
    const cands = [...inst.members].filter((m) => this.online(m) && now - (m.lastActiveAt || 0) <= PARTY.afk);
    const near = (m) => Math.hypot(m.x - mob.x, m.z - mob.z) <= PARTY.range;
    const el = cands.filter((m) => (mob.contrib.get(m.accountId) || 0) > 0 || (near(m) && now - (m.lastCombatAt || 0) <= PARTY.combatWindow));
    // destek rolü: savaşan bir üyenin 25 m yakınında kalması yeter (iyileştirme)
    for (const m of cands) {
      if (!el.includes(m) && m.role === 'support' && near(m) && el.some((o) => Math.hypot(o.x - m.x, o.z - m.z) <= 25)) el.push(m);
    }
    return el;
  }

  kill(inst, mob, killer) {
    mob.dead = true;
    inst.mobs.delete(mob.id);
    const now = Date.now();
    const el = this.eligible(inst, mob, now);
    const shares = coopShares(
      { level: mob.level, typeFactor: mob.typeFactor, xpMul: mob.xpMul, bossId: mob.bossId, xpWorth: mob.xpWorth },
      el.map((m) => ({ id: m.accountId, level: m.level, dmg: mob.contrib.get(m.accountId) || 0 })),
    );
    this.gs.toRoom(inst.key, 'pve:die', { i: mob.id, by: killer.sid, el: el.map((m) => m.sid) });
    const bossName = mob.bossId ? mob.named || BOSSES[mob.bossId].name : null;
    el.forEach((m, j) => {
      const sh = shares[j];
      let mult = 1, note = '';
      if (mob.bossId) {
        const rec = (m.account.bossRewardAt ||= {});
        if (rec[mob.bossId] && now - rec[mob.bossId] < PARTY.bossRewardCooldown) { mult = 0.25; note = 'Bu bossu kısa süre önce yendin: ödül %25'; }
        rec[mob.bossId] = now;
      }
      const loot = rollEnemyLoot(
        { type: mob.type, isElite: mob.elite || mob.mini, isBoss: !!mob.bossId, bossId: mob.bossId, level: mob.level, goldRange: mob.goldRange },
        { luck: m.d.lootBonus || 0, goldBonus: m.d.goldBonus || 0, tierBonus: inst.dungeon ? 0.3 : 0, share: sh.share * mult, bonus: sh.bonus },
      );
      this.grant(m, { xp: Math.round(sh.xp * mult), items: loot, reason: bossName ? `${bossName} yenildi` : null, note,
        kill: { type: mob.type, elite: mob.elite ? 1 : 0, boss: mob.bossId || 0, mini: mob.mini ? 1 : 0, share: Math.round(sh.share * 100) } });
    });
    if (mob.bossId) {
      inst.bossCd[mob.bossId] = now + 60000;
      if (inst.dungeon && mob.bossId === 'morvath') this.clearDungeon(inst, now);
    }
  }

  clearDungeon(inst, now) {
    const D = DUNGEONS[inst.dungeon];
    inst.dstate = { e: 'clear', n: 0 };
    this.gs.toRoom(inst.key, 'pve:ev', inst.dstate);
    for (const m of inst.members) {
      if (!this.online(m) || now - (m.lastActiveAt || 0) > PARTY.afk) continue;
      const rec = (m.account.dungeonRewardAt ||= {});
      const cool = rec[inst.dungeon] && now - rec[inst.dungeon] < PARTY.dungeonRewardCooldown;
      rec[inst.dungeon] = now;
      const k = cool ? 0.3 : 1;
      const chest = cool ? rollChest(D.level + 2, 1, 0).slice(0, 2) : rollChest(D.level + 2, 1.6, m.d.lootBonus || 0);
      if (cool) chest[0].gold = Math.round(chest[0].gold * k);
      this.grant(m, { xp: Math.round(dungeonXp(D.level, 1, m.level) * k), items: chest, reason: `${D.name} tamamlandı`, dungeon: inst.dungeon,
        note: cool ? 'Aynı zindanı çok sık tamamladın: ödül azaltıldı' : '' });
    }
  }

  /** Ödülü sunucudaki karaktere uygula ve oyuncuya fark (delta) olarak bildir */
  grant(s, { xp = 0, items = [], reason = null, note = '', kill = null, dungeon = null }) {
    const c = s.char;
    const now = Date.now();
    if (xp > 0) {
      // tek oyunculu modla aynı XP hız kovası (standart canavar birimi)
      const b = refill(s.account.budgets || {}, now, c.level);
      const unit = PROGRESSION.xpUnit(c.level);
      if (xp / unit > b.xp) { xp = Math.max(0, Math.floor(b.xp * unit)); note = note || 'XP hız sınırına ulaşıldı'; }
      b.xp -= xp / unit;
      s.account.budgets = b;
    }
    const lv = c.level;
    if (xp > 0) applyXP(c, xp);
    const gold = items.reduce((a, it) => a + (it.gold || 0), 0);
    c.gold += gold;
    const given = items.filter((it) => !it.gold && addItem(c, it));
    const lost = items.filter((it) => !it.gold).length - given.length;
    c.gv = (c.gv || 0) + 1;
    s.recompute();
    s.socket?.emit('pve:reward', { xp, gold, items: given, gv: c.gv, reason, note: lost ? `${note ? note + ' · ' : ''}Envanter dolu: ${lost} eşya alınamadı` : note, kill, dungeon });
    this.gs.persist(s);
    if (c.level > lv) { this.gs.rosterUpsert(s); if (s.room) this.gs.toRoom(s.room, 'pu', s.publicInfo(), s); }
  }
}

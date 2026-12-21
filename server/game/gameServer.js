// Gerçek zamanlı oyun sunucusu: oturumlar, odalar (lobi / düello), konum doğrulama,
// delta anlık görüntüler, sohbet, oyuncu listesi, profil, düello davetleri,
// serbest PvP ölüm/yeniden doğma, ödüller (kasma korumalı), Elo puanı, sıralama.
//
// SEVİYE BAZLI EŞLEŞTİRME YOKTUR: herkes herkese düello daveti gönderebilir,
// serbest PvP alanında herkes herkesle savaşabilir. Seviye eşitlemesi yapılmaz.
import { Session } from './session.js';
import { PVP_DEFAULT } from '../store/supabaseStore.js';
import { Combat } from './combat.js';
import { NET, LOBBY, DUEL, PVP_REWARDS, VENDORS, VENDOR_RANGE, applyXP, pvpXp, eloUpdate, cosmeticsFor, inCity, gearPrice } from '../../src/shared/rules.js';
import { CONSUMABLES } from '../../src/config.js';
import { generateItem, makeConsumable } from '../../src/inventory/items.js';
import { validateCharacter } from '../validate.js';
import { PartyManager } from './party.js';
import { PveManager } from './pve.js';
import { ZONES, DUNGEONS } from '../../src/config.js';

const isPve = (room) => !!room && (room.startsWith('pve:') || room.startsWith('dng:'));

const clean = (t) => String(t || '').replace(/[\u0000-\u001f\u007f]/g, '').trim();

export class GameServer {
  constructor(io, store) {
    this.io = io;
    this.store = store;
    this.sessions = new Map(); // accountId -> Session
    this.bySid = new Map();
    this.duels = new Map();
    this.invites = new Map();
    this.combat = new Combat(this);
    this.lbCache = new Map();
    this.nextDuelId = 1;
    this.nextInviteId = 1;
    this.party = new PartyManager(this);
    this.pve = new PveManager(this);
  }

  start() {
    this.tickTimer = setInterval(() => this.tick(), 1000 / NET.tickRate);
    this.slowTimer = setInterval(() => this.slowTick(), 1000);
    this.hudTimer = setInterval(() => this.party.tickHud(), 500);
  }

  stop() {
    clearInterval(this.tickTimer);
    clearInterval(this.slowTimer);
    clearInterval(this.hudTimer);
    for (const t of this.party.kickTimers.values()) clearTimeout(t);
  }

  // ================================================================== Bağlantı
  onConnection(socket) {
    const userId = socket.data.userId;
    let s = this.sessions.get(userId);
    if (s) {
      // yeniden bağlanma ya da başka cihaz/sekmeden giriş: bellekteki (en güncel) durum korunur
      if (s.socket && s.socket.connected && s.socket.id !== socket.id) {
        s.socket.emit('kicked', 'Hesabına başka bir yerden giriş yapıldı.');
        s.socket.disconnect(true);
      }
      s.socket = socket;
      s.disconnectedAt = 0;
    } else {
      const account = socket.data.account;
      if (!account) { socket.emit('kicked', 'NO_PROFILE'); socket.disconnect(true); return; }
      account.pvp = { ...PVP_DEFAULT(), ...(account.pvp || {}) };
      s = new Session(account, socket);
      this.sessions.set(account.id, s);
      this.bySid.set(s.sid, s);
      this.broadcastSystem(`${s.name} çevrimiçi oldu.`);
      console.log(`[oyun] ${s.name} bağlandı (${this.sessions.size} çevrimiçi)`);
    }
    socket.join('online');
    this.bind(socket, s);
    // yeniden bağlanmada eski odasına (lobi/düello) geri döner; yeni oturum istemci
    // "lobby:enter" gönderene kadar odasız (macerada) bekler
    if (s.room) socket.join(s.room);
    this.sendInit(s);
    this.rosterUpsert(s);
    this.party.onConnect(s);
  }

  onDisconnect(s, socket) {
    if (s.socket !== socket) return; // eski soket
    s.disconnectedAt = Date.now();
    this.pve.onDisconnect(s);
    this.party.onDisconnect(s);
  }

  /** Yeniden bağlanma süresi dolan oturumu tamamen kaldır */
  removeSession(s) {
    if (s.duelId) this.endDuel(this.duels.get(s.duelId), s, 'disconnect');
    for (const [id, inv] of this.invites) if (inv.from === s || inv.to === s) this.invites.delete(id);
    this.pve.leave(s);
    this.leaveRoom(s);
    this.sessions.delete(s.accountId);
    this.bySid.delete(s.sid);
    this.io.to('online').emit('rd', s.sid);
    this.broadcastSystem(`${s.name} çevrimdışı oldu.`);
    this.persist(s);
  }

  bind(socket, s) {
    const on = (ev, fn) => socket.on(ev, (...args) => { try { fn(...args); } catch (e) { console.error(`[game] ${ev}:`, e); } });
    socket.on('disconnect', () => this.onDisconnect(s, socket));
    on('m', (m) => this.onMove(s, m));
    on('act', (m) => this.onAct(s, m));
    on('atk', (m) => m && this.combat.melee(s, String(m.k), Number(m.f)));
    on('skill', (m, ack) => { const r = this.combat.skill(s, m || {}); if (typeof ack === 'function') ack(r); });
    on('dodge', () => this.combat.dodge(s));
    on('chat', (m) => this.onChat(s, m));
    on('profile', (sid, ack) => { const t = this.bySid.get(Number(sid)); if (typeof ack === 'function') ack(t ? t.profile() : null); });
    on('duel:invite', (sid, ack) => { const r = this.invite(s, Number(sid)); if (typeof ack === 'function') ack(r); });
    on('duel:respond', (m) => this.respond(s, m || {}));
    on('lobby:enter', (m) => {
      if (!s.duelId && s.room !== 'lobby') {
        this.pve.leave(s);
        s.zone = 'lobby';
        this.joinRoom(s, 'lobby', true);
        if (m && m.at === 'portal') { // PvE geçidinden dönüş: geçidin önünde belir
          s.x = LOBBY.advPortal[0] + (Math.random() - 0.5) * 4; s.z = LOBBY.advPortal[1] - 7; s.r = Math.PI;
        }
      }
      this.sendInit(s);
      this.rosterUpsert(s);
    });
    on('lobby:leave', (m) => {
      if (!s.duelId) { this.leaveRoom(s); this.rosterUpsert(s); }
      const z = m && typeof m.zone === 'string' && ZONES[m.zone] && !ZONES[m.zone].online ? m.zone : null;
      if (z && !s.inst) { s.zone = z; this.party.broadcastOf(s); }
    });
    on('char:sync', (m, ack) => this.onSync(s, m, ack));
    on('shop:buy', (m, ack) => this.onShopBuy(s, m || {}, typeof ack === 'function' ? ack : () => {}));
    on('leaderboard', async (sort, ack) => { if (typeof ack === 'function') ack(await this.leaderboard(String(sort || 'wins'))); });
    // parti / arkadaşlar (kalıcı kayıt Supabase'de; bkz. party.js)
    const pa = (ev, fn) => socket.on(ev, async (m, ack) => {
      const reply = typeof ack === 'function' ? ack : () => {};
      if (!this.store) return reply({ ok: false, reason: 'Veritabanı yok' });
      if (!this.rateOk(s, 'party', 12)) return reply({ ok: false, reason: 'Çok hızlı' });
      try { reply(await fn(m && typeof m === 'object' ? m : {})); } catch (e) { console.error(`[parti] ${ev}:`, e.message); reply({ ok: false, reason: 'Sunucu hatası' }); }
    });
    pa('party:create', () => this.party.create(s));
    pa('party:invite', (m) => this.party.invite(s, m));
    pa('party:respond', (m) => this.party.respond(s, m));
    pa('party:leave', () => this.party.leaveById(s.accountId));
    pa('party:kick', (m) => this.party.kick(s, m));
    pa('party:leader', (m) => this.party.promote(s, m));
    pa('party:role', (m) => this.party.setRole(s, m));
    pa('party:inspect', (m) => this.party.inspect(s, m));
    pa('party:goto', (m) => this.party.goto(s, m));
    pa('party:dungeon', (m) => this.startDungeon(s, m));
    pa('fr:list', () => this.party.friends(s));
    pa('fr:add', (m) => this.party.friendAdd(s, m));
    pa('fr:accept', (m) => this.party.friendAccept(s, m));
    pa('fr:remove', (m) => this.party.friendRemove(s, m));
    // ortak PvE (bkz. pve.js)
    on('pve:join', (m, ack) => this.pve.join(s, m || {}, typeof ack === 'function' ? ack : () => {}));
    on('pve:leave', () => this.pve.leave(s));
    on('pve:spawn', (list, ack) => this.pve.spawn(s, list, typeof ack === 'function' ? ack : () => {}));
    on('pve:s', (arr) => this.pve.snap(s, arr));
    on('pve:a', (m) => this.pve.act(s, m));
    on('pve:w', (m) => this.pve.wake(s, m));
    on('pve:ev', (m) => this.pve.event(s, m));
    on('pve:h', (m) => this.pve.hit(s, m));
    on('pve:hurt', () => this.pve.hurt(s));
    on('pve:hud', (m) => this.pve.hud(s, m));
  }

  sendInit(s) {
    const players = s.room ? this.inRoom(s.room).filter((x) => x !== s).map((x) => x.publicInfo()) : [];
    s.socket.emit('init', {
      you: { ...s.publicInfo(), ...s.meInfo(), pvp: s.pvp, cosmetics: cosmeticsFor(s.pvp.wins) },
      room: s.room,
      players,
      roster: [...this.sessions.values()].map((x) => x.rosterInfo()),
      pvpCount: this.pvpCount(),
      duel: s.duelId ? this.duelInfo(this.duels.get(s.duelId), s) : null,
    });
  }

  // ================================================================== Odalar
  inRoom(room) {
    const out = [];
    if (!room) return out;
    for (const s of this.sessions.values()) if (s.room === room) out.push(s);
    return out;
  }

  joinRoom(s, room, toSpawn = false) {
    if (s.room === room) return;
    this.leaveRoom(s);
    s.room = room;
    s.socket?.join(room);
    if (room === 'lobby' && (toSpawn || !Number.isFinite(s.x))) {
      s.x = LOBBY.spawn[0] + (Math.random() - 0.5) * 8; s.z = LOBBY.spawn[1] + (Math.random() - 0.5) * 8; s.y = 0;
      s.lastMoveAt = Date.now();
    }
    s.status = s.computeStatus();
    s.dirty = true;
    this.toRoom(room, 'pj', s.publicInfo(), s);
  }

  leaveRoom(s) {
    if (!s.room) return;
    this.toRoom(s.room, 'pl', s.sid, s);
    s.socket?.leave(s.room);
    s.room = null;
    s.channel = null;
  }

  toRoom(room, ev, data, except = null) {
    if (!room) return;
    if (except && except.socket) except.socket.to(room).emit(ev, data);
    else this.io.to(room).emit(ev, data);
  }

  sendMe(s) {
    s.socket?.emit('me', s.meInfo());
  }

  /** Basit hız sınırı (oturum başına, olay türüne göre) */
  rateOk(s, key, perSec) {
    const now = Date.now();
    const r = (s.rates ||= {})[key] ||= { t: now, n: 0 };
    if (now - r.t > 1000) { r.t = now; r.n = 0; }
    return ++r.n <= perSec;
  }

  clampPos(s, x, z) {
    if (isPve(s.room)) {
      const h = (ZONES[s.inst?.zone]?.size || 240) / 2;
      return [Math.max(-h, Math.min(h, x)), Math.max(-h, Math.min(h, z))];
    }
    if (s.room && s.room.startsWith('duel:')) {
      const d = Math.hypot(x, z), lim = DUEL.r - 0.6;
      if (d > lim) { x = (x / d) * lim; z = (z / d) * lim; }
      return [x, z];
    }
    const h = LOBBY.half - 2;
    return [Math.max(-h, Math.min(h, x)), Math.max(-h, Math.min(h, z))];
  }

  // ================================================================== Hareket (hız doğrulamalı)
  onMove(s, m) {
    if (!Array.isArray(m) || m.length < 5 || !s.room || s.dead) return;
    if (!m.slice(0, 5).every((v) => typeof v === 'number' && Number.isFinite(v))) return;
    const [x, y, z, r, a] = m;
    const now = Date.now();
    if (isPve(s.room)) {
      // PvE: çarpışma istemcide; konum yalnızca menzil/ödül uzaklığı için (atılma yetenekleri serbest)
      if (Math.hypot(x - s.x, z - s.z) > 0.2 || Math.abs(r - s.r) > 0.05) s.lastActiveAt = now;
      [s.x, s.z] = this.clampPos(s, x, z);
      s.y = Math.max(-20, Math.min(80, y)); s.r = r; s.a = a | 0; s.lastMoveAt = now; s.dirty = true;
      return;
    }
    const dt = Math.max(0.03, Math.min(1.5, (now - s.lastMoveAt) / 1000));
    const dist = Math.hypot(x - s.x, z - s.z);
    const speedMax = NET.maxSpeed * Math.max(1, s.d.moveSpeed / 1.5);
    const allowed = speedMax * dt * 1.4 + 0.6 + (now < s.dashUntil ? NET.dashAllowance : 0);
    if (dist > allowed) {
      // ışınlanma / hız hilesi: konumu reddet ve düzelt
      s.socket?.emit('fix', [s.x, s.y, s.z]);
      s.lastMoveAt = now;
      return;
    }
    const [cx, cz] = this.clampPos(s, x, z);
    s.x = cx; s.z = cz;
    s.y = Math.max(-5, Math.min(30, y));
    s.r = r;
    s.a = a | 0;
    s.lastMoveAt = now;
    s.dirty = true;
    if (cx !== x || cz !== z) s.socket?.emit('fix', [s.x, s.y, s.z]);
  }

  onAct(s, m) {
    if (!m || !s.room || s.dead) return;
    const now = Date.now();
    s.actTimes = s.actTimes.filter((t) => now - t < 1000);
    if (s.actTimes.length > 8) return;
    s.actTimes.push(now);
    s.lastActiveAt = now;
    const allowed = ['attack1', 'attack2', 'attack3', 'heavy', 'dodge', 'backstep', 'cast', 'castUp', 'thrust', 'jump'];
    if (!allowed.includes(m.a)) return;
    this.toRoom(s.room, 'act', { sid: s.sid, a: m.a, d: Math.max(0.2, Math.min(3, Number(m.d) || 0.5)) }, s);
  }

  // ================================================================== Sohbet
  onChat(s, m) {
    const now = Date.now();
    let text = clean(m && m.text).slice(0, 180);
    if (!text) return;
    s.chatTimes = s.chatTimes.filter((t) => now - t < 10000);
    if (s.chatTimes.length >= 6 || (s.chatTimes.length && now - s.chatTimes[s.chatTimes.length - 1] < 700)) {
      s.socket?.emit('chat', { sys: 1, text: 'Çok hızlı yazıyorsun, biraz bekle.' });
      return;
    }
    s.chatTimes.push(now);
    const base = { from: s.name, sid: s.sid, lvl: s.level, title: s.title, ts: now };
    const pm = text.match(/^\/(p|parti)\s+(.+)$/i);
    if (pm || (m && m.ch === 'p')) { this.party.chat(s, (pm ? pm[2] : text).slice(0, 160), base); return; }
    const wm = text.match(/^\/(w|f|fısılda)\s+(\S+)\s+(.+)$/i);
    if (wm) {
      const target = [...this.sessions.values()].find((x) => x.name.toLowerCase() === wm[2].toLowerCase());
      if (!target) { s.socket?.emit('chat', { sys: 1, text: `${wm[2]} çevrimiçi değil.` }); return; }
      if (target === s) { s.socket?.emit('chat', { sys: 1, text: 'Kendine fısıldayamazsın.' }); return; }
      const msg = { ...base, text: wm[3].slice(0, 160), w: 1, to: target.name };
      target.socket?.emit('chat', msg);
      s.socket?.emit('chat', msg);
      return;
    }
    this.io.to('online').emit('chat', { ...base, text });
  }

  broadcastSystem(text) {
    this.io.to('online').emit('chat', { sys: 1, text, ts: Date.now() });
  }

  // ================================================================== Oyuncu listesi
  rosterUpsert(s) {
    s.status = s.computeStatus();
    this.io.to('online').emit('ro', s.rosterInfo());
  }

  pvpCount() {
    let n = 0;
    for (const s of this.sessions.values()) if (s.room === 'lobby' && s.inFreePvp && !s.dead) n++;
    return n;
  }

  // ================================================================== Ana tik (15 Hz)
  tick() {
    const now = Date.now();
    const rooms = new Map();
    for (const s of this.sessions.values()) {
      if (s.channel) this.combat.tickChannel(s, now);
      if (s.dead && s.respawnAt && now >= s.respawnAt && s.room === 'lobby') this.respawn(s);
      if (!s.room || !s.dirty) continue;
      s.dirty = false;
      if (!rooms.has(s.room)) rooms.set(s.room, []);
      // sıkıştırılmış: [sid, x*10, y*10, z*10, açı*100, animasyon]
      rooms.get(s.room).push([s.sid, Math.round(s.x * 10), Math.round(s.y * 10), Math.round(s.z * 10), Math.round(s.r * 100), s.a]);
    }
    for (const [room, arr] of rooms) this.io.to(room).volatile.emit('s', arr);
    for (const d of this.duels.values()) this.tickDuel(d, now);
  }

  slowTick() {
    const now = Date.now();
    for (const s of [...this.sessions.values()]) {
      if (s.disconnectedAt && now - s.disconnectedAt > NET.reconnectGrace * 1000) { this.removeSession(s); continue; }
      // yenilenme
      if (!s.dead) {
        const before = Math.round(s.hp) + Math.round(s.mp) * 10000;
        s.mp = Math.min(s.d.maxMp, s.mp + s.d.mpRegen);
        const inDuel = s.room && s.room.startsWith('duel:');
        if (!inDuel && !isPve(s.room)) {
          if (s.room === 'lobby' && inCity(s.x, s.z)) s.hp = Math.min(s.d.maxHp, s.hp + s.d.maxHp * 0.04);
          else if (now - s.lastHurtAt > 6000) s.hp = Math.min(s.d.maxHp, s.hp + s.d.maxHp * 0.012 + s.d.hpRegen);
        }
        if (Math.round(s.hp) + Math.round(s.mp) * 10000 !== before && !isPve(s.room)) {
          this.sendMe(s);
          if (s.room && !inDuel) this.toRoom(s.room, 'hpu', [s.sid, Math.round(s.hp), s.d.maxHp], s);
        }
      }
      const st = s.computeStatus();
      if (st !== s.status) this.rosterUpsert(s);
    }
    for (const [id, inv] of this.invites) if (now > inv.expires) { this.invites.delete(id); inv.from.socket?.emit('duel:inviteResult', { id, accepted: false, reason: 'Davet zaman aşımına uğradı' }); }
    this.io.to('online').emit('pvpCount', this.pvpCount());
  }

  // ================================================================== Ölüm / yeniden doğma
  onDeath(vic, killer) {
    vic.dead = true;
    vic.channel = null;
    if (vic.duelId) {
      const d = this.duels.get(vic.duelId);
      this.toRoom(vic.room, 'died', { t: vic.sid, by: killer?.sid, respawnIn: 0 });
      this.endDuel(d, vic, 'ko');
      return;
    }
    vic.respawnAt = Date.now() + 8000;
    this.toRoom(vic.room, 'died', { t: vic.sid, by: killer?.sid, respawnIn: 8 });
    this.rosterUpsert(vic);
    if (killer && killer !== vic) {
      this.io.to('online').emit('feed', { k: killer.name, v: vic.name, kl: killer.level, vl: vic.level });
      killer.pvp.kills++;
      vic.pvp.deaths++;
      this.rewardKill(killer, vic);
    }
    this.persist(vic);
  }

  respawn(s) {
    const [x, z] = this.combat.respawnPoint();
    s.dead = false;
    s.respawnAt = 0;
    s.hp = s.d.maxHp;
    s.mp = s.d.maxMp;
    s.x = x; s.z = z; s.y = 0;
    s.invulnUntil = Date.now() + 3000; // doğuş koruması
    s.lastMoveAt = Date.now();
    s.dirty = true;
    this.toRoom(s.room, 'respawn', { sid: s.sid, p: [x, 0, z], hp: s.hp, mx: s.d.maxHp });
    this.sendMe(s);
    this.rosterUpsert(s);
  }

  // ================================================================== Ödüller (sunucu hesaplar, kasma korumalı)
  async rewardKill(killer, vic) {
    let n = 0;
    try {
      n = await this.store.recordKill(killer.accountId, vic.accountId, killer.level, vic.level, PVP_REWARDS.killWindowMs);
    } catch (e) {
      console.error('[oyun] öldürme kaydı:', e.message);
      n = PVP_REWARDS.killPairMult.length; // kayıt yapılamadıysa ödül verme (kasma koruması)
    }
    const mult = PVP_REWARDS.killPairMult[Math.min(n, PVP_REWARDS.killPairMult.length - 1)];
    const R = PVP_REWARDS.kill;
    const reward = {
      xp: Math.round(pvpXp(R, killer.level, vic.level) * mult),
      gold: Math.round(R.gold * mult),
      points: Math.round(R.points * mult),
      reason: `${vic.name} alt edildi`,
      limited: mult < 1,
    };
    this.grant(killer, reward);
    if (vic.pvp.points > 0) vic.pvp.points = Math.max(0, vic.pvp.points - Math.round(3 * mult));
    this.persist(vic);
  }

  /** Ödülü bellekteki karaktere uygular (sunucu hesaplar; istemci yalnızca bildirimi alır) */
  applyReward(s, r) {
    if (!r || (!r.xp && !r.gold && !r.points)) return;
    const lv = s.level;
    if (r.xp > 0) applyXP(s.char, r.xp);
    if (r.gold > 0) s.char.gold += r.gold;
    if (r.points) s.pvp.points = Math.max(0, s.pvp.points + r.points);
    s.char.gv = (s.char.gv || 0) + 1;
    s.recompute();
    const c = s.char;
    s.socket?.emit('reward', {
      reason: r.reason, note: r.note || '', limited: !!r.limited, xp: r.xp || 0, goldGain: r.gold || 0, points: r.points || 0,
      total: s.pvp.points, title: s.title, levelUp: c.level > lv,
      char: { level: c.level, xp: c.xp, gold: c.gold, statPoints: c.statPoints, skillPoints: c.skillPoints, gv: c.gv },
    });
    this.rosterUpsert(s);
    if (s.level > lv && s.room) this.toRoom(s.room, 'pu', s.publicInfo(), s);
  }

  grant(s, r) {
    this.applyReward(s, r);
    this.persist(s);
  }

  /** Oyuncu(lar) başına sıralı veritabanı işlemi: eski bir kayıt yenisinin üstüne yazamaz */
  enqueue(list, op) {
    const prev = Promise.all(list.map((s) => s.chain || Promise.resolve()));
    const p = prev.then(op).catch((e) => console.error('[oyun] kayıt hatası:', e.message));
    for (const s of list) s.chain = p;
    return p;
  }

  /** Oyuncunun güncel durumunu Supabase'e yazar (ardışık çağrılar birleştirilir) */
  persist(s) {
    if (!this.store) return Promise.resolve();
    if (s.savePending) return s.chain;
    s.savePending = true;
    return this.enqueue([s], async () => {
      s.savePending = false;
      await this.store.save(s.accountId, { character: s.char, pvp: s.pvp, budgets: s.account.budgets });
      this.lbCache.clear();
    });
  }

  async saveAll() {
    await Promise.all([...this.sessions.values()].map((s) => this.persist(s)));
  }

  /** Parti lideri zindan başlatır: eski çalıştırma sıfırlanır, çevrimiçi üyeler ışınlanır */
  startDungeon(s, { id } = {}) {
    const p = this.party.partyOf(s);
    if (!p) return { ok: false, reason: 'Partide değilsin.' };
    if (p.leader !== s.accountId) return { ok: false, reason: 'Zindanı parti lideri başlatır.' };
    const D = DUNGEONS[id];
    if (!D) return { ok: false, reason: 'Geçersiz zindan.' };
    if (s.level < D.level - 5) return { ok: false, reason: `${D.name} için en az Sv ${D.level - 5} olmalısın.` };
    if (s.duelId) return { ok: false, reason: 'Düellodayken olmaz.' };
    const key = `dng:${p.id}:${id}`;
    const old = this.pve.instances.get(key);
    if (old) {
      for (const m of old.members) { m.inst = null; if (m.room === key) this.leaveRoom(m); }
      this.pve.instances.delete(key);
    }
    let n = 0;
    for (const m of p.members) {
      const t = this.sessions.get(m.id);
      if (!t || !this.party.online(m.id) || t.duelId) continue;
      t.socket.emit('party:tp', { zone: 'dungeon', dungeon: id, by: s.name });
      n++;
    }
    this.party.say(p.id, `${s.name} ${D.name} zindanını başlattı (${n} üye).`);
    return { ok: true, n };
  }

  // ================================================================== Karakter senkronizasyonu
  async onSync(s, m, ack) {
    const reply = typeof ack === 'function' ? ack : () => {};
    const now = Date.now();
    if (s.lastSyncAt && now - s.lastSyncAt < 1000) return reply({ ok: false, reason: 'Çok sık kayıt', retry: true });
    s.lastSyncAt = now;
    const prev = s.char;
    const res = validateCharacter(prev, m && m.character, s.account.budgets, now);
    if (res.stale) return reply({ ok: false, reason: res.reason, retry: true }); // istemci sunucu ödülünü henüz işlemedi
    if (!res.ok) {
      console.warn(`[sync] ${s.name} reddedildi: ${res.reason}`);
      return reply({ ok: false, reason: res.reason, character: prev });
    }
    res.character.name = s.name;
    s.account.character = res.character;
    s.account.budgets = res.budgets;
    s.recompute();
    this.persist(s);
    this.rosterUpsert(s);
    if (s.room) this.toRoom(s.room, 'pu', s.publicInfo(), s);
    reply({ ok: true });
  }

  // ================================================================== Şehir satıcıları (sunucu yetkili)
  async onShopBuy(s, m, reply) {
    const now = Date.now();
    if (now - (s.lastShopAt || 0) < 400) return reply({ ok: false, reason: 'Biraz yavaş' });
    s.lastShopAt = now;
    const vendor = VENDORS[m.vendor];
    const vpos = LOBBY.vendors[m.vendor];
    if (!vendor || !vpos) return reply({ ok: false, reason: 'Satıcı bulunamadı' });
    if (s.room !== 'lobby' || s.dead) return reply({ ok: false, reason: 'Satıcılar yalnızca şehirde' });
    if (Math.hypot(s.x - vpos[0], s.z - vpos[1]) > VENDOR_RANGE) return reply({ ok: false, reason: 'Satıcıya çok uzaksın' });
    // istemcinin bekleyen ilerlemesi önce doğrulanır (aynı kurallarla)
    if (m.character) {
      const res = validateCharacter(s.char, m.character, s.account.budgets, now);
      if (!res.ok) return reply({ ok: false, reason: `Kayıt reddedildi: ${res.reason}`, character: s.char });
      res.character.name = s.name;
      s.account.character = res.character;
      s.account.budgets = res.budgets;
    }
    const c = s.char;
    let bought;
    if (vendor.slots) {
      const slot = String(m.slot), tier = String(m.tier);
      if (!vendor.slots.includes(slot) || !vendor.tiers.includes(tier)) return reply({ ok: false, reason: 'Bu satıcıda yok', character: c });
      const price = gearPrice(c.level, tier);
      if (c.gold < price) return reply({ ok: false, reason: 'Altın yetersiz', character: c });
      if ((c.inventory || []).length >= 40) return reply({ ok: false, reason: 'Envanter dolu', character: c });
      bought = generateItem(slot, c.level, tier);
      c.gold -= price;
      c.inventory.push(bought);
    } else {
      const id = String(m.item), n = Math.max(1, Math.min(10, Math.floor(Number(m.n) || 1)));
      if (!vendor.potions.includes(id)) return reply({ ok: false, reason: 'Bu satıcıda yok', character: c });
      const price = CONSUMABLES[id].price * n;
      if (c.gold < price) return reply({ ok: false, reason: 'Altın yetersiz', character: c });
      const ex = c.inventory.find((x) => x.kind === 'consumable' && x.cons === id);
      if (ex) ex.qty = Math.min(999, ex.qty + n);
      else if (c.inventory.length >= 40) return reply({ ok: false, reason: 'Envanter dolu', character: c });
      else c.inventory.push(makeConsumable(id, n));
      c.gold -= price;
      bought = { name: CONSUMABLES[id].name, qty: n };
    }
    s.recompute();
    this.persist(s);
    reply({ ok: true, item: bought, character: c });
  }

  // ================================================================== Sıralama
  async leaderboard(sort) {
    if (!this.store) return [];
    if (!['wins', 'points', 'level', 'winrate'].includes(sort)) sort = 'wins';
    const c = this.lbCache.get(sort);
    if (c && Date.now() - c.t < 8000) return c.data;
    const rows = await this.store.leaderboard(sort, 10);
    const online = new Set([...this.sessions.values()].map((s) => s.name.toLowerCase()));
    const data = rows.map((r) => ({ ...r, online: online.has(String(r.name).toLowerCase()) }));
    this.lbCache.set(sort, { t: Date.now(), data });
    return data;
  }

  // ================================================================== Düello
  invite(from, toSid) {
    const to = this.bySid.get(toSid);
    if (!to || to === from) return { ok: false, reason: 'Oyuncu bulunamadı' };
    if (from.duelId) return { ok: false, reason: 'Zaten düellodasın' };
    if (to.duelId) return { ok: false, reason: `${to.name} şu an düelloda` };
    if (!from.room || !to.room) return { ok: false, reason: 'İki oyuncu da lobide olmalı' };
    if (from.dead || to.dead) return { ok: false, reason: 'Ölü oyuncu düelloya davet edilemez' };
    for (const inv of this.invites.values()) {
      if (inv.from === from && inv.to === to) return { ok: false, reason: 'Davet zaten gönderildi' };
    }
    const n = [...this.invites.values()].filter((i) => i.from === from).length;
    if (n >= 3) return { ok: false, reason: 'Çok fazla bekleyen davet' };
    const id = this.nextInviteId++;
    const inv = { id, from, to, expires: Date.now() + 20000 };
    this.invites.set(id, inv);
    to.socket?.emit('duel:invited', { id, from: from.rosterInfo(), expiresIn: 20 });
    return { ok: true, id };
  }

  respond(s, { id, accept }) {
    const inv = this.invites.get(Number(id));
    if (!inv || inv.to !== s) return;
    this.invites.delete(inv.id);
    const a = inv.from, b = inv.to;
    if (!accept) { a.socket?.emit('duel:inviteResult', { id: inv.id, accepted: false, reason: `${b.name} daveti reddetti` }); return; }
    // tekrar kontrol: araya başka düello girmiş olabilir (aynı düelloya 3. kişi giremez)
    if (a.duelId || b.duelId || !this.sessions.has(a.accountId) || a.disconnectedAt || a.dead || b.dead || !a.room || !b.room) {
      const msg = 'Düello başlatılamadı (oyunculardan biri müsait değil)';
      a.socket?.emit('duel:inviteResult', { id: inv.id, accepted: false, reason: msg });
      b.socket?.emit('duel:inviteResult', { id: inv.id, accepted: false, reason: msg });
      return;
    }
    // bu oyunculara ait diğer bekleyen davetleri iptal et
    for (const [k, v] of this.invites) if ([a, b].includes(v.from) || [a, b].includes(v.to)) this.invites.delete(k);
    this.startDuel(a, b);
  }

  startDuel(a, b) {
    const id = this.nextDuelId++;
    const now = Date.now();
    const d = { id, a, b, state: 'countdown', fightAt: now + DUEL.countdown * 1000, endAt: now + (DUEL.countdown + DUEL.maxTime) * 1000, room: `duel:${id}` };
    this.duels.set(id, d);
    for (const [s, pos, face] of [[a, DUEL.a, 0], [b, DUEL.b, Math.PI]]) {
      this.joinRoom(s, d.room);
      s.duelId = id;
      s.dead = false;
      s.hp = s.d.maxHp; s.mp = s.d.maxMp;
      s.cds = {};
      s.channel = null;
      s.x = pos[0]; s.z = pos[1]; s.y = 0; s.r = face;
      s.invulnUntil = 0;
      s.lastMoveAt = now;
      s.dirty = true;
      this.rosterUpsert(s);
    }
    for (const s of [a, b]) {
      s.socket?.emit('duel:start', this.duelInfo(d, s));
      this.sendMe(s);
    }
    this.broadcastSystem(`⚔ ${a.name} (Sv ${a.level}) ile ${b.name} (Sv ${b.level}) düelloya başladı!`);
  }

  duelInfo(d, s) {
    if (!d) return null;
    const opp = d.a === s ? d.b : d.a;
    return { id: d.id, state: d.state, opp: opp.publicInfo(), you: [s.x, s.z, s.r], fightIn: Math.max(0, (d.fightAt - Date.now()) / 1000), endIn: Math.max(0, (d.endAt - Date.now()) / 1000) };
  }

  tickDuel(d, now) {
    if (d.state === 'countdown' && now >= d.fightAt) {
      d.state = 'fight';
      this.io.to(d.room).emit('duel:fight', { id: d.id });
    } else if (d.state === 'fight') {
      for (const s of [d.a, d.b]) if (s.disconnectedAt && now - s.disconnectedAt > 10000) return this.endDuel(d, s, 'disconnect');
      if (now >= d.endAt) {
        const pa = d.a.hp / d.a.d.maxHp, pb = d.b.hp / d.b.d.maxHp;
        if (Math.abs(pa - pb) < 0.001) this.endDuel(d, null, 'draw');
        else this.endDuel(d, pa < pb ? d.a : d.b, 'time');
      }
    }
  }

  async endDuel(d, loser, reason) {
    if (!d || d.state === 'over') return;
    d.state = 'over';
    const { a, b } = d;
    const winner = loser ? (loser === a ? b : a) : null;
    const none = { xp: 0, gold: 0, points: 0 };
    const results = new Map([[a, { ...none }], [b, { ...none }]]);
    const rec = {
      a_id: a.accountId, b_id: b.accountId, winner_id: winner ? winner.accountId : null,
      a_name: a.name, b_name: b.name, a_level: a.level, b_level: b.level,
      reason: winner ? reason : 'draw',
      duration_ms: Math.max(0, Date.now() - d.fightAt),
      a_hp_pct: Math.round((Math.max(0, a.hp) / a.d.maxHp) * 1000) / 1000,
      b_hp_pct: Math.round((Math.max(0, b.hp) / b.d.maxHp) * 1000) / 1000,
      pair_count: 0,
    };
    let counted = true;
    if (winner) {
      // kasma koruması: aynı çiftin son 24 saatteki ödüllü düello sayısı
      let n;
      try {
        n = await this.store.duelPairCount(a.accountId, b.accountId, PVP_REWARDS.duelWindowMs);
      } catch (e) {
        console.error('[oyun] düello çift sayısı:', e.message);
        n = PVP_REWARDS.duelPairMult.length;
      }
      rec.pair_count = n;
      const mult = PVP_REWARDS.duelPairMult[Math.min(n, PVP_REWARDS.duelPairMult.length - 1)];
      counted = mult > 0;
      const [dw, dl] = eloUpdate(winner.pvp.points, loser.pvp.points, true);
      const W = PVP_REWARDS.duelWin, Lr = PVP_REWARDS.duelLoss;
      const note = counted ? (mult < 1 ? 'Aynı rakiple sık düello: ödül azaltıldı' : '') : 'Bu rakiple son 24 saatte çok düello yaptın: sonuç sıralamaya işlenmedi';
      results.set(winner, { xp: Math.round(pvpXp(W, winner.level, loser.level) * mult), gold: Math.round(W.gold * mult), points: Math.round(dw * mult), reason: 'Düello galibiyeti', limited: mult < 1, note });
      results.set(loser, { xp: Math.round(pvpXp(Lr, loser.level, winner.level) * mult), gold: 0, points: Math.round(dl * mult), reason: 'Düello', limited: mult < 1, note });
      if (counted) {
        winner.pvp.wins++;
        loser.pvp.losses++;
      }
      this.broadcastSystem(`🏆 ${winner.name} (Sv ${winner.level}), düelloda ${loser.name} (Sv ${loser.level}) karşısında galip geldi!`);
    } else {
      a.pvp.draws = (a.pvp.draws || 0) + 1;
      b.pvp.draws = (b.pvp.draws || 0) + 1;
      this.broadcastSystem(`${a.name} ile ${b.name} arasındaki düello berabere bitti.`);
    }
    rec.a_points_delta = results.get(a).points;
    rec.b_points_delta = results.get(b).points;
    rec.rewards = { a: results.get(a), b: results.get(b) };
    for (const s of [a, b]) {
      const r = results.get(s);
      this.applyReward(s, r);
      s.socket?.emit('duel:end', { id: d.id, winner: winner ? winner.sid : null, reason: rec.reason, reward: r, counted, you: s.sid, pvp: s.pvp, title: s.title });
    }
    // sonuç + iki oyuncunun yeni durumu tek veritabanı işleminde (her oyuncunun kayıt sırası korunur)
    this.enqueue([a, b], async () => {
      await this.store.recordDuel(rec, { character: a.char, pvp: a.pvp }, { character: b.char, pvp: b.pvp });
      this.lbCache.clear();
    });
    // 4 sn sonra iki oyuncuyu da şehre geri gönder
    setTimeout(() => {
      for (const s of [a, b]) {
        s.duelId = null;
        s.dead = false;
        s.hp = s.d.maxHp; s.mp = s.d.maxMp;
        if (this.sessions.has(s.accountId)) {
          this.joinRoom(s, 'lobby', true);
          s.x = (s === a ? -4 : 4); s.z = LOBBY.freePvp.z + LOBBY.freePvp.r + 14; // arena kapısının önü
          s.socket && this.sendInit(s);
          this.rosterUpsert(s);
        }
      }
      this.duels.delete(d.id);
    }, 4000);
  }
}

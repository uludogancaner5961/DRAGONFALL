// Parti ve arkadaş yönetimi. Kalıcı kayıt Supabase'dedir (003_coop.sql: df_party_*, df_friend_*);
// bellekteki kopya canlı durum içindir (çevrimiçi mi, hangi bölgede, can/mana).
// Her değişiklik önce veritabanına yazılır, sonra veritabanının döndürdüğü parti durumu
// belleğe alınıp çevrimiçi üyelere yayınlanır — iki kaynak birbirinden kopamaz.
import { PARTY, ROLES, suggestRole } from '../../src/config.js';

const ERR = {
  IN_PARTY: 'Zaten bir partidesin.', TARGET_IN_PARTY: 'Oyuncu başka bir partide.', FULL: `Parti dolu (en çok ${PARTY.max}).`,
  NO_INVITE: 'Davet geçersiz ya da süresi dolmuş.', NOT_LEADER: 'Bunu yalnızca parti lideri yapabilir.', NOT_MEMBER: 'Oyuncu partide değil.',
  NO_PARTY: 'Parti bulunamadı.', NOT_IN_PARTY: 'Bir partide değilsin.', NO_PLAYER: 'Oyuncu bulunamadı.', SELF: 'Kendinle bunu yapamazsın.',
  ALREADY: 'Zaten arkadaşsınız.', LIMIT: 'Arkadaş sınırına ulaştın.', NO_REQUEST: 'İstek bulunamadı.', BAD_ROLE: 'Geçersiz rol.',
};
const fail = (code) => ({ ok: false, reason: ERR[code] || code });

export class PartyManager {
  constructor(gs) {
    this.gs = gs;
    this.parties = new Map(); // partyId -> { id, leader, members: [{id, name, level, role}] }
    this.kickTimers = new Map(); // accountId -> timeout (çevrimdışı kalan üye)
  }

  get store() { return this.gs.store; }
  session(id) { return this.gs.sessions.get(id); }
  online(id) { const s = this.session(id); return !!(s && s.socket && s.socket.connected && !s.disconnectedAt); }
  partyOf(s) { return s && s.partyId ? this.parties.get(s.partyId) : null; }

  /** Veritabanından gelen partiyi belleğe al, üyelerin oturumlarını bağla, herkese gönder */
  adopt(data, alsoNotify = []) {
    if (!data || !data.id) return null;
    const prev = this.parties.get(data.id);
    const p = { id: data.id, leader: data.leader_id, members: data.members || [] };
    this.parties.set(p.id, p);
    const ids = new Set(p.members.map((m) => m.id));
    for (const m of p.members) {
      const s = this.session(m.id);
      if (s) { s.partyId = p.id; s.role = m.role; }
    }
    // partiden çıkanlar
    for (const m of prev ? prev.members : []) if (!ids.has(m.id)) this.detach(m.id, p.id);
    for (const id of alsoNotify) if (!ids.has(id)) this.detach(id, p.id);
    this.broadcast(p);
    return p;
  }

  detach(accountId, partyId) {
    const s = this.session(accountId);
    if (s && s.partyId === partyId) {
      s.partyId = null;
      s.role = null;
      s.socket?.emit('party', null);
      this.gs.pve.onPartyLeft(s);
    }
  }

  dissolve(partyId) {
    const p = this.parties.get(partyId);
    this.parties.delete(partyId);
    if (p) for (const m of p.members) this.detach(m.id, partyId);
  }

  memberInfo(m) {
    const s = this.session(m.id);
    const on = this.online(m.id);
    return {
      id: m.id, name: m.name, level: s ? s.level : m.level, role: m.role, online: on, sid: on ? s.sid : 0,
      zone: on ? s.zone || null : null,
      hp: s?.hud?.hp ?? 0, mx: s?.hud?.mx ?? 1, mp: s?.hud?.mp ?? 0, mmx: s?.hud?.mmx ?? 1,
    };
  }

  stateFor(p) {
    return { id: p.id, leader: p.leader, max: PARTY.max, members: p.members.map((m) => this.memberInfo(m)) };
  }

  broadcastOf(s) { const p = this.partyOf(s); if (p) this.broadcast(p); }

  broadcast(p) {
    const st = this.stateFor(p);
    for (const m of p.members) this.session(m.id)?.socket?.emit('party', st);
  }

  /** 2 Hz: üyelerin can/mana/bölge bilgisi (yalnızca değişince) */
  tickHud() {
    for (const p of this.parties.values()) {
      const rows = [];
      for (const m of p.members) {
        const s = this.session(m.id);
        if (!s || !s.hud || !s.hudDirty) continue;
        s.hudDirty = false;
        rows.push([m.id, s.hud.hp, s.hud.mx, s.hud.mp, s.hud.mmx, s.zone || null, s.level]);
      }
      if (rows.length) for (const m of p.members) this.session(m.id)?.socket?.emit('party:st', rows);
    }
  }

  // ------------------------------------------------------------------ Bağlantı yaşam döngüsü
  async onConnect(s) {
    clearTimeout(this.kickTimers.get(s.accountId));
    this.kickTimers.delete(s.accountId);
    if (!this.store) return;
    try {
      const data = await this.store.partyOf(s.accountId);
      if (data) this.adopt(data);
      else s.socket?.emit('party', null);
      this.friendsChanged(s.accountId, true);
    } catch (e) { console.error('[parti] yükleme:', e.message); }
  }

  /** Soket koptu: lider ise lideri hemen devret; uzun süre dönmezse partiden çıkar */
  onDisconnect(s) {
    const p = this.partyOf(s);
    this.friendsChanged(s.accountId, false);
    if (!p) return;
    this.broadcast(p);
    if (p.leader === s.accountId) {
      const next = p.members.find((m) => m.id !== s.accountId && this.online(m.id));
      if (next) this.store.partySetLeader(p.id, null, next.id).then((d) => d && !d.error && this.adopt(d)).catch((e) => console.error('[parti] lider devri:', e.message));
    }
    clearTimeout(this.kickTimers.get(s.accountId));
    this.kickTimers.set(s.accountId, setTimeout(() => {
      this.kickTimers.delete(s.accountId);
      if (this.online(s.accountId)) return;
      this.leaveById(s.accountId, true).catch((e) => console.error('[parti] çevrimdışı temizlik:', e.message));
    }, PARTY.offlineKick * 1000));
  }

  // ------------------------------------------------------------------ İşlemler (soket olayları)
  async create(s) {
    if (s.partyId) return fail('IN_PARTY');
    const d = await this.store.partyCreate(s.accountId, suggestRole(s.char.stats));
    if (d.error) return fail(d.error);
    this.adopt(d);
    return { ok: true };
  }

  async resolveTarget({ id, name, sid }) {
    if (id && typeof id === 'string') return this.session(id) || (await this.findByName(null, id));
    if (sid) { const t = this.gs.bySid.get(Number(sid)); if (t) return t; }
    if (name && typeof name === 'string') {
      const n = name.trim().toLowerCase();
      for (const t of this.gs.sessions.values()) if (t.name.toLowerCase() === n) return t;
      return this.findByName(name.trim());
    }
    return null;
  }

  async findByName(name, id = null) {
    if (id) return { accountId: id, name: '?', offline: true };
    if (!name || name.length > 16) return null;
    const r = await this.store.findProfile(name);
    return r ? { accountId: r.id, name: r.name, level: r.level, offline: true } : null;
  }

  async invite(s, m = {}) {
    const t = await this.resolveTarget(m);
    if (!t) return fail('NO_PLAYER');
    if (t.accountId === s.accountId) return fail('SELF');
    if (!this.online(t.accountId)) return { ok: false, reason: `${t.name} çevrimiçi değil.` };
    if (!s.partyId) { const c = await this.create(s); if (!c.ok) return c; }
    const p = this.partyOf(s);
    if (p.leader !== s.accountId) return fail('NOT_LEADER');
    const r = await this.store.partyInvite(p.id, s.accountId, t.accountId, PARTY.inviteTtl, PARTY.max);
    if (r.error) return fail(r.error);
    const ts = this.session(t.accountId);
    ts.socket?.emit('party:invited', { party: p.id, from: { name: s.name, level: s.level }, size: p.members.length, expiresIn: PARTY.inviteTtl });
    return { ok: true, name: ts.name };
  }

  async respond(s, { party, accept } = {}) {
    if (typeof party !== 'string') return fail('NO_INVITE');
    if (!accept) {
      await this.store.partyDecline(party, s.accountId);
      const p = this.parties.get(party);
      if (p) this.session(p.leader)?.socket?.emit('party:note', `${s.name} parti davetini reddetti.`);
      return { ok: true };
    }
    const d = await this.store.partyAccept(party, s.accountId, PARTY.max);
    if (d.error) return fail(d.error);
    this.adopt(d);
    this.say(d.id, `${s.name} partiye katıldı.`);
    return { ok: true };
  }

  async leaveById(accountId, auto = false) {
    const s = this.session(accountId);
    const prevParty = s?.partyId || [...this.parties.values()].find((p) => p.members.some((m) => m.id === accountId))?.id;
    const r = await this.store.partyLeave(accountId);
    if (r.error) return fail(r.error);
    const name = s?.name || this.parties.get(r.party_id)?.members.find((m) => m.id === accountId)?.name || 'Bir oyuncu';
    if (r.dissolved) this.dissolve(r.party_id);
    else {
      this.adopt(r.party, [accountId]);
      this.say(r.party_id, auto ? `${name} uzun süre çevrimdışı kaldığı için partiden çıkarıldı.` : `${name} partiden ayrıldı.`);
    }
    if (s && s.partyId === prevParty) this.detach(accountId, prevParty);
    return { ok: true };
  }

  async kick(s, { id } = {}) {
    const p = this.partyOf(s);
    if (!p) return fail('NOT_IN_PARTY');
    const d = await this.store.partyKick(p.id, s.accountId, String(id || ''));
    if (d.error) return fail(d.error);
    const who = p.members.find((m) => m.id === id)?.name || '?';
    this.adopt(d, [id]);
    this.session(id)?.socket?.emit('party:note', 'Partiden çıkarıldın.');
    this.say(p.id, `${who} partiden çıkarıldı.`);
    return { ok: true };
  }

  async promote(s, { id } = {}) {
    const p = this.partyOf(s);
    if (!p) return fail('NOT_IN_PARTY');
    const d = await this.store.partySetLeader(p.id, s.accountId, String(id || ''));
    if (d.error) return fail(d.error);
    this.adopt(d);
    this.say(p.id, `Yeni parti lideri: ${p.members.find((m) => m.id === id)?.name || '?'}`);
    return { ok: true };
  }

  async setRole(s, { role } = {}) {
    if (!ROLES[role]) return fail('BAD_ROLE');
    const d = await this.store.partySetRole(s.accountId, role);
    if (d.error) return fail(d.error);
    this.adopt(d);
    return { ok: true };
  }

  /** Parti üyesinin ekipmanı ve değerleri (çevrimiçi üyeler; sunucudaki doğrulanmış karakterden) */
  inspect(s, { id } = {}) {
    const p = this.partyOf(s);
    if (!p || !p.members.some((m) => m.id === id)) return fail('NOT_MEMBER');
    const t = this.session(id);
    if (!t) return { ok: false, reason: 'Üye çevrimdışı.' };
    const d = t.d;
    return {
      ok: true, name: t.name, level: t.level, role: t.role, stats: t.char.stats, equipment: t.char.equipment || {},
      derived: { maxHp: d.maxHp, maxMp: d.maxMp, attack: d.attack, magic: d.magic, defense: d.defense, critChance: d.critChance, critDamage: d.critDamage, power: d.power },
    };
  }

  /** Üyenin yanına ışınlanma: bölge + konum döner (istemci oraya seyahat eder) */
  goto(s, { id } = {}) {
    const p = this.partyOf(s);
    if (!p || !p.members.some((m) => m.id === id) || id === s.accountId) return fail('NOT_MEMBER');
    const t = this.session(id);
    if (!t || !this.online(id) || !t.zone) return { ok: false, reason: 'Üye çevrimdışı ya da yolda.' };
    if (t.zone === 'duelArena') return { ok: false, reason: 'Üye düelloda.' };
    if (s.duelId) return { ok: false, reason: 'Düellodayken ışınlanamazsın.' };
    return { ok: true, zone: t.zone, dungeon: t.inst?.dungeon || null, p: [t.x, t.y, t.z] };
  }

  say(partyId, text) {
    const p = this.parties.get(partyId);
    if (!p) return;
    for (const m of p.members) this.session(m.id)?.socket?.emit('chat', { sys: 1, p: 1, text, ts: Date.now() });
  }

  chat(s, text, base) {
    const p = this.partyOf(s);
    if (!p) { s.socket?.emit('chat', { sys: 1, text: 'Bir partide değilsin.' }); return; }
    for (const m of p.members) this.session(m.id)?.socket?.emit('chat', { ...base, text, p: 1 });
  }

  // ------------------------------------------------------------------ Arkadaşlar
  async friends(s) {
    const list = await this.store.friendsOf(s.accountId);
    return {
      ok: true,
      list: list.map((f) => {
        const t = this.session(f.id);
        const on = f.status === 'accepted' && this.online(f.id);
        return { ...f, level: t ? t.level : f.level, online: on, zone: on ? t.zone || null : null, inParty: on ? !!t.partyId : false };
      }),
    };
  }

  async friendAdd(s, m = {}) {
    const t = await this.resolveTarget(m);
    if (!t) return fail('NO_PLAYER');
    const r = await this.store.friendRequest(s.accountId, t.accountId, PARTY.friendsMax);
    if (r.error) return fail(r.error);
    this.session(t.accountId)?.socket?.emit('fr:changed', r.status === 'accepted' ? `${s.name} ile artık arkadaşsınız.` : `${s.name} sana arkadaşlık isteği gönderdi.`);
    return { ok: true, status: r.status, name: t.name };
  }

  async friendAccept(s, { id } = {}) {
    const r = await this.store.friendAccept(s.accountId, String(id || ''));
    if (r.error) return fail(r.error);
    this.session(id)?.socket?.emit('fr:changed', `${s.name} arkadaşlık isteğini kabul etti.`);
    return { ok: true };
  }

  async friendRemove(s, { id } = {}) {
    await this.store.friendRemove(s.accountId, String(id || ''));
    this.session(id)?.socket?.emit('fr:changed', null);
    return { ok: true };
  }

  /** Arkadaşlarına çevrimiçi/çevrimdışı bildirimi (liste açıksa yenilensin) */
  friendsChanged(accountId, online) {
    const s = this.session(accountId);
    if (!s || !this.store) return;
    this.store.friendsOf(accountId).then((list) => {
      for (const f of list) if (f.status === 'accepted') this.session(f.id)?.socket?.emit('fr:changed', online ? `Arkadaşın ${s.name} çevrimiçi.` : null);
    }).catch(() => {});
  }
}


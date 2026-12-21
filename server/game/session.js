// Çevrimiçi oyuncu oturumu (sunucu tarafındaki gerçek durum).
import { computeDerived, titleFor, cosmeticsFor, COSMETICS, LOBBY, inFreePvp, inCity } from '../../src/shared/rules.js';

let nextSid = 1;

export class Session {
  constructor(account, socket) {
    this.sid = nextSid++;
    this.accountId = account.id;
    this.account = account;
    this.name = account.charName;
    this.socket = socket;
    this.room = null; // 'lobby' | 'duel:<id>' | null (macerada)
    this.x = LOBBY.spawn[0] + (Math.random() - 0.5) * 6;
    this.y = 0;
    this.z = LOBBY.spawn[1] + (Math.random() - 0.5) * 6;
    this.r = Math.PI;
    this.a = 0;
    this.dirty = true;
    this.lastMoveAt = Date.now();
    this.dead = false;
    this.respawnAt = 0;
    this.invulnUntil = 0;
    this.dashUntil = 0;
    this.dodgeReadyAt = 0;
    this.lastHurtAt = 0;
    this.lastHitBy = null;
    this.cds = {};
    this.lastAtk = 0;
    this.channel = null;
    this.duelId = null;
    this.chatTimes = [];
    this.actTimes = [];
    this.disconnectedAt = 0;
    // parti / ortak PvE
    this.partyId = null;
    this.role = null;
    this.zone = null; // istemcinin bulunduğu bölge (parti çerçeveleri, ışınlanma)
    this.inst = null;
    this.hud = null; // istemcinin bildirdiği PvE can/mana (yalnızca parti çerçevesi için)
    this.lastActiveAt = Date.now();
    this.lastCombatAt = 0;
    this.status = 'city';
    this.recompute(true);
  }

  get char() {
    return this.account.character;
  }

  /** Savaş değerlerini sunucudaki karakterden yeniden hesapla */
  recompute(full = false) {
    this.d = computeDerived(this.char);
    if (full || this.hp == null) { this.hp = this.d.maxHp; this.mp = this.d.maxMp; }
    this.hp = Math.min(this.hp, this.d.maxHp);
    this.mp = Math.min(this.mp, this.d.maxMp);
  }

  get level() {
    return this.char.level;
  }

  get pvp() {
    return this.account.pvp;
  }

  get title() {
    return titleFor(this.pvp.points);
  }

  get aura() {
    const owned = cosmeticsFor(this.pvp.wins);
    const best = COSMETICS.filter((c) => owned.includes(c.id)).pop();
    return best ? best.color : 0;
  }

  get inFreePvp() {
    return this.room === 'lobby' && inFreePvp(this.x, this.z);
  }

  computeStatus() {
    if (!this.room) return 'away';
    if (this.room.startsWith('duel:')) return 'duel';
    if (this.room.startsWith('pve:') || this.room.startsWith('dng:')) return 'away';
    if (this.dead) return 'dead';
    if (inFreePvp(this.x, this.z)) return 'pvp';
    if (inCity(this.x, this.z)) return 'city';
    return 'field';
  }

  /** Diğer oyunculara gönderilen herkese açık bilgi */
  publicInfo() {
    return {
      sid: this.sid,
      name: this.name,
      level: this.level,
      title: this.title,
      weapon: this.char.equipment?.weapon?.rarity || 'common',
      aura: this.aura,
      status: this.status,
      hp: Math.round(this.hp),
      maxHp: this.d.maxHp,
      dead: this.dead,
      p: [this.x, this.y, this.z, this.r],
    };
  }

  rosterInfo() {
    return { sid: this.sid, name: this.name, level: this.level, title: this.title, status: this.status, points: this.pvp.points };
  }

  /** Profil penceresi için ayrıntılı bilgi */
  profile() {
    const eq = this.char.equipment || {};
    const p = this.pvp;
    const games = p.wins + p.losses;
    return {
      sid: this.sid,
      name: this.name,
      level: this.level,
      title: this.title,
      status: this.status,
      power: this.d.power,
      stats: { maxHp: this.d.maxHp, attack: this.d.attack, magic: this.d.magic, defense: this.d.defense, crit: Math.round(this.d.critChance * 1000) / 10 },
      equipment: Object.entries(eq).filter(([, v]) => v).map(([slot, it]) => ({ slot, name: it.name, rarity: it.rarity, ilvl: it.ilvl })),
      pvp: { wins: p.wins, losses: p.losses, draws: p.draws || 0, kills: p.kills, deaths: p.deaths, points: p.points, winRate: games ? Math.round((p.wins / games) * 1000) / 10 : 0 },
      cosmetics: cosmeticsFor(p.wins),
    };
  }

  meInfo() {
    return { hp: Math.round(this.hp), mp: Math.round(this.mp), maxHp: this.d.maxHp, maxMp: this.d.maxMp, dead: this.dead };
  }
}

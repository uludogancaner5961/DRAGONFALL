// Karakter ilerlemesi: XP, seviye, özellik puanları, türetilmiş istatistikler.
import { PROGRESSION, BASE_STATS, SKILLS, SKILL_ORDER, EQUIP_SLOTS } from '../config.js';

export function createNewState() {
  return {
    version: 1,
    name: 'Gölge Avcısı',
    level: 1,
    xp: 0,
    gold: 25,
    stats: { ...BASE_STATS },
    statPoints: 0,
    skillPoints: 0,
    skills: { shadowSlash: 1, flameBurst: 0, phantomDash: 0, lightningStrike: 0, shadowSummon: 0, dragonsWrath: 0 },
    slots: ['shadowSlash', 'flameBurst', 'phantomDash'],
    inventory: [],
    equipment: {},
    quests: { active: {}, done: [] },
    unlocked: ['village', 'forest'],
    zone: 'village',
    shadows: [],
    dungeonTier: 1,
    bossesDefeated: [],
    chestsOpened: [],
    counters: { kills: 0, deaths: 0, playtime: 0, dungeons: 0 },
    flags: {},
  };
}

export class Stats {
  constructor(game) {
    this.game = game;
    this.derived = {};
  }

  get state() {
    return this.game.state;
  }

  gearTotals() {
    const t = { atk: 0, def: 0, hp: 0, mp: 0, str: 0, vit: 0, agi: 0, int: 0, crit: 0, critDmg: 0, speed: 0, lifesteal: 0 };
    const eq = this.state.equipment || {};
    for (const slot of EQUIP_SLOTS) {
      const it = eq[slot];
      if (!it) continue;
      for (const [k, v] of Object.entries(it.stats || {})) t[k] = (t[k] || 0) + v;
    }
    return t;
  }

  recompute() {
    const s = this.state;
    const g = this.gearTotals();
    const str = Math.round(s.stats.str + g.str), vit = Math.round(s.stats.vit + g.vit), agi = Math.round(s.stats.agi + g.agi), int = Math.round(s.stats.int + g.int);
    const L = s.level;
    const d = this.derived;
    d.str = str; d.vit = vit; d.agi = agi; d.int = int;
    d.maxHp = Math.round(100 + vit * 18 + L * 12 + g.hp);
    d.maxMp = Math.round(50 + int * 7 + L * 3 + g.mp);
    d.attack = Math.round(8 + str * 2.4 + L * 1.6 + g.atk);
    d.magic = Math.round(6 + int * 3 + L * 1.4);
    d.defense = Math.round(vit * 0.8 + g.def);
    d.critChance = Math.min(0.75, 0.05 + agi * 0.004 + g.crit / 100);
    d.critDamage = 1.7 + g.critDmg / 100;
    d.moveSpeed = 1 + Math.min(0.5, agi * 0.005) + g.speed / 100;
    d.attackSpeed = 1 + Math.min(0.6, agi * 0.008);
    d.mpRegen = 1.5 + int * 0.12;
    d.hpRegen = 0.4 + vit * 0.06;
    d.lifesteal = Math.min(0.2, g.lifesteal / 100);
    d.power = Math.round(d.attack * 1.2 + d.magic + d.defense * 2 + d.maxHp * 0.1);
    if (this.game.player) this.game.player.onStatsChanged(d);
    return d;
  }

  xpToNext() {
    return PROGRESSION.xpToNext(this.state.level);
  }

  addXP(amount) {
    const s = this.state;
    if (s.level >= PROGRESSION.maxLevel) return;
    s.xp += Math.round(amount);
    let levels = 0;
    while (s.xp >= this.xpToNext() && s.level < PROGRESSION.maxLevel) {
      s.xp -= this.xpToNext();
      s.level++;
      s.statPoints += PROGRESSION.statPointsPerLevel;
      s.skillPoints += PROGRESSION.skillPointsPerLevel;
      levels++;
      // açılan yetenekler
      for (const id of SKILL_ORDER) {
        if (SKILLS[id].unlock === s.level) this.game.events.emit('skillUnlockable', id);
      }
    }
    if (levels > 0) {
      this.recompute();
      this.game.events.emit('levelUp', s.level, levels);
    }
    this.game.events.emit('xpChanged');
  }

  allocate(stat, n = 1) {
    const s = this.state;
    n = Math.min(n, s.statPoints);
    if (n <= 0) return false;
    s.stats[stat] += n;
    s.statPoints -= n;
    this.recompute();
    return true;
  }

  canLearn(id) {
    const s = this.state;
    const def = SKILLS[id];
    return s.level >= def.unlock && s.skillPoints > 0 && s.skills[id] < def.maxLv;
  }

  learn(id) {
    if (!this.canLearn(id)) return false;
    const s = this.state;
    s.skills[id]++;
    s.skillPoints--;
    // ilk öğrenildiğinde boş slota yerleştir
    if (s.skills[id] === 1 && !s.slots.includes(id)) {
      const empty = s.slots.findIndex((x) => !x || !s.skills[x]);
      if (empty >= 0) s.slots[empty] = id;
    }
    this.game.events.emit('skillsChanged');
    return true;
  }

  assignSlot(id, slot) {
    const s = this.state;
    if (!s.skills[id]) return false;
    const prev = s.slots.indexOf(id);
    if (prev >= 0) s.slots[prev] = s.slots[slot];
    s.slots[slot] = id;
    this.game.events.emit('skillsChanged');
    return true;
  }
}

// Karakter ilerlemesi: XP, seviye, özellik puanları, türetilmiş istatistikler.
import { PROGRESSION, BASE_STATS, SKILLS, SKILL_ORDER } from '../config.js';
import { computeDerived, gearTotals } from '../shared/rules.js';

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
    return gearTotals(this.state.equipment);
  }

  /** Türetilmiş değerler: sunucuyla ortak formül (src/shared/rules.js) */
  recompute() {
    const d = computeDerived(this.state, this.derived);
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

// Karakter ilerlemesi: XP, seviye, özellik puanları, türetilmiş istatistikler.
import { PROGRESSION, BASE_STATS, STAT_KEYS, BUILDS, SKILLS, SKILL_ORDER } from '../config.js';
import { computeDerived, gearTotals, STAT_VERSION } from '../shared/rules.js';

export function createNewState() {
  return {
    version: 1,
    statVer: STAT_VERSION,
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
    if (s.level >= PROGRESSION.maxLevel) s.xp = 0;
    if (levels > 0) {
      this.recompute();
      this.game.events.emit('levelUp', s.level, levels);
    }
    this.game.events.emit('xpChanged');
  }

  allocate(stat, n = 1) {
    const s = this.state;
    if (!STAT_KEYS.includes(stat)) return false;
    n = Math.min(n, s.statPoints);
    if (n <= 0) return false;
    s.stats[stat] += n;
    s.statPoints -= n;
    this.recompute();
    return true;
  }

  /** Hazır yapı: dağıtılmamış TÜM puanları yapının ağırlıklarına göre dağıtır (en büyük kalan yöntemi) */
  applyBuild(id) {
    const s = this.state;
    const b = BUILDS[id];
    if (!b || s.statPoints <= 0) return false;
    const n = s.statPoints;
    const tw = Object.values(b.w).reduce((a, x) => a + x, 0);
    const share = Object.entries(b.w).map(([k, w]) => ({ k, exact: (n * w) / tw }));
    for (const x of share) x.n = Math.floor(x.exact);
    let left = n - share.reduce((a, x) => a + x.n, 0);
    share.sort((a, c) => (c.exact - c.n) - (a.exact - a.n));
    for (let i = 0; left > 0; i = (i + 1) % share.length, left--) share[i].n++;
    for (const x of share) s.stats[x.k] += x.n;
    s.statPoints = 0;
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

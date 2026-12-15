// İstemci ve sunucunun ORTAK kullandığı saf kurallar (tarayıcı/three bağımlılığı yok).
// Sunucu PvP hasarını, ödülleri ve karakter doğrulamasını bu dosyadaki formüllerle
// hesaplar; böylece istemcinin gösterdiği değerlerle birebir aynı sonuçlar çıkar.
import { PROGRESSION, BASE_STATS, SKILLS, EQUIP_SLOTS, ITEM_BASES, AFFIXES, RARITIES, RARITY_INDEX } from '../config.js';

// ------------------------------------------------------------------ Karakter değerleri
export function gearTotals(equipment = {}) {
  const t = { atk: 0, def: 0, hp: 0, mp: 0, str: 0, vit: 0, agi: 0, int: 0, crit: 0, critDmg: 0, speed: 0, lifesteal: 0 };
  for (const slot of EQUIP_SLOTS) {
    const it = equipment[slot];
    if (!it) continue;
    for (const [k, v] of Object.entries(it.stats || {})) if (k in t) t[k] += Number(v) || 0;
  }
  return t;
}

/** Seviye, özellik puanları ve ekipmandan savaş değerleri */
export function computeDerived(state, out = {}) {
  const g = gearTotals(state.equipment);
  const s = state.stats || BASE_STATS;
  const str = Math.round(s.str + g.str), vit = Math.round(s.vit + g.vit), agi = Math.round(s.agi + g.agi), int = Math.round(s.int + g.int);
  const L = state.level || 1;
  const d = out;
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
  return d;
}

export const xpToNext = (lvl) => PROGRESSION.xpToNext(lvl);

/** Seviye başından bu yana toplam (kümülatif) XP */
export function totalXp(level, xp) {
  let t = 0;
  for (let l = 1; l < level; l++) t += xpToNext(l);
  return t + (xp || 0);
}

/** XP ekler, seviye atlatır (sunucu ödülleri için; istemcideki Stats.addXP ile aynı sonuç) */
export function applyXP(state, amount) {
  if (state.level >= PROGRESSION.maxLevel) return 0;
  state.xp += Math.round(amount);
  let levels = 0;
  while (state.xp >= xpToNext(state.level) && state.level < PROGRESSION.maxLevel) {
    state.xp -= xpToNext(state.level);
    state.level++;
    state.statPoints = (state.statPoints || 0) + PROGRESSION.statPointsPerLevel;
    state.skillPoints = (state.skillPoints || 0) + PROGRESSION.skillPointsPerLevel;
    levels++;
  }
  return levels;
}

export function mitigate(amount, def) {
  return Math.max(1, Math.round(amount * (100 / (100 + def * 4))));
}

// ------------------------------------------------------------------ Eşya sınırları (sunucu doğrulaması)
/** Bir eşyanın bir istatistiği için ulaşılabilecek en yüksek değer */
export function maxItemStat(slot, ilvl, rarityId, stat) {
  const rar = RARITIES[RARITY_INDEX[rarityId]];
  if (!rar || !ITEM_BASES[slot]) return 0;
  const scale = (1 + (ilvl - 1) * 0.06) * (1 + (rar.mult - 1) * 0.6);
  let base = 0;
  for (const b of ITEM_BASES[slot]) if (b.lvl <= Math.max(1, ilvl) && b.stats[stat]) base = Math.max(base, b.stats[stat]);
  let max = base * scale;
  const af = AFFIXES.find((a) => a.stat === stat);
  if (af && rar.affixes > 0) max += af.per * (1 + ilvl * 0.35) * 1.15 * (0.8 + RARITY_INDEX[rarityId] * 0.12);
  return max * 1.02 + 0.2;
}

// ------------------------------------------------------------------ Çok oyunculu dünya
export const NET = {
  tickRate: 15, // sunucu anlık görüntü sıklığı (Hz)
  clientSendRate: 12, // istemcinin konum gönderme sıklığı (Hz)
  maxSpeed: 13, // m/sn (koşu + çeviklik + bot bonusu üst sınırı)
  dashAllowance: 16, // Hayalet Atılma / takla için ek mesafe (m)
  reconnectGrace: 15, // sn: bağlantı kopunca karakter bu kadar bekletilir
};

// Lobi haritası bölgeleri (istemci haritayı bu değerlerle kurar, sunucu bu değerlerle doğrular)
export const LOBBY = {
  half: 165,
  spawn: [0, 34],
  // Güvenli şehir: şehir surlarının içi
  city: { minX: -88, maxX: 88, minZ: -52, maxZ: 92 },
  // Serbest PvP alanı: güney kapısının dışındaki arena
  freePvp: { x: 0, z: -112, r: 40 },
  respawnRing: 34,
  // Şehir düzeni (istemci haritayı kurar, sunucu satıcı mesafesini doğrular)
  plaza: [0, 18],
  advPortal: [0, 82], // PvE maceraya geçit (kuzey)
  vendors: { weapon: [-25, 6], armor: [25, 6], potion: [-25, 34] },
  dummies: [[50, 30], [57, 36], [64, 30], [57, 24]],
  monument: [0, 52],
};

// ------------------------------------------------------------------ Şehir satıcıları (sunucu yetkili)
export const VENDORS = {
  weapon: { name: 'Silah Ustası Korvin', slots: ['weapon', 'ring', 'necklace'], tiers: ['common', 'uncommon', 'rare'] },
  armor: { name: 'Zırh Ustası Elra', slots: ['helmet', 'armor', 'gloves', 'boots'], tiers: ['common', 'uncommon', 'rare'] },
  potion: { name: 'Simyacı Mira', potions: ['hp_potion', 'mp_potion'] },
};
export const VENDOR_RANGE = 9;
/** Satıcıdan ekipman fiyatı (eşya değerinin 3 katı; değer formülü items.js ile aynı) */
export function gearPrice(ilvl, rarityId) {
  const r = RARITIES[RARITY_INDEX[rarityId]] || RARITIES[0];
  return Math.round((8 + ilvl * 4) * r.mult * (1 + r.affixes * 0.4)) * 3;
}
export const DUEL = { a: [0, -11], b: [0, 11], r: 24, countdown: 3.5, maxTime: 120 };

export function inFreePvp(x, z) {
  const f = LOBBY.freePvp;
  return Math.hypot(x - f.x, z - f.z) < f.r;
}
export function inCity(x, z) {
  const c = LOBBY.city;
  return x > c.minX && x < c.maxX && z > c.minZ && z < c.maxZ;
}

// ------------------------------------------------------------------ PvP savaş tanımları
// Seviye eşitlemesi YOKTUR: herkes gerçek değerleriyle savaşır. Tek küresel çarpan
// (PVP_DAMAGE_SCALE) herkese aynı uygulanır; amaç tek vuruşta ölümleri azaltmaktır.
export const PVP_DAMAGE_SCALE = 0.55;

export const PVP_ATTACKS = {
  attack1: { mult: 1.0, range: 3.0, arc: 2.5, minGap: 0.28 },
  attack2: { mult: 1.15, range: 3.1, arc: 1.7, minGap: 0.28 },
  attack3: { mult: 1.6, range: 3.2, arc: 6.3, minGap: 0.28 },
  heavy: { mult: 2.4, range: 3.5, arc: 2.3, minGap: 0.8, shock: { radius: 3.4, mult: 1.0, ahead: 2 } },
};

// PvP'de kullanılabilen yetenekler (Gölge Çağrısı PvP'de kapalı)
export const PVP_SKILLS = {
  shadowSlash: { kind: 'line', length: 18, width: 1.9 },
  flameBurst: { kind: 'radius' },
  phantomDash: { kind: 'dash', width: 1.5 },
  lightningStrike: { kind: 'target', range: 18, arc: 1.25, chainRange: 8 },
  dragonsWrath: { kind: 'channel', range: 12, arc: 0.9, tick: 0.16, duration: 2.2 },
};
export { SKILLS };

// ------------------------------------------------------------------ Ödüller, unvanlar, kozmetik
export const PVP_REWARDS = {
  duelWin: { gold: 60, xpBase: 150, xpPerLevel: 10 },
  duelLoss: { gold: 0, xpBase: 30, xpPerLevel: 0 },
  kill: { gold: 25, xpBase: 40, xpPerLevel: 4, points: 5 },
  // Aynı rakip çiftine karşı ödül çarpanları (kasma koruması)
  duelPairMult: [1, 0.6, 0.3, 0], // son 24 saatteki ödüllü düello sayısına göre
  killPairMult: [1, 0.5, 0.25, 0], // son 1 saatte aynı kurbana karşı öldürme sayısına göre
  duelWindowMs: 24 * 3600 * 1000,
  killWindowMs: 3600 * 1000,
  eloK: 32,
};

export const TITLES = [
  { points: 0, name: 'Acemi Gladyatör' },
  { points: 1080, name: 'Kan Dökücü' },
  { points: 1180, name: 'Arena Kurdu' },
  { points: 1300, name: 'Gölge Düellocu' },
  { points: 1450, name: 'Kızıl Fırtına' },
  { points: 1650, name: 'Ejderha Gladyatörü' },
];
export function titleFor(points) {
  let t = TITLES[0].name;
  for (const x of TITLES) if (points >= x.points) t = x.name;
  return t;
}
// Galibiyet sayısıyla açılan kozmetik auralar
export const COSMETICS = [
  { id: 'aura_violet', wins: 5, name: 'Mor Gölge Aurası', color: 0x8a5cff },
  { id: 'aura_crimson', wins: 25, name: 'Kızıl Savaş Aurası', color: 0xff2a3a },
  { id: 'aura_gold', wins: 75, name: 'Altın Şampiyon Aurası', color: 0xffc83a },
];
export function cosmeticsFor(wins) {
  return COSMETICS.filter((c) => wins >= c.wins).map((c) => c.id);
}
export function eloUpdate(ra, rb, aWon, k = PVP_REWARDS.eloK) {
  const ea = 1 / (1 + Math.pow(10, (rb - ra) / 400));
  const sa = aWon ? 1 : 0;
  const da = Math.round(k * (sa - ea));
  return [da, -da];
}

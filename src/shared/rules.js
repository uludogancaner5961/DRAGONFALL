// İstemci ve sunucunun ORTAK kullandığı saf kurallar (tarayıcı/three bağımlılığı yok).
// Sunucu PvP hasarını, ödülleri ve karakter doğrulamasını bu dosyadaki formüllerle
// hesaplar; böylece istemcinin gösterdiği değerlerle birebir aynı sonuçlar çıkar.
import { PROGRESSION, BASE_STATS, ELITE, PARTY, SKILLS, EQUIP_SLOTS, ITEM_BASES, AFFIXES, RARITIES, RARITY_INDEX } from '../config.js';

// ------------------------------------------------------------------ Karakter değerleri
export function gearTotals(equipment = {}) {
  const t = { atk: 0, def: 0, hp: 0, mp: 0, str: 0, vit: 0, agi: 0, int: 0, dex: 0, end: 0, luk: 0, crit: 0, critDmg: 0, speed: 0, lifesteal: 0 };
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
  const v = (k) => Math.round((s[k] ?? BASE_STATS[k]) + g[k]);
  const str = v('str'), vit = v('vit'), agi = v('agi'), int = v('int'), dex = v('dex'), end = v('end'), luk = v('luk');
  const L = state.level || 1;
  const d = out;
  d.str = str; d.vit = vit; d.agi = agi; d.int = int; d.dex = dex; d.end = end; d.luk = luk;
  d.maxHp = Math.round(100 + vit * 18 + end * 4 + L * 12 + g.hp);
  d.maxMp = Math.round(50 + int * 7 + L * 3 + g.mp);
  d.attack = Math.round(8 + str * 2.4 + L * 1.6 + g.atk);
  d.magic = Math.round(6 + int * 3 + L * 1.4);
  d.defense = Math.round(vit * 0.3 + end * 1.1 + g.def);
  d.damageReduction = Math.min(0.25, end * 0.0015); // END: savunmadan sonra düz % azaltma
  d.critChance = Math.min(0.75, 0.05 + agi * 0.0015 + dex * 0.004 + g.crit / 100);
  d.critDamage = 1.6 + dex * 0.006 + g.critDmg / 100;
  d.accuracy = dex * 0.0025; // düşmanın kaçınmasını düşürür
  d.moveSpeed = 1 + Math.min(0.5, agi * 0.005) + g.speed / 100;
  d.attackSpeed = 1 + Math.min(0.6, agi * 0.008);
  d.mpRegen = 1.5 + int * 0.12;
  d.hpRegen = 0.4 + vit * 0.06;
  d.lifesteal = Math.min(0.2, g.lifesteal / 100);
  d.lootBonus = Math.min(1, luk * 0.006); // LUK: nadirlik ve eşya düşme şansı
  d.goldBonus = Math.min(1, luk * 0.004);
  d.power = Math.round(d.attack * 1.2 + d.magic + d.defense * 2 + d.maxHp * 0.1 + (d.critChance * d.critDamage) * 100);
  return d;
}

/** Iska olasılığı: düşman kaçınması − oyuncu isabeti (en çok %35) */
export const missChance = (accuracy, evasion) => Math.min(0.35, Math.max(0, (evasion || 0) - (accuracy || 0)));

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
  if (state.level >= PROGRESSION.maxLevel) state.xp = 0;
  return levels;
}

export function mitigate(amount, def, dr = 0) {
  return Math.max(1, Math.round(amount * (100 / (100 + def * 4)) * (1 - dr)));
}

// ------------------------------------------------------------------ XP dengesi
/**
 * Seviye farkı çarpanı: kendinden 3+ seviye düşük canavarlar hızla değersizleşir (Sv −10 → %2),
 * yüksek seviyeli hedefler en çok %30 ek XP verir.
 */
export function levelDiffXpMult(targetLvl, playerLvl) {
  const d = playerLvl - targetLvl;
  if (d > 3) return Math.max(0.02, 1 - (d - 3) * 0.14);
  if (d < 0) return 1 + Math.min(0.3, -d * 0.06);
  return 1;
}
export const killXp = (baseXp, enemyLvl, playerLvl) => Math.max(1, Math.round(baseXp * levelDiffXpMult(enemyLvl, playerLvl)));
export const bossXp = (bossLvl, worth, playerLvl) => Math.round(xpToNext(bossLvl) * worth * levelDiffXpMult(bossLvl, playerLvl));
/** Görev XP'si: görev seviyesinin (+5'e kadar oyuncu seviyesi) bir seviyelik XP'sinin xpf katı; tek seferlik */
export function questXp(reward, playerLvl) {
  if (!reward || !reward.xpf) return reward?.xp || 0;
  const lv = Math.min(playerLvl, (reward.lvl || playerLvl) + 5);
  return Math.round(xpToNext(lv) * reward.xpf);
}
/** Zindan bitirme XP'si (boss XP'sine ek) */
export const dungeonXp = (dungeonLvl, tier, playerLvl) => Math.round(xpToNext(dungeonLvl) * (0.25 + tier * 0.03) * levelDiffXpMult(dungeonLvl, playerLvl));

/** İki karakter durumu arasındaki XP farkını "standart canavar" cinsinden verir (sunucu hız sınırı) */
export function xpUnitsBetween(l1, x1, l2, x2) {
  if (l2 < l1 || (l2 === l1 && x2 <= x1)) return 0;
  let u = 0;
  for (let l = l1; l <= l2; l++) {
    const from = l === l1 ? x1 : 0;
    const to = l === l2 ? x2 : xpToNext(l);
    u += Math.max(0, to - from) / PROGRESSION.xpUnit(l);
  }
  return u;
}

// ------------------------------------------------------------------ Ortak (parti) ödülleri
/**
 * Ortak öldürmede kişi başı pay ve XP. mob: {level, typeFactor, xpMul, bossId, xpWorth};
 * members: yalnızca ödüle hak kazananlar [{id, level, dmg}].
 *  - pay = %50 eşit + %50 hasar katkısı (tank/destek de pay alır)
 *  - parti bonusu: kişi başı ×(1 + 0.12·(n−1)) — öldürme hızı da arttığı için dengeli
 *  - canavar XP'si en çok (alıcı seviyesi + 5) seviyesindeymiş gibi sayılır (güçlendirme sınırı)
 *  - parti içi seviye farkı 20'yi aşarsa herkesin XP'si azalır; alıcıya göre seviye farkı cezası ayrıca uygulanır
 */
export function coopShares(mob, members) {
  const n = members.length;
  if (!n) return [];
  const total = members.reduce((a, m) => a + (m.dmg || 0), 0);
  const bonus = 1 + PARTY.bonusPerMember * (n - 1);
  const lv = members.map((m) => m.level);
  const spread = Math.max(...lv) - Math.min(...lv);
  const pen = spread > PARTY.spreadFree ? Math.max(0.25, 1 - (spread - PARTY.spreadFree) * PARTY.spreadPenalty) : 1;
  return members.map((m) => {
    const share = PARTY.share.even / n + PARTY.share.damage * (total > 0 ? (m.dmg || 0) / total : 1 / n);
    const eff = Math.min(mob.level, m.level + PARTY.levelCapAbove);
    const raw = (mob.bossId ? xpToNext(eff) * mob.xpWorth : PROGRESSION.xpUnit(eff) * mob.typeFactor * (mob.xpMul || 1))
      * levelDiffXpMult(mob.level, m.level);
    return { id: m.id, share, bonus, xp: Math.max(1, Math.round(raw * share * bonus * pen)) };
  });
}
export const eliteXpMul = (elite, mini) => (elite ? ELITE.xp : 1) * (mini ? 3 : 1);

// ------------------------------------------------------------------ Kayıt taşıma
const OLD_XP_TO_NEXT = (lvl) => Math.floor(60 * Math.pow(lvl, 1.5) + 40);
export const STAT_VERSION = 2;
/**
 * Eski karakterleri yeni sisteme taşır (yerinde değiştirir, idempotent):
 * v1 → v2: özelliklerin anlamı değiştiği için (DEX/END/LUK eklendi, kritik AGI'den DEX'e geçti)
 * TÜM özellik puanları iade edilir: 7 özellik tabana döner, statPoints = 5·(Sv−1).
 * Seviye içi XP oranı yeni eğriye korunarak aktarılır.
 */
export function migrateCharacter(c) {
  if (!c || typeof c !== 'object') return c;
  if ((c.statVer || 1) >= STAT_VERSION) return c;
  const L = Math.min(PROGRESSION.maxLevel, Math.max(1, Math.floor(c.level) || 1));
  c.level = L;
  c.stats = { ...BASE_STATS };
  c.statPoints = PROGRESSION.statPointsPerLevel * (L - 1);
  const frac = Math.min(0.999, Math.max(0, (Number(c.xp) || 0) / OLD_XP_TO_NEXT(L)));
  c.xp = L >= PROGRESSION.maxLevel ? 0 : Math.floor(frac * xpToNext(L));
  c.statVer = STAT_VERSION;
  return c;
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
  // xpf: kazananın kendi seviyesindeki bir seviyelik XP'nin kesri (rakip/kazanan seviye oranıyla ölçeklenir)
  duelWin: { gold: 60, xpf: 0.05 },
  duelLoss: { gold: 0, xpf: 0.01 },
  kill: { gold: 25, xpf: 0.02, points: 5 },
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
/** PvP XP: serbest PvP'de seviye sınırı yok; düşük seviyeli kurbanlar az XP verir, yüksek seviyeli olanlar biraz fazla */
export function pvpXp(R, myLevel, foeLevel) {
  const ratio = Math.min(1.5, Math.max(0.1, foeLevel / Math.max(1, myLevel)));
  return Math.round(xpToNext(myLevel) * R.xpf * ratio);
}

export function eloUpdate(ra, rb, aWon, k = PVP_REWARDS.eloK) {
  const ea = 1 / (1 + Math.pow(10, (rb - ra) / 400));
  const sa = aWon ? 1 : 0;
  const da = Math.round(k * (sa - ea));
  return [da, -da];
}

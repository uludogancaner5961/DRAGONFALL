// Karakter senkronizasyonu doğrulaması.
// PvE oyun istemcide oynandığı için istemci kayıt gönderir; sunucu bunu KÖRÜ KÖRÜNE kabul etmez:
//  - yapısal kurallar: özellik/yetenek puanı toplamları seviyeyle tutarlı mı, eşya değerleri
//    o seviye ve nadirlikte üretilebilecek en yüksek değeri aşıyor mu?
//  - zaman bütçeleri: XP, altın ve efsanevi/mitik eşya artışı, SUNUCUNUN ölçtüğü gerçek
//    süreye bağlı kovalardan (token bucket) düşülür. İstemci saati/oyun süresi kullanılmaz.
// PvP değerleri (can, hasar, ödüller) ise tamamen sunucuda hesaplanır.
import { PROGRESSION, SKILLS, SKILL_ORDER, EQUIP_SLOTS, RARITY_INDEX, MATERIALS, CONSUMABLES, ITEM_BASES, BASE_STATS, STAT_KEYS, ZONE_ORDER } from '../src/config.js';
import { maxItemStat, xpUnitsBetween, STAT_VERSION } from '../src/shared/rules.js';
const ITEM_STAT_KEYS = new Set(['atk', 'def', 'hp', 'mp', 'str', 'vit', 'agi', 'int', 'crit', 'critDmg', 'speed', 'lifesteal']);

export const BUDGET = {
  // XP, seviyeden bağımsız ölçülsün diye "standart canavar" biriminde (PROGRESSION.xpUnit):
  // sn başına 2 birim; birikim üst sınırı o seviyedeki ~3.2 seviyelik XP (boss + görev + pay)
  xp: { rate: 2, cap: 60, capLevels: 3.2 },
  gold: { rate: 30, cap: 15000 },
  rare: { rate: 1 / 180, cap: 6 }, // 3 dakikada 1 efsanevi/mitik eşya
};

export function freshBudgets(now = Date.now()) {
  return { xp: BUDGET.xp.cap, gold: BUDGET.gold.cap, rare: BUDGET.rare.cap, t: now };
}

const xpCap = (L) => Math.max(BUDGET.xp.cap, BUDGET.xp.capLevels * PROGRESSION.killsPerLevel(L));

export function refill(b, now, L = 1) {
  const dt = Math.max(0, (now - (b.t || now)) / 1000);
  return {
    xp: Math.min(xpCap(L), (b.xp ?? 0) + dt * BUDGET.xp.rate),
    gold: Math.min(BUDGET.gold.cap, (b.gold ?? 0) + dt * BUDGET.gold.rate),
    rare: Math.min(BUDGET.rare.cap, (b.rare ?? 0) + dt * BUDGET.rare.rate),
    t: now,
  };
}

const isInt = (v) => Number.isInteger(v);
const num = (v) => typeof v === 'number' && Number.isFinite(v);
const str = (v, max = 64) => typeof v === 'string' && v.length <= max;

function validItem(it, level) {
  if (!it || typeof it !== 'object' || !str(it.id, 40) || !str(it.name, 80)) return 'eşya biçimi';
  if (it.kind === 'equip') {
    if (!EQUIP_SLOTS.includes(it.slot) || !(it.rarity in RARITY_INDEX)) return 'eşya türü';
    if (!isInt(it.ilvl) || it.ilvl < 1 || it.ilvl > level + 3) return 'eşya seviyesi';
    if (!it.stats || typeof it.stats !== 'object') return 'eşya değerleri';
    for (const [k, v] of Object.entries(it.stats)) {
      if (!ITEM_STAT_KEYS.has(k) || !num(v) || v < 0) return 'eşya değeri';
      if (v > maxItemStat(it.slot, it.ilvl, it.rarity, k)) return `eşya değeri çok yüksek (${it.name}: ${k})`;
    }
    if (!num(it.value) || it.value < 0 || it.value > 100000) return 'eşya fiyatı';
  } else if (it.kind === 'material') {
    if (!(it.mat in MATERIALS) || !isInt(it.qty) || it.qty < 1 || it.qty > 9999) return 'malzeme';
  } else if (it.kind === 'consumable') {
    if (!(it.cons in CONSUMABLES) || !isInt(it.qty) || it.qty < 1 || it.qty > 999) return 'iksir';
  } else return 'bilinmeyen eşya';
  return null;
}

const rareCount = (c) => [...(c.inventory || []), ...Object.values(c.equipment || {})]
  .filter((it) => it && it.kind === 'equip' && RARITY_INDEX[it.rarity] >= 4).length;

/**
 * @param {object} prev  sunucudaki son geçerli karakter
 * @param {object} next  istemcinin gönderdiği karakter
 * @param {object} budgets
 * @returns {{ok:boolean, reason?:string, character?:object, budgets?:object}}
 */
export function validateCharacter(prev, next, budgets, now = Date.now()) {
  if (!next || typeof next !== 'object') return { ok: false, reason: 'geçersiz veri' };
  if (JSON.stringify(next).length > 250000) return { ok: false, reason: 'kayıt çok büyük' };
  const L = next.level;
  if (!isInt(L) || L < 1 || L > PROGRESSION.maxLevel) return { ok: false, reason: 'seviye' };
  if (!isInt(next.xp) || next.xp < 0 || next.xp >= PROGRESSION.xpToNext(L) + 1) return { ok: false, reason: 'XP' };
  if (!isInt(next.gold) || next.gold < 0 || next.gold > 1e9) return { ok: false, reason: 'altın' };
  // sunucu ödül sürümü: istemci son sunucu ödülünü (gv) henüz almadıysa bu kayıt eskidir
  if ((Number(next.gv) || 0) < (prev.gv || 0)) return { ok: false, stale: true, reason: 'güncel olmayan kayıt' };
  // özellik puanları
  const st = next.stats || {};
  let sum = 0;
  for (const k of STAT_KEYS) {
    if (!isInt(st[k]) || st[k] < BASE_STATS[k]) return { ok: false, reason: 'özellik' };
    sum += st[k] - BASE_STATS[k];
  }
  if (!isInt(next.statPoints) || next.statPoints < 0 || sum + next.statPoints !== PROGRESSION.statPointsPerLevel * (L - 1)) {
    return { ok: false, reason: 'özellik puanı toplamı seviyeyle uyuşmuyor' };
  }
  // yetenekler
  const sk = next.skills || {};
  let skSum = 0;
  for (const id of SKILL_ORDER) {
    const v = sk[id] ?? 0;
    if (!isInt(v) || v < 0 || v > SKILLS[id].maxLv) return { ok: false, reason: 'yetenek seviyesi' };
    if (v > 0 && L < SKILLS[id].unlock) return { ok: false, reason: 'kilitli yetenek' };
    skSum += v;
  }
  if (!isInt(next.skillPoints) || next.skillPoints < 0 || skSum + next.skillPoints !== 1 + PROGRESSION.skillPointsPerLevel * (L - 1)) {
    return { ok: false, reason: 'yetenek puanı toplamı seviyeyle uyuşmuyor' };
  }
  // eşyalar
  if (!Array.isArray(next.inventory) || next.inventory.length > 40) return { ok: false, reason: 'envanter' };
  for (const it of next.inventory) { const e = validItem(it, L); if (e) return { ok: false, reason: e }; }
  const eq = next.equipment || {};
  for (const [slot, it] of Object.entries(eq)) {
    if (!it) continue;
    if (!EQUIP_SLOTS.includes(slot) || it.slot !== slot) return { ok: false, reason: 'ekipman yuvası' };
    const e = validItem(it, L); if (e) return { ok: false, reason: e };
  }
  // zaman bütçeleri (sunucu saatine göre)
  const b = refill(budgets || freshBudgets(now), now, prev.level);
  if (L < prev.level || (L === prev.level && next.xp < prev.xp)) return { ok: false, reason: 'XP azalamaz' };
  const dXp = xpUnitsBetween(prev.level, prev.xp, L, next.xp);
  if (dXp > b.xp + 1) return { ok: false, reason: 'XP artışı çok hızlı' };
  const dGold = next.gold - prev.gold;
  if (dGold > b.gold + 1) return { ok: false, reason: 'altın artışı çok hızlı' };
  const dRare = rareCount(next) - rareCount(prev);
  if (dRare > b.rare + 0.001) return { ok: false, reason: 'çok fazla efsanevi eşya' };
  b.xp -= Math.max(0, dXp);
  b.gold -= Math.max(0, dGold);
  b.rare -= Math.max(0, dRare);

  // yalnızca bilinen alanları sakla
  const character = {
    version: 1,
    statVer: STAT_VERSION,
    gv: prev.gv || 0,
    level: L, xp: next.xp, gold: next.gold,
    stats: Object.fromEntries(STAT_KEYS.map((k) => [k, st[k]])),
    statPoints: next.statPoints, skillPoints: next.skillPoints,
    skills: Object.fromEntries(SKILL_ORDER.map((id) => [id, sk[id] ?? 0])),
    slots: Array.isArray(next.slots) ? next.slots.slice(0, 3).map((x) => (SKILL_ORDER.includes(x) ? x : null)) : [null, null, null],
    inventory: next.inventory,
    equipment: Object.fromEntries(Object.entries(eq).filter(([, v]) => v)),
    quests: next.quests && typeof next.quests === 'object' ? next.quests : { active: {}, done: [] },
    unlocked: Array.isArray(next.unlocked) ? next.unlocked.filter((z) => ZONE_ORDER.includes(z)) : ['village', 'forest'],
    zone: ZONE_ORDER.includes(next.zone) ? next.zone : 'village',
    shadows: Array.isArray(next.shadows) ? next.shadows.slice(0, 60) : [],
    dungeonTier: isInt(next.dungeonTier) ? Math.max(1, Math.min(10, next.dungeonTier)) : 1,
    bossesDefeated: Array.isArray(next.bossesDefeated) ? next.bossesDefeated.filter((x) => typeof x === 'string').slice(0, 10) : [],
    chestsOpened: Array.isArray(next.chestsOpened) ? next.chestsOpened.filter((x) => typeof x === 'string').slice(0, 100) : [],
    counters: next.counters && typeof next.counters === 'object' ? {
      kills: isInt(next.counters.kills) ? next.counters.kills : 0,
      deaths: isInt(next.counters.deaths) ? next.counters.deaths : 0,
      playtime: num(next.counters.playtime) ? next.counters.playtime : 0,
      dungeons: isInt(next.counters.dungeons) ? next.counters.dungeons : 0,
    } : { kills: 0, deaths: 0, playtime: 0, dungeons: 0 },
    flags: {},
  };
  return { ok: true, character, budgets: b };
}

export { ITEM_BASES };

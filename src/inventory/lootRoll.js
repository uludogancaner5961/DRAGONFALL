// Ganimet zarları (saf, three'siz): tek oyunculu modda istemci sonucu yere düşürür,
// ortak oyunda sunucu aynı tabloyla her hak sahibine kişisel ganimet verir.
//   share: oyuncunun öldürmedeki payı (tek oyunculu = 1), bonus: parti bonusu
import { ENEMY_TYPES } from '../config.js';
import { generateItem, makeMaterial, makeConsumable, rollRarity } from './items.js';
import { rand, randInt, chance } from '../core/utils.js';

export function rollEnemyLoot(e, { luck = 0, goldBonus = 0, tierBonus = 0, share = 1, bonus = 1 } = {}) {
  const out = [];
  const k = share * bonus;
  const gold = Math.round(rand(e.goldRange[0], e.goldRange[1]) * (1 + goldBonus) * k);
  if (gold > 0) out.push({ gold });
  const T = ENEMY_TYPES[e.type];
  if (T && T.loot) {
    for (const [mat, p] of T.loot) if (chance(p * (e.isElite ? 2 : 1) * (1 + luck * 0.5) * k)) out.push(makeMaterial(mat, e.isElite ? randInt(2, 3) : 1));
  }
  if (chance(e.isBoss ? 1 : (e.isElite ? 0.4 : 0.07) * k)) out.push(makeConsumable(chance(0.6) ? 'hp_potion' : 'mp_potion', e.isBoss ? 3 : 1));
  const ilvl = e.level || 1;
  if (e.isBoss) {
    // ortak boss: her hak sahibi en az 1 garantili eşya, katkısı arttıkça daha fazla
    const n = e.bossId === 'astragon' ? 5 : e.bossId === 'vyrax' ? 4 : 3;
    const minR = e.bossId === 'astragon' ? 'legendary' : e.bossId === 'vyrax' ? 'epic' : 'rare';
    const cnt = share >= 1 ? n : Math.max(1, Math.round(n * k));
    for (let i = 0; i < cnt; i++) out.push(generateItem(null, ilvl, rollRarity(2 + tierBonus + luck, minR)));
    const part = (q) => (share >= 1 ? q : Math.max(1, Math.round(q * k)));
    if (e.bossId === 'vyrax' || e.bossId === 'astragon') out.push(makeMaterial('dragon_scale', part(5)));
    out.push(makeMaterial('shadow_essence', part(e.bossId === 'astragon' ? 10 : 4)));
  } else if (chance((e.isElite ? 0.65 : 0.11 + tierBonus * 0.05) * (1 + luck * 0.5) * k)) {
    out.push(generateItem(null, ilvl, rollRarity((e.isElite ? 1 : 0) + tierBonus + luck)));
  }
  return out;
}

/** Sandık / zindan ödülü */
export function rollChest(level, quality = 1, luck = 0) {
  const out = [{ gold: Math.round(rand(20, 40) * (1 + level * 0.3) * quality) }];
  const n = quality > 1.5 ? 3 : 2;
  for (let i = 0; i < n; i++) out.push(generateItem(null, level, rollRarity(quality + luck, quality > 1.5 ? 'rare' : 'uncommon')));
  if (chance(0.6)) out.push(makeConsumable('hp_potion', randInt(1, 2)));
  if (chance(0.4)) out.push(makeMaterial('shadow_essence', 1));
  return out;
}

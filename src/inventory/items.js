// Eşya üretimi: slot, seviye ve nadirliğe göre rastgele ekipman.
import { RARITIES, RARITY_INDEX, ITEM_BASES, AFFIXES, EQUIP_SLOTS, MATERIALS, CONSUMABLES, STAT_LABELS } from '../config.js';
import { pick, rand, uid } from '../core/utils.js';

const PREFIX_BY_RARITY = {
  common: [''], uncommon: ['Sağlam', 'Keskin', 'Bilenmiş'], rare: ['Rünlü', 'Gölgeli', 'Kadim'],
  epic: ['Lanetli', 'Kanla Mühürlü', 'Fırtına'], legendary: ['Ejderha Kanı', 'Kral Katili', 'Yıldız Düşmüş'],
  mythic: ['Astragon\'un', 'Sonsuz Gece', 'Dünya Yaran'],
};

/** Nadirlik zarı; bonus: 0 (normal), 1 (elit), 2 (boss), tier ekler */
export function rollRarity(bonus = 0, minId = 'common') {
  const minIdx = RARITY_INDEX[minId] || 0;
  const weights = RARITIES.map((r, i) => (i < minIdx ? 0 : r.weight * (i >= 2 ? 1 + bonus * 1.2 : 1) * (i >= 4 ? 1 + bonus : 1)));
  const total = weights.reduce((a, b) => a + b, 0);
  let x = Math.random() * total;
  for (let i = 0; i < RARITIES.length; i++) {
    x -= weights[i];
    if (x <= 0) return RARITIES[i].id;
  }
  return minId;
}

export function generateItem(slot, ilvl, rarityId, opts = {}) {
  slot = slot || pick(EQUIP_SLOTS);
  rarityId = rarityId || rollRarity(opts.bonus || 0);
  const rar = RARITIES[RARITY_INDEX[rarityId]];
  const bases = ITEM_BASES[slot].filter((b) => b.lvl <= Math.max(1, ilvl));
  const base = bases[bases.length - 1] || ITEM_BASES[slot][0];
  const scale = (1 + (ilvl - 1) * 0.06) * (1 + (rar.mult - 1) * 0.6);
  const stats = {};
  for (const [k, v] of Object.entries(base.stats)) stats[k] = round1(v * scale);
  const used = new Set();
  for (let i = 0; i < rar.affixes; i++) {
    let a = pick(AFFIXES);
    let guard = 0;
    while (used.has(a.stat) && guard++ < 10) a = pick(AFFIXES);
    used.add(a.stat);
    const val = round1(a.per * (1 + ilvl * 0.35) * rand(0.7, 1.15) * (0.8 + RARITY_INDEX[rarityId] * 0.12));
    stats[a.stat] = round1((stats[a.stat] || 0) + val);
  }
  const prefix = pick(PREFIX_BY_RARITY[rarityId]);
  const name = opts.name || `${prefix ? prefix + ' ' : ''}${base.name}`;
  const value = Math.round((8 + ilvl * 4) * rar.mult * (1 + rar.affixes * 0.4));
  return { id: uid(), kind: 'equip', slot, name, rarity: rarityId, ilvl, stats, value };
}

function round1(x) {
  return Math.round(x * 10) / 10;
}

export function makeMaterial(id, qty = 1) {
  return { id: uid(), kind: 'material', mat: id, name: MATERIALS[id].name, qty, value: MATERIALS[id].value, rarity: 'common' };
}

export function makeConsumable(id, qty = 1) {
  return { id: uid(), kind: 'consumable', cons: id, name: CONSUMABLES[id].name, qty, value: CONSUMABLES[id].value, rarity: 'uncommon' };
}

/** Karşılaştırma için kaba güç puanı */
export function itemPower(it) {
  if (!it || it.kind !== 'equip') return 0;
  const w = { atk: 3, def: 2.5, hp: 0.3, mp: 0.2, str: 2.5, vit: 2.2, agi: 2.2, int: 2.4, crit: 3, critDmg: 0.8, speed: 1.5, lifesteal: 6 };
  let s = 0;
  for (const [k, v] of Object.entries(it.stats)) s += (w[k] || 1) * v;
  return Math.round(s);
}

export function statLine(k, v) {
  const pct = k === 'crit' || k === 'critDmg' || k === 'speed' || k === 'lifesteal';
  return `+${v}${pct ? '%' : ''} ${STAT_LABELS[k] || k}`;
}

export function rarityOf(it) {
  return RARITIES[RARITY_INDEX[it.rarity] || 0];
}

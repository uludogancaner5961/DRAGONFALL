// ============================================================================
// DRAGONFALL – Oyun verileri (dengeleme tabloları, düşmanlar, yetenekler, bölgeler)
// Tüm sayısal denge değerleri burada toplanır; sistemler bu tabloları okur.
// ============================================================================

export const GAME_VERSION = '0.4.0';
export const SAVE_KEY = 'dragonfall_save_v1';
export const SETTINGS_KEY = 'dragonfall_settings_v1';
export const SETTINGS_VERSION = 3;

// ---------------------------------------------------------------- İlerleme
export const PROGRESSION = {
  statPointsPerLevel: 5,
  skillPointsPerLevel: 1,
  maxLevel: 100,
  // Seviye L'deki "standart" bir canavarın XP'si; canavar/boss/görev XP'leri bunun katıdır
  xpUnit: (lvl) => { const l = Math.max(1, lvl) - 1; return 10 + 6 * l + 0.12 * l * l; },
  // Bir seviye için gereken standart canavar sayısı: Sv1 ≈ 7, Sv10 ≈ 24, Sv50 ≈ 180, Sv99 ≈ 546
  killsPerLevel: (lvl) => 5 + 1.5 * lvl + 0.04 * lvl * lvl,
  xpToNext: (lvl) => Math.round(PROGRESSION.xpUnit(lvl) * PROGRESSION.killsPerLevel(lvl)),
};

// Seviye aralıkları (bölge/zindan dengesi ve arayüz için)
export const LEVEL_BANDS = [
  { min: 1, max: 10, name: 'Acemi' }, { min: 11, max: 20, name: 'Savaşçı' }, { min: 21, max: 35, name: 'Kahraman' },
  { min: 36, max: 50, name: 'Usta' }, { min: 51, max: 70, name: 'Efsane' }, { min: 71, max: 90, name: 'Ejderha Avcısı' },
  { min: 91, max: 100, name: 'Kadim' },
];

export const BASE_STATS = { str: 5, vit: 5, agi: 5, int: 5, dex: 5, end: 5, luk: 5 };
export const STAT_KEYS = Object.keys(BASE_STATS);

export const STAT_INFO = {
  str: { name: 'STR', label: 'Güç', desc: 'Fiziksel saldırı gücü' },
  vit: { name: 'VIT', label: 'Canlılık', desc: 'Maksimum can ve can yenilenmesi' },
  agi: { name: 'AGI', label: 'Çeviklik', desc: 'Saldırı ve hareket hızı' },
  int: { name: 'INT', label: 'Zekâ', desc: 'Büyü gücü, mana ve mana yenilenmesi' },
  dex: { name: 'DEX', label: 'Beceri', desc: 'Kritik şansı, kritik hasarı ve isabet' },
  end: { name: 'END', label: 'Dayanıklılık', desc: 'Savunma, hasar azaltma ve ek can' },
  luk: { name: 'LUK', label: 'Şans', desc: 'Nadir eşya, ganimet ve altın bulma' },
};

// Hazır yapılar: dağıtılmamış puanları bu ağırlıklarla dağıtır
export const BUILDS = {
  warrior: { name: 'Güçlü Savaşçı', w: { str: 5, vit: 2, end: 2, dex: 1 } },
  assassin: { name: 'Hızlı Suikastçı', w: { agi: 4, dex: 4, str: 2 } },
  mage: { name: 'Büyücü', w: { int: 6, vit: 2, agi: 1, dex: 1 } },
  dragonHunter: { name: 'Ejderha Avcısı', w: { str: 3, dex: 3, end: 2, luk: 2 } },
  tank: { name: 'Dayanıklı Tank', w: { vit: 4, end: 5, str: 1 } },
};

// ---------------------------------------------------------------- Nadirlik
export const RARITIES = [
  { id: 'common', name: 'Common', tr: 'Sıradan', color: '#b9b4a8', glow: 0x9a958c, mult: 1.0, affixes: 0, weight: 62 },
  { id: 'uncommon', name: 'Uncommon', tr: 'Nadir Olmayan', color: '#5fd46f', glow: 0x3ccf55, mult: 1.25, affixes: 1, weight: 24 },
  { id: 'rare', name: 'Rare', tr: 'Nadir', color: '#4c8dff', glow: 0x3a7dff, mult: 1.6, affixes: 2, weight: 9.5 },
  { id: 'epic', name: 'Epic', tr: 'Destansı', color: '#b264ff', glow: 0xa040ff, mult: 2.1, affixes: 3, weight: 3.6 },
  { id: 'legendary', name: 'Legendary', tr: 'Efsanevi', color: '#ff9f2e', glow: 0xff8a10, mult: 2.8, affixes: 4, weight: 0.8 },
  { id: 'mythic', name: 'Mythic', tr: 'Mitik', color: '#ff3d4f', glow: 0xff1030, mult: 3.6, affixes: 5, weight: 0.1 },
];
export const RARITY_INDEX = Object.fromEntries(RARITIES.map((r, i) => [r.id, i]));

// ---------------------------------------------------------------- Ekipman
export const EQUIP_SLOTS = ['weapon', 'helmet', 'armor', 'gloves', 'boots', 'ring', 'necklace'];
export const SLOT_NAMES = {
  weapon: 'Kılıç', helmet: 'Kask', armor: 'Zırh', gloves: 'Eldiven', boots: 'Bot', ring: 'Yüzük', necklace: 'Kolye',
};

// Temel eşyalar – her slot için seviye eşiğine göre temel isimler
export const ITEM_BASES = {
  weapon: [
    { lvl: 1, name: 'Demir Kılıç', stats: { atk: 6 } },
    { lvl: 4, name: 'Paslı Uzun Kılıç', stats: { atk: 10 } },
    { lvl: 8, name: 'Kara Çelik Kılıç', stats: { atk: 15 } },
    { lvl: 12, name: 'Rünlü Pala', stats: { atk: 21 } },
    { lvl: 16, name: 'Ejderha Dişi Kılıcı', stats: { atk: 28 } },
  ],
  helmet: [
    { lvl: 1, name: 'Deri Başlık', stats: { def: 2, hp: 10 } },
    { lvl: 6, name: 'Demir Miğfer', stats: { def: 5, hp: 25 } },
    { lvl: 12, name: 'Gölge Miğferi', stats: { def: 9, hp: 45 } },
  ],
  armor: [
    { lvl: 1, name: 'Deri Zırh', stats: { def: 4, hp: 20 } },
    { lvl: 6, name: 'Zincir Zırh', stats: { def: 9, hp: 45 } },
    { lvl: 12, name: 'Kara Plaka Zırh', stats: { def: 16, hp: 80 } },
  ],
  gloves: [
    { lvl: 1, name: 'Bez Eldiven', stats: { def: 1, crit: 1 } },
    { lvl: 6, name: 'Demir Eldiven', stats: { def: 3, crit: 2 } },
    { lvl: 12, name: 'Pençe Eldiven', stats: { def: 5, crit: 3.5 } },
  ],
  boots: [
    { lvl: 1, name: 'Yürüyüş Botu', stats: { def: 1, speed: 3 } },
    { lvl: 6, name: 'Demir Bot', stats: { def: 3, speed: 4 } },
    { lvl: 12, name: 'Rüzgâr Botu', stats: { def: 5, speed: 6 } },
  ],
  ring: [
    { lvl: 1, name: 'Bakır Yüzük', stats: { str: 1 } },
    { lvl: 6, name: 'Gümüş Yüzük', stats: { str: 2, int: 2 } },
    { lvl: 12, name: 'Obsidyen Yüzük', stats: { str: 3, int: 3, crit: 2 } },
  ],
  necklace: [
    { lvl: 1, name: 'Kemik Kolye', stats: { mp: 10 } },
    { lvl: 6, name: 'Ay Taşı Kolye', stats: { mp: 25, int: 2 } },
    { lvl: 12, name: 'Ejderha Kalbi Kolye', stats: { mp: 40, int: 4, hp: 30 } },
  ],
};

export const AFFIXES = [
  { stat: 'str', name: 'Güçlü', per: 1.0 },
  { stat: 'vit', name: 'Sağlam', per: 1.0 },
  { stat: 'agi', name: 'Çevik', per: 1.0 },
  { stat: 'int', name: 'Bilge', per: 1.0 },
  { stat: 'crit', name: 'Keskin', per: 0.5 },
  { stat: 'critDmg', name: 'Acımasız', per: 3 },
  { stat: 'hp', name: 'Canlı', per: 8 },
  { stat: 'mp', name: 'Mistik', per: 5 },
  { stat: 'def', name: 'Korunaklı', per: 1.2 },
  { stat: 'atk', name: 'Kanlı', per: 1.5 },
  { stat: 'lifesteal', name: 'Vampirik', per: 0.25 },
];

export const STAT_LABELS = {
  atk: 'Saldırı', def: 'Savunma', hp: 'Can', mp: 'Mana', str: 'STR', vit: 'VIT', agi: 'AGI', int: 'INT',
  crit: 'Kritik %', critDmg: 'Kritik Hasar %', speed: 'Hız %', lifesteal: 'Can Çalma %',
};

// Malzemeler / tüketilebilirler
export const MATERIALS = {
  goblin_ear: { name: 'Goblin Kulağı', color: '#7fae4f', value: 3 },
  bone_dust: { name: 'Kemik Tozu', color: '#d8d2c0', value: 4 },
  spider_silk: { name: 'Örümcek İpeği', color: '#cfd8e8', value: 5 },
  orc_tusk: { name: 'Orc Dişi', color: '#e6dcb8', value: 8 },
  shadow_essence: { name: 'Gölge Özü', color: '#9b6bff', value: 15 },
  lava_stone: { name: 'Lav Taşı', color: '#ff6a2a', value: 12 },
  dragon_scale: { name: 'Ejderha Pulu', color: '#d8433a', value: 25 },
  moon_herb: { name: 'Ay Otu', color: '#8ee0d0', value: 4 },
};

export const CONSUMABLES = {
  hp_potion: { name: 'Can İksiri', color: '#e0443a', value: 10, price: 25, heal: 0.4 },
  mp_potion: { name: 'Mana İksiri', color: '#3a7be0', value: 8, price: 20, mana: 0.5 },
};

// ---------------------------------------------------------------- Yetenekler
// dmg: oyuncu gücüne göre ölçeklenen katsayılar (atk = fiziksel, mag = büyü)
export const SKILLS = {
  shadowSlash: {
    name: 'Shadow Slash', tr: 'Gölge Kesiği', unlock: 1, maxLv: 5, mana: 14, cd: 4.5,
    desc: 'Önündeki düşmanları delip geçen karanlık bir kılıç dalgası fırlatır.',
    color: '#8a5cff', scale: (lv) => ({ atk: 1.5 + 0.35 * lv, mag: 0.4 + 0.1 * lv }),
  },
  flameBurst: {
    name: 'Flame Burst', tr: 'Alev Patlaması', unlock: 3, maxLv: 5, mana: 24, cd: 8,
    desc: 'Çevrende yakıcı bir ateş patlaması oluşturur ve düşmanları geri iter.',
    color: '#ff7a2a', scale: (lv) => ({ atk: 0.4, mag: 1.6 + 0.4 * lv, radius: 5 + 0.4 * lv }),
  },
  phantomDash: {
    name: 'Phantom Dash', tr: 'Hayalet Atılma', unlock: 5, maxLv: 5, mana: 12, cd: 5,
    desc: 'Işınlanır gibi ileri atılır; yolundaki düşmanlara hasar verir. Atılma sırasında hasar almazsın.',
    color: '#9fd8ff', scale: (lv) => ({ atk: 1.2 + 0.25 * lv, dist: 9 + lv }),
  },
  lightningStrike: {
    name: 'Lightning Strike', tr: 'Yıldırım Darbesi', unlock: 7, maxLv: 5, mana: 30, cd: 10,
    desc: 'Hedefe gökten yıldırım indirir; yıldırım yakındaki düşmanlara sıçrar.',
    color: '#7fd0ff', scale: (lv) => ({ atk: 0.3, mag: 2.4 + 0.5 * lv, chains: 2 + lv }),
  },
  shadowSummon: {
    name: 'Shadow Summon', tr: 'Gölge Çağrısı', unlock: 9, maxLv: 5, mana: 40, cd: 28,
    desc: 'Gölge ordundaki askerleri savaşa çağırır. Ordun boşsa gölge erleri çağrılır.',
    color: '#6a3cff', scale: (lv) => ({ count: 1 + lv, duration: 25 + 5 * lv }),
  },
  dragonsWrath: {
    name: "Dragon's Wrath", tr: 'Ejderha Gazabı', unlock: 13, maxLv: 5, mana: 60, cd: 24,
    desc: 'Ejderha ruhunu uyandırır ve önündeki her şeyi kızıl enerjiyle yakar.',
    color: '#ff2a4a', scale: (lv) => ({ atk: 0.8, mag: 1.2 + 0.25 * lv, duration: 2.2 }),
  },
};
export const SKILL_ORDER = ['shadowSlash', 'flameBurst', 'phantomDash', 'lightningStrike', 'shadowSummon', 'dragonsWrath'];

// ---------------------------------------------------------------- Düşmanlar
// Değerler seviye 1 içindir; enemyStatsForLevel() ile ölçeklenir.
export const ENEMY_TYPES = {
  goblin: {
    name: 'Goblin', hp: 42, dmg: 7, speed: 5.4, radius: 0.45, height: 1.25, attackRange: 1.7, attackCd: 1.0,
    aggro: 17, xp: 14, gold: [2, 6], def: 0, evasion: 0.06,
    attacks: ['stab', 'slash'], loot: [['goblin_ear', 0.55], ['moon_herb', 0.1]], voice: 1.6,
  },
  skeleton: {
    name: 'İskelet Savaşçı', hp: 80, dmg: 11, speed: 3.9, radius: 0.5, height: 1.85, attackRange: 2.1, attackCd: 1.4,
    aggro: 18, xp: 24, gold: [4, 10], def: 3,
    attacks: ['slash', 'overhead'], loot: [['bone_dust', 0.6]], voice: 0.9, sound: 'bone',
  },
  orc: {
    name: 'Orc', hp: 190, dmg: 22, speed: 3.1, radius: 0.85, height: 2.4, attackRange: 2.6, attackCd: 2.0,
    aggro: 16, xp: 46, gold: [8, 18], def: 6,
    attacks: ['overhead', 'slam'], loot: [['orc_tusk', 0.5]], voice: 0.55,
  },
  spider: {
    name: 'Dev Örümcek', hp: 70, dmg: 8, speed: 5.0, radius: 0.95, height: 1.1, attackRange: 2.0, attackCd: 1.3,
    aggro: 18, xp: 28, gold: [3, 8], def: 2, evasion: 0.04, poison: { dps: 0.35, dur: 4 }, ranged: { range: 13, cd: 3.2 },
    attacks: ['bite', 'spit'], loot: [['spider_silk', 0.6]], voice: 2.2,
  },
  shadowKnight: {
    name: 'Gölge Şövalyesi', hp: 260, dmg: 24, speed: 5.0, radius: 0.6, height: 2.1, attackRange: 2.5, attackCd: 1.5,
    aggro: 22, xp: 90, gold: [14, 30], def: 10, evasion: 0.05, dash: true, extractable: true, shadowClass: 'Şövalye',
    attacks: ['slash', 'overhead', 'thrust'], loot: [['shadow_essence', 0.45]], voice: 0.7,
  },
  wyvern: {
    name: 'Wyvern', hp: 230, dmg: 20, speed: 7.0, radius: 1.4, height: 2.6, attackRange: 3.2, attackCd: 2.2,
    aggro: 26, xp: 85, gold: [12, 26], def: 6, evasion: 0.08, flying: true, ranged: { range: 20, cd: 4 },
    attacks: ['dive', 'fireball'], loot: [['dragon_scale', 0.25]], voice: 1.2,
  },
  dragonGuard: {
    name: 'Ejderha Muhafızı', hp: 620, dmg: 38, speed: 3.8, radius: 1.0, height: 3.2, attackRange: 3.4, attackCd: 2.0,
    aggro: 22, xp: 230, gold: [30, 60], def: 18, extractable: true, shadowClass: 'Muhafız',
    attacks: ['sweep', 'slam', 'thrust'], loot: [['dragon_scale', 0.5], ['shadow_essence', 0.3]], voice: 0.45,
  },
};

// Elit çarpanları
export const ELITE = { hp: 3.2, dmg: 1.5, xp: 3.5, gold: 3, scale: 1.3 };

// Boss XP'si: boss seviyesinin bir seviyelik XP'sinin xpWorth katı (sabit sayı değil)

// Bosslar (sabit seviye)
export const BOSSES = {
  morvath: {
    name: 'MORVATH', title: 'Çürümüş Kral', hp: 1300, dmg: 18, def: 8, xpWorth: 0.6, gold: [150, 220],
    radius: 1.3, height: 4.2, speed: 4.2, extractable: true, shadowClass: 'Kral', music: 'boss',
  },
  vyrax: {
    name: 'VYRAX', title: 'Kızıl Fırtına', level: 15, hp: 2500, dmg: 30, def: 14, xpWorth: 1.0, gold: [500, 800],
    radius: 3.2, height: 6, speed: 7, extractable: true, shadowClass: 'Ejderha', music: 'boss',
  },
  astragon: {
    name: 'ASTRAGON', title: 'Kadim Kara Ejderha', level: 20, hp: 3600, dmg: 38, def: 20, xpWorth: 1.5, gold: [3000, 4000],
    radius: 6.5, height: 12, speed: 8, extractable: true, shadowClass: 'Kadim Ejderha', music: 'final',
  },
};

/** Boss değerleri (istemci boss sınıfları ve sunucu ortak HP/XP hesabı için tek kaynak) */
export function bossStatsForLevel(id, lvl) {
  const B = BOSSES[id];
  const l = Math.max(1, lvl) - 1;
  const dragon = id !== 'morvath';
  return {
    hp: Math.round(B.hp * (1 + (dragon ? 0.28 : 0.32) * l)),
    dmg: Math.round(B.dmg * (1 + (dragon ? 0.14 : 0.16) * l)),
    def: dragon ? B.def : Math.round(B.def * (1 + 0.15 * l)),
    xp: Math.round(PROGRESSION.xpToNext(lvl) * B.xpWorth),
  };
}

export function enemyStatsForLevel(base, lvl) {
  const l = Math.max(1, lvl) - 1;
  return {
    hp: Math.round(base.hp * (1 + 0.28 * l)),
    dmg: Math.round(base.dmg * (1 + 0.16 * l)),
    def: Math.round((base.def || 0) * (1 + 0.15 * l)),
    // türün xp değeri / 20 = kaç "standart canavar" ettiği (goblin 0.7 … muhafız 11.5)
    xp: Math.round(PROGRESSION.xpUnit(lvl) * base.xp / 20),
    evasion: Math.min(0.3, 0.03 + 0.0008 * l + (base.evasion || 0)),
  };
}

// ---------------------------------------------------------------- Gölge sınıfları
export const SHADOW_CLASSES = {
  goblin: { cls: 'Suikastçı', hp: 0.7, dmg: 0.8, speed: 1.2 },
  skeleton: { cls: 'Savaşçı', hp: 0.9, dmg: 0.9, speed: 1.0 },
  orc: { cls: 'Tank', hp: 1.6, dmg: 1.1, speed: 0.85 },
  spider: { cls: 'Avcı', hp: 0.8, dmg: 0.9, speed: 1.15 },
  shadowKnight: { cls: 'Şövalye', hp: 1.2, dmg: 1.3, speed: 1.1 },
  dragonGuard: { cls: 'Muhafız', hp: 1.8, dmg: 1.4, speed: 0.9 },
  wyvern: { cls: 'Uçan Avcı', hp: 1.0, dmg: 1.2, speed: 1.2 },
  morvath: { cls: 'Kral', hp: 2.4, dmg: 1.7, speed: 1.0 },
  vyrax: { cls: 'Ejderha', hp: 3.0, dmg: 2.2, speed: 1.1 },
  astragon: { cls: 'Kadim Ejderha', hp: 4.0, dmg: 3.0, speed: 1.1 },
};

// ---------------------------------------------------------------- Görevler
export const QUESTS = {
  m1: {
    main: true, title: 'Avın Başlangıcı', giver: 'Yaşlı Thalion',
    desc: 'Goblinler köyün tahıl ambarlarını yağmalıyor. Goblin Ormanı\'na git ve 10 goblin avla.',
    obj: { type: 'kill', target: 'goblin', count: 10 }, reward: { xpf: 0.8, lvl: 3, gold: 60, unlock: 'dungeon' }, next: 'm2',
  },
  m2: {
    main: true, title: 'Lanetli Zindan', giver: 'Yaşlı Thalion',
    desc: 'Ormanın doğusundaki Lanetli Zindan\'a gir, dalgaları temizle ve Çürümüş Kral Morvath\'ı yen.',
    obj: { type: 'dungeon', count: 1 }, reward: { xpf: 1.0, lvl: 5, gold: 150, item: 'rare', unlock: 'fortress' }, next: 'm3',
  },
  m3: {
    main: true, title: 'Kemik Kalesi\'nin Lordu', giver: 'Yaşlı Thalion',
    desc: 'İskelet Kalesi\'nde ölüleri yöneten Gölge Komutanı\'nı bul ve yok et.',
    obj: { type: 'defeat', target: 'commander', count: 1 }, reward: { xpf: 1.0, lvl: 8, gold: 300, item: 'epic', unlock: 'volcano' }, next: 'm4',
  },
  m4: {
    main: true, title: 'Ateşin Kalbi', giver: 'Yaşlı Thalion',
    desc: 'Ejderha Dağları\'nın mühürlü geçidini açmak için Volkanik Bölge\'den 5 Lav Taşı topla.',
    obj: { type: 'collect', target: 'lava_stone', count: 5 }, reward: { xpf: 1.0, lvl: 11, gold: 450, unlock: 'mountains' }, next: 'm5',
  },
  m5: {
    main: true, title: 'Ejderha Avcısı', giver: 'Yaşlı Thalion',
    desc: 'Dağların zirvesinde yuva yapan Kızıl Ejderha Vyrax\'ı avla.',
    obj: { type: 'defeat', target: 'vyrax', count: 1 }, reward: { xpf: 1.2, lvl: 15, gold: 800, item: 'legendary', unlock: 'lair' }, next: 'm6',
  },
  m6: {
    main: true, title: 'DRAGONFALL', giver: 'Yaşlı Thalion',
    desc: 'Kadim Kara Ejderha Astragon uyandı. Yuvasına gir ve dünyanın kaderini belirle.',
    obj: { type: 'defeat', target: 'astragon', count: 1 }, reward: { xpf: 1.5, lvl: 20, gold: 3000, item: 'mythic' }, next: null,
  },
  // Yan görevler (köydeki ilan panosundan alınır)
  s1: { title: 'Örümcek Yuvası', desc: 'Ormandaki dev örümcekler avcıları zehirliyor. 6 Dev Örümcek öldür.', obj: { type: 'kill', target: 'spider', count: 6 }, reward: { xpf: 0.4, lvl: 3, gold: 80, item: 'uncommon' }, minLevel: 1 },
  s2: { title: 'Kemik Toplayıcı', desc: 'Simyacı Mira iksirleri için 8 Kemik Tozu istiyor.', obj: { type: 'collect', target: 'bone_dust', count: 8 }, reward: { xpf: 0.5, lvl: 6, gold: 160, potions: 3 }, minLevel: 5 },
  s3: { title: 'Hazine Avcısı', desc: 'Bölgelerde saklı 3 gizli sandık bul ve aç.', obj: { type: 'chest', count: 3 }, reward: { xpf: 0.5, lvl: 6, gold: 200, item: 'rare' }, minLevel: 1 },
  s4: { title: 'Elit Avı', desc: 'Parlayan auralı güçlü bir elit düşmanı yen.', obj: { type: 'elite', count: 1 }, reward: { xpf: 0.4, lvl: 4, gold: 120, item: 'rare' }, minLevel: 2 },
  s5: { title: 'Kanat Kırıcı', desc: 'Volkanik göklerde uçan 4 Wyvern\'i düşür.', obj: { type: 'kill', target: 'wyvern', count: 4 }, reward: { xpf: 0.5, lvl: 11, gold: 400, item: 'epic' }, minLevel: 9 },
  s6: { title: 'Ork Kıyımı', desc: 'Volkanik Bölge\'deki 10 Orc\'u temizle.', obj: { type: 'kill', target: 'orc', count: 10 }, reward: { xpf: 0.5, lvl: 11, gold: 380, item: 'rare' }, minLevel: 9 },
  s7: { title: 'Ay Otu Hasadı', desc: 'Şifacı için 6 Ay Otu topla (parlayan bitkiler).', obj: { type: 'collect', target: 'moon_herb', count: 6 }, reward: { xpf: 0.3, lvl: 2, gold: 70, potions: 2 }, minLevel: 1 },
};
export const MAIN_QUEST_ORDER = ['m1', 'm2', 'm3', 'm4', 'm5', 'm6'];

// ---------------------------------------------------------------- Bölgeler
// Atmosfer değerleri world/zones.js tarafından okunur.
export const ZONES = {
  village: {
    name: 'Başlangıç Köyü', subtitle: 'Son Işığın Sığınağı', level: 1, recLevel: 1, size: 170, outdoor: true,
    atmosphere: {
      fog: 0x232634, fogDensity: 0.0125, skyTop: 0x090c1c, skyHorizon: 0x5b3a48, sun: 0xffb27a, sunIntensity: 2.2,
      sunDir: [-0.6, 0.32, -0.55], hemiSky: 0x7080b0, hemiGround: 0x3a2a1c, hemiIntensity: 0.9, stars: 0.7, clouds: 0.45,
      cloudColor: 0x6a4a5a, particles: 'fireflies', music: 'village', ambience: 'night', exposure: 1.0,
    },
    portals: [{ to: 'forest', pos: [0, -72] }],
    spawn: [0, 18],
  },
  forest: {
    name: 'Goblin Ormanı', subtitle: 'Kararan Ağaçların Diyarı', level: 3, recLevel: 2, size: 230, outdoor: true,
    atmosphere: {
      fog: 0x1b2a22, fogDensity: 0.02, skyTop: 0x0a140f, skyHorizon: 0x2c4434, sun: 0x9fd3a0, sunIntensity: 1.5,
      sunDir: [0.4, 0.55, -0.3], hemiSky: 0x5a8a6a, hemiGround: 0x1a2412, hemiIntensity: 0.85, stars: 0.2, clouds: 0.7,
      cloudColor: 0x2a3a2e, particles: 'fireflies', music: 'forest', ambience: 'forest', exposure: 1.05,
    },
    portals: [{ to: 'village', pos: [0, 100] }, { to: 'dungeon', pos: [100, -20] }, { to: 'fortress', pos: [-10, -100] }],
    spawn: [0, 90],
  },
  dungeon: {
    name: 'Lanetli Zindan', subtitle: 'Çürümüş Kral\'ın Mezarı', level: 5, recLevel: 4, size: 140, outdoor: false,
    atmosphere: {
      fog: 0x08060a, fogDensity: 0.028, skyTop: 0x000000, skyHorizon: 0x0a0508, sun: 0x8a90ff, sunIntensity: 0.35,
      sunDir: [0.2, 0.9, 0.3], hemiSky: 0x40384a, hemiGround: 0x120a08, hemiIntensity: 0.55, stars: 0, clouds: 0,
      cloudColor: 0x000000, particles: 'dust', music: 'dungeon', ambience: 'dungeon', exposure: 1.15,
    },
    portals: [{ to: 'forest', pos: [0, 34] }],
    spawn: [0, 28],
  },
  fortress: {
    name: 'İskelet Kalesi', subtitle: 'Ölülerin Yürüdüğü Duvarlar', level: 8, recLevel: 6, size: 230, outdoor: true,
    atmosphere: {
      fog: 0x1c1e2a, fogDensity: 0.017, skyTop: 0x05060e, skyHorizon: 0x30344a, sun: 0xa8b8ff, sunIntensity: 1.6,
      sunDir: [0.3, 0.6, 0.5], hemiSky: 0x6a70a0, hemiGround: 0x1c1a20, hemiIntensity: 0.8, stars: 0.9, clouds: 0.6,
      cloudColor: 0x3a3e58, particles: 'ash', music: 'fortress', ambience: 'wind', exposure: 1.05, moon: true,
    },
    portals: [{ to: 'forest', pos: [0, 100] }, { to: 'volcano', pos: [0, -100] }],
    spawn: [0, 90],
  },
  volcano: {
    name: 'Volkanik Bölge', subtitle: 'Kül ve Alevin Toprakları', level: 11, recLevel: 9, size: 230, outdoor: true,
    atmosphere: {
      fog: 0x220e08, fogDensity: 0.017, skyTop: 0x120404, skyHorizon: 0x7a2a10, sun: 0xff7a3a, sunIntensity: 1.25,
      sunDir: [-0.3, 0.5, -0.6], hemiSky: 0x80402e, hemiGround: 0x2a0802, hemiIntensity: 0.5, stars: 0.1, clouds: 0.8,
      cloudColor: 0x3a1a12, particles: 'embers', music: 'volcano', ambience: 'lava', exposure: 1.0,
    },
    portals: [{ to: 'fortress', pos: [0, 100] }, { to: 'mountains', pos: [0, -100] }],
    spawn: [0, 90],
  },
  mountains: {
    name: 'Ejderha Dağları', subtitle: 'Kanatların Gölgesinde', level: 14, recLevel: 12, size: 240, outdoor: true,
    atmosphere: {
      fog: 0x8a92a8, fogDensity: 0.011, skyTop: 0x1a2440, skyHorizon: 0x9aa4bc, sun: 0xffe2c0, sunIntensity: 2.6,
      sunDir: [0.5, 0.45, -0.4], hemiSky: 0xb0c0e0, hemiGround: 0x404050, hemiIntensity: 1.0, stars: 0, clouds: 0.85,
      cloudColor: 0xc8cce0, particles: 'snow', music: 'mountains', ambience: 'wind', exposure: 0.95,
    },
    portals: [{ to: 'volcano', pos: [0, 105] }, { to: 'lair', pos: [0, -108] }],
    spawn: [0, 95],
  },
  lair: {
    name: 'Astragon\'un Yuvası', subtitle: 'Dünyanın Kırıldığı Yer', level: 18, recLevel: 15, size: 200, outdoor: true,
    atmosphere: {
      fog: 0x14060a, fogDensity: 0.012, skyTop: 0x050003, skyHorizon: 0x5a0a14, sun: 0xff3040, sunIntensity: 1.4,
      sunDir: [0.2, 0.7, -0.4], hemiSky: 0x8a2030, hemiGround: 0x200408, hemiIntensity: 0.7, stars: 0.4, clouds: 0.9,
      cloudColor: 0x401018, particles: 'ash', music: 'lair', ambience: 'lava', exposure: 1.05, lightning: true,
    },
    portals: [{ to: 'mountains', pos: [0, 88] }],
    spawn: [0, 78],
  },
  // ---------------------------------------------------------------- Çevrimiçi bölgeler
  lobby: {
    name: 'Kızıl Kale Şehri', subtitle: 'Savaşçıların Buluşma Yeri', level: 1, recLevel: 1, size: 330, outdoor: true, online: true,
    atmosphere: {
      fog: 0x2a2230, fogDensity: 0.0085, skyTop: 0x0b0a1c, skyHorizon: 0x7a4a48, sun: 0xffc08a, sunIntensity: 2.4,
      sunDir: [-0.5, 0.42, -0.6], hemiSky: 0x8090c0, hemiGround: 0x3a2c22, hemiIntensity: 1.0, stars: 0.6, clouds: 0.4,
      cloudColor: 0x7a4a5a, particles: 'fireflies', music: 'village', ambience: 'night', exposure: 1.05,
    },
    portals: [{ to: 'village', pos: [0, 82] }],
    spawn: [0, 34],
  },
  duelArena: {
    name: 'Düello Arenası', subtitle: 'Yalnızca biri ayakta kalır', level: 1, recLevel: 1, size: 110, outdoor: true, online: true,
    atmosphere: {
      fog: 0x1c0c10, fogDensity: 0.011, skyTop: 0x07030a, skyHorizon: 0x6a1a1c, sun: 0xff9a6a, sunIntensity: 2.0,
      sunDir: [0.3, 0.6, -0.4], hemiSky: 0x9a6070, hemiGround: 0x2a1410, hemiIntensity: 0.9, stars: 0.5, clouds: 0.6,
      cloudColor: 0x4a1a20, particles: 'embers', music: 'boss', ambience: 'lava', exposure: 1.05,
    },
    portals: [],
    spawn: [0, -11],
  },
};
// ---------------------------------------------------------------- Parti / ortak oyun
export const PARTY = {
  max: 5,
  inviteTtl: 60, // sn
  offlineKick: 180, // sn: bağlantısı kopan üye bu süre sonra partiden çıkarılır
  friendsMax: 100,
  // ödül paylaşımı
  share: { even: 0.5, damage: 0.5 }, // XP/altın payı: yarısı eşit, yarısı hasar katkısına göre
  bonusPerMember: 0.12, // her ek üye toplam XP'yi %12 artırır (5 kişi: ×1.48)
  levelCapAbove: 5, // canavar XP'si en çok (alıcının seviyesi + 5) seviyesindeymiş gibi hesaplanır
  spreadFree: 20, // parti içi seviye farkı bu kadarı geçince herkesin XP'si azalır
  spreadPenalty: 0.03, // her ek seviye farkı için
  range: 45, // m: ödül için ölüm yerine uzaklık
  combatWindow: 20000, // ms: yakın ve son 20 sn'de savaşmış olmak katılım sayılır
  afk: 60000, // ms: bu süre hareketsiz/eylemsiz olan ödül alamaz
  // zorluk ölçekleme (örnekteki oyuncu sayısına göre can çarpanı, ek oyuncu başına)
  hpPerMember: { field: 0.35, dungeon: 0.6, boss: 0.75 },
  dmgPerMember: { field: 0, dungeon: 0.1, boss: 0.1 },
  bossRewardCooldown: 30 * 60000, // aynı bossu 30 dk içinde tekrar kesmek ödülü %25'e düşürür
  dungeonRewardCooldown: 5 * 60000,
};

// Parti rolleri: zorunlu sınıf değil; oyuncu seçer (öneri özelliklerinden hesaplanır)
export const ROLES = {
  warrior: { name: 'Savaşçı', short: 'SV', color: '#e0a040', desc: 'Yakın dövüş: fiziksel hasar +%10', w: { str: 1, vit: 0.4 } },
  tank: { name: 'Tank', short: 'TK', color: '#5aa0ff', desc: 'Düşmanlar seni öncelikli hedefler; aldığın hasar −%15', w: { vit: 0.7, end: 1 } },
  mage: { name: 'Büyücü', short: 'BY', color: '#b07cff', desc: 'Uzaktan büyü: büyü hasarı +%12', w: { int: 1 } },
  assassin: { name: 'Suikastçı', short: 'SK', color: '#ff5a6a', desc: 'Tek hedef: kritik şansı +%6', w: { agi: 0.7, dex: 1 } },
  support: { name: 'Destek', short: 'DS', color: '#6affb0', desc: '15 m içindeki parti üyelerini saniyede %1.5 iyileştirir', w: { vit: 0.4, int: 0.6, luk: 0.4 } },
};
export function suggestRole(stats = {}) {
  let best = 'warrior', bv = -1;
  for (const [id, r] of Object.entries(ROLES)) {
    const v = Object.entries(r.w).reduce((a, [k, w]) => a + ((stats[k] || 5) - 5) * w, 0);
    if (v > bv) { bv = v; best = id; }
  }
  return best;
}

// Zindanlar (tek başına ya da parti lideri başlatır). boss: Morvath tipi final boss profili.
export const DUNGEONS = {
  crypt: { name: 'Lanetli Zindan', sub: 'Çürümüş Kral\'ın Mezarı', level: 5, count: 1, elites: 0,
    waves: [['goblin', 'skeleton'], ['skeleton', 'spider'], ['skeleton', 'orc']], mini: { type: 'skeleton', name: 'Mezar Bekçisi' },
    boss: { name: 'MORVATH', title: 'Çürümüş Kral', summon: 'skeleton' }, theme: null },
  warren: { name: 'Goblin Yuvası', sub: 'Pis tünellerin kralı', level: 10, count: 1.3, elites: 1,
    waves: [['goblin'], ['goblin', 'spider'], ['goblin', 'orc']], mini: { type: 'orc', name: 'Şef Muhafız Brug' },
    boss: { name: 'GRUKK', title: 'Goblin Kralı', summon: 'goblin', tint: 0x6a9a30 }, theme: { fog: 0x0a0f05, hemiSky: 0x3a5a2a } },
  nest: { name: 'Örümcek Kovanı', sub: 'Ağların altında zehir', level: 16, count: 1.2, elites: 1,
    waves: [['spider'], ['spider', 'goblin'], ['spider', 'shadowKnight']], mini: { type: 'spider', name: 'Kovan Annesi' },
    boss: { name: 'ARAKNA', title: 'Örümcek Kraliçesi', summon: 'spider', tint: 0x7a3aa0 }, theme: { fog: 0x0c0614, hemiSky: 0x4a2a6a } },
  bonehalls: { name: 'Kemik Salonları', sub: 'Ölüler sıraya girer', level: 22, count: 1.3, elites: 1,
    waves: [['skeleton'], ['skeleton', 'shadowKnight'], ['skeleton', 'orc', 'shadowKnight']], mini: { type: 'shadowKnight', name: 'Kemik Şövalyesi Ost' },
    boss: { name: 'VAL\'DRAK', title: 'Kemik Lordu', summon: 'skeleton', tint: 0xd8d0b0 }, theme: { fog: 0x0a0a08, hemiSky: 0x5a5648 } },
  pits: { name: 'Kan Çukurları', sub: 'Ork savaş arenası', level: 30, count: 1.1, elites: 2,
    waves: [['orc', 'goblin'], ['orc'], ['orc', 'shadowKnight']], mini: { type: 'orc', name: 'Çukur Şampiyonu Rakk' },
    boss: { name: 'GORMASH', title: 'Kan Şefi', summon: 'orc', tint: 0xa02a1a }, theme: { fog: 0x140504, hemiSky: 0x6a2a1a } },
  vault: { name: 'Gölge Kasası', sub: 'Işığın girmediği yer', level: 38, count: 1.2, elites: 2,
    waves: [['shadowKnight', 'skeleton'], ['shadowKnight', 'spider'], ['shadowKnight']], mini: { type: 'shadowKnight', name: 'Kasa Muhafızı Nyr' },
    boss: { name: 'NYX', title: 'Gölgelerin Annesi', summon: 'shadowKnight', tint: 0x3a2a6a }, theme: { fog: 0x040308, hemiSky: 0x2a2048, fogDensity: 0.04 } },
  forge: { name: 'Kor Demirhanesi', sub: 'Lav ve çelik', level: 46, count: 1.2, elites: 2,
    waves: [['orc', 'wyvern'], ['orc', 'shadowKnight'], ['wyvern', 'orc', 'dragonGuard']], mini: { type: 'dragonGuard', name: 'Demirci Ustası Hagar' },
    boss: { name: 'IGNAR', title: 'Kor Demircisi', summon: 'orc', tint: 0xff6a20 }, theme: { fog: 0x1a0804, hemiSky: 0x8a3a10, sun: 0xff8a40 } },
  depths: { name: 'Ejder Derinlikleri', sub: 'Pullu muhafızların inleri', level: 56, count: 1.1, elites: 2,
    waves: [['wyvern', 'dragonGuard'], ['dragonGuard', 'shadowKnight'], ['dragonGuard', 'wyvern']], mini: { type: 'dragonGuard', name: 'Ejder Komutanı Sorr' },
    boss: { name: 'DRAKMOR', title: 'Ejder Muhafız Lordu', summon: 'dragonGuard', tint: 0x8a2a2a }, theme: { fog: 0x100404, hemiSky: 0x5a2020 } },
  frost: { name: 'Buz Mahzeni', sub: 'Donmuş krallığın kalbi', level: 68, count: 1.3, elites: 3,
    waves: [['skeleton', 'shadowKnight'], ['shadowKnight', 'dragonGuard'], ['skeleton', 'dragonGuard', 'wyvern']], mini: { type: 'shadowKnight', name: 'Buz Şövalyesi Hrim' },
    boss: { name: 'KRYOS', title: 'Buz Kral', summon: 'skeleton', tint: 0x8ad8ff }, theme: { fog: 0x0a1418, hemiSky: 0x6a9ab0, sun: 0xbfe8ff } },
  abyss: { name: 'Uçurum Kapısı', sub: 'Kaosun eşiği', level: 85, count: 1.4, elites: 4,
    waves: [['shadowKnight', 'wyvern', 'orc'], ['dragonGuard', 'shadowKnight', 'spider'], ['dragonGuard', 'wyvern', 'shadowKnight']], mini: { type: 'dragonGuard', name: 'Uçurum Bekçisi Vael' },
    boss: { name: 'ZAR\'GOTH', title: 'Kaos Lordu', summon: 'shadowKnight', tint: 0x9a1aff }, theme: { fog: 0x0c0414, hemiSky: 0x5a1a8a, fogDensity: 0.035 } },
};
export const DUNGEON_ORDER = Object.keys(DUNGEONS);

export const ZONE_ORDER = ['village', 'forest', 'dungeon', 'fortress', 'volcano', 'mountains', 'lair'];

// ---------------------------------------------------------------- Grafik ön ayarları
export const GRAPHICS_PRESETS = {
  // lights: bölge başına statik nokta ışık, fxLights: efekt ışık havuzu, shadowEvery: gölge haritası kaç karede bir güncellenir
  veryLow: { pixelRatio: 0.65, grass: 0, particles: 0.3, drawDistance: 80, maxEnemies: 12, trees: 0.3, lights: 0, fxLights: 0, shadowEvery: 3, terrainSeg: 70, aa: false },
  low: { pixelRatio: 0.8, grass: 0.2, particles: 0.45, drawDistance: 95, maxEnemies: 16, trees: 0.45, lights: 1, fxLights: 1, shadowEvery: 3, terrainSeg: 90, aa: false },
  medium: { pixelRatio: 1.0, grass: 0.5, particles: 0.75, drawDistance: 150, maxEnemies: 26, trees: 0.75, lights: 3, fxLights: 2, shadowEvery: 2, terrainSeg: 130, aa: true },
  high: { pixelRatio: 1.5, grass: 1.0, particles: 1.0, drawDistance: 230, maxEnemies: 40, trees: 1.0, lights: 6, fxLights: 4, shadowEvery: 1, terrainSeg: 170, aa: true },
  ultra: { pixelRatio: 2.0, grass: 1.4, particles: 1.2, drawDistance: 300, maxEnemies: 45, trees: 1.25, lights: 9, fxLights: 4, shadowEvery: 1, terrainSeg: 200, aa: true },
};
export const QUALITY_ORDER = ['veryLow', 'low', 'medium', 'high', 'ultra'];
export const QUALITY_LABELS = { veryLow: 'Çok Düşük', low: 'Düşük', medium: 'Orta', high: 'Yüksek', ultra: 'Ultra' };
// Profil seçildiğinde gelen gölge/bloom varsayılanları
export const QUALITY_DEFAULTS = {
  veryLow: { shadows: 'off', bloom: false },
  low: { shadows: 'low', bloom: false },
  medium: { shadows: 'medium', bloom: false },
  high: { shadows: 'medium', bloom: true },
  ultra: { shadows: 'high', bloom: true },
};
export const SHADOW_PRESETS = { off: 0, low: 1024, medium: 2048, high: 4096 };

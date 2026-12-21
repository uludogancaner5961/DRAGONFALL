// Panel ekranları: Karakter, Envanter, Yetenekler, Gölge Ordusu, Görevler,
// Dünya Haritası, Ayarlar, Tüccar, İlan Panosu, Diyalog, Duraklatma menüsü.
import {
  STAT_INFO, SKILLS, SKILL_ORDER, EQUIP_SLOTS, SLOT_NAMES, RARITIES, RARITY_INDEX, QUESTS, MAIN_QUEST_ORDER, ZONES, ZONE_ORDER,
  CONSUMABLES, MATERIALS, SHADOW_CLASSES, QUALITY_ORDER, QUALITY_LABELS, STAT_KEYS, BUILDS, PROGRESSION, LEVEL_BANDS,
} from '../config.js';
import { questXp } from '../shared/rules.js';

const levelBand = (L) => LEVEL_BANDS.find((b) => L <= b.max) || LEVEL_BANDS[LEVEL_BANDS.length - 1];
import { icon, itemIcon, SLOT_ICON } from './icons.js';
import { statLine, itemPower, rarityOf } from '../inventory/items.js';
import { INVENTORY_SIZE } from '../inventory/inventory.js';
import { formatNum } from '../core/utils.js';

const TABS = [
  ['character', 'Karakter'], ['inventory', 'Envanter'], ['skills', 'Yetenekler'], ['shadows', 'Gölge Ordusu'],
  ['quests', 'Görevler'], ['map', 'Harita'], ['settings', 'Ayarlar'],
];

export class Panels {
  constructor(ui) {
    this.ui = ui;
    this.game = ui.game;
    this.root = document.getElementById('panel-root');
    this.tabs = document.getElementById('panel-tabs');
    this.content = document.getElementById('panel-content');
    this.current = null;
    this.selected = null;
    document.getElementById('panel-close').addEventListener('click', () => this.close());
    this.root.querySelector('.panel-backdrop').addEventListener('click', () => this.close());
    this.content.addEventListener('click', (e) => this.onClick(e));
    this.content.addEventListener('input', (e) => this.onInput(e));
    this.tabs.addEventListener('click', (e) => {
      const b = e.target.closest('button[data-tab]');
      if (b) this.open(b.dataset.tab);
    });
  }

  get isOpen() {
    return !!this.current;
  }

  open(name) {
    const g = this.game;
    this.current = name;
    this.root.classList.remove('hidden');
    // çevrimiçi panelleri (Oyuncular / Sıralama / PvP Karnem) kendi sekme grubunu kullanır
    const group = TABS.some(([id]) => id === name) ? TABS : (this.extraTabs || []).some(([id]) => id === name) ? this.extraTabs : null;
    const tabbed = !!group;
    this.tabs.innerHTML = tabbed ? group.map(([id, label]) => `<button data-tab="${id}" class="${id === name ? 'active' : ''}">${label}</button>`).join('') : '';
    this.tabs.style.display = tabbed ? '' : 'none';
    this.render();
    g.onPanelOpen();
    g.audio.play('ui');
  }

  close() {
    if (!this.current) return;
    this.current = null;
    this.selected = null;
    this.root.classList.add('hidden');
    this.game.onPanelClose();
  }

  render() {
    const fn = this['render_' + this.current];
    this.content.innerHTML = fn ? fn.call(this) : '';
  }

  refresh() {
    if (this.current) this.render();
  }

  // ================================================================ Duraklatma
  render_pause() {
    const g = this.game;
    const inGame = g.started;
    return `<div class="dialog" style="text-align:center;padding-top:20px">
      <h2 class="ph" style="font-size:30px">DURAKLATILDI</h2>
      <div style="display:flex;flex-direction:column;gap:10px;align-items:center;margin-top:24px">
        ${inGame ? '<button class="btn" style="width:280px;padding:12px" data-act="resume">Oyuna Dön</button>' : ''}
        <button class="btn" style="width:280px" data-act="tab" data-tab="character">Karakter</button>
        <button class="btn" style="width:280px" data-act="tab" data-tab="inventory">Envanter</button>
        <button class="btn" style="width:280px" data-act="tab" data-tab="skills">Yetenekler</button>
        <button class="btn" style="width:280px" data-act="tab" data-tab="settings">Ayarlar</button>
        ${inGame ? '<button class="btn" style="width:280px" data-act="save">Kaydet</button>' : ''}
        ${inGame ? '<button class="btn red" style="width:280px" data-act="mainmenu">Ana Menüye Dön</button>' : ''}
      </div>
      <p class="muted" style="margin-top:26px">İlerleme bölge değişiminde, görev tamamlandığında ve her dakika otomatik kaydedilir.</p>
    </div>`;
  }

  // ================================================================ Karakter
  render_character() {
    const g = this.game;
    const st = g.state;
    const d = g.stats.derived;
    const rows = STAT_KEYS.map((k) => `
      <div class="stat-row"><span class="sn">${STAT_INFO[k].name}</span><span class="sd">${STAT_INFO[k].label} — ${STAT_INFO[k].desc}</span>
      <span class="sv">${d[k]}</span><button class="btn" data-act="alloc" data-stat="${k}" ${st.statPoints ? '' : 'disabled'}>+</button></div>`).join('');
    const pct = (x) => (x * 100).toFixed(1) + '%';
    return `<h2 class="ph">KARAKTER</h2>
    <div class="cols">
      <div>
        <div class="char-portrait"><div class="lvl">Seviye ${st.level}</div><div class="pw">GÜÇ PUANI ${formatNum(d.power)}</div>
          <div class="muted">${levelBand(st.level).name} kademesi · ${st.level >= PROGRESSION.maxLevel ? 'MAKS. SEVİYE' : `XP ${formatNum(st.xp)} / ${formatNum(g.stats.xpToNext())}`}</div></div>
        <h3 class="ph">ÖZELLİKLER <span class="muted">(Dağıtılacak puan: <b style="color:#f0cf7a">${st.statPoints}</b>)</span></h3>
        ${rows}
        ${st.statPoints >= 5 ? '<div class="stat-quick">' + STAT_KEYS.map((k) => `<button class="btn sm" data-act="alloc5" data-stat="${k}">+5 ${STAT_INFO[k].name}</button>`).join('') + '</div>' : ''}
      </div>
      <div>
        <h3 class="ph">SAVAŞ DEĞERLERİ</h3>
        <div class="derived">
          <div>Maks. Can <b>${d.maxHp}</b></div><div>Maks. Mana <b>${d.maxMp}</b></div>
          <div>Fiziksel Saldırı <b>${d.attack}</b></div><div>Büyü Gücü <b>${d.magic}</b></div>
          <div>Savunma <b>${d.defense}</b></div><div>Hasar Azaltma <b>${pct(1 - (100 / (100 + d.defense * 4)) * (1 - d.damageReduction))}</b></div>
          <div>Kritik Şansı <b>${pct(d.critChance)}</b></div><div>Kritik Hasar <b>${pct(d.critDamage)}</b></div>
          <div>Hareket Hızı <b>${pct(d.moveSpeed)}</b></div><div>Saldırı Hızı <b>${pct(d.attackSpeed)}</b></div>
          <div>Mana Yenilenme <b>${d.mpRegen.toFixed(1)}/sn</b></div><div>Can Çalma <b>${pct(d.lifesteal)}</b></div>
          <div>İsabet <b>+${pct(d.accuracy)}</b></div><div>Ganimet Şansı <b>+${pct(d.lootBonus)}</b></div>
        </div>
        ${st.statPoints > 0 ? `<h3 class="ph">HAZIR YAPILAR <span class="muted">(kalan ${st.statPoints} puanı dağıtır)</span></h3>
          <div class="stat-quick" style="margin-bottom:10px">${Object.entries(BUILDS).map(([id, b]) => `<button class="btn sm" data-act="build" data-id="${id}" title="${Object.entries(b.w).map(([k, w]) => STAT_INFO[k].name + ' ' + w).join(' · ')}">${b.name}</button>`).join('')}</div>` : ''}
        <h3 class="ph">KAYITLAR</h3>
        <div class="derived">
          <div>Öldürülen <b>${st.counters.kills}</b></div><div>Ölüm <b>${st.counters.deaths}</b></div>
          <div>Zindan <b>${st.counters.dungeons}</b></div><div>Zindan Kademesi <b>${st.dungeonTier}</b></div>
          <div>Gölge Askeri <b>${st.shadows.length}</b></div><div>Altın <b>${formatNum(st.gold)}</b></div>
          <div>Oyun Süresi <b>${Math.floor(st.counters.playtime / 60)} dk</b></div><div>Yenilen Boss <b>${st.bossesDefeated.length}</b></div>
        </div>
      </div>
    </div>`;
  }

  // ================================================================ Envanter
  render_inventory() {
    const g = this.game;
    const inv = g.inventory;
    const eq = g.state.equipment;
    const slots = EQUIP_SLOTS.map((s) => {
      const it = eq[s];
      const rc = it ? `rc-${it.rarity}` : '';
      return `<div class="eq-slot ${rc}" data-act="selEq" data-slot="${s}">
        <div class="ic">${icon(SLOT_ICON[s])}</div>
        <div><div class="nm">${it ? it.name : '—'}</div><div class="sub">${SLOT_NAMES[s]}${it ? ' · Sv ' + it.ilvl : ''}</div></div></div>`;
    }).join('');
    const items = inv.sorted();
    let cells = items.map((it) => `<div class="inv-cell rc-${it.rarity} ${this.selected === it.id ? 'sel' : ''}" data-act="sel" data-id="${it.id}" title="${it.name}">
      ${itemIcon(it)}${it.qty > 1 ? `<span class="q">${it.qty}</span>` : ''}${inv.isUpgrade(it) ? '<span class="up">▲</span>' : ''}</div>`).join('');
    for (let i = items.length; i < INVENTORY_SIZE; i++) cells += '<div class="inv-cell emptyc"></div>';
    return `<h2 class="ph">ENVANTER <span class="muted">(${items.length}/${INVENTORY_SIZE}) · <i class="coin"></i>${formatNum(g.state.gold)} altın</span></h2>
    <div class="cols3">
      <div>
        <h3 class="ph" style="margin-top:0">EKİPMAN</h3>
        <div class="equip-grid">${slots}</div>
        <h3 class="ph">SEÇİLİ EŞYA</h3>
        ${this.tooltip()}
      </div>
      <div>
        <div style="display:flex;justify-content:space-between;align-items:center"><h3 class="ph" style="margin-top:0">ÇANTA</h3>
          <button class="btn sm" data-act="sellJunk">Sıradan/Nadir Olmayanları Sat</button></div>
        <div class="inv-grid">${cells}</div>
        <p class="muted">Eşyaya tıkla → detay ve işlemler. ▲ = kuşanılandan güçlü. 1/2 tuşları iksir kullanır.</p>
      </div>
    </div>`;
  }

  tooltip() {
    const g = this.game;
    const sel = this.selected;
    let it = sel && sel.startsWith('eq:') ? g.state.equipment[sel.slice(3)] : sel ? g.inventory.find(sel) : null;
    if (!it) return '<div class="tooltip-box"><span class="muted">Bir eşya seç.</span></div>';
    const r = rarityOf(it);
    let stats = '', cmp = '', acts = '';
    if (it.kind === 'equip') {
      stats = Object.entries(it.stats).map(([k, v]) => statLine(k, v)).join('<br>');
      const cur = g.state.equipment[it.slot];
      if (!sel.startsWith('eq:')) {
        const diff = itemPower(it) - itemPower(cur);
        cmp = cur ? `<div class="cmp" style="color:${diff >= 0 ? '#6aff6a' : '#ff6a6a'}">Kuşanılana göre güç: ${diff >= 0 ? '+' : ''}${diff}</div>` : '<div class="cmp" style="color:#6aff6a">Boş slot</div>';
        acts = `<button class="btn" data-act="equip" data-id="${it.id}">Kuşan</button><button class="btn red" data-act="sell" data-id="${it.id}">Sat (${it.value})</button>`;
      } else acts = `<button class="btn" data-act="unequip" data-slot="${it.slot}">Çıkar</button>`;
    } else if (it.kind === 'consumable') {
      stats = CONSUMABLES[it.cons].heal ? `Canının %${CONSUMABLES[it.cons].heal * 100}'ini yeniler` : `Mananın %${CONSUMABLES[it.cons].mana * 100}'ini yeniler`;
      acts = `<button class="btn" data-act="use" data-id="${it.id}">Kullan</button><button class="btn red" data-act="sell" data-id="${it.id}">Sat (${it.value * it.qty})</button>`;
    } else {
      stats = `Malzeme · Adet: ${it.qty}<br><span class="muted">Görevlerde ve gölge geliştirmede kullanılır.</span>`;
      acts = `<button class="btn red" data-act="sell" data-id="${it.id}">Tümünü Sat (${it.value * it.qty})</button>`;
    }
    return `<div class="tooltip-box rc-${it.rarity}"><div class="tn">${it.name}</div>
      <div class="tr">${it.kind === 'equip' ? `${r.name} · ${SLOT_NAMES[it.slot]} · Sv ${it.ilvl}` : r.name}</div>
      <div class="ts">${stats}</div>${cmp}<div class="acts">${acts}</div></div>`;
  }

  // ================================================================ Yetenekler
  render_skills() {
    const g = this.game;
    const st = g.state;
    const slotsRow = st.slots.map((id, i) => `<div class="slot" style="width:56px;height:56px" title="${id ? SKILLS[id].tr : ''}"><span class="key">${'QER'[i]}</span>${id && st.skills[id] ? icon(id, SKILLS[id].color) : icon('lock', '#444')}</div>`).join('');
    const nodes = SKILL_ORDER.map((id) => {
      const s = SKILLS[id];
      const lv = st.skills[id];
      const locked = st.level < s.unlock;
      const sc = s.scale(Math.max(1, lv));
      const scaleTxt = Object.entries(sc).filter(([k]) => k === 'atk' || k === 'mag').map(([k, v]) => `${k === 'atk' ? 'Fiz.' : 'Büyü'} ×${v.toFixed(2)}`).join(' · ');
      const pips = Array.from({ length: s.maxLv }, (_, i) => `<i class="${i < lv ? 'on' : ''}"></i>`).join('');
      const canLearn = g.stats.canLearn(id);
      return `<div class="skill-node ${locked ? 'locked' : ''} ${lv ? 'learned' : ''}">
        <div class="si">${icon(id, s.color)}</div>
        <div style="flex:1">
          <div class="sn">${s.name}</div><div class="stn">${s.tr} · ${locked ? `Sv ${s.unlock}'de açılır` : `Mana ${s.mana} · ${s.cd} sn`}</div>
          <div class="pips">${pips}</div>
          <div class="sdesc">${s.desc}</div>
          ${scaleTxt ? `<div class="muted">${scaleTxt}</div>` : ''}
          <div class="row">
            <button class="btn sm" data-act="learn" data-id="${id}" ${canLearn ? '' : 'disabled'}>${lv ? 'Geliştir' : 'Öğren'}</button>
            ${lv ? [0, 1, 2].map((i) => `<button class="btn sm purple" data-act="assign" data-id="${id}" data-slot="${i}">${'QER'[i]}</button>`).join('') : ''}
          </div>
        </div></div>`;
    }).join('');
    return `<h2 class="ph">YETENEK AĞACI <span class="muted">(Yetenek puanı: <b style="color:#f0cf7a">${st.skillPoints}</b>)</span></h2>
      <div class="slots-row"><span class="muted">Aktif slotlar:</span>${slotsRow}<span class="muted">Bir yeteneği Q/E/R düğmesiyle slota ata.</span></div>
      <div class="skill-tree">${nodes}</div>`;
  }

  // ================================================================ Gölge ordusu
  render_shadows() {
    const g = this.game;
    const list = g.state.shadows;
    const ess = g.inventory.countMaterial('shadow_essence');
    const cards = list.map((d) => {
      const c = g.shadows.upgradeCost(d);
      return `<div class="shadow-card"><div class="sc-n">${d.name}</div><div class="sc-c">${d.cls} · ${d.type} · Sv ${d.level}</div>
      <div class="sc-x"><i style="width:${(d.xp / (d.level * 100)) * 100}%"></i></div>
      <div style="display:flex;gap:6px;flex-wrap:wrap"><button class="btn sm purple" data-act="upShadow" data-id="${d.id}">Geliştir (${c.essence} öz, ${c.gold} altın)</button>
      <button class="btn sm red" data-act="relShadow" data-id="${d.id}">Serbest Bırak</button></div></div>`;
    }).join('');
    return `<h2 class="ph">GÖLGE ORDUSU <span class="muted">(${list.length} asker · Gölge Özü: ${ess})</span></h2>
      <p class="muted">Elit düşmanları, Gölge Şövalyelerini, Ejderha Muhafızlarını ve bossları yendiğinde cesetlerinin yanında <b style="color:#c9b0ff">F</b> tuşuna basarak gölgelerini çıkarabilirsin.
      <b>Gölge Çağrısı</b> yeteneği (Sv ${SKILLS.shadowSummon.unlock}) ordundaki en güçlü askerleri savaşa çağırır. Gölgeler savaştıkça deneyim kazanır.</p>
      ${list.length ? `<div class="shadow-grid">${cards}</div>` : '<div class="quest-card"><div class="qd">Henüz gölge askerin yok. Bir elit düşman yen ve gölgesini çıkar.</div></div>'}`;
  }

  // ================================================================ Görevler
  render_quests() {
    const g = this.game;
    const act = g.quests.activeList();
    const card = (id, done = false) => {
      const q = QUESTS[id];
      const r = q.reward;
      const rew = [`${questXp(r, g.state.level)} XP`, r.gold && `${r.gold} altın`, r.item && `${RARITIES[RARITY_INDEX[r.item]].name} eşya`, r.potions && `${r.potions} iksir`, r.unlock && `Bölge: ${ZONES[r.unlock].name}`].filter(Boolean).join(' · ');
      return `<div class="quest-card ${q.main ? 'main' : ''} ${done ? 'done' : ''}"><div class="qn">${q.main ? '◆ ' : ''}${q.title}${done ? ' ✓' : ''}</div>
        <div class="qd">${q.desc}</div>${done ? '' : `<div class="qr">İlerleme: ${g.quests.progressOf(id)} / ${q.obj.count}</div>`}<div class="qr">Ödül: ${rew}</div></div>`;
    };
    const done = g.state.quests.done;
    return `<h2 class="ph">GÖREVLER</h2>
      <div class="cols"><div><h3 class="ph" style="margin-top:0">AKTİF</h3>${act.map((id) => card(id)).join('') || '<p class="muted">Aktif görev yok. Köydeki ilan panosuna bak.</p>'}</div>
      <div><h3 class="ph" style="margin-top:0">TAMAMLANAN</h3>${done.map((id) => card(id, true)).join('') || '<p class="muted">—</p>'}</div></div>`;
  }

  // ================================================================ Harita
  render_map() {
    const g = this.game;
    const cards = ZONE_ORDER.map((id) => {
      const z = ZONES[id];
      const un = g.state.unlocked.includes(id);
      const cur = g.zoneId === id;
      return `<div class="zone-card ${cur ? 'current' : ''} ${un ? '' : 'locked'}"><div class="zn">${z.name}</div><div class="zs">${z.subtitle} · Önerilen Sv ${z.recLevel}</div>
        ${cur ? '<span class="muted">Buradasın</span>' : un ? `<button class="btn sm" data-act="travel" data-zone="${id}">Seyahat Et</button>` : '<span class="muted">Mühürlü — ana görevle açılır</span>'}</div>`;
    }).join('');
    return `<h2 class="ph">DÜNYA HARİTASI</h2>
      <p class="muted">Açılmış bölgeler arasında hızlı seyahat edebilirsin (boss savaşı sırasında kullanılamaz). Bölgeler portallarla da birbirine bağlıdır.</p>
      <div class="map-grid">${cards}</div>`;
  }

  // ================================================================ Ayarlar
  render_settings() {
    const g = this.game;
    const s = g.settings;
    const seg = (key, opts) => `<div class="seg">${opts.map(([v, l]) => `<button class="${s[key] === v ? 'on' : ''}" data-act="set" data-key="${key}" data-val="${v}">${l}</button>`).join('')}</div>`;
    const range = (key, min, max, step, fmt) => `<div class="range"><input type="range" min="${min}" max="${max}" step="${step}" value="${s[key]}" data-key="${key}" data-fmt="${fmt}"><span class="rv" data-for="${key}">${this.fmtVal(fmt, s[key])}</span></div>`;
    const custom = ['resScale', 'viewDist', 'vegetation', 'fxDensity'].some((k) => Math.abs((s[k] ?? 1) - 1) > 0.001);
    const rec = g.hw ? g.hw.recommended : null;
    const prof = QUALITY_ORDER.map((q) => `<button class="${s.quality === q ? 'on' : ''}" data-act="set" data-key="quality" data-val="${q}">${QUALITY_LABELS[q]}${q === rec ? ' ★' : ''}</button>`).join('');
    const p = g.preset;
    return `<h2 class="ph">AYARLAR</h2>
      <div class="cols"><div>
        <h3 class="ph" style="margin-top:0">GRAFİK KALİTESİ ${custom ? '<span class="muted">(özel)</span>' : ''}</h3>
        <div class="settings-row" style="flex-wrap:wrap"><label>Profil</label><div class="seg quality">${prof}</div></div>
        <p class="muted" style="margin:6px 0 2px">★ Donanımına göre önerilen. ${g.hw ? `Algılanan: ${this.esc(g.hw.gpu).slice(0, 60)} · ${g.hw.mem} GB · ${g.hw.cores} çekirdek` : ''}</p>
        <div class="settings-row"><label>Çözünürlük ölçeği</label>${range('resScale', 0.5, 1, 0.05, 'pct')}</div>
        <div class="settings-row"><label>Görüş mesafesi</label>${range('viewDist', 0.6, 1.4, 0.05, 'pct')}</div>
        <div class="settings-row"><label>Bitki örtüsü (ağaç/ot) <span class="muted">*</span></label>${range('vegetation', 0, 1.5, 0.05, 'pct')}</div>
        <div class="settings-row"><label>Efekt / parçacık yoğunluğu</label>${range('fxDensity', 0.3, 1.3, 0.05, 'pct')}</div>
        <div class="settings-row"><label>Gölge kalitesi</label>${seg('shadows', [['off', 'Kapalı'], ['low', 'Düşük'], ['medium', 'Orta'], ['high', 'Yüksek']])}</div>
        <div class="settings-row"><label>Parlama (Bloom)</label>${seg('bloom', [[true, 'Açık'], [false, 'Kapalı']])}</div>
        <div class="settings-row"><label>Dinamik çözünürlük <span class="muted">(FPS düşünce otomatik)</span></label>${seg('dynRes', [[true, 'Açık'], [false, 'Kapalı']])}</div>
        <div class="settings-row"><label>FPS sınırı</label>${seg('fpsCap', [[30, '30'], [60, '60'], [120, '120'], [0, 'Sınırsız']])}</div>
        <div class="settings-row"><label>FPS göstergesi</label>${seg('showFps', [[true, 'Açık'], [false, 'Kapalı']])}</div>
        <div class="settings-row"><label class="muted">* Bitki örtüsü ve sabit ışıklar bölge yeniden kurulunca uygulanır</label><button class="btn sm" data-act="reloadZone">Bölgeyi yeniden yükle</button></div>
        <p class="muted">Etkin değerler: görüş ${p.drawDistance} m · ışık ${p.lights}+${p.fxLights} · maks. düşman ${p.maxEnemies} · kenar yumuşatma ${p.aa ? 'açık' : 'kapalı'}</p>
      </div><div>
        <h3 class="ph" style="margin-top:0">SES</h3>
        <div class="settings-row"><label>Ses</label>${seg('sound', [[true, 'Açık'], [false, 'Kapalı']])}</div>
        <div class="settings-row"><label>Müzik seviyesi</label>${range('music', 0, 1, 0.05, 'pct')}</div>
        <div class="settings-row"><label>Efekt seviyesi</label>${range('sfx', 0, 1, 0.05, 'pct')}</div>
        <h3 class="ph">KONTROL</h3>
        <div class="settings-row"><label>Kamera hassasiyeti</label>${range('sensitivity', 0.3, 2.5, 0.1, 'x')}</div>
        <div class="settings-row"><label>Y eksenini ters çevir</label>${seg('invertY', [[true, 'Açık'], [false, 'Kapalı']])}</div>
        <div class="settings-row"><label>Kayıt</label><button class="btn red sm" data-act="wipe">Kaydı Sil</button></div>
        <p class="muted">Performans ipucu: 8 GB RAM / tümleşik ekran kartlı bilgisayarlarda <b>Düşük</b> veya <b>Çok Düşük</b> profil en akıcı sonucu verir. Tarayıcıda donanım hızlandırmanın açık ve dizüstü bilgisayarın prize takılı olduğundan emin ol.</p>
      </div></div>
      <p class="muted">Kontroller: WASD hareket · Fare kamera · Sol tık saldırı (kombo) · Sağ tık ağır saldırı · Space zıpla · Shift kaçın · Q/E/R yetenek · F etkileşim · T/Tab/orta tık hedef kilidi · 1/2 iksir · Ctrl yürü · I envanter · C karakter · K yetenekler · G gölgeler · J görevler · M harita · ESC menü</p>`;
  }

  fmtVal(fmt, v) {
    return fmt === 'pct' ? `%${Math.round(v * 100)}` : `${(+v).toFixed(1)}×`;
  }

  esc(t) {
    return String(t).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
  }

  // ================================================================ Tüccar
  render_shop() {
    const g = this.game;
    const rows = Object.entries(CONSUMABLES).map(([id, c]) => `<div class="shop-row"><div class="ic">${icon('potion', c.color)}</div>
      <div class="nm">${c.name}<div class="muted">${c.heal ? `Canın %${c.heal * 100}'i` : `Mananın %${c.mana * 100}'i`} · Elinde: ${g.inventory.countPotion(id)}</div></div>
      <div class="pr"><i class="coin"></i>${c.price}</div><button class="btn sm" data-act="buy" data-id="${id}" data-n="1">Al</button><button class="btn sm" data-act="buy" data-id="${id}" data-n="5">×5</button></div>`).join('');
    const mats = g.state.inventory.filter((x) => x.kind === 'material');
    const sellRows = mats.map((it) => `<div class="shop-row"><div class="ic">${icon('gem', MATERIALS[it.mat].color)}</div><div class="nm">${it.name} ×${it.qty}</div>
      <div class="pr"><i class="coin"></i>${it.value * it.qty}</div><button class="btn sm red" data-act="sell" data-id="${it.id}">Sat</button></div>`).join('');
    return `<h2 class="ph">TÜCCAR BRAM <span class="muted">· <i class="coin"></i>${formatNum(g.state.gold)} altın</span></h2>
      <div class="cols"><div><h3 class="ph" style="margin-top:0">SATIN AL</h3>${rows}
      <p class="muted" style="margin-top:14px">"Karanlık yollarda iksirsiz yürüyen, dönüş yolunu bulamaz."</p></div>
      <div><h3 class="ph" style="margin-top:0">MALZEME SAT</h3>${sellRows || '<p class="muted">Satılacak malzeme yok.</p>'}
      <div style="margin-top:12px"><button class="btn sm" data-act="sellJunk">Sıradan/Nadir Olmayan ekipmanları sat</button></div></div></div>`;
  }

  // ================================================================ İlan panosu
  render_board() {
    const g = this.game;
    const avail = g.quests.available();
    const cards = avail.map((id) => {
      const q = QUESTS[id];
      return `<div class="quest-card"><div class="qn">${q.title}</div><div class="qd">${q.desc}</div>
        <div class="qr">Ödül: ${questXp(q.reward, g.state.level)} XP · ${q.reward.gold} altın${q.reward.item ? ' · ' + RARITIES[RARITY_INDEX[q.reward.item]].name + ' eşya' : ''}${q.reward.potions ? ' · ' + q.reward.potions + ' iksir' : ''}</div>
        <button class="btn sm" style="margin-top:6px" data-act="accept" data-id="${id}">Kabul Et</button></div>`;
    }).join('');
    const locked = Object.keys(QUESTS).filter((id) => !QUESTS[id].main && !g.quests.isActive(id) && !g.quests.isDone(id) && QUESTS[id].minLevel > g.state.level);
    return `<h2 class="ph">İLAN PANOSU</h2>${cards || '<p class="muted">Şu an yeni ilan yok.</p>'}
      ${locked.length ? `<p class="muted">Daha yüksek seviyede açılacak ${locked.length} ilan var.</p>` : ''}`;
  }

  // ================================================================ Diyalog (Yaşlı Thalion)
  render_dialog() {
    const g = this.game;
    const main = MAIN_QUEST_ORDER.find((id) => !g.quests.isDone(id));
    const lines = {
      m1: 'Hoş geldin, Gölge Avcısı. Astragon uyandığından beri karanlık ormanlardan taşıyor. Önce goblinleri durdur — ormanın derinlerinde kamp kurmuşlar.',
      m2: 'Goblinler yalnızca belirtiydi. Ormanın doğusundaki Lanetli Zindan\'da Çürümüş Kral Morvath ölüleri uyandırıyor. Dalgaları temizle, kralın odasına in.',
      m3: 'Morvath düştü ama kuzeydeki İskelet Kalesi\'nde onun komutanı bekliyor. Gölge Komutanı\'nı yen — belki gölgesi sana hizmet eder.',
      m4: 'Ejderha Dağları\'na giden geçit kadim bir mühürle kapalı. Mührü yalnızca volkanın kalbinden çıkan beş Lav Taşı çözebilir.',
      m5: 'Zirvede Astragon\'un hizmetkârı Kızıl Ejderha Vyrax yuva yapmış. Onu yen; Astragon\'un yuvasına giden yol ancak böyle açılır.',
      m6: 'Artık yalnızca o kaldı. Astragon — dünyanın kırıldığı yerde bekleyen kadim karanlık. Hazır olduğunda git… ve geri dön, avcı.',
    };
    const text = main ? lines[main] : 'Başardın. Astragon\'un gölgesi artık sana hizmet ediyor. Bu dünya sana bir borç ödeyemeyecek kadar büyük bir borçla bağlı… ama dinlenme. Zindanlar hâlâ derinleşiyor.';
    const q = main ? QUESTS[main] : null;
    return `<div class="dialog"><div class="speaker">YAŞLI THALION</div><p>"${text}"</p>
      ${q ? `<div class="quest-card main"><div class="qn">◆ ${q.title}</div><div class="qd">${q.desc}</div><div class="qr">İlerleme: ${g.quests.progressOf(main)} / ${q.obj.count}</div></div>` : ''}
      <div style="margin-top:14px;display:flex;gap:8px"><button class="btn" data-act="close">Anlaşıldı</button>
      <button class="btn" data-act="tab" data-tab="quests">Görev Günlüğü</button></div></div>`;
  }

  // ================================================================ Olaylar
  onInput(e) {
    const t = e.target;
    if (!t.dataset.key) return;
    this.game.setSetting(t.dataset.key, parseFloat(t.value), false);
    const lab = this.content.querySelector(`.rv[data-for="${t.dataset.key}"]`);
    if (lab) lab.textContent = this.fmtVal(t.dataset.fmt, parseFloat(t.value));
  }

  onClick(e) {
    const b = e.target.closest('[data-act],[data-pa]');
    if (!b) return;
    if (this.custom && this.custom(b)) { this.game.audio.play('ui'); return; }
    const g = this.game;
    const a = b.dataset.act;
    const id = b.dataset.id;
    g.audio.play('ui');
    switch (a) {
      case 'resume': this.close(); break;
      case 'tab': this.open(b.dataset.tab); return;
      case 'save': g.save(); this.ui.toast('Oyun kaydedildi', 'quest'); break;
      case 'mainmenu': this.close(); g.returnToMenu(); return;
      case 'close': this.close(); return;
      case 'alloc': g.stats.allocate(b.dataset.stat, 1); g.audio.play('equip'); break;
      case 'alloc5': g.stats.allocate(b.dataset.stat, 5); g.audio.play('equip'); break;
      case 'build': if (g.stats.applyBuild(id)) { g.audio.play('equip'); this.ui.toast(`${BUILDS[id].name} yapısı uygulandı`, "quest"); } break;
      case 'sel': this.selected = id; break;
      case 'selEq': this.selected = g.state.equipment[b.dataset.slot] ? 'eq:' + b.dataset.slot : null; break;
      case 'equip': g.inventory.equip(id); this.selected = null; break;
      case 'unequip': g.inventory.unequip(b.dataset.slot); this.selected = null; break;
      case 'sell': g.inventory.sell(id); this.selected = null; break;
      case 'sellJunk': g.inventory.sellJunk(); break;
      case 'use': g.inventory.use(id); break;
      case 'learn': if (g.stats.learn(id)) { g.audio.play('levelUp', { volume: 0.4, pitch: 1.5 }); this.ui.hud.refreshSkillIcons(); } break;
      case 'assign': g.stats.assignSlot(id, +b.dataset.slot); this.ui.hud.refreshSkillIcons(); break;
      case 'upShadow': g.shadows.upgrade(id); break;
      case 'relShadow': g.shadows.release(id); break;
      case 'travel': this.close(); g.travel(b.dataset.zone); return;
      case 'set': {
        let v = b.dataset.val;
        if (v === 'true') v = true; else if (v === 'false') v = false; else if (!isNaN(+v)) v = +v;
        g.setSetting(b.dataset.key, v);
        break;
      }
      case 'reloadZone': this.close(); g.reloadZoneForGraphics(); return;
      case 'wipe': g.ui.confirm('Kayıt silinsin mi? Bu işlem geri alınamaz.', () => { g.wipeSave(); }); break;
      case 'buy': {
        const c = CONSUMABLES[id];
        const n = +b.dataset.n;
        if (g.state.gold < c.price * n) { this.ui.toast('Yetersiz altın', 'warn'); break; }
        if (g.inventory.addPotion(id, n)) { g.state.gold -= c.price * n; g.audio.play('coin'); }
        break;
      }
      case 'accept': g.quests.accept(id); break;
      default: break;
    }
    this.render();
  }
}

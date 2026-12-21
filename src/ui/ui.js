// Arayüz koordinatörü: HUD + paneller + modal ekranlar + ana menü + mobil.
import { HUD } from './hud.js';
import { Panels } from './panels.js';
import { MobileControls } from './mobile.js';
import { SaveSystem } from '../systems/save.js';
import { GAME_VERSION, ZONES, QUALITY_ORDER, QUALITY_LABELS, DUNGEONS, DUNGEON_ORDER } from '../config.js';

const $ = (id) => document.getElementById(id);

export class UI {
  constructor(game) {
    this.game = game;
    this.hud = new HUD(this);
    this.panels = new Panels(this);
    this.floating = this.hud.floating;
    this.overlay = $('overlay-root');
    this.mobile = new MobileControls(game);
    $('menu-version').textContent = `Sürüm ${GAME_VERSION} · Three.js`;
    document.querySelectorAll('#top-buttons button').forEach((b) => b.addEventListener('click', () => this.openPanel(b.dataset.panel)));
  }

  // ---------------------------------------------------------------- ana menü
  showMenu() {
    const g = this.game;
    $('main-menu').classList.remove('hidden');
    this.hud.show(false);
    this.mobile.show(false);
    const has = SaveSystem.has();
    const saved = has ? SaveSystem.load() : null;
    const btns = [
      ['online', 'Çevrimiçi Oyna', 'Şehir lobisi · Düello · Serbest PvP (hesap gerekir)'],
      ['new', 'Yeni Oyun', 'Gölge Avcısı olarak yolculuğa başla'],
      ['continue', 'Oyuna Devam Et', saved ? `Seviye ${saved.level} · ${ZONES[saved.zone]?.name || ''}` : 'Kayıtlı oyun yok', !saved],
      ['character', 'Karakter', 'Özellikler ve savaş değerleri'],
      ['inventory', 'Envanter', 'Ekipman ve çanta'],
      ['skills', 'Yetenekler', 'Yetenek ağacı'],
      ['settings', 'Ayarlar', 'Grafik, ses ve kontroller'],
    ];
    $('menu-buttons').innerHTML = btns.map(([id, label, sub, dis]) => `<button class="menu-btn ${dis ? 'disabled' : ''}" data-m="${id}">${label}<small>${sub}</small></button>`).join('');
    this.renderMenuQuality();
    $('menu-buttons').onclick = (e) => {
      const b = e.target.closest('[data-m]');
      if (!b) return;
      g.audio.init();
      g.audio.play('ui');
      const m = b.dataset.m;
      if (m === 'online') {
        g.onlineUI.openLogin();
      } else if (m === 'new') {
        if (has) this.confirm('Mevcut kayıt silinip yeni oyun başlasın mı?', () => g.newGame());
        else g.newGame();
      } else if (m === 'continue') {
        if (!saved) { this.toast('Kayıtlı oyun bulunamadı. "Yeni Oyun" ile başla.', 'warn'); return; }
        g.continueGame();
      } else {
        g.previewState();
        this.openPanel(m);
      }
    };
  }

  renderMenuQuality() {
    const g = this.game;
    let row = document.getElementById('menu-quality');
    if (!row) {
      row = document.createElement('div');
      row.id = 'menu-quality';
      row.className = 'menu-quality';
      $('menu-buttons').after(row);
      row.addEventListener('click', (e) => {
        const b = e.target.closest('[data-q]');
        if (!b) return;
        g.audio.init();
        g.audio.play('ui');
        g.setSetting('quality', b.dataset.q);
        this.renderMenuQuality();
      });
    }
    const rec = g.hw ? g.hw.recommended : null;
    row.innerHTML = '<span>GRAFİK</span>' + QUALITY_ORDER.map((q) => `<button data-q="${q}" class="${g.settings.quality === q ? 'on' : ''}" title="${q === rec ? 'Donanımına göre önerilen' : ''}">${QUALITY_LABELS[q]}${q === rec ? ' ★' : ''}</button>`).join('');
  }

  hideMenu() {
    $('main-menu').classList.add('hidden');
  }

  // ---------------------------------------------------------------- yükleme
  loading(p, text) {
    $('load-fill').style.width = `${Math.round(p * 100)}%`;
    if (text) $('load-text').textContent = text;
  }
  hideLoading() {
    $('loading').classList.add('hidden');
  }

  fade(on) {
    $('fade').classList.toggle('on', on);
  }
  letterbox(on) {
    $('letterbox').classList.toggle('on', on);
  }

  // ---------------------------------------------------------------- paneller
  openPanel(name) {
    this.panels.open(name);
  }
  openDialog() {
    this.panels.open('dialog');
  }
  isPanelOpen() {
    return this.panels.isOpen || !!this.overlay.querySelector('.modal.blocking');
  }

  // ---------------------------------------------------------------- bildirimler
  toast(msg, type, life) {
    return this.hud.toast(msg, type, life);
  }
  pickup(item) {
    this.hud.itemToast(item);
  }
  hurtFlash(k) {
    this.hud.hurt(k);
  }
  bossPhase(msg) {
    this.hud.toast(msg, 'boss', 3.6);
  }
  setExtractPrompt(pd) {
    this.hud.extract(pd);
  }
  setObjective(text) {
    this.hud.objective(text || '');
  }
  questProgress(title, n, total) {
    this.hud.refreshQuests();
    if (n % 2 === 0 || n === total - 1) this.toast(`${title}: ${n}/${total}`, 'quest', 1.8);
  }
  questComplete(title, rewards) {
    this.toast(`<b>Görev tamamlandı:</b> ${title}<br><span class="muted">${rewards.join(' · ')}</span>`, 'quest', 5);
    this.hud.refreshQuests();
  }
  ariseText() {
    this.floating.spawn('YÜKSEL', this.game.player.position.clone().setY(this.game.player.position.y + 3), 'perfect');
  }
  zoneBanner(name, sub) {
    this.hud.banner(name, sub);
    this.hud.zone(name);
  }

  levelUp(level) {
    const el = $('levelup');
    $('lu-sub').textContent = `SEVİYE ${level} · +3 ÖZELLİK PUANI · +1 YETENEK PUANI`;
    el.classList.remove('hidden');
    el.style.animation = 'none';
    void el.offsetWidth;
    el.style.animation = '';
    el.querySelectorAll('*').forEach((c) => { c.style.animation = 'none'; void c.offsetWidth; c.style.animation = ''; });
    clearTimeout(this._lu);
    this._lu = setTimeout(() => el.classList.add('hidden'), 2700);
  }

  bossIntro(boss) {
    const el = $('boss-intro');
    $('bi-name').textContent = boss.name;
    $('bi-title').textContent = boss.title || '';
    el.classList.remove('hidden');
    el.style.animation = 'none'; void el.offsetWidth; el.style.animation = '';
    clearTimeout(this._bi);
    this._bi = setTimeout(() => el.classList.add('hidden'), 3700);
  }

  // ---------------------------------------------------------------- modallar
  modal(html, cls = '', blocking = true) {
    const m = document.createElement('div');
    m.className = `modal ${blocking ? 'blocking' : ''}`;
    m.innerHTML = `<div class="modal-card ornate ${cls}">${html}</div>`;
    this.overlay.appendChild(m);
    this.game.onPanelOpen();
    const close = () => { m.remove(); this.game.onPanelClose(); };
    m.addEventListener('click', (e) => {
      const b = e.target.closest('[data-x]');
      if (!b) return;
      this.game.audio.play('ui');
      close();
      m._handlers?.[b.dataset.x]?.();
    });
    m._close = close;
    return m;
  }

  confirm(text, onYes) {
    const m = this.modal(`<h1 style="font-size:22px;letter-spacing:3px">EMİN MİSİN?</h1><p>${text}</p>
      <div class="acts"><button class="btn red" data-x="yes">Evet</button><button class="btn" data-x="no">Vazgeç</button></div>`);
    m._handlers = { yes: onYes };
  }

  /** Zindan seçimi: tek başına gir ya da (parti lideri) partiyle başlat */
  dungeonPicker() {
    const g = this.game;
    const coop = g.online?.coop;
    const inParty = !!coop?.party;
    const leader = inParty && coop.isLeader();
    const L = g.state.level;
    const rows = DUNGEON_ORDER.map((id) => {
      const D = DUNGEONS[id];
      const low = L < D.level - 5;
      return `<div class="dg-row ${low ? 'locked' : ''}"><div><b>${D.name}</b> <span class="muted">Sv ${D.level} · ${D.sub}</span>
        <div class="muted" style="font-size:11px">Mini boss: ${D.mini.name} · Final: ${D.boss.name}, ${D.boss.title}</div></div>
        <div class="dg-acts">${inParty
          ? (leader ? `<button class="btn sm" data-x="p:${id}" ${low ? 'disabled' : ''}>Partiyle Başlat</button>` : '')
          : `<button class="btn sm" data-x="s:${id}" ${low ? 'disabled' : ''}>Gir</button>`}</div></div>`;
    }).join('');
    const note = inParty ? (leader ? 'Başlattığında tüm çevrimiçi parti üyeleri zindana ışınlanır. Zorluk oyuncu sayısına göre artar.' : 'Partideyken zindanı parti lideri başlatır.') : `Seviye sınırı: zindan seviyesinin en çok 5 altı. Senin seviyen: ${L}`;
    const m = this.modal(`<h1 style="font-size:24px;letter-spacing:4px">ZİNDANLAR</h1><div class="sub">${note}</div>
      <div class="dg-list">${rows}</div><div class="acts"><button class="btn" data-x="close">Kapat</button></div>`, 'dg-modal');
    m._handlers = {};
    for (const id of DUNGEON_ORDER) {
      m._handlers[`s:${id}`] = () => { g.dungeonDefId = id; g.travel('dungeon'); };
      m._handlers[`p:${id}`] = () => g.online.emit('party:dungeon', { id }, (r) => { if (!r || !r.ok) this.toast(r?.reason || 'Başlatılamadı', 'warn'); });
    }
  }

  showReward({ title, subtitle, lines }) {
    const m = this.modal(`<h1>${title}</h1><div class="sub">${subtitle || ''}</div>
      <div class="lines">${lines.map(([k, v]) => `<div><span>${k}</span><b>${v}</b></div>`).join('')}</div>
      <div class="acts"><button class="btn" data-x="ok">Devam</button></div>`);
    m._handlers = {};
  }

  showDeath() {
    const g = this.game;
    const m = this.modal(`<h1>DÜŞTÜN</h1><div class="sub">Karanlık seni yuttu… ama hikâyen bitmedi.</div>
      <p class="muted">Altınının %10'unu kaybettin. Son güvenli noktada yeniden doğacaksın.</p>
      <div class="acts"><button class="btn" data-x="respawn">Yeniden Doğ</button><button class="btn" data-x="village">Köyde Uyan</button></div>`, 'death');
    m._handlers = { respawn: () => g.respawn(false), village: () => g.respawn(true) };
  }

  showEnding() {
    const g = this.game;
    const st = g.state;
    const m = this.modal(`<h1>DRAGONFALL</h1><div class="sub">KADİM KARANLIK DÜŞTÜ</div>
      <p>Astragon'un son kükremesi dağları yardı ve gökyüzündeki kızıl yara yavaşça kapandı. Gölgesi önünde diz çöktü — artık senin ordunun en büyük askeri.</p>
      <div class="lines"><div><span>Seviye</span><b>${st.level}</b></div><div><span>Öldürülen düşman</span><b>${st.counters.kills}</b></div>
      <div><span>Gölge ordusu</span><b>${st.shadows.length} asker</b></div><div><span>Oyun süresi</span><b>${Math.floor(st.counters.playtime / 60)} dk</b></div></div>
      <p class="muted">Ödül: Mitik eşya ve Astragon'un hazinesi. Zindanlar daha yüksek kademelerde seni bekliyor.</p>
      <div class="acts"><button class="btn" data-x="ok">Yolculuğa Devam Et</button></div>`, 'ending');
    m._handlers = {};
  }

  closeModals() {
    this.overlay.querySelectorAll('.modal').forEach((m) => m._close && m._close());
  }

  update(dt) {
    this.hud.update(dt);
  }
}

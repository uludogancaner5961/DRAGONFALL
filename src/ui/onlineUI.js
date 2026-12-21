// Çevrimiçi arayüz: giriş/kayıt (Supabase Auth), karakter adı, sohbet, oyuncu listesi,
// profil kartı, düello daveti/geri sayım/sonuç, sıralama, PvP karnesi, şehir satıcıları,
// bölge göstergesi, öldürme akışı, yeniden doğma sayacı.
import { NetClient } from '../net/net.js';
import { Online } from '../net/online.js';
import { PartyUI } from './partyUI.js';
import { RARITIES, RARITY_INDEX, SLOT_NAMES, CONSUMABLES } from '../config.js';
import { VENDORS, gearPrice, TITLES, COSMETICS, LOBBY } from '../shared/rules.js';
import { formatNum } from '../core/utils.js';
import { icon, SLOT_ICON } from './icons.js';

const $ = (id) => document.getElementById(id);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const NAME_RE = /^[A-Za-z0-9_ÇĞİÖŞÜçğıöşü]{3,16}$/;
const STATUS = {
  city: ['Şehirde', '#8ad07a'], field: ['Şehir dışında', '#c8c0a8'], pvp: ['Serbest PvP', '#ff6a5a'],
  duel: ['Düelloda', '#ffb04a'], dead: ['Düştü', '#a05050'], away: ['Macerada', '#a88aff'],
};
const ONLINE_TABS = [['party', 'Parti'], ['friends', 'Arkadaşlar'], ['players', 'Oyuncular'], ['leaderboard', 'Sıralama'], ['pvpstats', 'PvP Karnem']];
const LB_SORTS = [['wins', 'Galibiyet'], ['points', 'PvP Puanı'], ['level', 'Seviye'], ['winrate', 'Kazanma Oranı']];
const REASON = { ko: 'Nakavt', time: 'Süre doldu (kalan cana göre)', disconnect: 'Rakip bağlantıyı kaybetti', draw: 'Berabere' };

export class OnlineUI {
  constructor(game) {
    this.game = game;
    this.net = new NetClient();
    this.online = null;
    this.chatLog = [];
    this.lb = {};
    this.lbSort = 'wins';
    this.invites = new Map();
    this.buildDom();
    this.party = new PartyUI(this);
    this.bindKeys();
    this.hookPanels();
    // e-posta onay bağlantısından dönüldüyse oturumu yakala
    if (/access_token=|type=signup|[?&]code=/.test(location.hash + location.search)) {
      this.net.auth().then(() => {
        history.replaceState(null, '', location.pathname);
        this.game.ui.toast('E-posta onaylandı. "Çevrimiçi Oyna" ile devam et.', 'quest', 6);
      }).catch(() => {});
    }
  }

  // ================================================================== DOM
  buildDom() {
    const hud = $('hud');
    const root = document.createElement('div');
    root.id = 'mp-root';
    root.className = 'hidden';
    root.innerHTML = `
      <div id="mp-zone"><div class="mz-name"></div><div class="mz-sub"></div></div>
      <div id="mp-conn" class="hidden"></div>
      <div id="mp-feed"></div>
      <div id="mp-chat">
        <div id="mp-chat-log"></div>
        <input id="mp-chat-input" maxlength="180" autocomplete="off" spellcheck="false" placeholder="Mesaj yaz… ( /w isim mesaj → fısıltı )" />
        <div id="mp-chat-hint">Enter: sohbet · P: oyuncular · L: sıralama · F: yakındaki oyuncu</div>
      </div>
      <div id="mp-respawn" class="hidden"><div class="rs-title">ALT EDİLDİN</div><div class="rs-by"></div><div class="rs-count"></div></div>
      <div id="mp-invites"></div>
      <div id="mp-countdown" class="hidden"><div class="cd-vs"></div><div class="cd-num"></div></div>
      <div id="mp-mobile"><button data-mp="chat">💬</button><button data-mp="party">⚔</button><button data-mp="players">👥</button><button data-mp="lb">🏆</button></div>`;
    hud.appendChild(root);
    this.root = root;
    this.el = {
      zoneName: root.querySelector('.mz-name'), zoneSub: root.querySelector('.mz-sub'), conn: $('mp-conn'), feed: $('mp-feed'),
      chat: $('mp-chat'), log: $('mp-chat-log'), input: $('mp-chat-input'), respawn: $('mp-respawn'), invites: $('mp-invites'),
      countdown: $('mp-countdown'),
    };
    const inp = this.el.input;
    inp.addEventListener('keydown', (e) => {
      e.stopPropagation();
      if (e.key === 'Enter') { this.sendChat(inp.value); inp.value = ''; inp.blur(); }
      else if (e.key === 'Escape') { inp.value = ''; inp.blur(); }
    });
    inp.addEventListener('focus', () => { this.el.chat.classList.add('typing'); this.game.input.clear(); });
    inp.addEventListener('blur', () => { this.el.chat.classList.remove('typing'); if (this.game.started && !this.game.ui.isPanelOpen()) this.game.input.requestLock(); });
    this.el.log.addEventListener('click', (e) => {
      const n = e.target.closest('[data-sid]');
      if (n) this.openProfile(Number(n.dataset.sid));
      else if (this.game.input.isTouch) inp.focus();
    });
    root.querySelector('#mp-mobile').addEventListener('click', (e) => {
      const b = e.target.closest('[data-mp]');
      if (!b) return;
      if (b.dataset.mp === 'chat') inp.focus();
      else if (b.dataset.mp === 'players') this.game.ui.openPanel('players');
      else if (b.dataset.mp === 'party') this.game.ui.openPanel('party');
      else this.openLeaderboard();
    });
    this.el.invites.addEventListener('click', (e) => {
      const b = e.target.closest('[data-inv]');
      if (b) this.respondInvite(Number(b.dataset.id), b.dataset.inv === 'yes');
    });
  }

  bindKeys() {
    window.addEventListener('keydown', (e) => {
      const g = this.game;
      if (!this.online || !g.started) return;
      const t = e.target;
      if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT')) return;
      if (e.code === 'Enter' || e.code === 'NumpadEnter') {
        if (g.ui.isPanelOpen()) return;
        e.preventDefault();
        this.el.input.focus();
      } else if (e.code === 'KeyL') {
        if (g.ui.panels.current === 'leaderboard') g.ui.panels.close();
        else this.openLeaderboard();
      } else if (e.code === 'KeyO') {
        if (g.ui.panels.current === 'party') g.ui.panels.close();
        else g.ui.openPanel('party');
      } else if (e.code === 'KeyP') {
        if (g.ui.panels.current === 'players') g.ui.panels.close();
        else g.ui.openPanel('players');
      } else if (e.code === 'KeyY' || e.code === 'KeyN') {
        const first = [...this.invites.keys()][0];
        if (first != null) this.respondInvite(first, e.code === 'KeyY');
        else { const pf = [...this.party.invites.keys()][0]; if (pf) this.party.respond(pf, e.code === 'KeyY'); }
      }
    });
  }

  hookPanels() {
    const P = this.game.ui.panels;
    P.extraTabs = ONLINE_TABS;
    P.render_players = () => this.renderPlayers();
    P.render_leaderboard = () => this.renderLeaderboard();
    P.render_pvpstats = () => this.renderPvpStats();
    P.render_vendor = () => this.renderVendor();
    P.render_party = () => this.party.renderParty();
    P.render_friends = () => this.party.renderFriends();
    P.custom = (b) => this.party.onClick(b) || this.onPanelClick(b);
  }

  toast(msg, type, life) {
    return this.game.ui.toast(msg, type, life);
  }

  // ================================================================== Giriş / kayıt
  async openLogin() {
    const ui = this.game.ui;
    const cfg = await this.net.config(true);
    if (!cfg.multiplayer) {
      const m = ui.modal(`<h1 style="font-size:24px;letter-spacing:4px">ÇEVRİMİÇİ MOD</h1>
        <div class="sub">Şu an kullanılamıyor</div><p>${esc(cfg.reason || 'Sunucuda çevrimiçi mod kapalı.')}</p>
        <p class="muted">Kurulum: README → "Çok Oyunculu (Supabase)" bölümü.</p>
        <div class="acts"><button class="btn" data-x="ok">Tamam</button></div>`, 'mp-login');
      m._handlers = {};
      return;
    }
    try {
      await this.net.auth();
    } catch (e) {
      this.toast(esc(e.message), 'danger', 5);
      return;
    }
    if (this.net.session) this.showLogged();
    else this.showForm('login');
  }

  showLogged() {
    const ui = this.game.ui;
    const m = ui.modal(`<h1 style="font-size:26px;letter-spacing:5px">ÇEVRİMİÇİ</h1>
      <div class="sub">Kızıl Kale Şehri · Düello · Serbest PvP</div>
      <p>Giriş yapıldı: <b>${esc(this.net.email)}</b></p><div class="mp-err"></div>
      <div class="acts"><button class="btn" data-mp="go">Şehre Gir</button><button class="btn red" data-mp="out">Çıkış Yap</button><button class="btn" data-x="no">Vazgeç</button></div>`, 'mp-login');
    m._handlers = {};
    m.querySelector('[data-mp="go"]').onclick = () => this.afterAuth(m);
    m.querySelector('[data-mp="out"]').onclick = async () => { await this.net.signOut(); m._close(); this.toast('Çıkış yapıldı', 'info'); };
  }

  showForm(mode) {
    const ui = this.game.ui;
    const reg = mode === 'register';
    const m = ui.modal(`<h1 style="font-size:26px;letter-spacing:5px">ÇEVRİMİÇİ</h1>
      <div class="sub">Kızıl Kale Şehri · Düello · Serbest PvP</div>
      <div class="mp-tabs"><button data-tab="login" class="${reg ? '' : 'on'}">Giriş Yap</button><button data-tab="register" class="${reg ? 'on' : ''}">Kayıt Ol</button></div>
      <form class="mp-form" autocomplete="on">
        <label>E-posta<input name="email" type="email" autocomplete="email" required maxlength="120" /></label>
        <label>Şifre<input name="password" type="password" autocomplete="${reg ? 'new-password' : 'current-password'}" required minlength="6" maxlength="72" /></label>
        ${reg ? '<label>Karakter adı<input name="charName" maxlength="16" autocomplete="off" placeholder="3-16 harf, rakam veya _" /></label><div class="mp-name-state muted"></div>' : ''}
        <div class="mp-err"></div>
        <div class="acts"><button class="btn" type="submit">${reg ? 'Hesap Oluştur' : 'Giriş Yap'}</button><button class="btn" type="button" data-x="no">Vazgeç</button></div>
      </form>
      <p class="muted" style="margin-top:12px">Hesabın ve karakterin sunucuda (Supabase) saklanır. Başka bir bilgisayardan giriş yaptığında karakterin seninle gelir.</p>`, 'mp-login');
    m._handlers = {};
    m.querySelectorAll('.mp-tabs button').forEach((b) => { b.onclick = () => { m._close(); this.showForm(b.dataset.tab); }; });
    const form = m.querySelector('form');
    const err = m.querySelector('.mp-err');
    const submit = form.querySelector('[type=submit]');
    form.querySelectorAll('input').forEach((i) => i.addEventListener('keydown', (e) => e.stopPropagation()));
    if (reg) {
      const ni = form.charName, st = m.querySelector('.mp-name-state');
      let tm = 0;
      ni.addEventListener('input', () => {
        clearTimeout(tm);
        const v = ni.value.trim();
        if (!v) { st.textContent = ''; return; }
        if (!NAME_RE.test(v)) { st.textContent = '3-16 karakter: harf, rakam, _'; st.style.color = '#ff8a7a'; return; }
        tm = setTimeout(async () => {
          const r = await this.net.checkName(v);
          if (ni.value.trim() !== v) return;
          st.textContent = r.body.available ? '✓ Bu ad müsait' : r.body.reason || 'Uygun değil';
          st.style.color = r.body.available ? '#8ad07a' : '#ff8a7a';
        }, 350);
      });
    }
    setTimeout(() => form.email.focus(), 50);
    form.onsubmit = async (e) => {
      e.preventDefault();
      err.textContent = '';
      const email = form.email.value.trim(), pw = form.password.value;
      if (!/^\S+@\S+\.\S+$/.test(email)) { err.textContent = 'Geçerli bir e-posta gir.'; return; }
      if (pw.length < 6) { err.textContent = 'Şifre en az 6 karakter olmalı.'; return; }
      submit.disabled = true;
      try {
        if (reg) {
          const name = form.charName.value.trim();
          if (!NAME_RE.test(name)) throw new Error('Karakter adı 3-16 karakter olmalı (harf, rakam, _).');
          const chk = await this.net.checkName(name);
          if (chk.status === 0) throw new Error(chk.body.message);
          if (!chk.body.available) throw new Error(chk.body.reason || 'Bu karakter adı alınmış.');
          const r = await this.net.signUp(email, pw, name);
          if (r.needsConfirm) {
            m.querySelector('.mp-form').innerHTML = `<p style="color:#8ad07a">Hesap oluşturuldu!</p><p>E-posta adresine bir <b>onay bağlantısı</b> gönderildi. Bağlantıya tıkla, sonra "Giriş Yap" ile gir. Karakterin (<b>${esc(name)}</b>) ilk girişte oluşturulacak.</p><div class="acts"><button class="btn" type="button" data-x="ok">Tamam</button></div>`;
            return;
          }
          await this.afterAuth(m, name);
        } else {
          await this.net.signIn(email, pw);
          await this.afterAuth(m);
        }
      } catch (ex) {
        err.textContent = ex.message || String(ex);
      } finally {
        submit.disabled = false;
      }
    };
  }

  /** Giriş sonrası: profil var mı? yoksa karakter adı sor */
  async afterAuth(modal, preferredName) {
    const err = modal.querySelector('.mp-err');
    const r = await this.net.me();
    if (r.status === 200 && !r.body.noProfile) { modal._close(); this.enter(r.body); return; }
    if (r.status === 200 && r.body.noProfile) {
      const name = preferredName || r.body.suggested || '';
      if (name && NAME_RE.test(name)) {
        const c = await this.net.createProfile(name);
        if (c.status === 201) { modal._close(); this.toast(`Karakter oluşturuldu: <b>${esc(name)}</b>`, 'quest', 4); this.enter(c.body); return; }
      }
      modal._close();
      this.askCharName(name);
      return;
    }
    if (r.status === 401) { await this.net.signOut(); throw new Error('Oturum geçersiz, tekrar giriş yap.'); }
    const msg = r.body.message || 'Sunucu hatası.';
    if (err) err.textContent = msg;
    else throw new Error(msg);
  }

  askCharName(suggest = '') {
    const ui = this.game.ui;
    const m = ui.modal(`<h1 style="font-size:24px;letter-spacing:4px">KARAKTERİNİ ADLANDIR</h1>
      <div class="sub">Şehirde, düelloda ve sıralamada bu adla görüneceksin</div>
      <form class="mp-form"><label>Karakter adı<input name="charName" maxlength="16" value="${esc(suggest)}" autocomplete="off" /></label>
      <div class="mp-err"></div><div class="acts"><button class="btn" type="submit">Oluştur</button><button class="btn" type="button" data-x="no">Vazgeç</button></div></form>`, 'mp-login');
    m._handlers = {};
    const form = m.querySelector('form');
    form.charName.addEventListener('keydown', (e) => e.stopPropagation());
    form.onsubmit = async (e) => {
      e.preventDefault();
      const name = form.charName.value.trim();
      const err = m.querySelector('.mp-err');
      if (!NAME_RE.test(name)) { err.textContent = 'Karakter adı 3-16 karakter olmalı (harf, rakam, _).'; return; }
      const c = await this.net.createProfile(name);
      if (c.status === 201) { m._close(); this.enter(c.body); }
      else err.textContent = c.body.message || 'Oluşturulamadı.';
    };
  }

  enter(account) {
    const g = this.game;
    if (g.online) return;
    g.audio.init();
    this.toast(`Şehre bağlanılıyor… <b>${esc(account.charName)}</b>`, 'info', 2.5);
    g.online = new Online(g, this.net, account);
    g.online.start();
  }

  // ================================================================== Oturum yaşam döngüsü
  onStart(online) {
    this.online = online;
    this.chatLog = [];
    this.el.log.innerHTML = '';
    this.el.feed.innerHTML = '';
    this.root.classList.remove('hidden');
    $('hud-name').textContent = online.account.charName;
    this.chatMessage({ sys: 1, text: 'Kızıl Kale Şehri\'ne hoş geldin! Güney kapısının dışındaki arenada serbest PvP var. Bir oyuncuya yaklaşıp F ile profiline bakabilir, düello daveti gönderebilirsin.' });
  }

  partyChanged() { this.party.changed(); }

  onStop(reason) {
    this.online = null;
    this.party.friends = [];
    this.party.renderFrames();
    this.invites.clear();
    this.el.invites.innerHTML = '';
    this.root.classList.add('hidden');
    this.hideRespawn();
    this.el.countdown.classList.add('hidden');
    $('hud-name').textContent = 'Gölge Avcısı';
    if (reason) this.toast(esc(reason), 'warn', 5);
  }

  kicked(msg) {
    const g = this.game;
    if (!g.online) return;
    g.returnToMenu();
    const m = g.ui.modal(`<h1 style="font-size:24px;letter-spacing:4px">BAĞLANTI SONLANDI</h1><p>${esc(msg)}</p><div class="acts"><button class="btn" data-x="ok">Tamam</button></div>`);
    m._handlers = {};
  }

  setConnection(state, why) {
    const el = this.el.conn;
    if (state === 'ok') { el.classList.add('hidden'); return; }
    el.classList.remove('hidden');
    el.textContent = why === 'RATE' ? 'Çok fazla bağlantı denemesi, bekleniyor…' : 'Bağlantı koptu — yeniden bağlanılıyor…';
  }

  closeTransient() {
    this.el.input.blur();
  }

  refreshSelf() {
    if (this.game.ui.panels.current === 'pvpstats' || this.game.ui.panels.current === 'players') this.game.ui.panels.refresh();
  }

  rosterChanged() {
    if (this.game.ui.panels.current === 'players') this.game.ui.panels.refresh();
  }

  // ================================================================== Kare güncellemesi (bölge göstergesi vb.)
  update(dt) {
    const o = this.online;
    if (!o) return;
    this._t = (this._t || 0) - dt;
    if (this._t > 0) return;
    this._t = 0.2;
    const k = o.zoneKind();
    const pts = o.pvp ? o.pvp.points : 1000;
    let name, sub, cls;
    if (k === 'duel') {
      const left = o.duel && o.duel.state === 'fight' ? Math.max(0, Math.ceil((o.duel.fightAt + 120000 - performance.now()) / 1000)) : null;
      name = 'DÜELLO'; cls = 'duel';
      sub = o.duel && o.duel.opp ? `Rakip: ${esc(o.duel.opp.name)} (Sv ${o.duel.opp.level})${left != null ? ` · ${Math.floor(left / 60)}:${String(left % 60).padStart(2, '0')}` : ''}` : '';
    } else if (k === 'pvp') { name = 'SERBEST PvP'; cls = 'pvp'; sub = `Arenada ${o.pvpCount} oyuncu · Herkes herkese saldırabilir`; }
    else if (k === 'city') { name = 'GÜVENLİ ŞEHİR'; cls = 'city'; sub = `Çevrimiçi: ${o.roster.size} · Serbest PvP: ${o.pvpCount}`; }
    else if (k === 'field') { name = 'ŞEHİR DIŞI'; cls = 'field'; sub = `Güvenli bölge · Güneyde PvP arenası (${o.pvpCount} oyuncu)`; }
    else { name = 'MACERA (PvE)'; cls = 'adv'; sub = `Çevrimiçi: ${o.roster.size} · Şehre dönmek için köydeki geçidi kullan`; }
    sub += ` · ${esc(o.title || '')} · ${pts} puan`;
    if (this._zk !== name + sub) {
      this._zk = name + sub;
      this.el.zoneName.textContent = name;
      this.el.zoneName.className = 'mz-name ' + cls;
      this.el.zoneSub.innerHTML = sub;
    }
    // yeniden doğma sayacı
    if (o.respawnAt) {
      const s = Math.max(0, Math.ceil((o.respawnAt - performance.now()) / 1000));
      this.el.respawn.querySelector('.rs-count').textContent = s > 0 ? `${s} saniye içinde yeniden doğacaksın` : 'Yeniden doğuluyor…';
    }
    // geri sayım
    if (o.duel && o.duel.state === 'countdown') {
      const s = Math.ceil((o.duel.fightAt - performance.now()) / 1000);
      const t = s > 0 ? String(s) : '';
      if (this._cd !== t) { this._cd = t; this.el.countdown.querySelector('.cd-num').textContent = t; if (t) this.game.audio.play('ui'); }
    }
    // F istemi için yakındaki oyuncu
    this.nearPrompt = null;
    const r = o.inDuel ? null : o.nearestRemote();
    if (r) this.nearPrompt = `F — ${r.name} (Sv ${r.level}) · Profil / Düello`;
  }

  // ================================================================== Sohbet
  sendChat(text) {
    const t = String(text || '').trim();
    if (!t || !this.online) return;
    this.online.emit('chat', { text: t.slice(0, 180) });
  }

  chatMessage(m) {
    const div = document.createElement('div');
    if (m.sys) {
      div.className = 'cm sys' + (m.p ? ' p' : '');
      div.textContent = (m.p ? '[Parti] ' : '') + m.text;
    } else {
      div.className = 'cm' + (m.w ? ' w' : '') + (m.p ? ' p' : '');
      const who = `<b data-sid="${m.sid}" title="${esc(m.title || '')}">${esc(m.from)}</b><span class="lv">${m.lvl ? ' Sv' + m.lvl : ''}</span>`;
      div.innerHTML = m.w ? `<span class="tag">[Fısıltı]</span> ${who} → ${esc(m.to)}: ${esc(m.text)}` : `${m.p ? '<span class="tag">[Parti]</span> ' : ''}${who}: ${esc(m.text)}`;
    }
    const log = this.el.log;
    log.appendChild(div);
    while (log.children.length > 60) log.firstChild.remove();
    log.scrollTop = log.scrollHeight;
    this.el.chat.classList.add('fresh');
    clearTimeout(this._chatFade);
    this._chatFade = setTimeout(() => this.el.chat.classList.remove('fresh'), 9000);
  }

  killFeed(f) {
    const d = document.createElement('div');
    d.className = 'kf';
    d.innerHTML = `<b>${esc(f.k)}</b> <span class="lv">Sv${f.kl}</span> <i>⚔</i> <b>${esc(f.v)}</b> <span class="lv">Sv${f.vl}</span>`;
    this.el.feed.prepend(d);
    while (this.el.feed.children.length > 5) this.el.feed.lastChild.remove();
    setTimeout(() => d.classList.add('out'), 6000);
    setTimeout(() => d.remove(), 6800);
  }

  showRespawn(killer, secs) {
    const el = this.el.respawn;
    el.querySelector('.rs-by').innerHTML = `<b>${esc(killer)}</b> seni yendi`;
    el.querySelector('.rs-count').textContent = `${secs} saniye içinde yeniden doğacaksın`;
    el.classList.remove('hidden');
  }

  hideRespawn() {
    this.el.respawn.classList.add('hidden');
  }

  // ================================================================== Profil kartı
  async openProfile(sid) {
    const o = this.online;
    if (!o) return;
    if (sid === o.sid) { this.game.ui.openPanel('pvpstats'); return; }
    o.emit('profile', sid, (p) => {
      if (!p) { this.toast('Oyuncu artık çevrimiçi değil', 'warn'); return; }
      this.showProfile(p);
    });
  }

  showProfile(p) {
    const g = this.game;
    const o = this.online;
    const st = STATUS[p.status] || STATUS.city;
    const eq = (p.equipment || []).map((it) => {
      const r = RARITIES[RARITY_INDEX[it.rarity]] || RARITIES[0];
      return `<div class="pf-eq"><span class="ic">${icon(SLOT_ICON[it.slot] || 'sword', r.color)}</span><span style="color:${r.color}">${esc(it.name)}</span><span class="muted">${SLOT_NAMES[it.slot] || ''} · Sv${it.ilvl}</span></div>`;
    }).join('') || '<p class="muted">Ekipman yok</p>';
    const cos = (p.cosmetics || []).map((id) => COSMETICS.find((c) => c.id === id)).filter(Boolean)
      .map((c) => `<span class="pf-cos" style="--c:#${c.color.toString(16).padStart(6, '0')}">${c.name}</span>`).join('');
    const canDuel = o.room === 'lobby' && !o.inDuel && p.status !== 'duel' && p.status !== 'away' && p.status !== 'dead' && !g.player.dead;
    const lvDiff = p.level - g.state.level;
    const m = g.ui.modal(`<div class="pf-head"><div class="pf-lv">${p.level}<small>SV</small></div><div style="text-align:left">
        <div class="pf-name">${esc(p.name)}</div><div class="pf-title">${esc(p.title)}</div>
        <div class="pf-st" style="color:${st[1]}">● ${st[0]}</div></div></div>
      <div class="cols" style="text-align:left;margin-top:14px">
        <div><h3 class="ph" style="margin:0 0 6px">SAVAŞ DEĞERLERİ</h3>
          <div class="lines"><div><span>Güç</span><b>${formatNum(p.power)}</b></div><div><span>Can</span><b>${p.stats.maxHp}</b></div>
          <div><span>Saldırı</span><b>${p.stats.attack}</b></div><div><span>Büyü</span><b>${p.stats.magic}</b></div>
          <div><span>Savunma</span><b>${p.stats.defense}</b></div><div><span>Kritik</span><b>%${p.stats.crit}</b></div></div>
          <h3 class="ph" style="margin:12px 0 6px">PvP</h3>
          <div class="lines"><div><span>Galibiyet / Mağlubiyet</span><b>${p.pvp.wins} / ${p.pvp.losses}</b></div><div><span>Kazanma oranı</span><b>%${p.pvp.winRate}</b></div>
          <div><span>Öldürme / Ölüm</span><b>${p.pvp.kills} / ${p.pvp.deaths}</b></div><div><span>PvP puanı</span><b>${p.pvp.points}</b></div></div>
          ${cos ? `<div style="margin-top:8px">${cos}</div>` : ''}
        </div>
        <div><h3 class="ph" style="margin:0 0 6px">EKİPMAN</h3>${eq}</div>
      </div>
      ${lvDiff > 5 ? `<p class="muted" style="margin-top:10px">⚠ Rakip ${lvDiff} seviye daha yüksek — PvP'de seviye eşitlemesi yoktur.</p>` : ''}
      <div class="acts">
        <button class="btn red" data-x="duel" ${canDuel ? '' : 'disabled'}>⚔ Düello Daveti Gönder</button>
        <button class="btn" data-x="whisper">Fısılda</button><button class="btn" data-x="close">Kapat</button></div>`, 'mp-profile');
    m._handlers = {
      duel: () => this.sendInvite(p.sid, p.name),
      whisper: () => { setTimeout(() => { this.el.input.value = `/w ${p.name} `; this.el.input.focus(); }, 50); },
    };
  }

  // ================================================================== Düello
  sendInvite(sid, name) {
    this.online.emit('duel:invite', sid, (r) => {
      if (r && r.ok) this.toast(`Düello daveti gönderildi: <b>${esc(name)}</b> (20 sn)`, 'quest', 3);
      else this.toast(esc(r ? r.reason : 'Davet gönderilemedi'), 'warn', 3.5);
    });
  }

  duelInvite(m) {
    const g = this.game;
    const card = document.createElement('div');
    card.className = 'mp-invite ornate';
    card.innerHTML = `<div class="iv-title">DÜELLO DAVETİ</div>
      <div class="iv-from"><b>${esc(m.from.name)}</b> · Sv ${m.from.level} · ${esc(m.from.title)}</div>
      <div class="iv-bar"><i></i></div>
      <div class="iv-acts"><button class="btn red" data-inv="yes" data-id="${m.id}">Kabul Et (Y)</button><button class="btn" data-inv="no" data-id="${m.id}">Reddet (N)</button></div>`;
    this.el.invites.appendChild(card);
    const bar = card.querySelector('.iv-bar i');
    bar.style.animationDuration = `${m.expiresIn}s`;
    const timer = setTimeout(() => this.dropInvite(m.id), m.expiresIn * 1000);
    this.invites.set(m.id, { card, timer });
    g.audio.play('quest', { volume: 0.7 });
  }

  dropInvite(id) {
    const iv = this.invites.get(id);
    if (!iv) return;
    clearTimeout(iv.timer);
    iv.card.remove();
    this.invites.delete(id);
  }

  respondInvite(id, accept) {
    if (!this.invites.has(id)) return;
    this.online.emit('duel:respond', { id, accept });
    this.dropInvite(id);
    if (!accept) this.toast('Davet reddedildi', 'info', 2);
  }

  duelCountdown(secs, opp) {
    for (const id of [...this.invites.keys()]) this.dropInvite(id);
    const el = this.el.countdown;
    el.querySelector('.cd-vs').innerHTML = `<b>${esc(this.online.account.charName)}</b> <i>⚔</i> <b>${esc(opp.name)}</b> <span>Sv ${opp.level}</span>`;
    el.querySelector('.cd-num').textContent = String(Math.ceil(secs));
    this._cd = null;
    el.classList.remove('hidden', 'fight');
  }

  countdownFight() {
    const el = this.el.countdown;
    el.querySelector('.cd-num').textContent = 'SAVAŞ!';
    el.classList.add('fight');
    clearTimeout(this._cdT);
    this._cdT = setTimeout(() => el.classList.add('hidden'), 1300);
  }

  duelResult(r, opp) {
    const g = this.game;
    this.el.countdown.classList.add('hidden');
    const won = r.winner === r.you, draw = r.winner == null;
    const head = draw ? 'BERABERE' : won ? 'ZAFER' : 'YENİLGİ';
    const rw = r.reward || {};
    const lines = [
      ['Rakip', opp ? `${esc(opp.name)} (Sv ${opp.level})` : '-'],
      ['Sonuç', REASON[r.reason] || r.reason],
      ['XP', rw.xp ? `+${rw.xp}` : '0'],
      ['Altın', rw.gold ? `+${rw.gold}` : '0'],
      ['PvP puanı', `${rw.points > 0 ? '+' : ''}${rw.points || 0}${r.pvp ? ` → ${r.pvp.points}` : ''}`],
    ];
    if (r.pvp) lines.push(['Galibiyet / Mağlubiyet', `${r.pvp.wins} / ${r.pvp.losses}`]);
    if (r.title) lines.push(['Unvan', esc(r.title)]);
    const m = g.ui.modal(`<h1 class="${won ? 'win' : draw ? '' : 'lose'}">${head}</h1><div class="sub">DÜELLO SONA ERDİ</div>
      <div class="lines">${lines.map(([k, v]) => `<div><span>${k}</span><b>${v}</b></div>`).join('')}</div>
      ${rw.note ? `<p class="muted">${esc(rw.note)}</p>` : ''}
      <p class="muted">Birkaç saniye içinde şehre döneceksin.</p>
      <div class="acts"><button class="btn" data-x="ok">Tamam</button></div>`, 'mp-result');
    m._handlers = {};
    g.audio.play(won ? 'questComplete' : 'playerDeath', { volume: 0.7 });
  }

  // ================================================================== Paneller
  openLeaderboard() {
    this.game.ui.openPanel('leaderboard');
  }

  openVendor(kind) {
    this.vendorKind = kind;
    this.game.ui.openPanel('vendor');
  }

  renderPlayers() {
    const o = this.online;
    if (!o) return '<p class="muted">Çevrimiçi değilsin.</p>';
    const rows = [...o.roster.values()].sort((a, b) => (a.sid === o.sid ? -1 : b.sid === o.sid ? 1 : b.level - a.level)).map((r) => {
      const st = STATUS[r.status] || STATUS.city;
      const me = r.sid === o.sid;
      return `<div class="pl-row ${me ? 'me' : ''}" data-act="mpprofile" data-sid="${r.sid}"><span class="pl-lv">${r.level}</span>
        <span class="pl-name">${esc(r.name)}${me ? ' <span class="muted">(sen)</span>' : ''}<small>${esc(r.title)}</small></span>
        <span class="pl-pts">${r.points} puan</span><span class="pl-st" style="color:${st[1]}">● ${st[0]}</span></div>`;
    }).join('');
    return `<h2 class="ph">ÇEVRİMİÇİ OYUNCULAR <span class="muted">· ${o.roster.size} kişi · Serbest PvP'de ${o.pvpCount}</span></h2>
      <p class="muted">Bir oyuncuya tıklayarak profilini görebilir ve düello daveti gönderebilirsin. Seviye farkı fark etmez — herkes herkese meydan okuyabilir.</p>
      <div class="pl-list">${rows || '<p class="muted">Kimse yok.</p>'}</div>`;
  }

  renderLeaderboard() {
    const sort = this.lbSort;
    const c = this.lb[sort];
    if (!c || performance.now() - c.t > 10000) this.fetchLeaderboard(sort);
    const tabs = LB_SORTS.map(([id, label]) => `<button class="btn sm ${id === sort ? 'purple' : ''}" data-act="mplb" data-sort="${id}">${label}</button>`).join(' ');
    const me = this.online ? this.online.account.charName.toLowerCase() : '';
    const body = !c ? '<p class="muted">Yükleniyor…</p>' : c.error ? `<p class="muted">${esc(c.error)}</p>` : !c.data.length ? '<p class="muted">Henüz kayıt yok. İlk düellonu yap!</p>' : `
      <table class="lb"><thead><tr><th>#</th><th>Oyuncu</th><th>Sv</th><th>G</th><th>M</th><th>Oran</th><th>Puan</th><th>Unvan</th></tr></thead><tbody>
      ${c.data.map((r) => `<tr class="${String(r.name).toLowerCase() === me ? 'me' : ''} ${r.rank <= 3 ? 'top' + r.rank : ''}"><td>${r.rank}</td>
        <td>${r.online ? '<i class="on" title="Çevrimiçi"></i>' : ''}${esc(r.name)}</td><td>${r.level}</td><td>${r.wins}</td><td>${r.losses}</td>
        <td>%${r.winRate}</td><td>${r.points}</td><td class="muted">${esc(r.title)}</td></tr>`).join('')}</tbody></table>`;
    return `<h2 class="ph">ŞAMPİYONLAR ANITI <span class="muted">· İlk 10</span></h2><div style="margin:6px 0 12px">${tabs}</div>${body}
      ${sort === 'winrate' ? '<p class="muted">Kazanma oranı sıralamasına en az 5 maç yapan oyuncular girer.</p>' : ''}
      <p class="muted">Veriler sunucudaki gerçek düello ve PvP kayıtlarından (Supabase) gelir.</p>`;
  }

  async fetchLeaderboard(sort) {
    if (this._lbBusy === sort) return;
    this._lbBusy = sort;
    let data, error;
    if (this.online && this.online.connected) {
      data = await new Promise((res) => this.online.emit('leaderboard', sort, (d) => res(d)));
    } else {
      const r = await this.net.api(`/api/leaderboard?sort=${sort}`);
      data = r.status === 200 ? r.body : null;
    }
    if (!Array.isArray(data)) error = 'Sıralama alınamadı.';
    this.lb[sort] = { t: performance.now(), data: data || [], error };
    this._lbBusy = null;
    if (this.game.ui.panels.current === 'leaderboard' && this.lbSort === sort) this.game.ui.panels.refresh();
  }

  renderPvpStats() {
    const o = this.online;
    if (!o) return '<p class="muted">Çevrimiçi değilsin.</p>';
    const p = o.pvp || { wins: 0, losses: 0, draws: 0, kills: 0, deaths: 0, points: 1000 };
    const games = p.wins + p.losses;
    const next = TITLES.find((t) => t.points > p.points);
    const cos = COSMETICS.map((c) => `<div class="stat-row"><span style="color:#${c.color.toString(16).padStart(6, '0')}">◉ ${c.name}</span>
      <span class="muted">${p.wins >= c.wins ? 'Açıldı' : `${c.wins} galibiyette (${p.wins}/${c.wins})`}</span></div>`).join('');
    if (!this._hist && this.net.sb) this.loadHistory();
    const hist = this._hist ? (this._hist.length ? this._hist.map((d) => {
      const a = d.player_a === this.net.session?.user?.id;
      const opp = a ? d.b_name : d.a_name, oppLv = a ? d.b_level : d.a_level;
      const won = d.winner_id && d.winner_id === this.net.session?.user?.id;
      const res = !d.winner_id ? 'Berabere' : won ? 'Galibiyet' : 'Mağlubiyet';
      const pts = a ? d.a_points_delta : d.b_points_delta;
      return `<div class="stat-row"><span>${res === 'Galibiyet' ? '🏆' : res === 'Berabere' ? '🤝' : '✖'} ${esc(opp)} <span class="muted">Sv ${oppLv}</span></span>
        <span class="muted">${REASON[d.reason] || d.reason} · ${pts > 0 ? '+' : ''}${pts} puan · ${new Date(d.created_at).toLocaleString('tr-TR')}</span></div>`;
    }).join('') : '<p class="muted">Henüz düello yok.</p>') : '<p class="muted">Yükleniyor…</p>';
    return `<h2 class="ph">PvP KARNEM <span class="muted">· ${esc(o.account.charName)} · ${esc(o.title)}</span></h2>
      <div class="cols"><div>
        <div class="lines mp-lines"><div><span>PvP puanı</span><b>${p.points}</b></div><div><span>Galibiyet / Mağlubiyet / Beraberlik</span><b>${p.wins} / ${p.losses} / ${p.draws || 0}</b></div>
        <div><span>Kazanma oranı</span><b>%${games ? Math.round((p.wins / games) * 1000) / 10 : 0}</b></div>
        <div><span>Serbest PvP öldürme / ölüm</span><b>${p.kills} / ${p.deaths}</b></div>
        <div><span>Sonraki unvan</span><b>${next ? `${next.name} (${next.points} puan)` : 'En yüksek unvan!'}</b></div></div>
        <h3 class="ph" style="margin-top:16px">KOZMETİK AURALAR</h3>${cos}
        <p class="muted" style="margin-top:12px">Aynı rakiple 24 saatte 3'ten fazla düello ya da 1 saatte aynı oyuncuyu tekrar tekrar öldürmek ödülleri azaltır (ödül kasma koruması).</p>
      </div><div><h3 class="ph" style="margin-top:0">SON DÜELLOLAR</h3>${hist}</div></div>`;
  }

  /** Kendi düello geçmişi: Supabase RLS yalnızca oyuncunun kendi kayıtlarını döndürür */
  async loadHistory() {
    if (this._histBusy) return;
    this._histBusy = true;
    try {
      const { data, error } = await this.net.sb.from('df_duel_results')
        .select('player_a,player_b,winner_id,a_name,b_name,a_level,b_level,reason,a_points_delta,b_points_delta,created_at')
        .order('created_at', { ascending: false }).limit(8);
      this._hist = error ? [] : (data || []).sort((a, b) => String(b.created_at).localeCompare(String(a.created_at))).slice(0, 8);
    } catch {
      this._hist = [];
    }
    this._histBusy = false;
    setTimeout(() => { this._hist = null; }, 15000);
    if (this.game.ui.panels.current === 'pvpstats') this.game.ui.panels.refresh();
  }

  renderVendor() {
    const g = this.game;
    const kind = this.vendorKind || 'weapon';
    const V = VENDORS[kind];
    const st = g.state;
    let body;
    if (V.slots) {
      body = V.slots.map((slot) => `<div class="vd-slot"><div class="vd-sn">${icon(SLOT_ICON[slot] || 'sword', '#c9a24a')} ${SLOT_NAMES[slot]}</div>
        ${V.tiers.map((tier) => {
          const r = RARITIES[RARITY_INDEX[tier]];
          const price = gearPrice(st.level, tier);
          return `<div class="shop-row"><div class="nm" style="color:${r.color}">${r.tr} ${SLOT_NAMES[slot]} <span class="muted">Sv ${st.level} · ${r.affixes} ek özellik</span></div>
            <div class="pr"><i class="coin"></i>${formatNum(price)}</div><button class="btn sm" data-act="mpbuy" data-slot="${slot}" data-tier="${tier}" ${st.gold < price ? 'disabled' : ''}>Satın Al</button></div>`;
        }).join('')}</div>`).join('');
    } else {
      body = V.potions.map((id) => {
        const c = CONSUMABLES[id];
        return `<div class="shop-row"><div class="ic">${icon('potion', c.color)}</div><div class="nm">${c.name}<div class="muted">Elinde: ${g.inventory.countPotion(id)} · İksirler maceralarda (PvE) kullanılır</div></div>
          <div class="pr"><i class="coin"></i>${c.price}</div><button class="btn sm" data-act="mpbuy" data-item="${id}" data-n="1">Al</button><button class="btn sm" data-act="mpbuy" data-item="${id}" data-n="5">×5</button></div>`;
      }).join('');
    }
    return `<h2 class="ph">${V.name.toUpperCase()} <span class="muted">· <i class="coin"></i>${formatNum(st.gold)} altın</span></h2>
      ${body}<p class="muted" style="margin-top:12px">Ekipman özellikleri satın alındığında rastgele belirlenir. Satın alımları sunucu doğrular; altın ve eşya sunucuda işlenir.
      Eşya satmak için Başlangıç Köyü'ndeki Tüccar Bram'ı ziyaret et.</p>`;
  }

  /** Panel içi tıklamalar (Panels.onClick'ten önce çağrılır) */
  onPanelClick(b) {
    const a = b.dataset.act;
    const g = this.game;
    if (a === 'mpprofile') {
      const sid = Number(b.dataset.sid);
      g.ui.panels.close();
      this.openProfile(sid);
      return true;
    }
    if (a === 'mplb') {
      this.lbSort = b.dataset.sort;
      g.ui.panels.refresh();
      return true;
    }
    if (a === 'mpbuy') {
      if (!this.online) { this.toast('Çevrimiçi değilsin', 'warn'); return true; }
      b.disabled = true;
      const payload = b.dataset.slot ? { vendor: this.vendorKind, slot: b.dataset.slot, tier: b.dataset.tier } : { vendor: this.vendorKind, item: b.dataset.item, n: Number(b.dataset.n) };
      this.online.buy(payload).then((r) => {
        if (r.ok) {
          g.audio.play('coin');
          if (r.item && r.item.kind === 'equip') g.ui.pickup(r.item);
          else if (r.item) this.toast(`${esc(r.item.name)} ×${r.item.qty} alındı`, 'gold', 2.5);
        } else {
          g.audio.play('error');
          this.toast(esc(r.reason || 'Satın alınamadı'), 'warn', 3);
        }
        g.ui.panels.refresh();
      });
      return true;
    }
    return false;
  }
}

export { LOBBY };

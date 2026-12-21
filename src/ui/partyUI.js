// Parti ve arkadaş arayüzü: parti çerçeveleri (HUD), davet kartı, "Parti" ve "Arkadaşlar"
// sekmeleri, üye inceleme penceresi. Tüm düğmeler sunucu olaylarına bağlıdır (server/game/party.js).
import { ROLES, ZONES, PARTY, SLOT_NAMES, suggestRole } from '../config.js';

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const pct = (a, b) => Math.max(0, Math.min(100, (a / Math.max(1, b)) * 100));

export class PartyUI {
  constructor(oui) {
    this.oui = oui;
    this.game = oui.game;
    this.friends = [];
    this.invites = new Map(); // party id -> {card, timer}
    const el = document.createElement('div');
    el.id = 'party-frames';
    oui.root.appendChild(el);
    this.frames = el;
    oui.el.invites.addEventListener('click', (e) => {
      const b = e.target.closest('[data-pinv]');
      if (b) this.respond(b.dataset.party, b.dataset.pinv === 'yes');
    });
    const content = this.game.ui.panels.content;
    content.addEventListener('keydown', (e) => {
      if (e.target.tagName !== 'INPUT') return;
      e.stopPropagation();
      if (e.key === 'Enter') content.querySelector(`[data-pa="${e.target.dataset.enter}"]`)?.click();
    });
  }

  get online() { return this.oui.online; }
  get coop() { return this.online?.coop; }
  get party() { return this.coop?.party || null; }
  get myId() { return this.party?.members.find((m) => m.sid === this.online.sid)?.id || null; }
  emit(ev, data) {
    return new Promise((res) => { if (!this.online) return res({ ok: false, reason: 'Çevrimdışı' }); this.online.emit(ev, data, (r) => res(r || { ok: false, reason: 'Zaman aşımı' })); });
  }
  async act(ev, data, okMsg) {
    const r = await this.emit(ev, data);
    if (!r.ok) this.oui.toast(r.reason || 'İşlem başarısız', 'warn', 3);
    else if (okMsg) this.oui.toast(typeof okMsg === 'function' ? okMsg(r) : okMsg, 'quest', 3);
    this.refreshPanel();
    return r;
  }

  // ------------------------------------------------------------------ Olaylar
  changed() {
    this.renderFrames();
    this.refreshPanel();
  }

  onStats(rows) {
    const p = this.party;
    if (!p) return;
    for (const [id, hp, mx, mp, mmx, zone, level] of rows) {
      const m = p.members.find((x) => x.id === id);
      if (m) Object.assign(m, { hp, mx, mp, mmx, zone, level });
    }
    this.renderFrames();
  }

  invited(m) {
    const card = document.createElement('div');
    card.className = 'mp-invite ornate party';
    card.innerHTML = `<div class="iv-title">PARTİ DAVETİ</div>
      <div class="iv-from"><b>${esc(m.from.name)}</b> · Sv ${m.from.level} · ${m.size}/${PARTY.max} üye</div>
      <div class="iv-bar"><i></i></div>
      <div class="iv-acts"><button class="btn" data-pinv="yes" data-party="${esc(m.party)}">Katıl (Y)</button><button class="btn" data-pinv="no" data-party="${esc(m.party)}">Reddet (N)</button></div>`;
    this.oui.el.invites.appendChild(card);
    card.querySelector('.iv-bar i').style.animationDuration = `${m.expiresIn}s`;
    this.invites.set(m.party, { card, timer: setTimeout(() => this.drop(m.party), m.expiresIn * 1000) });
    this.game.audio.play('quest', { volume: 0.7 });
  }

  drop(id) {
    const iv = this.invites.get(id);
    if (!iv) return;
    clearTimeout(iv.timer);
    iv.card.remove();
    this.invites.delete(id);
  }

  async respond(party, accept) {
    this.drop(party);
    await this.act('party:respond', { party, accept }, accept ? 'Partiye katıldın' : null);
  }

  // ------------------------------------------------------------------ HUD çerçeveleri
  renderFrames() {
    const p = this.party;
    if (!p) { this.frames.innerHTML = ''; return; }
    const myZone = this.game.zoneId;
    this.frames.innerHTML = p.members.filter((m) => m.id !== this.myId).map((m) => {
      const R = ROLES[m.role] || ROLES.warrior;
      const away = m.online && m.zone && m.zone !== myZone ? `<span class="pf-zone">${esc(ZONES[m.zone]?.name || m.zone)}</span>` : '';
      return `<div class="pf ${m.online ? '' : 'off'}">
        <div class="pf-top"><span class="pf-role" style="background:${R.color}" title="${R.name}">${R.short}</span>
          <b>${m.id === p.leader ? '♛ ' : ''}${esc(m.name)}</b><span class="pfx-lv">Sv ${m.level}</span>${m.online ? away : '<span class="pf-zone">çevrimdışı</span>'}</div>
        <div class="pf-bar hp"><i style="width:${m.online ? pct(m.hp, m.mx) : 0}%"></i></div>
        <div class="pf-bar mp"><i style="width:${m.online ? pct(m.mp, m.mmx) : 0}%"></i></div></div>`;
    }).join('');
  }

  // ------------------------------------------------------------------ Panel: Parti
  refreshPanel() {
    const cur = this.game.ui.panels.current;
    if (cur === 'party' || cur === 'friends') this.game.ui.panels.refresh();
  }

  renderParty() {
    const p = this.party;
    const g = this.game;
    const help = `<p class="muted" style="font-size:12px">Parti sohbeti: <b>/p mesaj</b> · Parti paneli: <b>O</b> · En çok ${PARTY.max} kişi. Aynı bölgedeki üyeler aynı canavarları görür; can, hasar ve ödüller sunucuda hesaplanır.
      XP: savaşa katılanlar arasında yarısı eşit, yarısı hasara göre paylaşılır; her ek üye +%${Math.round(PARTY.bonusPerMember * 100)}. AFK (60 sn) ve uzaktaki (${PARTY.range} m) üyeler ödül almaz.</p>`;
    if (!p) {
      return `<h2 class="ph">PARTİ</h2><p>Bir partide değilsin.</p>
        <div class="pa-row"><button class="btn" data-pa="create">Parti Kur</button></div>
        <h3 class="ph">OYUNCU DAVET ET</h3>
        <div class="pa-row"><input id="pa-name" data-enter="invite" maxlength="16" placeholder="Karakter adı"><button class="btn" data-pa="invite">Davet Et</button></div>${help}`;
    }
    const me = this.myId;
    const leader = p.leader === me;
    const mine = p.members.find((m) => m.id === me);
    const sug = suggestRole(g.state.stats);
    const rows = p.members.map((m) => {
      const R = ROLES[m.role] || ROLES.warrior;
      const self = m.id === me;
      const zone = m.online ? (m.zone ? ZONES[m.zone]?.name || m.zone : 'yolda') : 'çevrimdışı';
      const acts = [
        !self && m.online ? `<button class="btn sm" data-pa="inspect" data-id="${m.id}">İncele</button>` : '',
        !self && m.online && m.zone && m.zone !== 'duelArena' ? `<button class="btn sm" data-pa="goto" data-id="${m.id}">Işınlan</button>` : '',
        leader && !self ? `<button class="btn sm" data-pa="leader" data-id="${m.id}">Lider Yap</button><button class="btn sm red" data-pa="kick" data-id="${m.id}">At</button>` : '',
      ].join('');
      return `<div class="pa-member ${m.online ? '' : 'off'}"><span class="pf-role" style="background:${R.color}">${R.short}</span>
        <div class="pa-name"><b>${p.leader === m.id ? '♛ ' : ''}${esc(m.name)}${self ? ' (sen)' : ''}</b><span class="muted"> Sv ${m.level} · ${R.name} · ${esc(zone)}</span>
        ${m.online && !self ? `<div class="pf-bar hp"><i style="width:${pct(m.hp, m.mx)}%"></i></div>` : ''}</div><div class="pa-acts">${acts}</div></div>`;
    }).join('');
    const roles = Object.entries(ROLES).map(([id, R]) => `<button class="btn sm role ${mine?.role === id ? 'active' : ''}" data-pa="role" data-id="${id}" title="${R.desc}">
      <span class="pf-role" style="background:${R.color}">${R.short}</span> ${R.name}${id === sug ? ' ★' : ''}</button>`).join('');
    return `<h2 class="ph">PARTİ <span class="muted">(${p.members.length}/${p.max})</span></h2>
      <div class="pa-list">${rows}</div>
      <h3 class="ph">ROLÜN <span class="muted">(★ özelliklerine göre öneri; zorunlu değil)</span></h3>
      <div class="pa-row roles">${roles}</div><p class="muted" style="font-size:12px">${ROLES[mine?.role]?.desc || ''}</p>
      ${leader ? `<h3 class="ph">DAVET</h3><div class="pa-row"><input id="pa-name" data-enter="invite" maxlength="16" placeholder="Karakter adı"><button class="btn" data-pa="invite">Davet Et</button></div>` : ''}
      <div class="pa-row" style="margin-top:12px">${leader ? '<button class="btn" data-pa="dungeon">Zindan Başlat</button>' : ''}<button class="btn red" data-pa="leave">Partiden Ayrıl</button></div>${help}`;
  }

  // ------------------------------------------------------------------ Panel: Arkadaşlar
  renderFriends() {
    if (!this._frLoading) {
      this._frLoading = true;
      this.emit('fr:list').then((r) => { this._frLoading = false; if (r.ok) { this.friends = r.list; if (this.game.ui.panels.current === 'friends') this.game.ui.panels.render(); } });
    }
    const p = this.party;
    const canInvite = !p || p.leader === this.myId;
    const inc = this.friends.filter((f) => f.status === 'incoming');
    const acc = this.friends.filter((f) => f.status === 'accepted').sort((a, b) => b.online - a.online);
    const out = this.friends.filter((f) => f.status === 'outgoing');
    const row = (f, acts) => `<div class="pa-member ${f.online || f.status !== 'accepted' ? '' : 'off'}"><span class="fr-dot ${f.online ? 'on' : ''}"></span>
      <div class="pa-name"><b>${esc(f.name)}</b><span class="muted"> Sv ${f.level}${f.status === 'accepted' ? ` · ${f.online ? esc(ZONES[f.zone]?.name || 'çevrimiçi') : 'çevrimdışı'}` : ''}${f.inParty ? ' · partide' : ''}</span></div><div class="pa-acts">${acts}</div></div>`;
    return `<h2 class="ph">ARKADAŞLAR <span class="muted">(${acc.filter((f) => f.online).length} çevrimiçi / ${acc.length})</span></h2>
      <div class="pa-row"><input id="fr-name" data-enter="fradd" maxlength="16" placeholder="Karakter adı"><button class="btn" data-pa="fradd">Arkadaş Ekle</button></div>
      ${inc.length ? `<h3 class="ph">GELEN İSTEKLER</h3>${inc.map((f) => row(f, `<button class="btn sm" data-pa="fraccept" data-id="${f.id}">Kabul</button><button class="btn sm" data-pa="frremove" data-id="${f.id}">Reddet</button>`)).join('')}` : ''}
      <h3 class="ph">LİSTE</h3>${acc.length ? acc.map((f) => row(f, [
        f.online && canInvite && !f.inParty ? `<button class="btn sm" data-pa="invite" data-id="${f.id}">Partiye Davet</button>` : '',
        `<button class="btn sm red" data-pa="frremove" data-id="${f.id}">Kaldır</button>`].join(''))).join('') : '<p class="muted">Henüz arkadaşın yok.</p>'}
      ${out.length ? `<h3 class="ph">GÖNDERİLEN</h3>${out.map((f) => row(f, `<button class="btn sm" data-pa="frremove" data-id="${f.id}">İptal</button>`)).join('')}` : ''}`;
  }

  // ------------------------------------------------------------------ Tıklamalar
  onClick(b) {
    const a = b.dataset.pa;
    if (!a) return false;
    const id = b.dataset.id;
    const name = (document.getElementById(a.startsWith('fr') ? 'fr-name' : 'pa-name')?.value || '').trim();
    switch (a) {
      case 'create': this.act('party:create', {}, 'Parti kuruldu'); break;
      case 'invite': this.act('party:invite', id ? { id } : { name }, (r) => `${r.name} davet edildi`); break;
      case 'kick': this.game.ui.confirm('Bu üye partiden çıkarılsın mı?', () => this.act('party:kick', { id })); break;
      case 'leader': this.act('party:leader', { id }); break;
      case 'role': this.act('party:role', { role: id }); break;
      case 'leave': this.game.ui.confirm('Partiden ayrılmak istiyor musun?', () => this.act('party:leave', {}, 'Partiden ayrıldın')); break;
      case 'inspect': this.inspect(id); break;
      case 'goto': this.goto(id); break;
      case 'dungeon': this.game.ui.panels.close(); this.game.ui.dungeonPicker(); break;
      case 'fradd': this.act('fr:add', { name }, (r) => (r.status === 'accepted' ? `${r.name} ile artık arkadaşsınız` : `${r.name} kişisine istek gönderildi`)); break;
      case 'fraccept': this.act('fr:accept', { id }, 'Arkadaşlık kabul edildi').then(() => { this.friends = []; }); break;
      case 'frremove': this.act('fr:remove', { id }).then(() => { this.friends = this.friends.filter((f) => f.id !== id); this.refreshPanel(); }); break;
      default: return false;
    }
    return true;
  }

  async inspect(id) {
    const r = await this.emit('party:inspect', { id });
    if (!r.ok) { this.oui.toast(r.reason, 'warn'); return; }
    const d = r.derived;
    const eq = Object.entries(r.equipment).map(([slot, it]) => `<div><span>${SLOT_NAMES[slot] || slot}</span><b class="rc-${it.rarity}">${esc(it.name)} <span class="muted">Sv ${it.ilvl}</span></b></div>`).join('') || '<div><span>Ekipman</span><b>—</b></div>';
    const st = Object.entries(r.stats).map(([k, v]) => `${k.toUpperCase()} ${v}`).join(' · ');
    this.game.ui.panels.close();
    const m = this.game.ui.modal(`<h1 style="font-size:22px;letter-spacing:3px">${esc(r.name)}</h1>
      <div class="sub">Sv ${r.level} · ${ROLES[r.role]?.name || '—'} · Güç ${d.power}</div>
      <div class="lines">${eq}
        <div><span>Can / Mana</span><b>${d.maxHp} / ${d.maxMp}</b></div><div><span>Saldırı / Büyü</span><b>${d.attack} / ${d.magic}</b></div>
        <div><span>Savunma</span><b>${d.defense}</b></div><div><span>Kritik</span><b>%${(d.critChance * 100).toFixed(1)} · ×${d.critDamage.toFixed(2)}</b></div>
        <div><span>Özellikler</span><b style="font-size:11px">${st}</b></div></div>
      <div class="acts"><button class="btn" data-x="ok">Kapat</button></div>`);
    m._handlers = {};
  }

  async goto(id) {
    const g = this.game;
    if (g.bossFight) { this.oui.toast('Savaş sürerken ışınlanamazsın.', 'warn'); return; }
    const r = await this.emit('party:goto', { id });
    if (!r.ok) { this.oui.toast(r.reason, 'warn'); return; }
    g.ui.panels.close();
    this.online.teleportTo(r);
  }
}

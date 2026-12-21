// Çevrimiçi oturum yöneticisi: sunucu olaylarını oyun dünyasına uygular, oyuncunun
// hareket/saldırı/yetenek/kaçınma bildirimlerini sunucuya gönderir, karakter kaydını
// sunucuyla eşitler.
//
// YETKİ MODELİ
//  - Şehir, serbest PvP ve düello (sunucu odaları): can/mana, hasar, ölüm, yeniden doğma,
//    ödüller SUNUCUDA hesaplanır. İstemci yalnızca "şu yöne şu saldırıyı yaptım" der.
//  - PvE maceralar istemcide oynanır; ilerleme sunucuya gönderilir ve sunucu bunu
//    kurallar + zaman bütçeleriyle doğrular (bkz. server/validate.js).
import * as THREE from 'three';
import { RemotePlayers } from './remotePlayers.js';
import { Coop } from './coop.js';
import { NET, DUEL, inFreePvp, inCity } from '../shared/rules.js';
import { SKILLS, ZONES } from '../config.js';

const r2 = (v) => Math.round(v * 100) / 100;

export class Online {
  constructor(game, net, account) {
    this.game = game;
    this.net = net;
    this.account = account;
    this.ui = game.onlineUI;
    this.socket = null;
    this.connected = false;
    this.sid = 0;
    this.room = null;
    this.me = null;
    this.pvp = account.pvp;
    this.title = '';
    this.remotes = new RemotePlayers(game);
    this.roster = new Map();
    this.pvpCount = 0;
    this.duel = null;
    this.frozen = false;
    this.sendT = 0;
    this.lastSent = null;
    this.lastSentAt = 0;
    this.syncT = 20;
    this.lastSyncAt = 0;
    this.lastSyncJson = '';
    this.syncing = false;
    this.syncPending = false;
    this.respawnAt = 0;
    this.pendingPlace = null;
    this.enterAt = null;
    this.stopped = false;
    this.authFails = 0;
    this.coop = new Coop(this);
  }

  // ------------------------------------------------------------------ Durum sorguları
  get authoritative() { return !!this.room; }
  get inDuel() { return !!this.room && this.room.startsWith('duel:'); }

  zoneKind() {
    if (this.inDuel) return 'duel';
    if (this.room !== 'lobby') return 'adventure';
    const p = this.game.player.position;
    if (inFreePvp(p.x, p.z)) return 'pvp';
    if (inCity(p.x, p.z)) return 'city';
    return 'field';
  }

  /** Şu an PvP hasarı mümkün mü? */
  pvpZone() {
    if (this.inDuel) return !!this.duel && this.duel.state === 'fight';
    if (this.room !== 'lobby') return false;
    const p = this.game.player.position;
    return inFreePvp(p.x, p.z);
  }

  /** Kilitlenme/otomatik nişan için saldırılabilir diğer oyuncular */
  pvpTargets() {
    if (!this.room || !this.pvpZone()) return [];
    const out = [];
    for (const r of this.remotes.map.values()) {
      if (r.dead) continue;
      if (this.inDuel || inFreePvp(r.position.x, r.position.z)) out.push(r);
    }
    return out;
  }

  entityBySid(sid) {
    if (sid === this.sid) return this.game.player;
    return this.remotes.get(sid);
  }

  nameOf(sid) {
    if (sid === this.sid) return this.account.charName;
    return this.roster.get(sid)?.name || this.remotes.get(sid)?.name || '?';
  }

  // ------------------------------------------------------------------ Başlat / bitir
  start() {
    const g = this.game;
    this.adoptCharacter(this.account.character, true);
    g.quests.ensureMain && g.quests.ensureMain();
    this._df = window.DF;
    delete window.DF; // hata ayıklama kısayolları çevrimiçi modda kapalı (sunucu zaten doğrular)
    this.socket = this.net.connect();
    this.bind();
    g.startPlaying('lobby', true);
    this.ui.onStart(this);
  }

  stop(reason) {
    if (this.stopped) return;
    this.stopped = true;
    try { this.requestSync(true); } catch { /* yok say */ }
    const s = this.socket;
    setTimeout(() => s && s.disconnect(), 250);
    if (this.socket) this.socket.removeAllListeners();
    this.socket = null;
    this.net.socket = null;
    this.remotes.clear();
    this.remotes.layer.remove();
    if (this._df) window.DF = this._df;
    this.ui.onStop(reason);
  }

  /** Sunucudaki karakteri oyuna yükle */
  adoptCharacter(c, initial = false) {
    const g = this.game;
    g.state = { ...c, name: this.account.charName };
    g.state.unlocked = (g.state.unlocked || ['village', 'forest']).filter((z) => !ZONES[z]?.online);
    g.stats.recompute();
    if (g.player) g.player.setWeaponLook(g.state.equipment.weapon?.rarity || 'common');
    this.lastSyncJson = JSON.stringify(g.state);
    if (!initial) {
      g.ui.hud.refreshSkillIcons();
      g.ui.hud.refreshQuests();
      g.ui.panels.refresh();
    }
  }

  // ------------------------------------------------------------------ Soket olayları
  bind() {
    const s = this.socket;
    const g = this.game;
    const on = (ev, fn) => s.on(ev, (...a) => { try { fn(...a); } catch (e) { console.error(`[online] ${ev}`, e); } });
    on('connect', () => {
      this.connected = true;
      this.authFails = 0;
      this.ui.setConnection('ok');
    });
    on('disconnect', (why) => {
      this.connected = false;
      if (!this.stopped) this.ui.setConnection('lost', why);
    });
    on('connect_error', async (err) => {
      this.connected = false;
      const code = err && err.message;
      if (code === 'AUTH') {
        this.authFails++;
        if (this.authFails >= 3) { this.ui.kicked('Oturumun sona erdi. Lütfen tekrar giriş yap.'); return; }
      }
      if (code === 'NO_PROFILE') { this.ui.kicked('Karakter bulunamadı.'); return; }
      if (code === 'MP_DISABLED') { this.ui.kicked('Sunucuda çevrimiçi mod kapalı.'); return; }
      this.ui.setConnection('lost', code);
      // ara katman reddederse istemci kendiliğinden yeniden denemez
      if (!s.active && !this.stopped) setTimeout(() => { if (!this.stopped && this.socket === s) s.connect(); }, 2500);
    });
    on('kicked', (msg) => this.ui.kicked(msg === 'NO_PROFILE' ? 'Karakter bulunamadı.' : msg));
    on('init', (d) => this.onInit(d));
    on('pj', (info) => { if (info.sid !== this.sid && (this.room || this.coop.active) && !this.loadingZone) this.remotes.add(info); });
    on('pl', (sid) => this.remotes.remove(sid));
    on('pu', (info) => { const r = this.remotes.get(info.sid); if (r) r.applyInfo(info); });
    on('s', (arr) => { if (!this.loadingZone) this.remotes.snapshot(arr, this.sid); });
    on('act', (m) => {
      if (m.sid === this.sid) return;
      const r = this.remotes.get(m.sid);
      if (!r) return;
      if (m.a === 'skill') r.skillFx(m);
      else r.playAction(m.a, m.d);
    });
    on('hit', (m) => this.onHit(m));
    on('dodged', (m) => {
      const t = this.entityBySid(m.t);
      if (t) g.ui.floating.spawn('KAÇINDI', t.position.clone().setY(t.position.y + 2), 'dodge');
    });
    on('died', (m) => this.onDied(m));
    on('respawn', (m) => this.onRespawn(m));
    on('me', (m) => this.onMe(m));
    on('hpu', ([sid, hp, mx]) => { const r = this.remotes.get(sid); if (r) { r.hp = hp; r.maxHp = mx; } });
    on('fix', ([x, y, z]) => {
      const p = g.player;
      p.position.set(x, Math.max(y, g.physics.groundHeight(x, z)), z);
      p.velocity.set(0, 0, 0);
      this.lastSent = null;
    });
    on('chat', (m) => this.ui.chatMessage(m));
    on('ro', (info) => {
      this.roster.set(info.sid, info);
      const r = this.remotes.get(info.sid);
      if (r) r.applyInfo({ ...info, hp: r.hp });
      this.ui.rosterChanged();
    });
    on('rd', (sid) => { this.roster.delete(sid); this.remotes.remove(sid); this.ui.rosterChanged(); });
    on('pvpCount', (n) => { this.pvpCount = n; });
    on('feed', (f) => this.ui.killFeed(f));
    on('reward', (r) => this.onReward(r));
    on('duel:invited', (m) => this.ui.duelInvite(m));
    on('duel:inviteResult', (m) => this.ui.toast(m.accepted ? 'Davet kabul edildi' : m.reason || 'Davet reddedildi', m.accepted ? 'quest' : 'warn', 4));
    on('duel:start', (d) => this.onDuelStart(d));
    on('duel:fight', () => {
      if (this.duel) this.duel.state = 'fight';
      this.frozen = false;
      this.ui.countdownFight();
      g.audio.play('roar', { volume: 0.5, pitch: 1.4 });
    });
    on('duel:end', (r) => this.onDuelEnd(r));
    // parti / arkadaşlar
    const c = this.coop;
    on('party', (st) => { c.onParty(st); this.ui.party?.changed(); });
    on('party:st', (rows) => this.ui.party?.onStats(rows));
    on('party:invited', (m) => this.ui.party?.invited(m));
    on('party:note', (t) => this.ui.toast(t, 'info', 4));
    on('party:tp', (m) => this.teleportTo({ zone: m.zone, dungeon: m.dungeon }, `${m.by} zindanı başlattı`));
    on('fr:changed', (t) => { if (t) this.ui.toast(t, 'info', 4); if (this.game.ui.panels.current === 'friends') { this.ui.party.friends = []; this.game.ui.panels.refresh(); } });
    // ortak PvE
    on('pve:spawn', (list) => { if (c.active && !this.loadingZone) for (const info of list) c.addPuppet(info); });
    on('pve:s', (arr) => { if (c.active && !this.loadingZone) c.onSnap(arr); });
    on('pve:a', (m) => c.active && c.onAct(m));
    on('pve:hp', (m) => c.active && c.onHp(m));
    on('pve:die', (m) => c.active && c.onDie(m));
    on('pve:reward', (r) => c.onReward(r));
    on('pve:host', (m) => c.active && c.onHost(m));
    on('pve:wake', (m) => c.active && c.onWake(m));
    on('pve:ev', (m) => { if (c.active) this.game.dungeonRun?.applyNet(m); });
    on('pve:n', (n) => { c.members = n; });
    on('pve:mx', (rows) => { for (const [id, mx] of rows) { const e = c.mobs.get(id); if (e && !e.dead) { e.hp = e.maxHp = mx; } } });
    on('pve:left', () => { if (c.active) c.reloadZone(); });
  }

  /** Parti üyesine / zindana ışınlanma (bölge kalıcı olarak açılmaz) */
  teleportTo(r, note) {
    const g = this.game;
    if (g.traveling) return;
    if (note) this.ui.toast(note, 'boss', 3);
    if (r.zone === 'lobby') { g.travel('lobby', true); return; }
    if (r.dungeon) g.dungeonDefId = r.dungeon;
    g.partyTp = true;
    this.gotoPos = r.p || null;
    g.ui.panels.close();
    g.ui.closeModals?.();
    g.travel(r.zone, false);
  }

  onInit(d) {
    const g = this.game;
    this.sid = d.you.sid;
    this.me = d.you;
    this.room = d.room;
    if (d.you.pvp) this.pvp = d.you.pvp;
    this.title = d.you.title;
    this.roster.clear();
    for (const r of d.roster || []) this.roster.set(r.sid, r);
    this.pvpCount = d.pvpCount || 0;
    this.ui.rosterChanged();
    this.ui.refreshSelf();
    const want = !d.room ? null : d.room.startsWith('duel:') ? 'duelArena' : 'lobby';
    const p = g.player;
    const reconnect = this._inited;
    this._inited = true;
    if (!want) {
      // sunucu bizi macerada sanıyor: şehirdeysek odaya geri gir (ör. sunucu yeniden başladı)
      if (g.zoneId === 'lobby' && !g.traveling) this.socket.emit('lobby:enter', { at: 'spawn' });
      // ortak örnekteyken bağlantı koptu: bölgeyi yeniden kurup örneğe temiz katıl
      else if (reconnect && this.coop.active && !g.traveling) this.coop.reloadZone();
      else if (g.zoneId === 'duelArena') { this.duel = null; g.travel('lobby', true); }
      return;
    }
    if (d.duel) {
      this.duel = { ...d.duel, fightAt: performance.now() + d.duel.fightIn * 1000 };
      if (d.duel.state === 'countdown') this.frozen = true;
    } else if (want === 'lobby') {
      this.duel = null;
      this.frozen = false;
    }
    const place = { p: d.you.p, players: d.players, hp: d.you.hp, mp: d.you.mp, dead: d.you.dead, opp: d.duel ? d.duel.opp : null };
    if (g.zoneId !== want || g.traveling) {
      this.pendingPlace = place;
      if (!g.traveling) g.travel(want, true);
      else this.pendingAfterTravel = want;
    } else {
      this.applyPlace(place);
    }
  }

  applyPlace(pl) {
    const g = this.game;
    const p = g.player;
    const [x, y, z, r] = pl.p;
    if (pl.dead) {
      if (!p.dead) p.pvpDie(true);
    } else if (p.dead) p.pvpRevive(new THREE.Vector3(x, y, z), r);
    p.position.set(x, g.physics.groundHeight(x, z), z);
    p.velocity.set(0, 0, 0);
    if (r != null) { p.facing = r; g.cameraRig.snapTo(p.position, r); }
    if (pl.hp != null) { p.hp = pl.hp; p.mp = pl.mp; }
    this.remotes.clear();
    for (const info of pl.players || []) if (info.sid !== this.sid) this.remotes.add(info);
    if (pl.opp) this.remotes.add(pl.opp);
    this.lastSent = null;
  }

  /** Bölge yüklendiğinde (Game.loadZone sonunda çağrılır) */
  onZoneLoaded(zoneId, from) {
    this.remotes.clear();
    this.loadingZone = false;
    if (!this.socket) return;
    const Z = ZONES[zoneId];
    if (zoneId === 'lobby') {
      if (this.pendingPlace && this.room === 'lobby') {
        this.applyPlace(this.pendingPlace);
        this.pendingPlace = null;
      } else {
        this.socket.emit('lobby:enter', { at: from === 'village' ? 'portal' : 'spawn' });
      }
    } else if (zoneId === 'duelArena') {
      if (this.pendingPlace) { this.applyPlace(this.pendingPlace); this.pendingPlace = null; }
    } else if (!Z.online) {
      if (this.room === 'lobby' || !this.coop.active) this.socket.emit('lobby:leave', { zone: zoneId });
      if (!this.inDuel) this.room = null;
      this.frozen = false;
      if (this.gotoPos) {
        const [x, , z] = this.gotoPos;
        const p = this.game.player;
        p.position.set(x + 2, this.game.physics.groundHeight(x + 2, z + 2), z + 2);
        this.game.cameraRig.snapTo(p.position, p.facing);
      }
      this.coop.onZoneLoaded(zoneId);
    }
    this.gotoPos = null;
    if (this.pendingAfterTravel && this.pendingAfterTravel !== zoneId) {
      const w = this.pendingAfterTravel;
      this.pendingAfterTravel = null;
      setTimeout(() => this.game.travel(w, true), 50);
    }
    this.requestSync();
    this.ui.refreshSelf();
  }

  onBeforeZoneLoad() {
    this.loadingZone = true;
  }

  // ------------------------------------------------------------------ Savaş olayları
  onHit(m) {
    const g = this.game;
    const victim = this.entityBySid(m.t);
    if (!victim) return;
    const pos = victim.position.clone().setY(victim.position.y + 1.3);
    if (m.t === this.sid) {
      g.player.pvpHurt(m.d, !!m.c, m.hp);
    } else {
      victim.hp = m.hp;
      victim.maxHp = m.mx;
      victim.barTime = 5;
      g.effects.blood(pos, 0x7a0a0a, m.c ? 12 : 7);
      g.effects.impact(pos, m.c ? 0xffb040 : 0xffe0b0, m.c ? 1.3 : 0.9);
      g.ui.floating.spawn(m.c ? `${m.d}!` : `${m.d}`, pos, m.a === this.sid ? (m.c ? 'crit' : 'normal') : 'shadow');
      if (m.a === this.sid) {
        g.hitStop(m.c ? 0.06 : 0.04);
        g.cameraRig.addShake(m.c ? 0.35 : 0.2);
        g.audio.play('hit', { volume: m.c ? 1 : 0.8 });
        if (!victim.dead && victim.view) victim.playAction('hit', 0.3);
      } else {
        g.audio.play('hit', { volume: 0.35 });
      }
    }
  }

  onDied(m) {
    const g = this.game;
    const killer = this.nameOf(m.by);
    if (m.t === this.sid) {
      g.player.pvpDie();
      if (m.respawnIn > 0) {
        this.respawnAt = performance.now() + m.respawnIn * 1000;
        this.ui.showRespawn(killer, m.respawnIn);
      }
    } else {
      const r = this.remotes.get(m.t);
      if (r) r.die();
      if (m.by === this.sid) g.ui.toast(`<b>${this.nameOf(m.t)}</b> alt edildi!`, 'boss', 3);
    }
  }

  onRespawn(m) {
    const g = this.game;
    const [x, y, z] = m.p;
    if (m.sid === this.sid) {
      this.respawnAt = 0;
      g.player.pvpRevive(new THREE.Vector3(x, y, z), 0);
      g.player.hp = m.hp;
      g.cameraRig.snapTo(g.player.position, 0);
      this.ui.hideRespawn();
      this.lastSent = null;
    } else {
      const r = this.remotes.get(m.sid);
      if (r) r.revive(x, g.physics.groundHeight(x, z), z, m.hp, m.mx);
    }
  }

  onMe(m) {
    if (!this.authoritative) return;
    const p = this.game.player;
    p.hp = m.hp;
    p.mp = m.mp;
  }

  onReward(r) {
    const g = this.game;
    const st = g.state;
    const before = st.level;
    Object.assign(st, r.char);
    g.stats.recompute();
    if (this.pvp) this.pvp.points = r.total;
    this.title = r.title;
    const parts = [];
    if (r.xp) parts.push(`+${r.xp} XP`);
    if (r.goldGain) parts.push(`+${r.goldGain} altın`);
    if (r.points) parts.push(`${r.points > 0 ? '+' : ''}${r.points} PvP puanı`);
    if (parts.length) g.ui.toast(`<b>${r.reason || 'Ödül'}</b><br>${parts.join(' · ')}${r.note ? `<br><span class="muted">${r.note}</span>` : ''}`, 'gold', 4.5);
    else if (r.note) g.ui.toast(r.note, 'warn', 5);
    if (st.level > before) g.events.emit('levelUp', st.level);
    this.lastSyncJson = ''; // sunucudaki değerler alındı; sıradaki senkron tutarlı
    this.ui.refreshSelf();
  }

  onDuelStart(d) {
    const g = this.game;
    this.duel = { ...d, fightAt: performance.now() + d.fightIn * 1000 };
    this.room = `duel:${d.id}`;
    this.frozen = true;
    g.ui.panels.close();
    g.ui.closeModals();
    this.ui.closeTransient();
    this.pendingPlace = { p: [d.you[0], 0, d.you[1], d.you[2]], players: [], opp: d.opp, dead: false };
    g.travel('duelArena', true);
    this.ui.duelCountdown(d.fightIn, d.opp);
  }

  onDuelEnd(r) {
    if (this.duel) this.duel.state = 'over';
    this.frozen = false;
    if (r.pvp) this.pvp = r.pvp;
    if (r.title) this.title = r.title;
    this.ui.duelResult(r, this.duel ? this.duel.opp : null);
  }

  // ------------------------------------------------------------------ Oyuncu eylemleri → sunucu
  onAction(anim, dur) {
    if ((!this.room && !this.coop.active) || !this.socket) return;
    this.socket.emit('act', { a: anim, d: r2(dur) });
  }

  onMelee(kind, facing) {
    if (!this.room || !this.socket || !this.pvpZone()) return;
    this.socket.emit('atk', { k: kind, f: r2(facing) });
  }

  onDodge(anim, dur) {
    if ((!this.room && !this.coop.active) || !this.socket) return;
    this.socket.emit('dodge');
    this.socket.emit('act', { a: anim, d: r2(dur) });
  }

  onSkillFired(id) {
    if ((!this.room && !this.coop.active) || !this.socket) return;
    const g = this.game;
    const p = g.player;
    const msg = { id, f: r2(p.facing) };
    if (id === 'phantomDash') msg.end = [r2(p.position.x), r2(p.position.z)];
    const lt = g.cameraRig.lockTarget;
    if (lt && lt.isRemote) msg.target = lt.sid;
    this.socket.emit('skill', msg, (res) => {
      if (res && !res.ok && res.reason === 'Mana yetersiz' && this.room) g.ui.toast('Mana yetersiz (sunucu)', 'warn', 2);
    });
    if (id === 'phantomDash') this.lastSent = null;
  }

  canCast(id) {
    if (!this.room) return true;
    if (id === 'shadowSummon') {
      this.game.ui.toast('Gölge Çağrısı şehirde, PvP alanında ve düelloda kullanılamaz.', 'warn', 3);
      return false;
    }
    if (!SKILLS[id]) return false;
    return true;
  }

  canUsePotion() {
    if (!this.room) return true;
    this.game.ui.toast(this.inDuel ? 'Düelloda iksir kullanılamaz.' : 'Şehirde ve PvP alanında can sunucu tarafından yönetilir; iksirler maceralarda kullanılır.', 'warn', 3);
    return false;
  }

  /** F: yakındaki oyuncunun profilini aç */
  nearestRemote(maxDist = 3.6) {
    const p = this.game.player.position;
    let best = null, bd = maxDist;
    for (const r of this.remotes.map.values()) {
      const d = Math.hypot(r.position.x - p.x, r.position.z - p.z);
      if (d < bd) { bd = d; best = r; }
    }
    return best;
  }

  interactNearest() {
    if (this.inDuel) return false;
    const r = this.nearestRemote();
    if (!r) return false;
    this.ui.openProfile(r.sid);
    return true;
  }

  // ------------------------------------------------------------------ Kayıt eşitleme
  requestSync(force = false) {
    if (!this.socket || !this.connected || this.syncing) { this.syncPending = true; return; }
    const now = performance.now();
    if (!force && now - this.lastSyncAt < 3500) { this.syncPending = true; return; }
    const g = this.game;
    const json = JSON.stringify(g.state);
    this.syncPending = false;
    if (json === this.lastSyncJson) return;
    this.syncing = true;
    this.lastSyncAt = now;
    this.socket.timeout(10000).emit('char:sync', { character: g.state }, (err, r) => {
      this.syncing = false;
      if (err || !r) { this.syncPending = true; return; }
      if (r.ok) { this.lastSyncJson = json; return; }
      if (r.retry) { this.syncPending = true; return; }
      console.warn('[online] kayıt reddedildi:', r.reason);
      if (r.character) this.adoptCharacter(r.character);
      g.ui.toast(`Sunucu kaydı reddetti (${r.reason}). Son geçerli kayıt yüklendi.`, 'danger', 6);
    });
  }

  /** Satıcıdan satın alma: sunucu fiyatı/altını/eşyayı belirler */
  buy(payload) {
    return new Promise((resolve) => {
      if (!this.socket || !this.connected) { resolve({ ok: false, reason: 'Sunucu bağlantısı yok' }); return; }
      const g = this.game;
      const json = JSON.stringify(g.state);
      const body = { ...payload };
      if (json !== this.lastSyncJson) body.character = g.state;
      this.socket.timeout(10000).emit('shop:buy', body, (err, r) => {
        if (err || !r) { resolve({ ok: false, reason: 'Zaman aşımı' }); return; }
        if (r.character) this.adoptCharacter(r.character);
        resolve(r);
      });
    });
  }

  emit(ev, data, ack) {
    if (!this.socket) return;
    if (ack) this.socket.timeout(8000).emit(ev, data, (err, r) => ack(err ? null : r));
    else this.socket.emit(ev, data);
  }

  // ------------------------------------------------------------------ Kare güncellemesi
  update(dt) {
    const g = this.game;
    const p = g.player;
    // düello sınırı (sunucuyla aynı yarıçap; gereksiz düzeltmeleri önler)
    if (this.inDuel && g.zoneId === 'duelArena') {
      const d = Math.hypot(p.position.x, p.position.z), lim = DUEL.r - 0.7;
      if (d > lim) { p.position.x *= lim / d; p.position.z *= lim / d; }
    }
    // konum gönderimi
    if ((this.room || this.coop.active) && this.connected && !this.loadingZone && !g.traveling) {
      this.sendT -= dt;
      if (this.sendT <= 0) {
        this.sendT = 1 / NET.clientSendRate;
        const a = !p.onGround ? 3 : p.speedNow > 4.2 ? 2 : p.speedNow > 0.4 ? 1 : 0;
        const msg = [r2(p.position.x), r2(p.position.y), r2(p.position.z), r2(p.facing), p.dead ? 0 : a];
        const L = this.lastSent;
        const now = performance.now();
        const changed = !L || Math.abs(L[0] - msg[0]) > 0.02 || Math.abs(L[2] - msg[2]) > 0.02 || Math.abs(L[1] - msg[1]) > 0.05 || Math.abs(L[3] - msg[3]) > 0.03 || L[4] !== msg[4];
        if (!p.dead && msg.every(Number.isFinite) && (changed || now - this.lastSentAt > 1000)) {
          this.socket.volatile.emit('m', msg);
          this.lastSent = msg;
          this.lastSentAt = now;
        }
      }
    }
    // kilitlenilen oyuncu artık saldırılabilir değilse kilidi bırak
    const lt = g.cameraRig.lockTarget;
    if (lt && lt.isRemote && (lt.dead || !this.remotes.map.has(lt.sid) || !this.pvpTargets().includes(lt))) g.cameraRig.lockTarget = null;
    const inPvpArea = (r) => this.inDuel || inFreePvp(r.position.x, r.position.z);
    this.remotes.update(dt, inPvpArea);
    this.coop.update(dt);
    // otomatik kayıt
    this.syncT -= dt;
    if (this.syncT <= 0) { this.syncT = 20; this.requestSync(); }
    if (this.syncPending && performance.now() - this.lastSyncAt > 3600) this.requestSync();
    this.ui.update(dt);
  }
}

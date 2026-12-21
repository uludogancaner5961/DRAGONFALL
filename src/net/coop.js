// Ortak PvE (parti) istemci tarafı. Sunucu: server/game/pve.js
//  - Partideyken bir PvE bölgesine/zindana girince sunucudaki ortak örneğe katılınır.
//  - "host" bu istemciyse canavar yapay zekâsı burada çalışır; doğanlar sunucuya kaydedilir,
//    konumlar 10 Hz yollanır, saldırı başlangıçları duyurulur.
//  - Diğer istemcilerde aynı canavarlar "kukla"dır: konumu host'tan alır, saldırıyı yerelde oynatır
//    (isabet yalnızca bu istemcinin oyuncusuna uygulanır).
//  - Hasar, ölüm, XP ve ganimet sunucudan gelir; yerel ödül verilmez.
import * as THREE from 'three';
import { DragonBoss } from '../bosses/dragonBoss.js';
import { MorvathBoss } from '../bosses/morvath.js';
import { ZONES, DUNGEONS } from '../config.js';

const SNAP_HZ = 10;
const r1 = (v) => Math.round(v * 10);
const r2 = (v) => Math.round(v * 100);

export class Coop {
  constructor(online) {
    this.online = online;
    this.game = online.game;
    this.party = null;
    this.active = false; // bu bölgede ortak örnekteyiz
    this.isHost = null; // null: katılım yanıtı bekleniyor
    this.mobs = new Map(); // netId -> canavar
    this.pre = []; // host olup olmadığımız belli olmadan doğanlar
    this.queue = [];
    this.seq = 0;
    this.frame = 0;
    this.snapT = 0;
    this.hudT = 0;
    this.members = 1;
  }

  get socket() { return this.online.socket; }
  get sid() { return this.online.sid; }
  get myRole() { return this.party?.members.find((m) => m.sid === this.sid)?.role || null; }
  isLeader() { return !!this.party && this.party.members.find((m) => m.sid === this.sid)?.id === this.party.leader; }
  roleOfSid(sid) { return this.party?.members.find((m) => m.sid === sid)?.role || null; }
  entity(sid) { return sid === this.sid ? this.game.player : this.online.remotes.get(sid); }

  /** Yapay zekânın hedefleyebileceği diğer parti üyeleri (aynı örnekteki uzak oyuncular) */
  targets() {
    const out = [];
    for (const r of this.online.remotes.map.values()) if (!r.dead) { r.role = this.roleOfSid(r.sid); out.push(r); }
    return out;
  }

  // ------------------------------------------------------------------ Parti durumu
  onParty(st) {
    const before = this.party?.id || null;
    this.party = st;
    const after = st?.id || null;
    this.online.ui.partyChanged?.();
    // partiye girdik/çıktık: bulunduğumuz PvE bölgesini yeni kipte yeniden kur
    const g = this.game;
    if (before !== after && g.started && !g.traveling && this.pveZone(g.zoneId)) setTimeout(() => this.reloadZone(), 300);
  }

  pveZone(z) { return !!ZONES[z] && !ZONES[z].online; }

  reloadZone() {
    const g = this.game;
    if (g.traveling || !g.started) return;
    g.travel(g.zoneId, false);
  }

  // ------------------------------------------------------------------ Örneğe katılma
  /** Bölge kurulmaya başlamadan: partideysek ortak kipe geç (doğanlar kaydedilmek üzere bekletilir) */
  onBeforeZoneLoad(zoneId) {
    this.leaveLocal();
    if (!this.party || !this.pveZone(zoneId) || !this.online.connected) return;
    this.active = true;
    this.isHost = null;
  }

  onZoneLoaded(zoneId) {
    if (!this.active) return;
    const g = this.game;
    const p = g.player.position;
    this.socket.timeout(8000).emit('pve:join', { zone: zoneId, dungeon: zoneId === 'dungeon' ? g.dungeonDefId || 'crypt' : null, p: [r2(p.x) / 100, r2(p.y) / 100, r2(p.z) / 100] }, (err, r) => {
      if (err || !r || !r.ok || this.game.zoneId !== zoneId) {
        if (r && !r.ok) console.warn('[coop] katılınamadı:', r.reason);
        this.fallbackSolo();
        return;
      }
      this.onJoined(r);
    });
  }

  /** Katılım başarısız: yerel (tek oyunculu) kipte devam et */
  fallbackSolo() {
    this.active = false;
    this.isHost = null;
    for (const e of this.pre) delete e.netPending;
    this.pre = [];
  }

  leaveLocal() {
    if (this.active && this.socket) this.socket.emit('pve:leave');
    this.active = false;
    this.isHost = null;
    this.mobs.clear();
    this.pre = [];
    this.queue = [];
  }

  onJoined(r) {
    const g = this.game;
    this.members = r.n || 1;
    for (const info of r.players || []) if (info.sid !== this.sid) this.online.remotes.add(info);
    if (r.host && r.fresh) {
      this.isHost = true;
      for (const e of this.pre) if (!e.dead) this.register(e);
      this.pre = [];
      this.flush();
    } else {
      // başkasının (ya da önceki) örneği: yereldeki canavarları kaldır, sunucudakileri kur
      this.isHost = false;
      const keep = new Map();
      for (const e of g.enemies.list) {
        if (e.isBoss && e.bossId !== 'morvath' && !e.dead) keep.set(e.bossId, e); // bölgenin kurduğu ejderha
        else if (!e.netId) { e.dead = true; e.removed = true; e.root.visible = false; }
      }
      this.pre = [];
      for (const info of r.mobs || []) this.addPuppet(info, keep);
      for (const b of keep.values()) if (!b.netId) { b.removed = true; b.dead = true; b.root.visible = false; }
      if (r.host) this.becomeHost();
    }
    if (r.d && g.dungeonRun) g.dungeonRun.applyNet(r.d, true);
    this.online.ui.partyChanged?.();
  }

  becomeHost() {
    const g = this.game;
    this.isHost = true;
    for (const e of this.mobs.values()) {
      if (e.dead) continue;
      e.puppet = false;
      if (e.isDragon) { if (e.mode === 'dormant' && e.netAwake) e.mode = 'ground'; }
      else if (e.state !== 'dormant') { e.target = null; e.setState(e.netPos?.st >= 1 ? 'chase' : 'idle'); }
    }
    // doğma noktalarını devral: eksik canavarlar yeniden doğsun
    for (const sp of g.enemies.spawners) {
      const near = [...this.mobs.values()].filter((e) => !e.dead && !e.spawner && !e.isBoss && e.type === sp.type && Math.hypot(e.position.x - sp.pos[0], e.position.z - sp.pos[1]) < sp.radius + 12);
      for (const e of near.slice(0, sp.count)) e.spawner = sp;
      sp.alive = Math.min(sp.count, near.length);
      sp.timers = [];
      for (let i = sp.alive; i < sp.count; i++) if (sp.respawn > 0 && !sp.once) sp.timers.push(sp.respawn * (0.5 + Math.random() * 0.5));
    }
    g.ui.toast('Ortak bölgenin yönetimi sana geçti (host).', 'info', 3);
  }

  // ------------------------------------------------------------------ Host: kayıt, anlık görüntü, saldırı
  /** EnemyManager her doğan/eklenen canavar için çağırır */
  onSpawned(e) {
    if (e.puppet || e.netId) return;
    if (this.isHost === true) this.register(e);
    else if (this.isHost === null) { e.netPending = true; this.pre.push(e); }
  }

  register(e) {
    delete e.netPending;
    e.netId = `${this.sid}.${++this.seq}`;
    this.mobs.set(e.netId, e);
    const p = e.position;
    const info = { i: e.netId, x: r2(p.x) / 100, y: r2(p.y) / 100, z: r2(p.z) / 100, r: r2(e.facing) / 100 };
    if (e.isBoss) info.b = e.bossId;
    else Object.assign(info, { t: e.type, l: e.level, e: e.isElite ? 1 : 0, mi: e.miniBoss ? 1 : 0, n: e.named || undefined });
    this.queue.push(info);
  }

  flush() {
    if (!this.queue.length || !this.socket) return;
    const batch = this.queue.splice(0, 40);
    this.socket.timeout(8000).emit('pve:spawn', batch, (err, res) => {
      if (err || !Array.isArray(res)) return;
      const okIds = new Set(res.map((x) => x[0]));
      for (const [id, hp, mx, dm] of res) {
        const e = this.mobs.get(id);
        if (!e) continue;
        e.hp = hp; e.maxHp = mx;
        if (dm && dm !== 1) e.dmg = Math.round(e.dmg * dm);
      }
      // sunucunun reddettiği (sınır/bekleme) canavarlar bu örnekte yok
      for (const b of batch) if (!okIds.has(b.i)) { const e = this.mobs.get(b.i); if (e) { e.dead = true; e.removed = true; e.root.visible = false; this.mobs.delete(b.i); } }
    });
  }

  onMobAttack(e, name, opts = {}) {
    if (!this.isHost || !e.netId) return;
    const t = e.target;
    const tsid = !t ? 0 : t === this.game.player ? this.sid : t.sid || 0;
    this.socket?.emit('pve:a', { i: e.netId, n: name, t: tsid, o: opts.dash || opts.counter ? 1 : 0 });
  }

  sendSnapshots() {
    const arr = [];
    for (const e of this.mobs.values()) {
      if (e.dead || e.puppet) continue;
      const p = e.position;
      const st = e.state === 'attack' || e.state === 'hit' ? 3 : e.airPhase ? 2 : e.state === 'idle' || e.state === 'patrol' || e.state === 'dormant' ? 0 : 1;
      const row = [e.netId, r1(p.x), r1(p.y), r1(p.z), r2(e.facing), st];
      if (e.isDragon) {
        const P = e.view.p || {};
        row[5] = e.mode === 'air' ? 1 : e.mode === 'dormant' ? 0 : 2;
        row.push(r2(P.bodyRoll || 0), r2(P.bodyPitch || 0), r2(P.glide || 0));
      }
      const key = row.join(',');
      if (e._lastSnap === key && performance.now() - (e._lastSnapAt || 0) < 1500) continue;
      e._lastSnap = key; e._lastSnapAt = performance.now();
      arr.push(row);
    }
    if (arr.length) this.socket.volatile.emit('pve:s', arr);
  }

  // ------------------------------------------------------------------ Kuklalar
  addPuppet(info, keep = new Map()) {
    const g = this.game;
    if (this.mobs.has(info.i)) return;
    const pos = new THREE.Vector3(info.x, info.y, info.z);
    let e;
    if (info.b === 'vyrax' || info.b === 'astragon') {
      e = keep.get(info.b) || g.enemies.add(new DragonBoss(g, info.b, pos));
      keep.delete(info.b);
    } else if (info.b === 'morvath') {
      const D = DUNGEONS[g.dungeonDefId] || DUNGEONS.crypt;
      e = g.enemies.add(new MorvathBoss(g, pos, info.l, D.boss));
      e.facing = info.r || 0;
      if (g.dungeonRun) g.dungeonRun.boss = e;
      if (!g.bossFight) g.startBossFight(e);
    } else {
      e = g.enemies.spawn(info.t, pos, { level: info.l, elite: !!info.e, force: true, named: info.n || null, puppet: true });
      if (!e) return;
      e.noRespawn = true;
      e.miniBoss = !!info.mi;
      if (info.mi) e.addEliteAura?.();
      e.dmg = Math.round(e.dmg * (info.dm || 1));
    }
    e.puppet = true;
    e.netId = info.i;
    e.hp = info.hp;
    e.maxHp = info.mx;
    e.netPos = { x: info.x, y: info.y, z: info.z, r: info.r || 0, st: 1 };
    if (!e.isDragon && e.state !== 'dormant') e.setState('chase');
    this.mobs.set(info.i, e);
    return e;
  }

  onSnap(arr) {
    for (const row of arr) {
      const e = this.mobs.get(row[0]);
      if (!e || !e.puppet) continue;
      const n = (e.netPos ||= {});
      n.x = row[1] / 10; n.y = row[2] / 10; n.z = row[3] / 10; n.r = row[4] / 100; n.st = row[5];
      if (row.length > 6) { n.roll = row[6] / 100; n.pitch = row[7] / 100; n.glide = row[8] / 100; }
      if (e.isDragon && n.st > 0 && e.mode === 'dormant') this.awakenPuppet(e);
    }
  }

  onAct(m) {
    const e = this.mobs.get(m.i);
    if (!e || !e.puppet || e.dead) return;
    e.target = this.entity(m.t) || this.game.player;
    if ((e.mode === 'dormant' || e.state === 'dormant') && m.n !== 'roar') this.awakenPuppet(e);
    e.netAttack(m.n, { dash: !!m.o, counter: !!m.o });
  }

  /** Başka bir üye bossu uyandırdı: kukla savaşa girer (yakındaysak boss çubuğu) */
  awakenPuppet(e) {
    const g = this.game;
    e.netAwake = true;
    if (e.isDragon) { if (e.mode === 'dormant') e.mode = 'ground'; }
    else if (e.state === 'dormant') e.setState('chase');
    if (!g.bossFight && e.position.distanceTo(g.player.position) < 120) {
      g.bossFight = e;
      g.ui.hud.bossBar(e);
      g.audio.music(e.B?.music || 'boss');
    }
  }

  /** Kukla boss yerel tetikleyiciyle uyandı → host'taki asıl bossu uyandır */
  requestWake(e) {
    if (e.netId) this.socket?.emit('pve:w', { i: e.netId });
  }

  onWake(m) {
    const e = this.mobs.get(m.i);
    const g = this.game;
    if (!e || e.dead || e.puppet) return;
    if (e.isDragon ? e.mode === 'dormant' : e.state === 'dormant') {
      e.wake();
      if (!g.bossFight) { g.bossFight = e; g.ui.hud.bossBar(e); g.audio.music(e.B?.music || 'boss'); }
    }
  }

  onHost(m) {
    if (m.sid === this.sid) {
      for (const info of m.mobs || []) if (!this.mobs.has(info.i)) this.addPuppet(info);
      this.becomeHost();
    } else this.isHost = false;
  }

  // ------------------------------------------------------------------ Hasar (tüm üyeler)
  /** Combat.hitEnemy ortak canavarlar için buraya yönlendirir: hasarı sunucu hesaplar */
  hit(e, dmg, opts, hitPos) {
    const g = this.game;
    const p = g.player.position;
    const dist = Math.hypot(e.position.x - p.x, e.position.z - p.z) - e.radius;
    const k = opts.source === 'shadow' ? 'h' : opts.dot ? 'd' : dist > 5 ? 's' : 'm';
    const kd = opts.knockDir;
    this.socket?.emit('pve:h', {
      i: e.netId, a: dmg.atk || 0, g: dmg.mag || 0, b: dmg.critBonus || 0, w: this.frame, k,
      st: opts.stagger || 0, kb: opts.knockback || 0, f: kd ? Math.atan2(kd.x, kd.z) : 0, nm: opts.noMiss ? 1 : 0,
    });
    // anında his: kıvılcım + ses (sayı ve kan sunucu yanıtıyla)
    if (k !== 'h' && k !== 'd') g.effects.impact(hitPos, 0xffe0b0, 0.7);
  }

  dot(e, dps, dur) {
    const now = performance.now();
    if ((e._dotUntil || 0) > now) return; // aynı yanma süresince bir kez
    e._dotUntil = now + dur * 1000;
    const mag = Math.min(5, (dps / Math.max(1, this.game.stats.derived.magic)) * dur);
    this.socket?.emit('pve:h', { i: e.netId, a: 0, g: mag, w: ++this.frame, k: 'd', nm: 1 });
  }

  onHp(m) {
    const g = this.game;
    const e = this.mobs.get(m.i);
    if (!e || e.dead) return;
    e.hp = m.hp;
    e.barTime = 6;
    const pos = e.position.clone().setY(e.position.y + e.height * 0.6);
    const mine = m.by === this.sid;
    if (m.ms) { g.ui.floating.spawn('ISKA', pos, 'dodge'); return; }
    e.flashT = 0.14;
    e.lastHitBy = mine ? 'player' : 'ally';
    if (e.bleeds !== false) g.effects.blood(pos, e.bloodColor ?? 0x6a0d10, m.c ? 12 : 6);
    g.ui.floating.spawn(m.c ? `${m.d}!` : `${m.d}`, pos, mine ? (m.c ? 'crit' : 'normal') : 'shadow');
    if (mine) {
      g.hitStop(m.c ? 0.06 : 0.035);
      g.cameraRig.addShake(m.c ? 0.4 : 0.2);
      g.audio.play(e.sound === 'bone' ? 'hitBone' : 'hit', { volume: m.c ? 1 : 0.8 });
      const ls = g.stats.derived.lifesteal;
      if (ls > 0) g.player.heal(m.d * ls, true);
    }
    // host: sersemleme/geri itme/denge ve saldırana yönelme
    if (this.isHost && !e.puppet && e.onDamaged) {
      const f = m.f || 0;
      const by = this.entity(m.by);
      if (!mine && by && (e.state === 'idle' || e.state === 'patrol')) e.target = by;
      e.onDamaged(m.d, { stagger: m.st, knockback: m.kb, knockDir: new THREE.Vector3(Math.sin(f), 0, Math.cos(f)), source: 'player' });
    }
  }

  onDie(m) {
    const e = this.mobs.get(m.i);
    if (!e) return;
    this.mobs.delete(m.i);
    if (e.dead) return;
    const mine = (m.el || []).includes(this.sid);
    e.netEligible = mine;
    e.hp = 0;
    e.die({ source: mine ? 'player' : 'remote' });
  }

  onReward(r) {
    const g = this.game;
    const st = g.state;
    if (r.xp > 0) g.stats.addXP(r.xp);
    if (r.gold > 0) st.gold += r.gold;
    for (const it of r.items || []) g.inventory.add(it, true);
    st.gv = r.gv;
    const parts = [];
    if (r.xp) parts.push(`+${r.xp} XP`);
    if (r.gold) parts.push(`+${r.gold} altın`);
    const eq = (r.items || []).filter((it) => it.kind === 'equip');
    if (eq.length) parts.push(eq.map((it) => it.name).join(', '));
    else if ((r.items || []).length) parts.push(`${r.items.length} ganimet`);
    const at = g.player.position.clone().setY(g.player.position.y + 2.4);
    if (r.dungeon) g.dungeonRun?.showCoopReward(r);
    else if (r.reason) g.ui.toast(`<b>${r.reason}</b><br>${parts.join(' · ')}${r.kill ? ` <span class="muted">(pay %${r.kill.share})</span>` : ''}`, 'gold', 5);
    else if (r.xp) g.ui.floating.spawn(`+${r.xp} XP${r.gold ? ` · ${r.gold}🪙` : ''}`, at, 'xp');
    if (eq.length && !r.reason && !r.dungeon) g.ui.toast(`Ganimet: ${eq.map((it) => it.name).join(', ')}`, 'quest', 3);
    if (r.note) g.ui.toast(r.note, 'warn', 4);
    this.online.lastSyncJson = '';
    this.online.ui.refreshSelf?.();
    if (g.ui.panels.current === 'inventory') g.ui.panels.refresh();
  }

  dungeonEvent(m) { if (this.active && this.isHost) this.socket?.emit('pve:ev', m); }

  // ------------------------------------------------------------------ Kare
  update(dt) {
    const g = this.game;
    this.frame++;
    if (this.party && this.online.connected) {
      this.hudT -= dt;
      if (this.hudT <= 0) {
        this.hudT = 0.5;
        const p = g.player;
        this.socket.volatile.emit('pve:hud', [Math.round(p.hp), Math.round(p.maxHp), Math.round(p.mp), Math.round(p.maxMp)]);
      }
    }
    if (!this.active) return;
    if (this.isHost) {
      this.flush();
      this.snapT -= dt;
      if (this.snapT <= 0) { this.snapT = 1 / SNAP_HZ; this.sendSnapshots(); }
    }
    // destek rolündeki üyeler yakındaki parti üyelerini iyileştirir (her istemci kendine uygular)
    const p = g.player;
    if (!p.dead && p.hp < p.maxHp) {
      for (const r of this.online.remotes.map.values()) {
        if (r.dead || this.roleOfSid(r.sid) !== 'support') continue;
        if (Math.hypot(r.position.x - p.position.x, r.position.z - p.position.z) < 15) { p.heal(p.maxHp * 0.015 * dt, true); break; }
      }
    }
  }

  /** Oyuncu ortak bir canavardan hasar aldı: sunucu "savaşta" saysın (ödül hakkı) */
  onHurt() {
    const now = performance.now();
    if (this.active && now - (this._hurtAt || 0) > 2000) { this._hurtAt = now; this.socket?.emit('pve:hurt'); }
  }

  /** Tank rolü: canavarlardan alınan hasar −%15 */
  incomingMult() { return this.active && this.myRole === 'tank' ? 0.85 : 1; }
}

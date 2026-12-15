// Diğer oyuncuların sahnedeki temsili: şövalye modeli (oyuncuya özel pelerin rengi,
// silah nadirlik görünümü, PvP aurası), ~120 ms gecikmeli ara değerleme (akıcı hareket),
// eylem animasyonları, isim/seviye/unvan etiketi, PvP can çubuğu ve yeteneklerin
// YALNIZCA GÖRSEL efektleri. Hasar ve can değerleri sunucudan gelir.
import * as THREE from 'three';
import { createKnight } from '../player/playerModel.js';
import { SKILLS } from '../config.js';
import { COSMETICS } from '../shared/rules.js';
import { lerpAngle, clamp, rand, disposeObject } from '../core/utils.js';

const INTERP_DELAY = 120; // ms
const CAPES = [0x5c0f18, 0x14244a, 0x163a24, 0x3a1450, 0x4a3410, 0x0f3a3a, 0x3a3a40, 0x5a1a40];
const ANIM_CODE = ['idle', 'walk', 'run', 'fall'];
const _v = new THREE.Vector3();

function hashName(s) {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return h >>> 0;
}

const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

export class RemotePlayer {
  constructor(game, info, layer) {
    this.game = game;
    this.isRemote = true;
    this.sid = info.sid;
    this.name = info.name;
    this.level = info.level;
    this.title = info.title;
    this.status = info.status;
    this.hp = info.hp;
    this.maxHp = info.maxHp;
    this.dead = !!info.dead;
    this.targetable = true;
    this.radius = 0.42;
    this.height = 1.85;
    this.lockHeight = 1.6;
    this.position = new THREE.Vector3(info.p[0], info.p[1], info.p[2]);
    this.facing = info.p[3] || 0;
    this.samples = [];
    this.anim = 0;
    this.actionUntil = 0;
    this.barTime = 0;
    this.channel = null;

    this.view = createKnight();
    this.view.capeMat.color.setHex(CAPES[hashName(info.name) % CAPES.length]);
    this.view.setWeaponLook(info.weapon || 'common');
    this.weaponRarity = info.weapon;
    this.root = new THREE.Group();
    this.root.add(this.view.root);
    this.root.position.copy(this.position);
    this.root.rotation.y = this.facing;
    game.scene.add(this.root);
    this.setAura(info.aura);
    if (this.dead) this.view.play('death', { duration: 0.01, once: true, hold: true });

    // etiket
    const el = document.createElement('div');
    el.className = 'np-label';
    el.innerHTML = '<div class="np-title"></div><div class="np-name"></div><div class="np-hp"><i></i></div>';
    layer.appendChild(el);
    this.label = el;
    this.refreshLabel();
  }

  setAura(color) {
    if (this.aura) { this.root.remove(this.aura); this.aura.geometry.dispose(); this.aura.material.dispose(); this.aura = null; }
    this.auraColor = color || 0;
    if (!color) return;
    const ring = new THREE.Mesh(new THREE.RingGeometry(0.55, 0.85, 32), new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.55, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide }));
    ring.rotation.x = -Math.PI / 2;
    ring.position.y = 0.05;
    this.root.add(ring);
    this.aura = ring;
  }

  refreshLabel() {
    const el = this.label;
    el.querySelector('.np-title').textContent = this.title || '';
    el.querySelector('.np-name').innerHTML = `${esc(this.name)} <span>Sv ${this.level}</span>`;
    el.classList.toggle('duel', this.status === 'duel');
  }

  applyInfo(info) {
    if (info.level !== this.level || info.title !== this.title || info.status !== this.status) {
      this.level = info.level; this.title = info.title; this.status = info.status;
      this.refreshLabel();
    }
    if (info.weapon && info.weapon !== this.weaponRarity) { this.weaponRarity = info.weapon; this.view.setWeaponLook(info.weapon); }
    if ((info.aura || 0) !== this.auraColor) this.setAura(info.aura);
    if (info.maxHp) this.maxHp = info.maxHp;
    if (info.hp != null) this.hp = info.hp;
  }

  pushSample(t, x, y, z, r, a) {
    const s = this.samples;
    s.push({ t, x, y, z, r, a });
    if (s.length > 20) s.shift();
  }

  snap(x, y, z, r) {
    this.samples.length = 0;
    this.position.set(x, y, z);
    if (r != null) this.facing = r;
  }

  playAction(anim, dur) {
    if (this.dead) return;
    this.view.play(anim, { duration: dur, once: true });
    this.actionUntil = performance.now() + dur * 1000;
  }

  die() {
    this.dead = true;
    this.hp = 0;
    this.channel = null;
    this.view.play('death', { duration: 1.4, once: true, hold: true });
  }

  revive(x, y, z, hp, max) {
    this.dead = false;
    this.hp = hp; this.maxHp = max || this.maxHp;
    this.snap(x, y, z);
    this.view.play('idle');
    this.game.effects.pillar(this.position.clone(), 0x9fd8ff, 1.2, 6, 1);
  }

  update(dt, now, camPos, showHp, W, H) {
    const g = this.game;
    // ara değerleme: (şimdi - gecikme) anındaki konum
    const rt = now - INTERP_DELAY;
    const s = this.samples;
    let tx = this.position.x, ty = this.position.y, tz = this.position.z, tr = this.facing, ta = this.anim;
    if (s.length) {
      let i = s.length - 1;
      while (i > 0 && s[i - 1].t > rt) i--;
      const b = s[i], a = i > 0 ? s[i - 1] : null;
      if (a && rt < b.t && rt >= a.t) {
        const k = (rt - a.t) / Math.max(1, b.t - a.t);
        tx = a.x + (b.x - a.x) * k; ty = a.y + (b.y - a.y) * k; tz = a.z + (b.z - a.z) * k;
        tr = lerpAngle(a.r, b.r, k);
        ta = b.a;
      } else {
        tx = b.x; ty = b.y; tz = b.z; tr = b.r; ta = b.a;
      }
    }
    const px = this.position.x, pz = this.position.z;
    // büyük sıçramada (ışınlanma/düzeltme) yumuşatma yapma
    if (Math.hypot(tx - px, tz - pz) > 12) this.position.set(tx, ty, tz);
    else this.position.lerp(_v.set(tx, ty, tz), 1 - Math.exp(-dt * 18));
    const speed = dt > 0 ? Math.hypot(this.position.x - px, this.position.z - pz) / dt : 0;
    this.facing = lerpAngle(this.facing, tr, 1 - Math.exp(-dt * 14));
    this.anim = ta;
    this.root.position.copy(this.position);
    this.root.rotation.y = this.facing;

    // animasyon (eylem sürerken hareket animasyonu bastırılır)
    const dist = camPos.distanceTo(this.position);
    if (!this.dead && now > this.actionUntil) {
      const st = ANIM_CODE[ta] || 'idle';
      if (st === 'fall') this.view.play('fall');
      else if (speed > 4.2 || (st === 'run' && speed > 1)) this.view.play('run', { speed: clamp(speed / 7.2, 0.7, 1.4) });
      else if (speed > 0.4) this.view.play('walk', { speed: clamp(speed / 2.6, 0.6, 1.6) });
      else this.view.play('idle');
    }
    // uzaktakileri seyrek güncelle (performans)
    this._acc = (this._acc || 0) + dt;
    const every = dist > 45 ? 0.2 : dist > 22 ? 0.05 : 0;
    if (this._acc >= every) {
      this.view.update(this._acc, { speed, airborne: ta === 3 });
      this._acc = 0;
    }
    this.root.visible = dist < g.preset.drawDistance + 20;
    if (this.aura) {
      this.aura.material.opacity = 0.4 + Math.sin(now / 300) * 0.15;
      if (dist < 30 && Math.random() < dt * 8 * g.effects.quality) {
        const c = new THREE.Color(this.auraColor);
        const a = Math.random() * Math.PI * 2;
        g.effects.add.spawn(this.position.x + Math.cos(a) * 0.6, this.position.y + 0.1, this.position.z + Math.sin(a) * 0.6, 0, rand(0.6, 1.4), 0, c.r * 1.6, c.g * 1.6, c.b * 1.6, rand(0.06, 0.12), rand(0.6, 1), -0.1, 0.5, 0);
      }
    }
    if (this.channel) this.updateChannel(dt, now);
    this.barTime = Math.max(0, this.barTime - dt);

    // etiket
    const el = this.label;
    _v.copy(this.position).setY(this.position.y + 2.25);
    _v.project(g.camera);
    const vis = this.root.visible && dist < 48 && _v.z < 1 && Math.abs(_v.x) < 1.2 && Math.abs(_v.y) < 1.2;
    if (vis !== this._labelVis) { el.style.display = vis ? 'block' : 'none'; this._labelVis = vis; }
    if (vis) {
      const x = (_v.x * 0.5 + 0.5) * W, y = (-_v.y * 0.5 + 0.5) * H;
      const sc = clamp(1.25 - dist / 60, 0.6, 1.1);
      el.style.transform = `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px) translate(-50%, -100%) scale(${sc.toFixed(2)})`;
      const hpOn = (showHp || this.barTime > 0) && !this.dead;
      if (hpOn !== this._hpOn) { el.classList.toggle('hp-on', hpOn); this._hpOn = hpOn; }
      if (hpOn) {
        const f = clamp(this.hp / Math.max(1, this.maxHp), 0, 1).toFixed(3);
        if (f !== this._hpF) { el.lastChild.firstChild.style.transform = `scaleX(${f})`; this._hpF = f; }
      }
      el.classList.toggle('dead', this.dead);
    }
  }

  // ------------------------------------------------------------------ Yetenek görselleri
  skillFx(m) {
    const g = this.game;
    const id = m.id;
    const lv = m.lv || 1;
    const sc = SKILLS[id] ? SKILLS[id].scale(lv) : {};
    const f = Number.isFinite(m.f) ? m.f : this.facing;
    this.facing = f;
    const dir = new THREE.Vector3(Math.sin(f), 0, Math.cos(f));
    const chest = this.position.clone().setY(this.position.y + 1.2);
    switch (id) {
      case 'shadowSlash': {
        const start = chest.clone().addScaledVector(dir, 1.0);
        start.y -= 0.2;
        g.effects.flash(start, 0x8a5cff, 20, 0.3, 10);
        g.audio.play('shadow', { volume: 0.6 });
        g.projectiles.spawn({ pos: start, dir, speed: 24, radius: 1.7, life: 0.75, owner: 'fx', color: 0x7a4cff, kind: 'crescent', size: 2.1 + lv * 0.15, pierce: true, explodeOnGround: false });
        break;
      }
      case 'flameBurst': {
        const r = sc.radius || 5;
        const pos = this.position.clone();
        g.effects.shockwave(pos, 0xff7a2a, r, 0.5);
        g.effects.groundBurst(pos, 0xff5010, r, 0.5);
        g.effects.sphereBurst(pos.clone().setY(pos.y + 1), 0xff6a20, r * 0.8, 0.45);
        g.effects.flash(pos.clone().setY(pos.y + 1.5), 0xff6a20, 60, 0.5, r * 4);
        g.audio.play('fire', { volume: 0.7 });
        break;
      }
      case 'phantomDash': {
        const from = this.position.clone();
        if (m.end) {
          const to = new THREE.Vector3(m.end[0], from.y, m.end[1]);
          for (let i = 0; i <= 10; i++) {
            const q = from.clone().lerp(to, i / 10);
            q.y += 1;
            g.effects.magic(q, 0x9fd8ff, 4, 0.6, 0.35, 0.5, 0.5);
          }
          g.effects.flash(to.clone().setY(to.y + 1), 0x9fd8ff, 30, 0.3, 10);
          this.snap(to.x, to.y, to.z);
        }
        g.audio.play('dash', { volume: 0.6 });
        break;
      }
      case 'lightningStrike': {
        const pts = [];
        for (const sid of m.targets || []) {
          const t = g.online && g.online.entityBySid(sid);
          if (t) pts.push(t.position.clone());
        }
        if (!pts.length && m.point) pts.push(new THREE.Vector3(m.point[0], this.position.y, m.point[1]));
        pts.forEach((p, i) => {
          setTimeout(() => {
            const top = p.clone().add(new THREE.Vector3(rand(-2, 2), 22, rand(-2, 2)));
            g.effects.lightning(top, p, 0x9fd8ff, 0.35, 0.08);
            g.effects.shockwave(p, 0x9fd8ff, 3, 0.35);
            g.effects.sparks(p.clone().setY(p.y + 0.5), 0xbfe8ff, 20, 9);
            g.audio.play('thunder', { volume: 0.6 });
          }, i * 120);
        });
        break;
      }
      case 'dragonsWrath':
        this.channel = { until: performance.now() + 2200 };
        g.audio.play('breath', { volume: 0.6 });
        break;
      default: break;
    }
  }

  updateChannel(dt, now) {
    if (now > this.channel.until || this.dead) { this.channel = null; return; }
    const g = this.game;
    const f = this.facing;
    const mouth = this.position.clone().setY(this.position.y + 1.4).add(new THREE.Vector3(Math.sin(f) * 0.9, 0, Math.cos(f) * 0.9));
    const n = Math.ceil(10 * g.effects.quality);
    for (let i = 0; i < n; i++) {
      const a = f + rand(-0.36, 0.36);
      const sp = rand(14, 24);
      const c = Math.random();
      g.effects.add.spawn(mouth.x, mouth.y, mouth.z, Math.sin(a) * sp, rand(-1, 1.5), Math.cos(a) * sp, 1.3, 0.2 + c * 0.45, 0.12 + c * 0.15, rand(0.3, 0.6), rand(0.35, 0.6), -1, 1.5, 1.2);
    }
  }

  takeDamage() { /* yerel hasar yok: sunucu yetkili */ }

  dispose() {
    this.label.remove();
    this.game.scene.remove(this.root);
    disposeObject(this.root);
  }
}

export class RemotePlayers {
  constructor(game) {
    this.game = game;
    this.map = new Map();
    this.layer = document.createElement('div');
    this.layer.id = 'np-layer';
    document.getElementById('hud').appendChild(this.layer);
  }

  get list() {
    return [...this.map.values()];
  }

  get(sid) {
    return this.map.get(sid);
  }

  add(info) {
    const ex = this.map.get(info.sid);
    if (ex) { ex.applyInfo(info); ex.snap(info.p[0], info.p[1], info.p[2], info.p[3]); if (info.dead && !ex.dead) ex.die(); return ex; }
    const r = new RemotePlayer(this.game, info, this.layer);
    this.map.set(info.sid, r);
    return r;
  }

  remove(sid) {
    const r = this.map.get(sid);
    if (!r) return;
    r.dispose();
    this.map.delete(sid);
  }

  clear() {
    for (const r of this.map.values()) r.dispose();
    this.map.clear();
  }

  /** Sunucu anlık görüntüsü: [sid, x*10, y*10, z*10, açı*100, anim] */
  snapshot(arr, mySid) {
    const t = performance.now();
    for (const row of arr) {
      if (row[0] === mySid) continue;
      const r = this.map.get(row[0]);
      if (r) r.pushSample(t, row[1] / 10, row[2] / 10, row[3] / 10, row[4] / 100, row[5]);
    }
  }

  update(dt, showHpFn) {
    if (!this.map.size) return;
    const g = this.game;
    const now = performance.now();
    const cam = g.camera.position;
    const W = innerWidth, H = innerHeight;
    for (const r of this.map.values()) r.update(dt, now, cam, showHpFn(r), W, H);
  }
}

export { COSMETICS };

// HUD: can/mana/xp barları, yetenek çubuğu, mini harita, görev takibi,
// boss barı, düşman barları, kilit hedefi, istemler, bildirimler, banner'lar.
import * as THREE from 'three';
import { SKILLS, QUESTS, ZONES, RARITIES, RARITY_INDEX, PROGRESSION } from '../config.js';
import { FloatingText } from './floating.js';
import { icon } from './icons.js';
import { formatNum } from '../core/utils.js';

const $ = (id) => document.getElementById(id);
const _v = new THREE.Vector3();

export class HUD {
  constructor(ui) {
    this.ui = ui;
    this.game = ui.game;
    this.el = {
      hud: $('hud'), level: $('hud-level'), status: $('hud-status'), hp: $('hp-fill'), hpGhost: $('hp-ghost'), hpText: $('hp-text'),
      mp: $('mp-fill'), mpText: $('mp-text'), xp: $('xp-fill'), xpStrip: $('xp-strip-fill'), gold: $('gold-text'), zone: $('zone-label'),
      quest: $('quest-tracker'), boss: $('boss-bar'), bossName: $('boss-name'), bossTitle: $('boss-title'), bossFill: $('boss-fill'), bossGhost: $('boss-ghost'),
      skillbar: $('skillbar'), prompt: $('interact-prompt'), extract: $('extract-prompt'), extractSub: $('extract-sub'), toasts: $('toasts'),
      banner: $('zone-banner'), ebars: $('enemy-bars'), reticle: $('lock-reticle'), fps: $('fps'), objective: $('objective'),
      points: $('points-badge'), hurt: $('hurt-flash'), minimap: $('minimap'), north: document.querySelector('.mm-north'),
    };
    this.mm = this.el.minimap.getContext('2d');
    this.floating = new FloatingText($('damage-layer'), this.game.camera);
    this.ebarPool = [];
    this.cache = {};
    this.hurtK = 0;
    this.lockHint = document.createElement('div');
    this.lockHint.id = 'lock-hint';
    this.lockHint.className = 'hidden';
    this.lockHint.textContent = 'Kamerayı kontrol etmek için tıkla';
    this.el.hud.appendChild(this.lockHint);
    this.buildSkillbar();
    this.el.points.addEventListener('click', () => this.ui.openPanel(this.game.state.statPoints > 0 ? 'character' : 'skills'));
  }

  show(v) {
    this.el.hud.classList.toggle('hidden', !v);
  }

  buildSkillbar() {
    const s = (cls, key, inner, extra = '') => `<div class="slot ${cls}" ${extra}><span class="key">${key}</span>${inner}<div class="cd"></div><div class="cdtext"></div></div>`;
    this.el.skillbar.innerHTML = [
      s('mouse', 'LMB', icon('sword', '#e8dcc0')),
      s('mouse', 'RMB', icon('heavy', '#ffb060')),
      '<div class="slot-sep"></div>',
      s('skill', 'Q', '', 'data-slot="0"'),
      s('skill', 'E', '', 'data-slot="1"'),
      s('skill', 'R', '', 'data-slot="2"'),
      '<div class="slot-sep"></div>',
      s('small dodgeS', 'SHIFT', icon('dodge', '#9fd8ff')),
      s('small potHp', '1', icon('potion', '#ff5050') + '<span class="cnt"></span>'),
      s('small potMp', '2', icon('potion', '#5090ff') + '<span class="cnt"></span>'),
    ].join('');
    this.skillSlots = [...this.el.skillbar.querySelectorAll('.slot.skill')];
    this.dodgeSlot = this.el.skillbar.querySelector('.dodgeS');
    this.potHp = this.el.skillbar.querySelector('.potHp');
    this.potMp = this.el.skillbar.querySelector('.potMp');
    this.refreshSkillIcons();
  }

  refreshSkillIcons() {
    const st = this.game.state;
    this.skillSlots.forEach((el, i) => {
      const id = st.slots[i];
      const learned = id && st.skills[id] > 0;
      const keep = [...el.children].filter((c) => c.classList.contains('key') || c.classList.contains('cd') || c.classList.contains('cdtext'));
      el.innerHTML = '';
      keep.forEach((c) => el.appendChild(c));
      if (learned) {
        el.insertAdjacentHTML('beforeend', icon(id, SKILLS[id].color) + `<span class="cost">${SKILLS[id].mana}</span>`);
        el.classList.remove('empty');
        el.title = SKILLS[id].tr;
      } else {
        el.insertAdjacentHTML('beforeend', icon('lock', '#555'));
        el.classList.add('empty');
        el.title = 'Boş slot';
      }
    });
    // mobil düğmeler
    document.querySelectorAll('.mb.sk').forEach((b, i) => {
      const id = st.slots[i];
      b.style.color = id && st.skills[id] ? SKILLS[id].color : '#666';
    });
  }

  setCache(key, val, fn) {
    if (this.cache[key] !== val) { this.cache[key] = val; fn(val); }
  }

  update(dt) {
    const g = this.game;
    const st = g.state;
    const p = g.player;
    const d = g.stats.derived;
    const W = window.innerWidth, H = window.innerHeight;
    if (p) {
      const hpP = Math.max(0, p.hp / d.maxHp);
      this.setCache('hp', hpP.toFixed(3), () => { this.el.hp.style.transform = `scaleX(${hpP})`; this.el.hpGhost.style.transform = `scaleX(${hpP})`; });
      this.setCache('hpt', `${Math.ceil(p.hp)}/${d.maxHp}`, (v) => { this.el.hpText.textContent = v; });
      const mpP = Math.max(0, p.mp / d.maxMp);
      this.setCache('mp', mpP.toFixed(3), () => { this.el.mp.style.transform = `scaleX(${mpP})`; });
      this.setCache('mpt', `${Math.floor(p.mp)}/${d.maxMp}`, (v) => { this.el.mpText.textContent = v; });
      this.setCache('status', p.poison ? 'ZEHİRLENDİ' : '', (v) => { this.el.status.textContent = v; });
    }
    const xpP = st.level >= PROGRESSION.maxLevel ? 1 : st.xp / g.stats.xpToNext();
    this.setCache('xp', xpP.toFixed(3), () => { this.el.xp.style.transform = `scaleX(${xpP})`; this.el.xpStrip.style.width = `${xpP * 100}%`; });
    this.setCache('lvl', st.level, (v) => { this.el.level.textContent = v; });
    this.setCache('gold', st.gold, (v) => { this.el.gold.textContent = formatNum(v); });
    const pts = (st.statPoints ? `+${st.statPoints} özellik puanı ` : '') + (st.skillPoints ? `+${st.skillPoints} yetenek puanı` : '');
    this.setCache('pts', pts, (v) => { this.el.points.textContent = v ? `${v} (C/K)` : ''; this.el.points.classList.toggle('hidden', !v); });

    // yetenekler
    const sk = g.skills;
    this.skillSlots.forEach((el, i) => {
      const id = st.slots[i];
      if (!id || !st.skills[id]) return;
      const left = sk.cooldownLeft(id), max = sk.cooldownMax(id);
      const pc = left > 0 ? (left / max) * 100 : 0;
      this.setCache('cd' + i, Math.round(pc), (v) => {
        el.querySelector('.cd').style.setProperty('--p', `${v}%`);
        el.querySelector('.cdtext').textContent = left > 0 ? Math.ceil(left) : '';
        if (v === 0) { el.classList.remove('ready'); void el.offsetWidth; el.classList.add('ready'); }
      });
      if (left > 0) el.querySelector('.cdtext').textContent = Math.ceil(left);
      this.setCache('nm' + i, p && p.mp < SKILLS[id].mana, (v) => el.classList.toggle('nomana', v));
      const mb = document.querySelector(`.mb[data-act=skill${i + 1}]`);
      if (mb) mb.style.setProperty('--p', `${pc}%`);
    });
    if (p) {
      const dp = (p.dodgeCd / 0.62) * 100;
      this.setCache('dodge', Math.round(dp), (v) => this.dodgeSlot.querySelector('.cd').style.setProperty('--p', `${v}%`));
    }
    this.setCache('ph', g.inventory.countPotion('hp_potion'), (v) => { this.potHp.querySelector('.cnt').textContent = v; this.potHp.classList.toggle('empty', !v); });
    this.setCache('pm', g.inventory.countPotion('mp_potion'), (v) => { this.potMp.querySelector('.cnt').textContent = v; this.potMp.classList.toggle('empty', !v); });

    // boss barı
    const boss = g.bossFight;
    if (boss) {
      const bp = Math.max(0, boss.hp / boss.maxHp);
      this.setCache('boss', bp.toFixed(3), () => { this.el.bossFill.style.transform = `scaleX(${bp})`; this.el.bossGhost.style.transform = `scaleX(${bp})`; });
    }

    // etkileşim istemi
    let prompt = '';
    if (p && !p.dead && !g.cinematic) {
      const it = g.world.nearestInteractable(p.position);
      if (it) prompt = typeof it.label === 'function' ? it.label() : it.label;
      else if (g.online && g.onlineUI.nearPrompt) prompt = g.onlineUI.nearPrompt;
    }
    this.setCache('prompt', prompt, (v) => { this.el.prompt.textContent = v; this.el.prompt.classList.toggle('hidden', !v || !!g.shadows.pending && this.cache.extractShown); });

    // hasar sayıları, düşman barları, kilit
    this.floating.update(dt, W, H);
    this.updateEnemyBars(W, H);
    this.updateReticle(W, H);
    this.mmT = (this.mmT || 0) + dt;
    if (this.mmT >= 0.05 || dt === 0) { this.mmT = 0; this.drawMinimap(); }
    this.hurtK = Math.max(0, this.hurtK - dt * 2.5);
    const low = p && p.hp / d.maxHp < 0.25 ? 0.35 + Math.sin(performance.now() / 200) * 0.15 : 0;
    this.setCache('hurt', Math.max(this.hurtK, low).toFixed(2), (v) => { this.el.hurt.style.opacity = v; });
    const inp = g.input;
    const needLock = g.started && !inp.isTouch && inp.lockSupported && !inp.locked && !inp.lockFailed && !g.ui.isPanelOpen() && !g.cinematic && p && !p.dead;
    this.setCache('lockHint', needLock, (v) => this.lockHint.classList.toggle('hidden', !v));
    if (g.settings.showFps) this.setCache('fps', g.fpsDisplay + '_' + g.renderScale, () => { this.el.fps.textContent = `${g.fpsDisplay} FPS · ${g.renderer.info.render.calls} çizim · çözünürlük %${Math.round(g.renderScale * 100)}`; });
  }

  updateEnemyBars(W, H) {
    const g = this.game;
    const cam = g.camera;
    let n = 0;
    const lock = g.cameraRig.lockTarget;
    for (const e of g.enemies.list) {
      if (e.dead || e.isBoss || (!(e.barTime > 0) && e !== lock && !e.miniBoss)) continue;
      const d = e.position.distanceTo(cam.position);
      if (d > 40) continue;
      _v.copy(e.position).setY(e.position.y + e.height + 0.4).project(cam);
      if (_v.z > 1 || Math.abs(_v.x) > 1.1 || Math.abs(_v.y) > 1.1) continue;
      let el = this.ebarPool[n];
      if (!el) {
        el = document.createElement('div');
        el.className = 'ebar';
        el.innerHTML = '<div class="en"></div><div class="eh"><i></i></div>';
        this.el.ebars.appendChild(el);
        this.ebarPool.push(el);
      }
      el.style.display = 'block';
      el.style.left = `${(_v.x * 0.5 + 0.5) * W}px`;
      el.style.top = `${(-_v.y * 0.5 + 0.5) * H}px`;
      const name = `${e.name} · Sv ${e.level}`;
      if (el._n !== name) { el._n = name; el.firstChild.textContent = name; el.classList.toggle('elite', !!e.isElite); }
      el.lastChild.firstChild.style.transform = `scaleX(${Math.max(0, e.hp / e.maxHp)})`;
      n++;
    }
    for (let i = n; i < this.ebarPool.length; i++) this.ebarPool[i].style.display = 'none';
  }

  updateReticle(W, H) {
    const g = this.game;
    const t = g.cameraRig.lockTarget;
    if (!t || t.dead) { this.el.reticle.classList.add('hidden'); return; }
    _v.copy(t.position).setY(t.position.y + (t.lockHeight || 1.5)).project(g.camera);
    if (_v.z > 1) { this.el.reticle.classList.add('hidden'); return; }
    this.el.reticle.classList.remove('hidden');
    this.el.reticle.style.left = `${(_v.x * 0.5 + 0.5) * W}px`;
    this.el.reticle.style.top = `${(-_v.y * 0.5 + 0.5) * H}px`;
  }

  drawMinimap() {
    const g = this.game;
    const w = g.world;
    const ctx = this.mm;
    const S = this.el.minimap.width;
    const p = g.player;
    if (!p || !w.minimap) return;
    const k = S / 110; // piksel/metre (110 m çap)
    const yaw = g.cameraRig.yaw;
    ctx.save();
    ctx.clearRect(0, 0, S, S);
    ctx.beginPath(); ctx.arc(S / 2, S / 2, S / 2, 0, Math.PI * 2); ctx.clip();
    ctx.fillStyle = '#050407'; ctx.fillRect(0, 0, S, S);
    ctx.translate(S / 2, S / 2);
    ctx.rotate(yaw);
    const size = w.size;
    ctx.globalAlpha = 0.95;
    ctx.drawImage(w.minimap, (-w.half - p.position.x) * k, (-w.half - p.position.z) * k, size * k, size * k);
    ctx.globalAlpha = 1;
    const dot = (x, z, r, col, shape = 'circle') => {
      const px = (x - p.position.x) * k, pz = (z - p.position.z) * k;
      if (px * px + pz * pz > (S / 2) * (S / 2) * 1.2) return;
      ctx.fillStyle = col;
      ctx.beginPath();
      if (shape === 'diamond') { ctx.moveTo(px, pz - r); ctx.lineTo(px + r, pz); ctx.lineTo(px, pz + r); ctx.lineTo(px - r, pz); }
      else ctx.arc(px, pz, r, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = 'rgba(0,0,0,.8)'; ctx.lineWidth = 1; ctx.stroke();
    };
    for (const it of w.interactables) {
      if (it.enabled && !it.enabled()) continue;
      const near = Math.hypot(it.pos.x - p.position.x, it.pos.z - p.position.z);
      if (it.marker === 'portal') dot(it.pos.x, it.pos.z, 6, w.portalOpen(it.portal.to) ? '#a87cff' : '#ff4040', 'diamond');
      else if (it.marker === 'chest' && (!it.secret || near < 22)) dot(it.pos.x, it.pos.z, 4, '#ffd040', 'diamond');
      else if (it.marker === 'node' && near < 30) dot(it.pos.x, it.pos.z, 3, '#6affe0');
      else if (it.marker === 'npc' || it.marker === 'shop' || it.marker === 'board') dot(it.pos.x, it.pos.z, 4.5, '#ffe060');
    }
    for (const e of g.enemies.list) {
      if (e.dead) continue;
      if (e.isBoss) dot(e.position.x, e.position.z, 7, '#ff2020', 'diamond');
      else dot(e.position.x, e.position.z, e.isElite || e.miniBoss ? 4 : 2.6, e.isElite || e.miniBoss ? '#ff9a30' : '#e03a30');
    }
    for (const s of g.shadows.active) dot(s.position.x, s.position.z, 2.5, '#9a7cff');
    // diğer oyuncular (parti üyeleri yeşil ve büyük)
    if (g.online) {
      const party = g.online.coop.party;
      for (const r of g.online.remotes.map.values()) {
        const mate = party && party.members.some((m) => m.sid === r.sid);
        dot(r.position.x, r.position.z, mate ? 4.5 : 3, mate ? '#5affb0' : '#8ab4ff');
      }
    }
    if (g.shadows.pending) dot(g.shadows.pending.pos.x, g.shadows.pending.pos.z, 5, '#b49bff', 'diamond');
    ctx.restore();
    // oyuncu oku
    ctx.save();
    ctx.translate(S / 2, S / 2);
    const fx = Math.sin(p.facing), fz = Math.cos(p.facing);
    const ax = fx * Math.cos(yaw) - fz * Math.sin(yaw), az = fx * Math.sin(yaw) + fz * Math.cos(yaw);
    ctx.rotate(Math.atan2(az, ax) + Math.PI / 2);
    ctx.fillStyle = '#fff2c0';
    ctx.strokeStyle = '#000';
    ctx.beginPath(); ctx.moveTo(0, -8); ctx.lineTo(6, 6); ctx.lineTo(0, 3); ctx.lineTo(-6, 6); ctx.closePath();
    ctx.fill(); ctx.stroke();
    ctx.restore();
    // kuzey işareti
    const R = this.el.minimap.clientWidth / 2;
    this.el.north.style.left = `${R + Math.sin(yaw) * R}px`;
    this.el.north.style.top = `${R - Math.cos(yaw) * R - 10}px`;
    this.el.north.style.transform = 'translateX(-50%)';
  }

  // ------------------------------------------------------------------ görev takibi
  refreshQuests() {
    const g = this.game;
    const ids = g.quests.activeList().slice(0, 4);
    this.el.quest.innerHTML = ids.map((id) => {
      const q = QUESTS[id];
      const prog = g.quests.progressOf(id);
      return `<div class="qt-item ${q.main ? 'main' : ''}"><div class="qt-title">${q.title}</div><div class="qt-desc">${q.desc}</div><div class="qt-prog">${prog} / ${q.obj.count}</div></div>`;
    }).join('');
  }

  zone(name) {
    this.el.zone.textContent = name;
  }

  bossBar(boss) {
    if (!boss) { this.el.boss.classList.add('hidden'); return; }
    this.el.boss.classList.remove('hidden');
    this.el.bossName.textContent = boss.name;
    this.el.bossTitle.textContent = boss.title || '';
    this.cache.boss = null;
  }

  banner(name, sub) {
    const b = this.el.banner;
    b.querySelector('.zb-name').textContent = name;
    b.querySelector('.zb-sub').textContent = sub || '';
    b.classList.add('show');
    clearTimeout(this._bt);
    this._bt = setTimeout(() => b.classList.remove('show'), 3200);
  }

  toast(msg, type = 'info', life = 3.4) {
    const el = document.createElement('div');
    el.className = 'toast ' + type;
    el.style.setProperty('--life', life + 's');
    el.innerHTML = msg;
    this.el.toasts.appendChild(el);
    while (this.el.toasts.children.length > 5) this.el.toasts.firstChild.remove();
    setTimeout(() => el.remove(), (life + 0.6) * 1000);
    return el;
  }

  itemToast(it) {
    if (it.kind === 'equip') {
      const r = RARITIES[RARITY_INDEX[it.rarity]];
      const el = this.toast(`<span style="color:${r.color}">${it.name}</span> <span class="muted">[${r.name}]</span>`, 'item', 3);
      el.style.setProperty('--rc', r.color);
    } else {
      this.toast(`${it.name} ×${it.qty}`, 'item', 2.2);
    }
  }

  extract(pd) {
    const on = !!pd;
    this.cache.extractShown = on;
    this.el.extract.classList.toggle('hidden', !on);
    if (on) this.el.extractSub.textContent = `F — ${pd.name} gölgesini çıkar (kalan deneme: ${pd.attempts} · ${Math.ceil(pd.t)} sn)`;
  }

  objective(text) {
    this.setCache('obj', text, (v) => { this.el.objective.textContent = v; });
  }

  hurt(k) {
    this.hurtK = Math.max(this.hurtK, 0.25 + k);
  }
}

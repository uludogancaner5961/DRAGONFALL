// DRAGONFALL – Oyun çekirdeği: render hattı, döngü, sistemlerin bağlanması,
// bölge geçişleri, boss savaşları, ölüm/yeniden doğma, kayıt ve ayarlar.
import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';

import { killXp } from './shared/rules.js';
import { DUNGEONS, ZONES, GRAPHICS_PRESETS, SHADOW_PRESETS, SKILLS, SETTINGS_VERSION, QUALITY_DEFAULTS, QUALITY_LABELS, QUALITY_ORDER } from './config.js';
import { EventBus } from './core/events.js';
import { Input } from './core/input.js';
import { AssetManager } from './core/assets.js';
import { Physics } from './core/physics.js';
import { Effects } from './combat/effects.js';
import { Combat } from './combat/combat.js';
import { Projectiles } from './combat/projectiles.js';
import { SkillSystem } from './combat/skills.js';
import { EnemyManager } from './enemies/enemyManager.js';
import { Loot } from './inventory/loot.js';
import { Inventory } from './inventory/inventory.js';
import { generateItem } from './inventory/items.js';
import { Stats, createNewState } from './systems/progression.js';
import { QuestSystem } from './systems/quests.js';
import { ShadowArmy } from './systems/shadowArmy.js';
import { SaveSystem } from './systems/save.js';
import { World } from './world/world.js';
import { ThirdPersonCamera } from './player/camera.js';
import { Player } from './player/player.js';
import { AudioManager } from './audio/audio.js';
import { UI } from './ui/ui.js';
import { OnlineUI } from './ui/onlineUI.js';
import { wrapAngle } from './core/utils.js';

const DEFAULT_SETTINGS = {
  quality: 'medium', shadows: 'low', bloom: false, fpsCap: 60, showFps: false, dynRes: true,
  // ince ayar çarpanları (profil seçilince 1'e döner)
  resScale: 1, viewDist: 1, vegetation: 1, fxDensity: 1,
  sound: true, music: 0.6, sfx: 0.8, sensitivity: 1, invertY: false,
};

/**
 * Donanıma göre başlangıç grafik ayarı. 8 GB RAM / tümleşik ekran kartı
 * (Intel UHD/Iris, AMD Vega tümleşik vb.) olan cihazlar düşük-orta ayarla başlar.
 */
function detectGraphics() {
  const touch = matchMedia('(pointer: coarse)').matches;
  const mem = navigator.deviceMemory || 8;
  const cores = navigator.hardwareConcurrency || 4;
  let gpu = '';
  try {
    const c = document.createElement('canvas');
    const gl = c.getContext('webgl2') || c.getContext('webgl');
    if (gl) {
      const ext = gl.getExtension('WEBGL_debug_renderer_info');
      gpu = String(gl.getParameter(ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER) || '');
      const lose = gl.getExtension('WEBGL_lose_context');
      lose && lose.loseContext();
    }
  } catch { /* yok say */ }
  const software = /swiftshader|llvmpipe|software|microsoft basic/i.test(gpu);
  const weakGpu = /intel|uhd|iris|hd graphics|mali|adreno|powervr|radeon\(tm\) graphics|vega \d+ graphics|apple gpu/i.test(gpu);
  const strongGpu = /rtx|gtx 1[06-9]|gtx 16|rx [5-7]\d{3}|radeon pro|apple m[2-9]/i.test(gpu);
  let quality;
  if (software) quality = 'veryLow';
  else if (touch || mem <= 4) quality = 'low';
  else if (weakGpu || (!strongGpu && (mem <= 8 || cores <= 4))) quality = 'low';
  else if (strongGpu && mem >= 16) quality = 'high';
  else quality = 'medium';
  return { quality, ...QUALITY_DEFAULTS[quality], fpsCap: touch ? 30 : 60, info: { gpu: gpu || 'bilinmiyor', mem, cores, recommended: quality } };
}

export class Game {
  constructor(canvas) {
    this.canvas = canvas;
    this.events = new EventBus();
    const { info, ...detected } = detectGraphics();
    this.hw = info;
    this.settings = SaveSystem.loadSettings({ ...DEFAULT_SETTINGS, ...detected, v: SETTINGS_VERSION });
    if (this.settings.v !== SETTINGS_VERSION) {
      // eski sürüm ayarları: grafik ayarlarını donanıma göre yeniden belirle, ses tercihleri kalsın
      Object.assign(this.settings, detected, { dynRes: true, resScale: 1, viewDist: 1, vegetation: 1, fxDensity: 1, v: SETTINGS_VERSION });
      SaveSystem.saveSettings(this.settings);
    }
    if (!GRAPHICS_PRESETS[this.settings.quality]) this.settings.quality = detected.quality;
    this.renderScale = 1;
    this.perf = { acc: 0, frames: 0, low: 0, cooldown: 2, downgraded: false };
    this.frameNo = 0;
    this.preset = this.computePreset();
    this.state = createNewState();
    this.started = false;
    this.paused = false;
    this.timers = [];
    this.timeScale = 1;
    this.hitStopT = 0;
    this.slowMoT = 0;
    this.slowMoScale = 1;
    this.bossFight = null;
    this.cinematic = false;
    this.fpsDisplay = 0;
    this.zoneId = null;
    this.zoneDef = null;
    this.online = null; // çevrimiçi oturum (src/net/online.js)
  }

  async init(onProgress) {
    onProgress(0.05, 'Görüntü motoru hazırlanıyor…');
    this.initRenderer();
    this.assets = new AssetManager();
    onProgress(0.15, 'Varlıklar kontrol ediliyor…');
    await this.assets.init();
    this.input = new Input(this.canvas);
    this.physics = new Physics();
    this.effects = new Effects(this.scene, this.preset.particles);
    this.combat = new Combat(this);
    this.projectiles = new Projectiles(this);
    this.enemies = new EnemyManager(this);
    this.loot = new Loot(this);
    this.inventory = new Inventory(this);
    this.stats = new Stats(this);
    this.skills = new SkillSystem(this);
    this.shadows = new ShadowArmy(this);
    this.quests = new QuestSystem(this);
    this.world = new World(this);
    this.cameraRig = new ThirdPersonCamera(this.camera, this.physics);
    this.audio = new AudioManager(this.assets);
    this.ui = new UI(this);
    this.onlineUI = new OnlineUI(this);
    this.stats.recompute();
    this.bindEvents();
    this.applySettings();
    onProgress(0.4, 'Karakter dövülüyor…');
    await this.nextFrame();
    this.player = new Player(this);
    this.stats.recompute();
    onProgress(0.6, 'Köy inşa ediliyor…');
    await this.nextFrame();
    this.loadZone('village', null, true);
    onProgress(0.85, 'Gölgeler derleniyor…');
    await this.nextFrame();
    // shader'ları önceden derle (ilk karede takılmayı önler)
    try { this.renderer.compile(this.scene, this.camera); } catch { /* yok say */ }
    onProgress(1, 'Hazır');
    this.last = performance.now();
    this.loop = this.loop.bind(this);
    requestAnimationFrame(this.loop);
    this.exposeDebug();
  }

  nextFrame() {
    return new Promise((r) => requestAnimationFrame(() => r()));
  }

  // ------------------------------------------------------------------ Render
  initRenderer() {
    this.aaActive = !!this.preset.aa;
    const r = new THREE.WebGLRenderer({ canvas: this.canvas, antialias: this.aaActive, powerPreference: 'high-performance' });
    r.outputColorSpace = THREE.SRGBColorSpace;
    r.toneMapping = THREE.ACESFilmicToneMapping;
    r.toneMappingExposure = 1.0;
    r.shadowMap.enabled = true;
    r.shadowMap.type = THREE.PCFShadowMap;
    this.renderer = r;
    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(62, window.innerWidth / window.innerHeight, 0.1, 1400);
    const pmrem = new THREE.PMREMGenerator(r);
    this.scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    this.scene.environmentIntensity = 0.3;
    this.composer = new EffectComposer(r);
    this.composer.addPass(new RenderPass(this.scene, this.camera));
    this.bloom = new UnrealBloomPass(new THREE.Vector2(window.innerWidth / 2, window.innerHeight / 2), 0.55, 0.45, 0.82);
    // bloom'u yarım çözünürlükte hesapla (sonuç yine tam ekrana karışır)
    const bloomSetSize = this.bloom.setSize.bind(this.bloom);
    this.bloom.setSize = (w, h) => bloomSetSize(Math.max(2, Math.round(w / 2)), Math.max(2, Math.round(h / 2)));
    this.composer.addPass(this.bloom);
    r.shadowMap.autoUpdate = false;
    this.composer.addPass(new OutputPass());
    window.addEventListener('resize', () => this.resize());
    this.resize();
  }

  resize() {
    const w = window.innerWidth, h = window.innerHeight;
    const pr = Math.max(0.35, Math.min(window.devicePixelRatio || 1, this.preset ? this.preset.pixelRatio : 1) * (this.settings.resScale || 1) * (this.renderScale || 1));
    this.renderer.setPixelRatio(pr);
    this.renderer.setSize(w, h, false);
    this.composer.setPixelRatio(pr);
    this.composer.setSize(w, h);
    this.camera.aspect = w / h;
    if (this.preset) this.camera.far = this.preset.drawDistance + 150;
    this.camera.updateProjectionMatrix();
    // parçacık boyutu ekran çözünürlüğüyle orantılı
    if (this.effects) {
      const k = (h * pr) / (2 * Math.tan(THREE.MathUtils.degToRad(this.camera.fov) / 2)) * 0.5;
      this.effects.add.material.uniforms.uScale.value = k;
      this.effects.alpha.material.uniforms.uScale.value = k;
    }
  }

  /** Profil + ince ayar çarpanlarından etkin grafik değerleri */
  computePreset() {
    const s = this.settings;
    const b = GRAPHICS_PRESETS[s.quality] || GRAPHICS_PRESETS.medium;
    return {
      ...b,
      drawDistance: Math.round(b.drawDistance * (s.viewDist || 1)),
      grass: b.grass * (s.vegetation ?? 1),
      trees: b.trees * Math.max(0.25, Math.min(1.4, s.vegetation ?? 1)),
      particles: b.particles * (s.fxDensity || 1),
      maxEnemies: Math.round(b.maxEnemies * Math.min(1.2, Math.max(0.7, s.viewDist || 1))),
    };
  }

  /** Görüş mesafesine göre sis yoğunluğu */
  fogFactor() {
    return Math.min(1.4, Math.max(0.65, 150 / this.preset.drawDistance));
  }

  applySettings() {
    const s = this.settings;
    this.preset = this.computePreset();
    if (this.scene.fog && this.zoneDef) this.scene.fog.density = (this.world.atmo?.fogDensity ?? this.zoneDef.atmosphere.fogDensity) * this.fogFactor();
    this.resize();
    this.effects.setQuality(this.preset.particles, this.preset.fxLights);
    const size = SHADOW_PRESETS[s.shadows];
    const enable = size > 0;
    if (this.renderer.shadowMap.enabled !== enable) {
      this.renderer.shadowMap.enabled = enable;
      this.scene.traverse((o) => { if (o.material) (Array.isArray(o.material) ? o.material : [o.material]).forEach((m) => { m.needsUpdate = true; }); });
    }
    if (enable && this.world.sun.shadow.mapSize.x !== size) {
      this.world.sun.shadow.mapSize.set(size, size);
      if (this.world.sun.shadow.map) { this.world.sun.shadow.map.dispose(); this.world.sun.shadow.map = null; }
    }
    this.useBloom = !!s.bloom;
    this.audio.setSettings(s);
    this.cameraRig.sensitivity = s.sensitivity;
    this.cameraRig.invertY = s.invertY;
    document.getElementById('fps').classList.toggle('hidden', !s.showFps);
  }

  setSetting(key, val, rerender = true) {
    const prevQ = this.settings.quality;
    this.settings[key] = val;
    if (key === 'quality' && prevQ !== val) {
      // profil seçimi: gölge/bloom varsayılanları ve ince ayarlar sıfırlanır
      Object.assign(this.settings, QUALITY_DEFAULTS[val], { resScale: 1, viewDist: 1, vegetation: 1, fxDensity: 1 });
      this.renderScale = 1;
    }
    SaveSystem.saveSettings(this.settings);
    this.applySettings();
    if (key === 'quality' && prevQ !== val) {
      if (!this.started) this.loadZone('village', null, true); // menü arka planına hemen uygula
      else this.ui.toast(`Grafik profili: ${QUALITY_LABELS[val]}. Bitki örtüsü ve ışıklar için "Bölgeyi yeniden yükle"ye bas veya başka bölgeye geç.`, 'info', 5);
      if (!!this.preset.aa !== this.aaActive) this.ui.toast('Kenar yumuşatma değişikliği oyunu yeniden açınca uygulanır.', 'info', 4);
    }
    if (key === 'dynRes' && !val) { this.renderScale = 1; this.resize(); }
    if (rerender) this.ui.panels.refresh();
  }

  // ------------------------------------------------------------------ Olaylar
  bindEvents() {
    const ev = this.events;
    ev.on('enemyKilled', (e, source) => this.onEnemyKilled(e, source));
    ev.on('bossDefeated', (b) => this.onBossDefeated(b));
    ev.on('levelUp', (lvl) => this.onLevelUp(lvl));
    ev.on('playerDied', () => this.onPlayerDied());
    ev.on('questsChanged', () => { this.ui.hud.refreshQuests(); if (this.ui.panels.current === 'quests' || this.ui.panels.current === 'board') this.ui.panels.refresh(); this.world.refreshPortals?.(); });
    ev.on('equipmentChanged', () => this.ui.panels.refresh());
    ev.on('itemAdded', () => { if (this.ui.panels.current === 'inventory' || this.ui.panels.current === 'shop') this.ui.panels.refresh(); });
    ev.on('skillsChanged', () => this.ui.hud.refreshSkillIcons());
    ev.on('shadowExtracted', () => this.ui.panels.refresh());
    ev.on('skillUnlockable', (id) => this.ui.toast(`Yeni yetenek açılabilir: <b>${SKILLS[id].name}</b> (K)`, 'quest', 5));
    this.input.onLockLost = () => {
      if (this.started && !this.ui.isPanelOpen() && !this.player.dead) this.ui.openPanel('pause');
    };
    document.addEventListener('visibilitychange', () => {
      if (document.hidden && this.started && !this.ui.isPanelOpen()) this.ui.openPanel('pause');
    });
  }

  /** Ortak örnekteyse (bkz. net/coop.js) canavar canı ve ödüller sunucudadır */
  get coop() {
    const c = this.online?.coop;
    return c && c.active ? c : null;
  }

  onEnemyKilled(e, source) {
    const st = this.state;
    if (e.netId !== undefined && e.netId !== null) {
      // ortak canavar: XP/ganimet sunucudan (pve:reward) gelir
      if (source !== 'remote') st.counters.kills++;
      this.enemies.onKilled(e);
      if (this.cameraRig.lockTarget === e) this.cameraRig.lockTarget = null;
      if (e.extractable && !e.isBoss && e.netEligible) this.shadows.offerExtraction(e);
      return;
    }
    st.counters.kills++;
    if (!e.isBoss) {
      const xp = killXp(e.xp, e.level || 1, st.level);
      this.stats.addXP(xp);
      this.ui.floating.spawn(`+${xp} XP`, e.position.clone().setY(e.position.y + e.height + 0.8), 'xp');
    }
    this.loot.dropFromEnemy(e);
    this.enemies.onKilled(e);
    if (this.cameraRig.lockTarget === e) this.cameraRig.lockTarget = null;
    if (e.extractable && !e.isBoss) this.shadows.offerExtraction(e);
  }

  onBossDefeated(b) {
    const st = this.state;
    const net = b.netId !== undefined && b.netId !== null;
    if (b.bossId && !st.bossesDefeated.includes(b.bossId) && (!net || b.netEligible)) st.bossesDefeated.push(b.bossId);
    if (!net) {
      const xp = killXp(b.xp, b.level || 1, st.level);
      this.stats.addXP(xp);
      this.ui.floating.spawn(`+${xp} XP`, b.position.clone().setY(b.position.y + b.height), 'xp');
    }
    this.slowMo(0.25, 2.2);
    this.cameraRig.addShake(1.2);
    this.ui.toast(`${b.name} YENİLDİ!`, 'boss', 5);
    this.bossFight = null;
    this.ui.hud.bossBar(null);
    this.cameraRig.lockTarget = null;
    this.after(4, () => { this.audio.music(this.zoneDef.atmosphere.music); });
    if (!net || b.netEligible) this.after(2.5, () => this.shadows.offerExtraction(b));
    if (b.bossId === 'morvath' && this.dungeonRun) this.dungeonRun.onBossDefeated();
    if (b.bossId === 'astragon') this.astragonEnding(b);
    this.save(true);
  }

  astragonEnding(b) {
    this.cinematic = true;
    this.ui.letterbox(true);
    const c = b.position.clone();
    this.cameraRig.cinematic = { pos: c.clone().add(new THREE.Vector3(30, 18, 30)), look: c.clone().setY(c.y + 6), t: 0, speed: 0.8 };
    this.after(2.5, () => {
      this.effects.sphereBurst(c.clone().setY(c.y + 6), 0xff2040, 40, 2.0);
      this.effects.pillar(c.clone(), 0xffffff, 12, 120, 3);
      this.effects.flash(c.clone().setY(c.y + 10), 0xffffff, 400, 1.5, 200);
      this.audio.play('explosion', { pitch: 0.5 });
      this.audio.play('arise');
      this.cameraRig.addShake(1.5);
    });
    this.after(5.5, () => {
      this.cinematic = false;
      this.cameraRig.cinematic = null;
      this.ui.letterbox(false);
      this.ui.showEnding();
    });
  }

  onLevelUp(level) {
    const p = this.player;
    this.ui.levelUp(level);
    this.audio.play('levelUp');
    p.fullRestore();
    this.effects.pillar(p.position.clone(), 0x5aa0ff, 1.6, 14, 2.2);
    this.effects.shockwave(p.position.clone(), 0x7ab8ff, 7, 0.8);
    this.effects.magic(p.position.clone().setY(p.position.y + 1), 0x8ac8ff, 60, 4, 0.35, 1.6, 3);
    this.effects.flash(p.position.clone().setY(p.position.y + 2), 0x6aa8ff, 60, 1.2, 20);
    this.slowMo(0.4, 0.6);
    this.ui.hud.refreshSkillIcons();
  }

  onPlayerDied() {
    const st = this.state;
    st.counters.deaths++;
    const lost = Math.floor(st.gold * 0.1);
    st.gold -= lost;
    this.cameraRig.lockTarget = null;
    this.slowMo(0.3, 1.5);
    this.after(2.6, () => this.ui.showDeath());
  }

  respawn(toVillage) {
    this.ui.closeModals();
    this.bossFight = null;
    this.ui.hud.bossBar(null);
    this.travel(toVillage ? 'village' : this.zoneId, true);
  }

  // ------------------------------------------------------------------ Akış: menü / yeni oyun / devam
  previewState() {
    if (this.started) return;
    if (this._previewed) return;
    this._previewed = true;
    const saved = SaveSystem.load();
    if (saved) this.state = saved;
    else { this.state = createNewState(); this.inventory.giveStarterKit(); }
    this.stats.recompute();
    this.player.setWeaponLook(this.state.equipment.weapon?.rarity || 'common');
  }

  newGame() {
    SaveSystem.clear();
    this.state = createNewState();
    this.inventory.giveStarterKit();
    this.stats.recompute();
    this.quests.accept('m1', true);
    this.startPlaying('village', true);
    this.after(1.2, () => {
      this.ui.toast('Yaşlı Thalion seninle konuşmak istiyor (köy meydanı, F).', 'quest', 6);
      this.ui.toast('İpucu: Sol tık kombo, sağ tık ağır saldırı, Shift kaçınma, Q yetenek.', 'info', 7);
    });
  }

  continueGame() {
    const s = SaveSystem.load();
    if (!s) return this.newGame();
    this.state = s;
    this.stats.recompute();
    this.quests.ensureMain();
    this.startPlaying(s.zone || 'village', true);
  }

  startPlaying(zone, full) {
    this.started = true;
    this.ui.hideMenu();
    this.ui.panels.close();
    this.player.setWeaponLook(this.state.equipment.weapon?.rarity || 'common');
    this.travel(zone, full);
    this.ui.hud.show(true);
    this.ui.mobile.show(true);
    this.ui.hud.refreshSkillIcons();
    this.ui.hud.refreshQuests();
    this.input.requestLock();
    this.autosaveT = 60;
  }

  returnToMenu() {
    if (this.online) {
      this.online.stop();
      this.online = null;
      this.state = createNewState();
    } else this.save();
    this.started = false;
    this._previewed = false;
    this.bossFight = null;
    this.ui.hud.bossBar(null);
    this.input.exitLock();
    this.loadZone('village', null, true);
    this.ui.showMenu();
  }

  wipeSave() {
    SaveSystem.clear();
    this.ui.toast('Kayıt silindi', 'warn');
    if (this.started) this.returnToMenu();
    else this.ui.showMenu();
  }

  save(silent = true) {
    if (!this.started) return;
    // çevrimiçi: kayıt sunucuya gönderilir (yerel tek oyunculu kayda dokunulmaz)
    if (this.online) { this.online.requestSync(!silent); if (!silent) this.ui.toast('Sunucuya kaydediliyor…', 'quest'); return; }
    this.state.zone = this.zoneId === 'dungeon' ? 'forest' : this.zoneId;
    SaveSystem.save(this.state);
    if (!silent) this.ui.toast('Kaydedildi', 'quest');
  }

  // ------------------------------------------------------------------ Bölge geçişi
  travel(zoneId, full = false) {
    if (this.traveling) return;
    this.traveling = true;
    const from = this.zoneId;
    if (this.online) this.online.onBeforeZoneLoad();
    this.ui.fade(true);
    setTimeout(() => {
      this.loadZone(zoneId, full ? null : from, full);
      if (full) this.player.fullRestore();
      this.ui.fade(false);
      this.traveling = false;
      const Z = ZONES[zoneId];
      if (zoneId === 'duelArena') this.ui.hud.zone(Z.name); // düelloda geri sayım ekranı kullanılır
      else if (zoneId === 'dungeon' && DUNGEONS[this.dungeonDefId]) this.ui.zoneBanner(DUNGEONS[this.dungeonDefId].name, DUNGEONS[this.dungeonDefId].sub);
      else this.ui.zoneBanner(Z.name, Z.subtitle);
      if (!Z.online && this.state.level < Z.recLevel - 1) this.ui.toast(`Uyarı: Bu bölge için önerilen seviye ${Z.recLevel}`, 'danger', 4);
      this.save(true);
    }, 480);
  }

  loadZone(zoneId, from, full) {
    if (this.online) this.online.coop.onBeforeZoneLoad(zoneId);
    this.bossFight = null;
    this.ui.hud.bossBar(null);
    this.cameraRig.lockTarget = null;
    this.cameraRig.cinematic = null;
    this.cinematic = false;
    this.dungeonRun = null;
    this.timers.length = 0;
    this.enemies.clear();
    this.loot.clear();
    this.projectiles.reset();
    this.shadows.reset();
    this.skills.reset();
    this.ui.floating.clear();
    this.ui.setObjective('');
    this.effects.reset(this.scene);
    this.zoneId = zoneId;
    this.zoneDef = ZONES[zoneId];
    const { spawn, facing } = this.world.load(zoneId, from);
    // parti üyesine ışınlanma bölgeyi kalıcı olarak açmaz
    if (!this.zoneDef.online && !this.state.unlocked.includes(zoneId) && !this.partyTp) this.state.unlocked.push(zoneId);
    this.partyTp = false;
    this.player.spawn(spawn, facing);
    if (full) this.player.fullRestore();
    else this.player.hp = Math.max(this.player.hp, this.player.maxHp * 0.3);
    this.cameraRig.snapTo(this.player.position, facing);
    this.applySettings();
    const A = this.zoneDef.atmosphere;
    this.audio.music(this.started ? A.music : 'menu');
    this.audio.ambience(A.ambience);
    this.ui.hud.zone(zoneId === 'dungeon' && DUNGEONS[this.dungeonDefId] ? DUNGEONS[this.dungeonDefId].name : this.zoneDef.name);
    this.ui.hud.refreshQuests();
    if (this.online) this.online.onZoneLoaded(zoneId, from);
  }

  /** Grafik ayarlarının tamamını uygulamak için bulunduğun bölgeyi yeniden kur (konum korunur) */
  reloadZoneForGraphics() {
    if (!this.started) { this.loadZone('village', null, true); return true; }
    if (this.bossFight) { this.ui.toast('Boss savaşı sırasında yeniden yüklenemez.', 'warn'); return false; }
    if (this.zoneId === 'dungeon' && this.dungeonRun && this.dungeonRun.state !== 'waiting') { this.ui.toast('Zindan ilerlemesi sıfırlanmasın diye zindanda yeniden yüklenmez.', 'warn'); return false; }
    const pos = this.player.position.clone(), facing = this.player.facing, hp = this.player.hp, mp = this.player.mp;
    this.loadZone(this.zoneId, null, false);
    this.player.position.copy(pos);
    this.player.position.y = this.physics.groundHeight(pos.x, pos.z);
    this.player.facing = facing;
    this.player.hp = hp; this.player.mp = mp;
    this.cameraRig.snapTo(this.player.position, facing);
    this.ui.toast('Grafik ayarları uygulandı.', 'quest');
    return true;
  }

  // ------------------------------------------------------------------ Boss savaşı
  startBossFight(boss) {
    if (this.bossFight || boss.dead) return;
    this.bossFight = boss;
    this.cinematic = true;
    this.ui.letterbox(true);
    this.input.clear();
    const p = this.player;
    p.velocity.set(0, 0, 0);
    const bp = boss.position;
    const dir = new THREE.Vector3(p.position.x - bp.x, 0, p.position.z - bp.z).normalize();
    const side = new THREE.Vector3(-dir.z, 0, dir.x);
    const S = boss.isDragon ? boss.S : 1;
    this.cameraRig.cinematic = {
      pos: bp.clone().addScaledVector(dir, 10 + S * 8).addScaledVector(side, 6 * S).setY(bp.y + 2 + S * 2.5),
      look: bp.clone().setY(bp.y + boss.height * 0.55), t: 0, speed: 1.6,
    };
    if (boss.view && boss.view.play) boss.view.play('roar', { duration: 2.4, once: true });
    this.after(0.4, () => { this.audio.play('roar', { pitch: boss.bossId === 'astragon' ? 0.55 : boss.bossId === 'vyrax' ? 0.8 : 1.1, volume: 1 }); this.cameraRig.addShake(1); });
    this.audio.music(boss.B?.music || 'boss');
    this.ui.bossIntro(boss);
    this.after(3.4, () => {
      this.cinematic = false;
      this.cameraRig.cinematic = null;
      this.ui.letterbox(false);
      this.ui.hud.bossBar(boss);
      boss.wake();
      this.input.requestLock();
    });
  }

  // ------------------------------------------------------------------ Zaman yardımcıları
  after(sec, fn) {
    this.timers.push({ t: sec, fn });
  }
  hitStop(t) {
    this.hitStopT = Math.max(this.hitStopT, t);
  }
  slowMo(scale, dur) {
    this.slowMoScale = scale;
    this.slowMoT = dur;
  }

  // ------------------------------------------------------------------ Panel etkileşimi
  onPanelOpen() {
    this.input.enabled = false;
    this.input.clear();
    this.input.exitLock();
    // çevrimiçi dünya durmaz (diğer oyuncular ve sunucu devam eder)
    if (this.started && !this.online) this.paused = true;
  }
  onPanelClose() {
    if (this.ui.isPanelOpen()) return;
    this.input.enabled = true;
    this.paused = false;
    if (this.started && !this.player.dead) this.input.requestLock();
  }

  handleGlobalInput() {
    const inp = this.input;
    const ui = this.ui;
    if (inp.pressed('menu')) {
      if (ui.panels.isOpen) ui.panels.close();
      else if (ui.overlay.querySelector('.modal')) { /* modal açıkken ESC yok sayılır */ }
      else if (this.started) ui.openPanel('pause');
    }
    if (!this.started) return;
    const hot = { inventory: 'inventory', character: 'character', skills: 'skills', quests: 'quests', shadows: 'shadows', map: 'map' };
    for (const [a, panel] of Object.entries(hot)) {
      if (inp.pressed(a)) {
        if (ui.panels.current === panel) ui.panels.close();
        else ui.openPanel(panel);
      }
    }
  }

  toggleLock() {
    const rig = this.cameraRig;
    if (rig.lockTarget) { rig.lockTarget = null; return; }
    const p = this.player;
    let best = null, bs = Infinity;
    const fwdYaw = Math.atan2(-Math.sin(rig.yaw), -Math.cos(rig.yaw));
    const pool = this.online ? [...this.enemies.list, ...this.online.pvpTargets()] : this.enemies.list;
    for (const e of pool) {
      if (e.dead || !e.targetable) continue;
      const dx = e.position.x - p.position.x, dz = e.position.z - p.position.z;
      const d = Math.hypot(dx, dz);
      if (d > (e.isBoss ? 70 : 28)) continue;
      const ang = Math.abs(wrapAngle(Math.atan2(dx, dz) - fwdYaw));
      if (ang > 1.3) continue;
      const s = d + ang * 12 - (e.isBoss ? 20 : 0);
      if (s < bs) { bs = s; best = e; }
    }
    rig.lockTarget = best;
    if (best) this.audio.play('ui');
  }

  // ------------------------------------------------------------------ Ana döngü
  loop(now) {
    requestAnimationFrame(this.loop);
    const cap = this.settings.fpsCap;
    if (cap > 0 && now - this.last < 1000 / cap - 1.5) return;
    let dt = Math.min(0.05, (now - this.last) / 1000);
    this._fpsAcc = (this._fpsAcc || 0) + (now - this.last);
    this._fpsN = (this._fpsN || 0) + 1;
    if (this._fpsAcc > 500) { this.fpsDisplay = Math.round(this._fpsN * 1000 / this._fpsAcc); this._fpsAcc = 0; this._fpsN = 0; }
    this.last = now;
    try {
      this.update(dt);
    } catch (e) {
      console.error('[Game] update hatası:', e);
    }
    this.adaptPerformance(dt);
    this.render();
    this.input.endFrame();
  }

  /**
   * Dinamik çözünürlük: FPS hedefin altına düşerse iç çözünürlüğü kademeli
   * düşürür, toparlanınca geri yükseltir. En düşük ölçekte hâlâ yavaşsa
   * grafik kalitesini bir kademe indirir (oturum başına bir kez bildirir).
   */
  adaptPerformance(dt) {
    const pf = this.perf;
    pf.acc += dt; pf.frames++;
    pf.cooldown -= dt;
    if (pf.acc < 1.0) return;
    const fps = pf.frames / pf.acc;
    pf.acc = 0; pf.frames = 0;
    if (!this.started || this.paused || pf.cooldown > 0 || !this.settings.dynRes) return;
    const target = this.settings.fpsCap > 0 ? Math.min(this.settings.fpsCap, 60) : 60;
    if (fps < target * 0.82 && this.renderScale > 0.55) {
      this.renderScale = Math.max(0.55, this.renderScale - 0.1);
      this.resize();
      pf.cooldown = 1.5;
    } else if (fps > target * 0.95 && this.renderScale < 1) {
      this.renderScale = Math.min(1, this.renderScale + 0.05);
      this.resize();
      pf.cooldown = 3;
    }
    if (fps < Math.min(28, target * 0.7) && this.renderScale <= 0.56) pf.low++;
    else pf.low = 0;
    if (pf.low >= 4) {
      pf.low = 0;
      const s = this.settings;
      const changes = {};
      if (s.bloom) changes.bloom = false;
      else if (s.shadows !== 'off' && s.shadows !== 'low') changes.shadows = 'low';
      else if (s.shadows !== 'off' && QUALITY_ORDER.indexOf(s.quality) <= 1) changes.shadows = 'off';
      else if (QUALITY_ORDER.indexOf(s.quality) > 0) changes.quality = QUALITY_ORDER[QUALITY_ORDER.indexOf(s.quality) - 1];
      if (Object.keys(changes).length) {
        Object.assign(s, changes);
        SaveSystem.saveSettings(s);
        this.applySettings();
        this.renderScale = 0.8;
        this.resize();
        pf.cooldown = 3;
        if (!pf.downgraded) this.ui.toast('Performans için grafik ayarları otomatik düşürüldü (Ayarlar\'dan değiştirebilirsin).', 'warn', 5);
        pf.downgraded = true;
      }
    }
  }

  update(realDt) {
    const inp = this.input;
    this.handleGlobalInput();
    if (!this.started) {
      // menü: kamera köy etrafında döner
      this.menuT = (this.menuT || 0) + realDt;
      const a = this.menuT * 0.06;
      this.camera.position.set(Math.sin(a) * 30, 10 + Math.sin(this.menuT * 0.2) * 2, Math.cos(a) * 30);
      this.camera.lookAt(0, 3, 0);
      this.world.update(realDt);
      this.player.view.update(realDt, { speed: 0 });
      this.effects.update(realDt);
      this.ui.hud.floating.update(realDt, innerWidth, innerHeight);
      return;
    }
    if (this.paused) {
      this.ui.update(0);
      return;
    }
    // zaman ölçeği
    let scale = 1;
    if (this.hitStopT > 0) { this.hitStopT -= realDt; scale = 0.06; }
    if (this.slowMoT > 0) { this.slowMoT -= realDt; scale = Math.min(scale, this.slowMoScale); }
    const dt = realDt * scale;
    this.state.counters.playtime += realDt;

    // zamanlayıcılar (oyun zamanı)
    for (let i = this.timers.length - 1; i >= 0; i--) {
      const t = this.timers[i];
      t.t -= dt;
      if (t.t <= 0) { this.timers.splice(i, 1); try { t.fn(); } catch (e) { console.error(e); } }
    }
    if (!this.cinematic && inp.enabled) {
      if (inp.pressed('lock')) this.toggleLock();
      if (inp.pressed('interact') && !this.player.dead) {
        if (!this.shadows.tryExtract() && !this.world.interact() && this.online) this.online.interactNearest();
      }
    }
    const p = this.player;
    p.update(dt);
    this.skills.update(dt);
    this.inventory.update(dt);
    this.shadows.update(dt);
    this.enemies.update(dt);
    this.projectiles.update(dt);
    this.loot.update(dt);
    this.world.update(dt);
    this.effects.update(dt);
    // kamera: gerçek zamanlı (vuruş duraklamasında da akıcı)
    const look = this.cinematic ? { x: 0, y: 0 } : inp.consumeLook();
    const lockT = this.cameraRig.lockTarget;
    if (lockT && (lockT.dead || lockT.position.distanceTo(p.position) > 45)) this.cameraRig.lockTarget = null;
    this.cameraRig.update(realDt, p, look, this.cinematic ? 0 : inp.consumeWheel());
    // savaş durumu
    this.inCombat = this.enemies.list.some((e) => !e.dead && e.target === p && (e.state === 'chase' || e.state === 'attack') && e.position.distanceTo(p.position) < 25) || !!this.bossFight;
    this.ui.update(dt);
    if (this.online) this.online.update(realDt);
    // otomatik kayıt
    this.autosaveT -= realDt;
    if (this.autosaveT <= 0) { this.autosaveT = 60; if (!this.bossFight && !p.dead) this.save(true); }
  }

  render() {
    // gölge haritası her karede değil, kaliteye göre birkaç karede bir güncellenir
    this.frameNo++;
    const every = this.preset.shadowEvery || 1;
    if (this.renderer.shadowMap.enabled && this.frameNo % every === 0) this.renderer.shadowMap.needsUpdate = true;
    if (this.useBloom) this.composer.render();
    else this.renderer.render(this.scene, this.camera);
  }

  // ------------------------------------------------------------------ Hata ayıklama
  exposeDebug() {
    const g = this;
    window.DF = {
      game: g,
      goto(zone) { if (!g.state.unlocked.includes(zone)) g.state.unlocked.push(zone); g.travel(zone); },
      level(n) { const need = Math.max(0, n - g.state.level); for (let i = 0; i < need; i++) g.stats.addXP(g.stats.xpToNext()); },
      give(rarity = 'legendary', slot = null) { return g.inventory.add(generateItem(slot, g.state.level, rarity)); },
      unlockAll() { g.state.unlocked = Object.keys(ZONES); g.world.refreshPortals(); },
      god() { g.godMode = !g.godMode; return g.godMode; },
      gold(n = 1000) { g.state.gold += n; },
    };
  }
}

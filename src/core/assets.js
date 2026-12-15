// Varlık yöneticisi – GLTF/GLB model desteği ve güvenli geri dönüş (fallback).
//
// public/assets/models/manifest.json dosyasında listelenen modeller yüklenir.
// Bir model yoksa ya da yüklenemezse oyun ÇÖKMEZ: prosedürel model kullanılır.
// Böylece prosedürel karakterler sonradan gerçek GLB modellerle değiştirilebilir.
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import * as SkeletonUtils from 'three/addons/utils/SkeletonUtils.js';

const BASE = (import.meta.env && import.meta.env.BASE_URL) || './';

async function fetchJSON(url) {
  try {
    const r = await fetch(url, { cache: 'no-cache' });
    if (!r.ok) return null;
    return await r.json();
  } catch {
    return null;
  }
}

export class AssetManager {
  constructor() {
    this.loader = new GLTFLoader();
    this.models = {}; // anahtar -> manifest girdisi
    this.sounds = {};
    this.cache = new Map();
    this.ready = false;
  }

  async init() {
    const m = await fetchJSON(`${BASE}assets/models/manifest.json`);
    const s = await fetchJSON(`${BASE}assets/sounds/manifest.json`);
    this.models = (m && m.models) || {};
    this.sounds = (s && s.sounds) || {};
    // Önceden yükle (yalnızca manifestte tanımlı olanlar)
    await Promise.all(Object.keys(this.models).map((k) => this.loadModel(k)));
    this.ready = true;
  }

  hasModel(key) {
    return this.cache.get(key) != null;
  }

  async loadModel(key) {
    if (this.cache.has(key)) return this.cache.get(key);
    const entry = this.models[key];
    if (!entry || !entry.file) {
      this.cache.set(key, null);
      return null;
    }
    try {
      const gltf = await this.loader.loadAsync(`${BASE}assets/models/${entry.file}`);
      gltf.userData = { ...entry };
      this.cache.set(key, gltf);
      return gltf;
    } catch (e) {
      console.warn(`[Assets] "${key}" modeli yüklenemedi, prosedürel model kullanılacak.`, e?.message || e);
      this.cache.set(key, null);
      return null;
    }
  }

  /** Yüklenmiş GLTF varsa animasyonlu karakter örneği üretir; yoksa null. */
  createCharacter(key) {
    const gltf = this.cache.get(key);
    if (!gltf) return null;
    return new GLTFCharacter(gltf, gltf.userData || {});
  }

  soundUrl(name) {
    const f = this.sounds[name];
    return f ? `${BASE}assets/sounds/${f}` : null;
  }
}

// Oyunun kullandığı animasyon isimleri -> GLB klip isimlerinde aranacak anahtar kelimeler
const DEFAULT_CLIP_HINTS = {
  idle: ['idle', 'stand'],
  walk: ['walk'],
  run: ['run', 'sprint'],
  jump: ['jump'],
  attack1: ['attack1', 'attack_1', 'slash', 'attack', 'punch'],
  attack2: ['attack2', 'attack_2', 'slash2', 'attack'],
  attack3: ['attack3', 'attack_3', 'spin', 'attack'],
  heavy: ['heavy', 'power', 'attack'],
  hit: ['hit', 'hurt', 'damage', 'react'],
  death: ['death', 'die', 'dead'],
  dodge: ['dodge', 'roll', 'evade'],
  cast: ['cast', 'spell', 'magic'],
  fly: ['fly', 'flap'],
  roar: ['roar', 'scream', 'taunt'],
};

/**
 * GLTF tabanlı karakter görünümü. Prosedürel karakterle aynı arayüzü uygular:
 *   root, play(name, {once, duration}), update(dt), weaponSocket, setFacing()
 */
export class GLTFCharacter {
  constructor(gltf, entry) {
    this.root = new THREE.Group();
    const model = SkeletonUtils.clone(gltf.scene);
    this.materials = [];
    model.traverse((o) => {
      if (!o.isMesh) return;
      o.castShadow = true; o.receiveShadow = true;
      o.geometry.userData.shared = true;
      o.material = Array.isArray(o.material) ? o.material.map((m) => m.clone()) : o.material.clone();
      for (const m of Array.isArray(o.material) ? o.material : [o.material]) if (m.isMeshStandardMaterial) this.materials.push(m);
    });
    // ölçek: istenen yüksekliğe getir
    const box = new THREE.Box3().setFromObject(model);
    const h = box.max.y - box.min.y || 1;
    const targetH = entry.height || 1.8;
    const s = targetH / h;
    model.scale.setScalar(s);
    model.position.y = -box.min.y * s;
    if (entry.rotationY) model.rotation.y = entry.rotationY;
    this.root.add(model);
    this.model = model;
    this.mixer = new THREE.AnimationMixer(model);
    this.clips = gltf.animations || [];
    this.actions = {};
    this.current = null;
    const hints = { ...DEFAULT_CLIP_HINTS, ...(entry.clips || {}) };
    for (const [name, keys] of Object.entries(hints)) {
      const list = Array.isArray(keys) ? keys : [keys];
      const clip = this._findClip(list);
      if (clip) this.actions[name] = this.mixer.clipAction(clip);
    }
    // silah soketi
    const boneNames = entry.weaponBone ? [entry.weaponBone] : ['hand_r', 'handr', 'righthand', 'hand.r', 'mixamorigrighthand', 'wrist_r'];
    this.weaponSocket = null;
    model.traverse((o) => {
      if (this.weaponSocket) return;
      const n = o.name.toLowerCase().replace(/[^a-z_.]/g, '');
      if (boneNames.some((b) => n.includes(b.replace(/[^a-z_.]/g, '')))) this.weaponSocket = o;
    });
    if (!this.weaponSocket) {
      this.weaponSocket = new THREE.Object3D();
      this.weaponSocket.position.set(-0.35, targetH * 0.55, 0.3);
      this.root.add(this.weaponSocket);
    }
    this.isGLTF = true;
    this.play('idle');
  }

  _findClip(keys) {
    for (const k of keys) {
      const c = this.clips.find((c) => c.name.toLowerCase() === k.toLowerCase());
      if (c) return c;
    }
    for (const k of keys) {
      const c = this.clips.find((c) => c.name.toLowerCase().includes(k.toLowerCase()));
      if (c) return c;
    }
    return null;
  }

  play(name, opts = {}) {
    const a = this.actions[name] || this.actions.idle;
    if (!a) return;
    const once = !!opts.once;
    if (this.current === a && !once) return;
    a.reset();
    a.setLoop(once ? THREE.LoopOnce : THREE.LoopRepeat, Infinity);
    a.clampWhenFinished = once;
    if (opts.duration && a.getClip().duration > 0) a.timeScale = a.getClip().duration / opts.duration;
    else a.timeScale = opts.speed || 1;
    a.enabled = true;
    a.play();
    if (this.current && this.current !== a) this.current.crossFadeTo(a, opts.fade ?? 0.15, false);
    this.current = a;
  }

  setSpeed(s) {
    if (this.current) this.current.timeScale = s;
  }

  update(dt) {
    this.mixer.update(dt);
  }

  dispose() {
    this.mixer.stopAllAction();
  }
}

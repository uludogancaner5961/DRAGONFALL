// Dünya yöneticisi: bölge yükleme/boşaltma, atmosfer (sis, ışık, gökyüzü),
// ortam parçacıkları, etkileşimler (F), tetikleyiciler, tehlikeler, yıkılabilirler.
import * as THREE from 'three';
import { ZONES } from '../config.js';
import { Sky } from './sky.js';
import { createTerrain, terrainMinimap } from './terrain.js';
import { ZONE_BUILDERS } from './zones.js';
import { windUniform, createPortal } from './props.js';
import { disposeObject, rand } from '../core/utils.js';

const _v = new THREE.Vector3();

export class World {
  constructor(game) {
    this.game = game;
    this.physics = game.physics;
    this.sky = new Sky();
    this.hemi = new THREE.HemisphereLight(0xffffff, 0x444444, 1);
    this.sun = new THREE.DirectionalLight(0xffffff, 2);
    this.sun.castShadow = true;
    this.sun.shadow.camera.left = -32; this.sun.shadow.camera.right = 32;
    this.sun.shadow.camera.top = 32; this.sun.shadow.camera.bottom = -32;
    this.sun.shadow.camera.near = 1; this.sun.shadow.camera.far = 220;
    this.sun.shadow.bias = -0.0004;
    this.sun.shadow.normalBias = 0.04;
    this.sunDir = new THREE.Vector3(0, 1, 0);
    this.group = null;
    this.time = 0;
    this.zoneId = null;
  }

  portalFactory(x, z, locked) {
    return createPortal(this, x, z, locked);
  }

  heightAt(x, z) {
    return this.heightFn ? this.heightFn(x, z) : 0;
  }

  unload() {
    const g = this.game;
    if (this.group) {
      g.scene.remove(this.group);
      disposeObject(this.group);
    }
    this.group = null;
  }

  /** Bölgeyi kur. from: gelinen bölge (varış portalını bulmak için) */
  load(zoneId, from = null) {
    const g = this.game;
    this.unload();
    const Z = ZONES[zoneId];
    this.zoneId = zoneId;
    this.def = Z;
    this.group = new THREE.Group();
    this.group.name = 'zone_' + zoneId;
    this.emitters = [];
    this.animated = [];
    this.flickers = [];
    this.hazards = [];
    this.interactables = [];
    this.triggers = [];
    this.destructibles = [];
    this.portals = [];
    this.cracks = [];
    this.lightBudget = g.preset.lights;
    this.half = Z.size / 2;
    this.heightFn = () => 0;
    this.colorFn = (x, z, h, s, c) => c.setRGB(0.3, 0.3, 0.3);
    this.size = Z.size;

    // sahne temeli
    const scene = g.scene;
    scene.add(this.group);
    scene.add(this.hemi);
    scene.add(this.sun);
    scene.add(this.sun.target);
    scene.add(this.sky.mesh);

    // atmosfer
    const A = Z.atmosphere;
    this.atmo = { ...A };
    this.atmoTween = null;
    scene.fog = new THREE.FogExp2(A.fog, A.fogDensity * g.fogFactor());
    scene.background = new THREE.Color(A.fog);
    this.hemi.color.setHex(A.hemiSky);
    this.hemi.groundColor.setHex(A.hemiGround);
    this.hemi.intensity = A.hemiIntensity;
    this.sun.color.setHex(A.sun);
    this.sun.intensity = A.sunIntensity;
    this.sunDir.set(...A.sunDir).normalize();
    this.sky.apply(A);
    g.renderer.toneMappingExposure = A.exposure || 1;
    scene.environmentIntensity = Z.outdoor ? 0.35 : 0.2;

    // fizik sıfırla ve bölgeyi kur
    this.physics.reset((x, z) => this.heightFn(x, z), this.half);
    const builder = ZONE_BUILDERS[zoneId];
    const info = builder(this, g) || {};
    // arazi (iç mekânlar kendi zeminini kurar)
    if (Z.outdoor) {
      const terrain = createTerrain({ size: Z.size, segments: g.preset.terrainSeg, heightFn: this.heightFn, colorFn: this.colorFn });
      this.group.add(terrain);
      this.terrain = terrain;
    }
    this.minimap = info.minimap || terrainMinimap({ size: Z.size, heightFn: this.heightFn, colorFn: this.colorFn });

    // portallar (çevrimiçi oynarken köyde şehre dönüş geçidi de açılır)
    const portals = [...Z.portals];
    if (g.online && zoneId === 'village') portals.push({ to: 'lobby', pos: [34, 2] });
    for (const pdef of portals) this.addPortalInteractable(pdef);

    // varış noktası
    let spawn = new THREE.Vector3(Z.spawn[0], 0, Z.spawn[1]);
    let facing = Math.atan2(-spawn.x, -spawn.z);
    if (from) {
      const back = portals.find((p) => p.to === from);
      if (back) {
        const pp = new THREE.Vector3(back.pos[0], 0, back.pos[1]);
        const inward = pp.clone().multiplyScalar(-1).normalize();
        spawn = pp.addScaledVector(inward, 7);
        facing = Math.atan2(inward.x, inward.z);
      }
    }
    if (info.spawn) { spawn = info.spawn; facing = info.facing ?? facing; }
    spawn.y = this.heightAt(spawn.x, spawn.z);
    this.spawnPoint = spawn.clone();
    this.spawnFacing = facing;
    return { spawn, facing };
  }

  /** Geçit açık mı? (çevrimiçi bölgeler her zaman açık) */
  portalOpen(to) {
    return !!ZONES[to]?.online || to === 'village' || this.game.state.unlocked.includes(to);
  }

  addPortalInteractable(pdef) {
    const g = this.game;
    const unlocked = this.portalOpen(pdef.to);
    const P = this.portalFactory(pdef.pos[0], pdef.pos[1], !unlocked);
    const pos = new THREE.Vector3(pdef.pos[0], this.heightAt(pdef.pos[0], pdef.pos[1]), pdef.pos[1]);
    const target = ZONES[pdef.to];
    const portal = { pos, to: pdef.to, P };
    this.portals.push(portal);
    this.interactables.push({
      pos, radius: 4.5, marker: 'portal', portal,
      label: () => (this.portalOpen(pdef.to)
        ? (target.online ? `F — ${target.name} (Çevrimiçi lobi)` : pdef.to === 'village' && this.zoneId === 'lobby' ? 'F — Maceraya Çık (Başlangıç Köyü · PvE)' : `F — ${target.name} (Önerilen Sv. ${target.recLevel})`)
        : `Mühürlü: ${target.name} — ana görevle açılır`),
      action: () => {
        if (!this.portalOpen(pdef.to)) {
          g.ui.toast('Bu geçit mühürlü. Ana görevi ilerlet.', 'warn');
          g.audio.play('error');
          return;
        }
        if (g.bossFight) { g.ui.toast('Savaş sürerken kaçamazsın!', 'warn'); return; }
        if (pdef.to === 'dungeon') { g.ui.dungeonPicker(); return; }
        g.travel(pdef.to);
      },
    });
  }

  /** Mühür durumu değiştiyse portal renklerini güncelle */
  refreshPortals() {
    const g = this.game;
    for (const p of this.portals) {
      const unlocked = this.portalOpen(p.to);
      p.P.uniforms.uColor.value.setHex(unlocked ? 0x8a4cff : 0xff2a2a);
      p.P.uniforms.uLocked.value = unlocked ? 0 : 1;
    }
  }

  addInteractable(o) {
    this.interactables.push(o);
    return o;
  }

  addTrigger(pos, radius, fn, once = true) {
    this.triggers.push({ pos, radius, fn, once, done: false });
  }

  /** En yakın etkileşim nesnesi */
  nearestInteractable(pos) {
    let best = null, bd = Infinity;
    for (const it of this.interactables) {
      if (it.enabled && !it.enabled()) continue;
      const d = Math.hypot(it.pos.x - pos.x, it.pos.z - pos.z);
      if (d < it.radius && d < bd) { bd = d; best = it; }
    }
    return best;
  }

  interact() {
    const p = this.game.player;
    const it = this.nearestInteractable(p.position);
    if (it) { it.action(); return true; }
    return false;
  }

  destroyNear(pos, radius, max = 2) {
    let n = 0;
    for (const d of this.destructibles) {
      if (!d.alive) continue;
      if (d.pos.distanceTo(pos) < radius) { d.destroy(this.game); if (++n >= max) break; }
    }
  }

  addCracks(center, count) {
    const g = this.game;
    for (let i = 0; i < count; i++) {
      const a = Math.random() * Math.PI * 2, r = rand(4, 30);
      const x = center.x + Math.cos(a) * r, z = center.z + Math.sin(a) * r;
      const len = rand(4, 10);
      const geo = new THREE.PlaneGeometry(0.5, len);
      geo.rotateX(-Math.PI / 2);
      const mat = new THREE.MeshBasicMaterial({ color: 0xff2a10, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false });
      const crack = new THREE.Mesh(geo, mat);
      crack.position.set(x, this.heightAt(x, z) + 0.06, z);
      crack.rotation.y = Math.random() * Math.PI;
      this.group.add(crack);
      this.cracks.push({ mesh: crack, mat, t: 0 });
      g.effects.debris(crack.position, 8, 0x2a2224, 4);
    }
  }

  /** Atmosferi birkaç saniyede yumuşakça değiştir (boss aşamaları için) */
  shiftAtmosphere(over, dur = 3) {
    this.atmoTween = { from: { ...this.atmo }, to: { ...this.atmo, ...over }, t: 0, dur };
  }

  updateAtmosphere(dt) {
    const tw = this.atmoTween;
    if (!tw) return;
    tw.t += dt;
    const k = Math.min(1, tw.t / tw.dur);
    const A = { ...tw.to };
    const ca = new THREE.Color(), cb = new THREE.Color();
    for (const key of ['fog', 'skyTop', 'skyHorizon', 'sun', 'hemiSky', 'hemiGround', 'cloudColor']) {
      A[key] = ca.setHex(tw.from[key]).lerp(cb.setHex(tw.to[key]), k).getHex();
    }
    for (const key of ['fogDensity', 'sunIntensity', 'hemiIntensity', 'stars', 'clouds', 'exposure']) {
      A[key] = (tw.from[key] ?? 1) + ((tw.to[key] ?? 1) - (tw.from[key] ?? 1)) * k;
    }
    const g = this.game;
    const scene = g.scene;
    if (scene.fog) { scene.fog.color.setHex(A.fog); scene.fog.density = A.fogDensity * g.fogFactor(); }
    scene.background && scene.background.setHex(A.fog);
    this.hemi.color.setHex(A.hemiSky);
    this.hemi.groundColor.setHex(A.hemiGround);
    this.hemi.intensity = A.hemiIntensity;
    this.sun.color.setHex(A.sun);
    this.sun.intensity = A.sunIntensity;
    this.sky.apply(A);
    g.renderer.toneMappingExposure = A.exposure || 1;
    this.atmo = A;
    if (k >= 1) this.atmoTween = null;
  }

  update(dt) {
    const g = this.game;
    this.time += dt;
    windUniform.value = this.time;
    this.updateAtmosphere(dt);
    const cam = g.camera.position;
    this.sky.update(dt, g.camera, () => {
      g.effects.flash(_v.set(cam.x + rand(-40, 40), cam.y + 50, cam.z + rand(-40, 40)), 0xb0a0ff, 120, 0.3, 200);
      g.audio.play('thunder', { volume: 0.35, pitch: 0.6 });
    });
    // gölge kamerası oyuncuyu takip eder
    const p = g.player;
    if (p) {
      const c = p.position;
      this.sun.target.position.set(c.x, c.y, c.z);
      this.sun.position.set(c.x + this.sunDir.x * 80, c.y + this.sunDir.y * 80, c.z + this.sunDir.z * 80);
    }
    for (const fn of this.animated) fn(dt, this.time);
    for (const f of this.flickers) f.light.intensity = f.base * (0.85 + Math.sin(this.time * 9 + f.ph) * 0.08 + Math.sin(this.time * 23 + f.ph * 2) * 0.07);
    for (const c of this.cracks) { c.t += dt; c.mat.opacity = Math.min(0.9, c.t * 2) * (0.75 + Math.sin(this.time * 3 + c.mesh.position.x) * 0.25); }

    // yayıcılar (mesafe kontrollü)
    const q = g.effects.quality;
    for (const e of this.emitters) {
      const d2 = (e.pos.x - cam.x) ** 2 + (e.pos.z - cam.z) ** 2;
      if (d2 > 3600) continue;
      switch (e.kind) {
        case 'torch':
          if (Math.random() < dt * 14 * q) g.effects.fire(e.pos, 1, 0.08, 1.6, 0.35);
          if (e.flame) e.flame.scale.set(1 + Math.sin(this.time * 17 + e.pos.x) * 0.15, 1 + Math.sin(this.time * 13 + e.pos.z) * 0.25, 1);
          break;
        case 'campfire':
          if (Math.random() < dt * 30 * q) g.effects.fire(e.pos, 1, 0.35, 2.4, 0.7);
          if (Math.random() < dt * 3 * q) g.effects.smoke(_v.copy(e.pos).setY(e.pos.y + 1.5), 1, 0x3a3634, 1.2, 1.2);
          break;
        case 'chimney':
          if (Math.random() < dt * 2 * q) g.effects.smoke(e.pos, 1, 0x4a4644, 1.4, 1.0);
          break;
        case 'lava':
          if (Math.random() < dt * 6 * q) {
            const a = Math.random() * Math.PI * 2, r = Math.random() * e.r * 0.8;
            g.effects.fire(_v.set(e.pos.x + Math.cos(a) * r, e.pos.y, e.pos.z + Math.sin(a) * r), 1, 0.1, 2.5, 0.5);
          }
          break;
        case 'portal':
          if (Math.random() < dt * 10 * q) {
            const c = new THREE.Color(e.color);
            g.effects.add.spawn(e.pos.x + rand(-2, 2), e.pos.y + rand(-2.5, 2.5), e.pos.z + rand(-2, 2), 0, rand(0.3, 1), 0, c.r * 2, c.g * 2, c.b * 2, rand(0.1, 0.25), 1.2, -0.2, 0.5, 0);
          }
          break;
        default: break;
      }
    }
    this.ambientParticles(dt);

    // tetikleyiciler
    if (p && !p.dead) {
      for (const t of this.triggers) {
        if (t.done) continue;
        if (Math.hypot(p.position.x - t.pos.x, p.position.z - t.pos.z) < t.radius) {
          if (t.once) t.done = true;
          t.fn();
        }
      }
      // tehlikeler (lav)
      for (const h of this.hazards) {
        if (Math.hypot(p.position.x - h.x, p.position.z - h.z) < h.r && p.onGround) {
          h._tick = (h._tick || 0) - dt;
          if (h._tick <= 0) {
            h._tick = 0.5;
            g.combat.hitPlayer(Math.round(p.maxHp * h.dps), null, { silentDodge: true });
            g.effects.fire(p.position, 4, 0.3, 2, 0.6);
          }
        }
      }
    }
  }

  ambientParticles(dt) {
    const g = this.game;
    const kind = this.def.atmosphere.particles;
    const c = g.camera.position;
    const q = g.effects.quality;
    const R = 26;
    const n = dt * 40 * q;
    for (let i = 0; i < n; i++) {
      if (Math.random() > n - i) break;
      const x = c.x + rand(-R, R), z = c.z + rand(-R, R);
      const gh = this.heightAt(x, z);
      switch (kind) {
        case 'fireflies':
          if (Math.random() < 0.3) g.effects.add.spawn(x, gh + rand(0.5, 3), z, rand(-0.3, 0.3), rand(-0.1, 0.2), rand(-0.3, 0.3), 1.2, 1.8, 0.5, rand(0.06, 0.12), rand(2, 4), 0, 0, 0);
          break;
        case 'embers':
          g.effects.add.spawn(x, gh + rand(0, 2), z, rand(-0.5, 0.5), rand(1, 2.5), rand(-0.5, 0.5), 2.2, 0.8, 0.2, rand(0.05, 0.12), rand(2, 4), -0.2, 0.1, 0);
          break;
        case 'snow':
          g.effects.alpha.spawn(x, c.y + rand(4, 14), z, rand(-0.8, 0.2), rand(-2, -1), rand(-0.3, 0.3), 0.95, 0.97, 1, rand(0.06, 0.12), rand(4, 7), 0, 0, 0);
          break;
        case 'ash':
          g.effects.alpha.spawn(x, c.y + rand(2, 12), z, rand(-0.4, 0.4), rand(-0.8, -0.3), rand(-0.4, 0.4), 0.05, 0.045, 0.045, rand(0.05, 0.1), rand(4, 7), 0, 0, 0);
          if (this.zoneId === 'lair' && Math.random() < 0.25) g.effects.add.spawn(x, gh + rand(0, 2), z, 0, rand(0.5, 1.5), 0, 2.0, 0.2, 0.25, rand(0.05, 0.1), rand(2, 3), -0.2, 0, 0);
          break;
        case 'dust':
          if (Math.random() < 0.3) g.effects.alpha.spawn(x, gh + rand(0.3, 4), z, rand(-0.1, 0.1), rand(-0.05, 0.05), rand(-0.1, 0.1), 0.16, 0.14, 0.12, rand(0.03, 0.06), rand(3, 5), 0, 0, 0);
          break;
        default: break;
      }
    }
  }
}

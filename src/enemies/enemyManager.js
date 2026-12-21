// Düşman yöneticisi: doğma noktaları, yeniden doğma, performans yönetimi
// (uzaktaki düşmanlar gizlenir, animasyon LOD, maksimum düşman sayısı).
import * as THREE from 'three';
import { Enemy } from './enemy.js';
import { rand, chance } from '../core/utils.js';

export class EnemyManager {
  constructor(game) {
    this.game = game;
    this.list = [];
    this.spawners = [];
    this._cam = new THREE.Vector3();
    this._frustum = new THREE.Frustum();
    this._pm = new THREE.Matrix4();
    this._sphere = new THREE.Sphere();
  }

  clear() {
    for (const e of this.list) e.dispose();
    this.list.length = 0;
    this.spawners.length = 0;
  }

  get aliveCount() {
    let n = 0;
    for (const e of this.list) if (!e.dead) n++;
    return n;
  }

  /**
   * Doğma noktası ekle.
   * @param {object} s {type, pos:[x,z], radius, count, level, eliteChance, respawn, named}
   */
  addSpawner(s) {
    const sp = { radius: 8, count: 3, level: 1, eliteChance: 0.05, respawn: 45, ...s, alive: 0, timers: [] };
    this.spawners.push(sp);
    for (let i = 0; i < sp.count; i++) this.spawnFromSpawner(sp);
    return sp;
  }

  spawnFromSpawner(sp) {
    const a = rand(0, Math.PI * 2), r = rand(0, sp.radius);
    const pos = new THREE.Vector3(sp.pos[0] + Math.cos(a) * r, 0, sp.pos[1] + Math.sin(a) * r);
    // engelin içine doğmasın
    this.game.physics.resolve(pos, 1, 2);
    const e = this.spawn(sp.type, pos, { level: sp.level + Math.floor(rand(0, 2)), elite: sp.elite || chance(sp.eliteChance), spawner: sp, named: sp.named });
    if (e) sp.alive++;
    return e;
  }

  spawn(type, pos, opts = {}) {
    const coop = this.game.coop;
    // ortak örnekte yalnızca host canavar doğurur; diğerleri sunucudan gelen kuklaları kurar
    if (coop && coop.isHost === false && !opts.puppet) return null;
    const max = this.game.preset.maxEnemies;
    if (!opts.force && this.aliveCount >= max) return null;
    const e = new Enemy(this.game, type, { ...opts, pos });
    if (opts.named) { e.named = opts.named; e.name = opts.named; }
    if (opts.id) e.uniqueId = opts.id;
    if (opts.mini) e.miniBoss = true;
    this.list.push(e);
    if (coop && !opts.puppet) coop.onSpawned(e);
    return e;
  }

  add(entity) {
    this.list.push(entity);
    const coop = this.game.coop;
    if (coop && !entity.puppet && entity.isBoss) coop.onSpawned(entity);
    return entity;
  }

  onKilled(e) {
    const sp = e.spawner;
    if (sp && !e.noRespawn) {
      sp.alive--;
      if (sp.respawn > 0 && !sp.once) sp.timers.push(sp.respawn * rand(0.8, 1.2));
    }
  }

  update(dt) {
    const g = this.game;
    const cam = g.camera.position;
    const drawDist = g.preset.drawDistance;
    g.camera.updateMatrixWorld();
    this._pm.multiplyMatrices(g.camera.projectionMatrix, g.camera.matrixWorldInverse);
    this._frustum.setFromProjectionMatrix(this._pm);
    for (let i = this.list.length - 1; i >= 0; i--) {
      const e = this.list[i];
      const d = e.position.distanceTo(cam);
      this._sphere.center.copy(e.position);
      this._sphere.radius = Math.max(2, e.height);
      e.inView = this._frustum.intersectsSphere(this._sphere);
      const visible = d < drawDist + e.radius * 3 || e.isBoss;
      e.root.visible = visible;
      // çok uzak ve boşta olan düşmanları seyrek güncelle
      if (!visible && !e.isBoss && (e.state === 'idle' || e.state === 'patrol') && !e.dead) {
        e._skip = (e._skip || 0) + dt;
        if (e._skip < 0.5) continue;
        e.update(e._skip, d);
        e._skip = 0;
        continue;
      }
      e.update(dt, d);
      if (e.removed) {
        e.dispose();
        this.list.splice(i, 1);
      }
    }
    // yeniden doğma
    const p = g.player;
    for (const sp of this.spawners) {
      for (let k = sp.timers.length - 1; k >= 0; k--) {
        sp.timers[k] -= dt;
        if (sp.timers[k] <= 0) {
          const far = !p || Math.hypot(p.position.x - sp.pos[0], p.position.z - sp.pos[1]) > 30;
          if (far && sp.alive < sp.count) {
            if (this.spawnFromSpawner(sp)) sp.timers.splice(k, 1);
            else sp.timers[k] = 5;
          } else sp.timers[k] = 5;
        }
      }
    }
  }

  nearestTo(pos, maxDist = Infinity, filter) {
    let best = null, bd = maxDist;
    for (const e of this.list) {
      if (e.dead || !e.targetable) continue;
      if (filter && !filter(e)) continue;
      const d = e.position.distanceTo(pos);
      if (d < bd) { bd = d; best = e; }
    }
    return best;
  }
}

// Mermi sistemi: gölge dalgası, zehir tükürüğü, ateş topları, karanlık küreler,
// gökten düşen meteorlar. Her mermi gerçek çarpışma kontrolüyle hasar verir.
import * as THREE from 'three';

const _h = new THREE.Vector3();

export class Projectiles {
  constructor(game) {
    this.game = game;
    this.list = [];
    this.sphereGeo = new THREE.SphereGeometry(1, 16, 12);
    // Hilal (Shadow Slash) geometrisi
    const shape = new THREE.Shape();
    shape.absarc(0, 0, 1, Math.PI * 0.1, Math.PI * 0.9, false);
    shape.absarc(0, -0.35, 0.85, Math.PI * 0.85, Math.PI * 0.15, true);
    this.crescentGeo = new THREE.ShapeGeometry(shape, 24);
    this.crescentGeo.rotateX(-Math.PI / 2); // yatay
    this.crescentGeo.rotateY(Math.PI); // uç +Z
    this.coreMat = new THREE.MeshBasicMaterial({ color: 0xffffff });
  }

  reset() {
    for (const p of this.list) p.mesh && p.mesh.parent && p.mesh.parent.remove(p.mesh);
    this.list.length = 0;
  }

  /**
   * @param {object} o
   *  pos, dir (birim), speed, radius, life, owner: 'player'|'enemy',
   *  damage: fn(target) | number, color, kind: 'orb'|'crescent'|'meteor',
   *  pierce: bool, gravity, onHit(target,pos), onExpire(pos), size
   */
  spawn(o) {
    const g = this.game;
    const p = {
      pos: o.pos.clone(), vel: o.dir.clone().multiplyScalar(o.speed || 20), radius: o.radius || 0.5,
      life: o.life || 3, owner: o.owner || 'enemy', damage: o.damage, color: o.color ?? 0xffffff,
      kind: o.kind || 'orb', pierce: !!o.pierce, gravity: o.gravity || 0, onHit: o.onHit, onExpire: o.onExpire,
      hit: new Set(), size: o.size || 0.4, trail: o.trail ?? true, explodeOnGround: o.explodeOnGround ?? true, t: 0,
      homing: o.homing || null, // { target, turn }: yavaşça hedefe döner (kaçınılabilir)
    };
    let mesh;
    if (p.kind === 'crescent') {
      mesh = new THREE.Mesh(this.crescentGeo, new THREE.MeshBasicMaterial({
        color: p.color, transparent: true, opacity: 0.95, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, depthWrite: false,
      }));
      mesh.scale.setScalar(p.size);
      mesh.rotation.y = Math.atan2(o.dir.x, o.dir.z);
    } else {
      mesh = new THREE.Mesh(this.sphereGeo, new THREE.MeshBasicMaterial({ color: p.color, transparent: true, opacity: 0.95, blending: THREE.AdditiveBlending, depthWrite: false }));
      mesh.scale.setScalar(p.size);
      const core = new THREE.Mesh(this.sphereGeo, this.coreMat);
      core.scale.setScalar(0.45);
      mesh.add(core);
    }
    mesh.position.copy(p.pos);
    g.scene.add(mesh);
    p.mesh = mesh;
    this.list.push(p);
    return p;
  }

  update(dt) {
    const g = this.game;
    for (let i = this.list.length - 1; i >= 0; i--) {
      const p = this.list[i];
      p.t += dt;
      p.life -= dt;
      p.vel.y -= p.gravity * dt;
      const H = p.homing;
      if (H && H.target && !H.target.dead) {
        const sp = p.vel.length();
        _h.set(H.target.position.x - p.pos.x, H.target.position.y + 1 - p.pos.y, H.target.position.z - p.pos.z).setLength(sp);
        p.vel.lerp(_h, 1 - Math.exp(-dt * H.turn)).setLength(sp);
      }
      p.pos.addScaledVector(p.vel, dt);
      p.mesh.position.copy(p.pos);
      if (p.kind === 'crescent') p.mesh.material.opacity = Math.min(0.95, p.life * 2);
      // iz parçacıkları
      if (p.trail) {
        const c = new THREE.Color(p.color);
        g.effects.add.spawn(p.pos.x, p.pos.y, p.pos.z, (Math.random() - 0.5), (Math.random() - 0.5), (Math.random() - 0.5),
          c.r * 1.5, c.g * 1.5, c.b * 1.5, p.size * (p.kind === 'crescent' ? 0.8 : 1.4), 0.35, 0, 1, 0.2);
      }
      let dead = p.life <= 0;
      // çarpışma
      if (!dead) {
        if (p.owner === 'player') {
          for (const e of g.enemies.list) {
            if (e.dead || !e.targetable || p.hit.has(e)) continue;
            const dx = e.position.x - p.pos.x, dz = e.position.z - p.pos.z;
            const dy = p.pos.y - (e.position.y + e.height * 0.5);
            if (Math.hypot(dx, dz) < p.radius + e.radius && Math.abs(dy) < e.height * 0.6 + p.radius) {
              p.hit.add(e);
              p.onHit && p.onHit(e, p.pos);
              if (!p.pierce) { dead = true; break; }
            }
          }
        } else if (p.owner !== 'fx') { // 'fx': yalnızca görsel (diğer oyuncuların yetenekleri)
          for (const a of g.combat.alliesInRadius(p.pos, p.radius + 0.2)) {
            if (p.hit.has(a)) continue;
            const dy = p.pos.y - (a.position.y + 1);
            if (Math.abs(dy) > 1.6 + p.radius) continue;
            p.hit.add(a);
            p.onHit && p.onHit(a, p.pos);
            if (!p.pierce) { dead = true; break; }
          }
        }
        // zemin / engel
        const gh = g.physics.groundHeight(p.pos.x, p.pos.z);
        if (p.pos.y <= gh + 0.1) {
          if (p.explodeOnGround) dead = true;
          else p.pos.y = gh + 0.1;
        } else if (p.kind !== 'meteor' && g.physics.pointBlocked(p.pos.x, p.pos.y, p.pos.z, 0)) dead = true;
      }
      if (dead) {
        p.onExpire && p.onExpire(p.pos);
        p.mesh.parent && p.mesh.parent.remove(p.mesh);
        p.mesh.material.dispose();
        this.list.splice(i, 1);
      }
    }
  }
}

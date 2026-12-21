// Dünyadaki ganimetler: altın, malzeme, iksir ve ekipman düşmeleri.
// Nadirliğe göre renkli ışık sütunu; oyuncu yaklaşınca otomatik toplanır.
import * as THREE from 'three';
import { RARITIES, RARITY_INDEX, MATERIALS } from '../config.js';
import { rollEnemyLoot, rollChest } from './lootRoll.js';
import { rand } from '../core/utils.js';

export class Loot {
  constructor(game) {
    this.game = game;
    this.drops = [];
    this.orbGeo = new THREE.OctahedronGeometry(0.18, 0);
    this.coinGeo = new THREE.CylinderGeometry(0.12, 0.12, 0.03, 12);
    this.beamGeo = new THREE.CylinderGeometry(0.06, 0.18, 3.5, 8, 1, true);
    this.beamGeo.translate(0, 1.75, 0);
  }

  clear() {
    for (const d of this.drops) this.removeDrop(d);
    this.drops.length = 0;
  }

  removeDrop(d) {
    d.mesh.parent && d.mesh.parent.remove(d.mesh);
    d.mesh.traverse((o) => { if (o.material) o.material.dispose(); });
  }

  dropFromEnemy(e) {
    const g = this.game;
    const pos = e.position.clone();
    pos.y = g.physics.groundHeight(pos.x, pos.z);
    const d = g.stats.derived;
    const tierBonus = g.zoneId === 'dungeon' ? (g.state.dungeonTier - 1) * 0.3 : 0;
    for (const it of rollEnemyLoot(e, { luck: d.lootBonus || 0, goldBonus: d.goldBonus || 0, tierBonus })) this.spawn(pos, it);
  }

  /** Sandık içeriği */
  dropChest(pos, level, quality = 1) {
    for (const it of rollChest(level, quality, this.game.stats.derived.lootBonus || 0)) this.spawn(pos, it);
  }


  spawn(pos, item) {
    const g = this.game;
    const group = new THREE.Group();
    let color;
    if (item.gold) {
      color = 0xffc840;
      const mat = new THREE.MeshStandardMaterial({ color: 0xffc840, metalness: 1, roughness: 0.25, emissive: 0x6a4a00, emissiveIntensity: 0.6 });
      mat.userData.shared = false;
      for (let i = 0; i < 3; i++) {
        const c = new THREE.Mesh(this.coinGeo, mat);
        c.position.set(rand(-0.1, 0.1), i * 0.035, rand(-0.1, 0.1));
        group.add(c);
      }
    } else {
      if (item.kind === 'material') color = parseInt((MATERIALS[item.mat]?.color || '#ffffff').slice(1), 16);
      else if (item.kind === 'consumable') color = item.cons === 'hp_potion' ? 0xff4040 : 0x4080ff;
      else color = RARITIES[RARITY_INDEX[item.rarity] || 0].glow;
      const orb = new THREE.Mesh(this.orbGeo, new THREE.MeshBasicMaterial({ color }));
      orb.scale.setScalar(item.kind === 'equip' ? 1.3 : 0.9);
      group.add(orb);
      const rIdx = item.kind === 'equip' ? RARITY_INDEX[item.rarity] : 0;
      if (item.kind === 'equip' && rIdx >= 1) {
        const beam = new THREE.Mesh(this.beamGeo, new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.35 + rIdx * 0.08, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide }));
        beam.scale.set(1, 0.6 + rIdx * 0.35, 1);
        group.add(beam);
      }
    }
    group.position.copy(pos).setY(pos.y + 1);
    g.scene.add(group);
    const a = rand(0, Math.PI * 2), s = rand(1.5, 3.5);
    this.drops.push({ item, mesh: group, vel: new THREE.Vector3(Math.cos(a) * s, rand(4, 7), Math.sin(a) * s), age: 0, color, grounded: false });
  }

  update(dt) {
    const g = this.game;
    const p = g.player;
    for (let i = this.drops.length - 1; i >= 0; i--) {
      const d = this.drops[i];
      d.age += dt;
      const m = d.mesh;
      const gh = g.physics.groundHeight(m.position.x, m.position.z);
      if (!d.grounded) {
        d.vel.y -= 18 * dt;
        m.position.addScaledVector(d.vel, dt);
        if (m.position.y <= gh + 0.35) { m.position.y = gh + 0.35; d.grounded = true; }
      } else {
        m.position.y = gh + 0.35 + Math.sin(d.age * 3) * 0.08;
      }
      m.rotation.y += dt * 2;
      if (!p || p.dead || d.age < 0.5) continue;
      const dist = m.position.distanceTo(p.position) - 1;
      if (dist < 2.5) {
        // mıknatıs
        m.position.lerp(p.position.clone().setY(p.position.y + 1), 1 - Math.exp(-dt * 10));
        if (dist < 0.6) {
          let ok = true;
          if (d.item.gold) {
            g.state.gold += d.item.gold;
            g.ui.floating.spawn(`+${d.item.gold} altın`, m.position, 'gold');
            g.audio.play('coin', { volume: 0.5 });
          } else {
            ok = g.inventory.add(d.item);
            if (ok) g.audio.play(d.item.kind === 'equip' && RARITY_INDEX[d.item.rarity] >= 3 ? 'rareDrop' : 'pickup', { volume: 0.6 });
          }
          if (ok) {
            this.removeDrop(d);
            this.drops.splice(i, 1);
          } else d.age = -3; // envanter dolu: biraz bekle
        }
      }
      if (d.age > 180) { this.removeDrop(d); this.drops.splice(i, 1); }
    }
  }
}

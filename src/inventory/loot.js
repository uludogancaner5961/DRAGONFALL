// Dünyadaki ganimetler: altın, malzeme, iksir ve ekipman düşmeleri.
// Nadirliğe göre renkli ışık sütunu; oyuncu yaklaşınca otomatik toplanır.
import * as THREE from 'three';
import { ENEMY_TYPES, RARITIES, RARITY_INDEX, MATERIALS } from '../config.js';
import { generateItem, makeMaterial, makeConsumable, rollRarity } from './items.js';
import { rand, randInt, chance } from '../core/utils.js';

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
    const gold = Math.round(rand(e.goldRange[0], e.goldRange[1]));
    if (gold > 0) this.spawn(pos, { gold });
    const T = ENEMY_TYPES[e.type];
    if (T && T.loot) {
      for (const [mat, p] of T.loot) if (chance(p * (e.isElite ? 2 : 1))) this.spawn(pos, makeMaterial(mat, e.isElite ? randInt(2, 3) : 1));
    }
    if (chance(e.isBoss ? 1 : e.isElite ? 0.4 : 0.07)) this.spawn(pos, makeConsumable(chance(0.6) ? 'hp_potion' : 'mp_potion', e.isBoss ? 3 : 1));
    const ilvl = e.level || 1;
    const tierBonus = g.zoneId === 'dungeon' ? (g.state.dungeonTier - 1) * 0.3 : 0;
    if (e.isBoss) {
      const n = e.bossId === 'astragon' ? 5 : e.bossId === 'vyrax' ? 4 : 3;
      const minR = e.bossId === 'astragon' ? 'legendary' : e.bossId === 'vyrax' ? 'epic' : 'rare';
      for (let i = 0; i < n; i++) this.spawn(pos, generateItem(null, ilvl, rollRarity(2 + tierBonus, minR)));
      if (e.bossId === 'vyrax' || e.bossId === 'astragon') this.spawn(pos, makeMaterial('dragon_scale', 5));
      this.spawn(pos, makeMaterial('shadow_essence', e.bossId === 'astragon' ? 10 : 4));
    } else if (chance(e.isElite ? 0.65 : 0.11 + tierBonus * 0.05)) {
      this.spawn(pos, generateItem(null, ilvl, rollRarity((e.isElite ? 1 : 0) + tierBonus)));
    }
  }

  /** Sandık içeriği */
  dropChest(pos, level, quality = 1) {
    this.spawn(pos, { gold: Math.round(rand(20, 40) * (1 + level * 0.3) * quality) });
    const n = quality > 1.5 ? 3 : 2;
    for (let i = 0; i < n; i++) this.spawn(pos, generateItem(null, level, rollRarity(quality, quality > 1.5 ? 'rare' : 'uncommon')));
    if (chance(0.6)) this.spawn(pos, makeConsumable('hp_potion', randInt(1, 2)));
    if (chance(0.4)) this.spawn(pos, makeMaterial('shadow_essence', 1));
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

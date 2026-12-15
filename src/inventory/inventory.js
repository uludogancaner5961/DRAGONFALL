// Envanter ve ekipman yönetimi.
import { EQUIP_SLOTS, CONSUMABLES, MATERIALS } from '../config.js';
import { makeMaterial, makeConsumable, generateItem, itemPower } from './items.js';

export const INVENTORY_SIZE = 40;

export class Inventory {
  constructor(game) {
    this.game = game;
    this.potionCd = 0;
  }

  get items() {
    return this.game.state.inventory;
  }
  get equipment() {
    return this.game.state.equipment;
  }

  get full() {
    return this.items.length >= INVENTORY_SIZE;
  }

  /** Eşya ekle (yığılabilirleri birleştirir). Başarısızsa false. */
  add(item, silent = false) {
    const g = this.game;
    if (item.kind === 'material' || item.kind === 'consumable') {
      const key = item.kind === 'material' ? 'mat' : 'cons';
      const ex = this.items.find((x) => x.kind === item.kind && x[key] === item[key]);
      if (ex) {
        ex.qty += item.qty;
        g.events.emit('itemAdded', item);
        if (!silent) g.ui.pickup(item);
        return true;
      }
    }
    if (this.full) {
      if (!silent) g.ui.toast('Envanter dolu!', 'warn');
      return false;
    }
    this.items.push(item);
    g.events.emit('itemAdded', item);
    if (!silent) g.ui.pickup(item);
    // boş slota otomatik kuşan
    if (item.kind === 'equip' && !this.equipment[item.slot]) this.equip(item.id, true);
    return true;
  }

  addMaterial(id, qty = 1) {
    return this.add(makeMaterial(id, qty));
  }

  addPotion(id, qty = 1) {
    return this.add(makeConsumable(id, qty));
  }

  countMaterial(id) {
    const it = this.items.find((x) => x.kind === 'material' && x.mat === id);
    return it ? it.qty : 0;
  }

  countPotion(id) {
    const it = this.items.find((x) => x.kind === 'consumable' && x.cons === id);
    return it ? it.qty : 0;
  }

  removeMaterial(id, qty) {
    const it = this.items.find((x) => x.kind === 'material' && x.mat === id);
    if (!it || it.qty < qty) return false;
    it.qty -= qty;
    if (it.qty <= 0) this.items.splice(this.items.indexOf(it), 1);
    return true;
  }

  find(id) {
    return this.items.find((x) => x.id === id);
  }

  equip(id, silent = false) {
    const it = this.find(id);
    if (!it || it.kind !== 'equip') return false;
    const prev = this.equipment[it.slot];
    this.items.splice(this.items.indexOf(it), 1);
    this.equipment[it.slot] = it;
    if (prev) this.items.push(prev);
    this.afterEquipChange();
    if (!silent) this.game.audio.play('equip');
    return true;
  }

  unequip(slot) {
    const it = this.equipment[slot];
    if (!it) return false;
    if (this.full) { this.game.ui.toast('Envanter dolu!', 'warn'); return false; }
    delete this.equipment[slot];
    this.items.push(it);
    this.afterEquipChange();
    this.game.audio.play('equip');
    return true;
  }

  afterEquipChange() {
    this.game.stats.recompute();
    const w = this.equipment.weapon;
    this.game.player && this.game.player.setWeaponLook(w ? w.rarity : 'common');
    this.game.events.emit('equipmentChanged');
  }

  sell(id) {
    const it = this.find(id);
    if (!it) return false;
    const val = it.value * (it.qty || 1);
    this.items.splice(this.items.indexOf(it), 1);
    this.game.state.gold += val;
    this.game.audio.play('coin');
    this.game.ui.toast(`${it.name} satıldı: +${val} altın`, 'gold');
    return true;
  }

  /** Tüm sıradan ekipmanları sat */
  sellJunk() {
    const junk = this.items.filter((x) => x.kind === 'equip' && (x.rarity === 'common' || x.rarity === 'uncommon'));
    let total = 0;
    for (const it of junk) { total += it.value; this.items.splice(this.items.indexOf(it), 1); }
    if (total) { this.game.state.gold += total; this.game.audio.play('coin'); this.game.ui.toast(`${junk.length} eşya satıldı: +${total} altın`, 'gold'); }
    return total;
  }

  use(id) {
    const it = this.find(id);
    if (!it) return false;
    if (it.kind === 'consumable') return this.usePotion(it.cons);
    if (it.kind === 'equip') return this.equip(id);
    return false;
  }

  usePotion(cons) {
    const g = this.game;
    const p = g.player;
    if (!p || p.dead) return false;
    if (this.potionCd > 0) return false;
    if (g.online && !g.online.canUsePotion()) return false;
    const it = this.items.find((x) => x.kind === 'consumable' && x.cons === cons);
    if (!it) {
      g.ui.toast(`${CONSUMABLES[cons].name} yok`, 'warn');
      return false;
    }
    const def = CONSUMABLES[cons];
    if (def.heal) {
      if (p.hp >= p.maxHp) { g.ui.toast('Can zaten dolu', 'warn'); return false; }
      p.heal(p.maxHp * def.heal);
      g.effects.magic(p.position.clone().setY(p.position.y + 1), 0x40ff70, 20, 1.5, 0.25, 0.8, 1.5);
    }
    if (def.mana) {
      p.mp = Math.min(p.maxMp, p.mp + p.maxMp * def.mana);
      g.effects.magic(p.position.clone().setY(p.position.y + 1), 0x4080ff, 20, 1.5, 0.25, 0.8, 1.5);
    }
    it.qty--;
    if (it.qty <= 0) this.items.splice(this.items.indexOf(it), 1);
    this.potionCd = 1.0;
    g.audio.play('potion');
    return true;
  }

  update(dt) {
    this.potionCd = Math.max(0, this.potionCd - dt);
  }

  /** Başlangıç ekipmanı */
  giveStarterKit() {
    const sword = generateItem('weapon', 1, 'common', { name: 'Basit Demir Kılıç' });
    this.items.push(sword);
    this.equip(sword.id, true);
    const armor = generateItem('armor', 1, 'common', { name: 'Yıpranmış Deri Zırh' });
    this.items.push(armor);
    this.equip(armor.id, true);
    this.add(makeConsumable('hp_potion', 3), true);
    this.add(makeConsumable('mp_potion', 2), true);
  }

  isUpgrade(it) {
    if (it.kind !== 'equip') return false;
    return itemPower(it) > itemPower(this.equipment[it.slot]);
  }

  sorted() {
    const order = { equip: 0, consumable: 1, material: 2 };
    return [...this.items].sort((a, b) => order[a.kind] - order[b.kind] || (b.ilvl || 0) - (a.ilvl || 0));
  }
}

export { MATERIALS };

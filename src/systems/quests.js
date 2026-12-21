// Görev sistemi: ana görev zinciri + köy ilan panosundan yan görevler.
import { QUESTS, MAIN_QUEST_ORDER, ZONES } from '../config.js';
import { questXp } from '../shared/rules.js';
import { generateItem, makeConsumable } from '../inventory/items.js';

export class QuestSystem {
  constructor(game) {
    this.game = game;
    const ev = game.events;
    ev.on('enemyKilled', (e, src) => src !== 'remote' && this.onKill(e)); // ortak oyunda hak kazanmayan öldürme sayılmaz
    ev.on('itemAdded', () => this.checkCollect());
    ev.on('chestOpened', () => this.bump('chest'));
    ev.on('dungeonCleared', () => this.bump('dungeon'));
    ev.on('bossDefeated', (b) => b.netEligible !== false && this.onDefeat(b.bossId));
  }

  get q() {
    return this.game.state.quests;
  }

  isActive(id) { return !!this.q.active[id]; }
  isDone(id) { return this.q.done.includes(id); }

  accept(id, silent = false) {
    if (this.isActive(id) || this.isDone(id)) return false;
    this.q.active[id] = { progress: 0 };
    if (!silent) {
      this.game.ui.toast(`Yeni görev: ${QUESTS[id].title}`, 'quest');
      this.game.audio.play('quest');
    }
    this.checkCollect();
    this.game.events.emit('questsChanged');
    return true;
  }

  available() {
    const L = this.game.state.level;
    return Object.keys(QUESTS).filter((id) => !QUESTS[id].main && !this.isActive(id) && !this.isDone(id) && (QUESTS[id].minLevel || 1) <= L);
  }

  activeList() {
    return Object.keys(this.q.active).sort((a, b) => (QUESTS[b].main ? 1 : 0) - (QUESTS[a].main ? 1 : 0));
  }

  progressOf(id) {
    const def = QUESTS[id];
    const st = this.q.active[id];
    if (!st) return 0;
    if (def.obj.type === 'collect') return Math.min(def.obj.count, this.game.inventory.countMaterial(def.obj.target));
    return st.progress;
  }

  onKill(e) {
    for (const id of Object.keys(this.q.active)) {
      const o = QUESTS[id].obj;
      if (o.type === 'kill' && e.type === o.target && !e.isBoss) this.add(id, 1);
      if (o.type === 'elite' && e.isElite) this.add(id, 1);
      if (o.type === 'defeat' && e.uniqueId && e.uniqueId === o.target) this.add(id, 1);
    }
  }

  onDefeat(bossId) {
    for (const id of Object.keys(this.q.active)) {
      const o = QUESTS[id].obj;
      if (o.type === 'defeat' && o.target === bossId) this.add(id, 1);
    }
  }

  bump(type) {
    for (const id of Object.keys(this.q.active)) if (QUESTS[id].obj.type === type) this.add(id, 1);
  }

  add(id, n) {
    const st = this.q.active[id];
    if (!st) return;
    st.progress += n;
    const def = QUESTS[id];
    this.game.events.emit('questsChanged');
    if (st.progress >= def.obj.count) this.complete(id);
    else if (def.obj.type === 'kill' || def.obj.type === 'elite') this.game.ui.questProgress(def.title, st.progress, def.obj.count);
  }

  checkCollect() {
    for (const id of Object.keys(this.q.active)) {
      const def = QUESTS[id];
      if (def.obj.type !== 'collect') continue;
      const have = this.game.inventory.countMaterial(def.obj.target);
      this.q.active[id].progress = Math.min(have, def.obj.count);
      if (have >= def.obj.count) {
        this.game.inventory.removeMaterial(def.obj.target, def.obj.count); // teslim
        this.complete(id);
      }
    }
    this.game.events.emit('questsChanged');
  }

  complete(id) {
    const g = this.game;
    if (!this.q.active[id]) return;
    delete this.q.active[id];
    this.q.done.push(id);
    const def = QUESTS[id];
    const r = def.reward || {};
    const rewards = [];
    const xp = questXp(r, g.state.level);
    if (xp) { g.stats.addXP(xp); rewards.push(`${xp} XP`); }
    if (r.gold) { g.state.gold += r.gold; rewards.push(`${r.gold} altın`); }
    if (r.item) {
      const it = generateItem(null, Math.max(1, g.state.level), r.item);
      g.inventory.add(it, true);
      rewards.push(it.name);
    }
    if (r.potions) { g.inventory.add(makeConsumable('hp_potion', r.potions), true); rewards.push(`${r.potions} Can İksiri`); }
    if (r.unlock && !g.state.unlocked.includes(r.unlock)) {
      g.state.unlocked.push(r.unlock);
      rewards.push(`Yeni bölge: ${ZONES[r.unlock].name}`);
    }
    g.ui.questComplete(def.title, rewards);
    g.audio.play('questComplete');
    if (def.next) this.game.after(2.5, () => this.accept(def.next));
    g.events.emit('questsChanged');
    g.save(true);
  }

  /** Ana görevi devam ettir (eski kayıtlarda boşluk kalmasın) */
  ensureMain() {
    for (const id of MAIN_QUEST_ORDER) {
      if (this.isDone(id)) continue;
      if (!this.isActive(id)) this.accept(id, true);
      break;
    }
  }
}

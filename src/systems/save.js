// Kayıt sistemi (localStorage). İleride sunucu kaydına geçmek için tek nokta.
import { SAVE_KEY, SETTINGS_KEY } from '../config.js';
import { createNewState } from './progression.js';
import { migrateCharacter } from '../shared/rules.js';

function safeStorage() {
  try {
    const k = '__df_test__';
    window.localStorage.setItem(k, '1');
    window.localStorage.removeItem(k);
    return window.localStorage;
  } catch {
    // depolama kapalıysa (gizli mod / iframe) bellek içi yedek
    const mem = {};
    return {
      getItem: (k) => (k in mem ? mem[k] : null),
      setItem: (k, v) => { mem[k] = String(v); },
      removeItem: (k) => { delete mem[k]; },
    };
  }
}
const store = safeStorage();

export const SaveSystem = {
  has() {
    return !!store.getItem(SAVE_KEY);
  },
  load() {
    try {
      const raw = store.getItem(SAVE_KEY);
      if (!raw) return null;
      const data = JSON.parse(raw);
      // eksik alanları yeni durumdan tamamla (sürüm uyumluluğu)
      const base = createNewState();
      const merged = { ...base, ...data };
      merged.stats = { ...base.stats, ...(data.stats || {}) };
      merged.skills = { ...base.skills, ...(data.skills || {}) };
      merged.quests = { active: {}, done: [], ...(data.quests || {}) };
      merged.counters = { ...base.counters, ...(data.counters || {}) };
      if (!data.statVer) delete merged.statVer; // eski kayıt: taşıma çalışsın
      return migrateCharacter(merged);
    } catch (e) {
      console.warn('[Save] Kayıt okunamadı:', e);
      return null;
    }
  },
  save(state) {
    try {
      store.setItem(SAVE_KEY, JSON.stringify({ ...state, savedAt: Date.now() }));
      return true;
    } catch (e) {
      console.warn('[Save] Kaydedilemedi:', e);
      return false;
    }
  },
  clear() {
    store.removeItem(SAVE_KEY);
  },
  loadSettings(defaults) {
    try {
      const raw = store.getItem(SETTINGS_KEY);
      return raw ? { ...defaults, ...JSON.parse(raw) } : { ...defaults };
    } catch {
      return { ...defaults };
    }
  },
  saveSettings(s) {
    try { store.setItem(SETTINGS_KEY, JSON.stringify(s)); } catch { /* yok say */ }
  },
};

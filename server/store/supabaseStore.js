// Supabase deposu: hesap doğrulama (Supabase Auth) + kalıcı oyun verileri (PostgreSQL).
// Sunucu, gizli anahtarla (service_role / sb_secret_...) yalnızca supabase/schema.sql
// içindeki df_* fonksiyonlarını çağırır. Tablolar istemci yazmalarına kapalıdır (RLS).
import { createClient } from '@supabase/supabase-js';
import { computeDerived, titleFor, migrateCharacter } from '../../src/shared/rules.js';
import { createNewState } from '../../src/systems/progression.js';
import { generateItem, makeConsumable } from '../../src/inventory/items.js';
import { freshBudgets } from '../validate.js';
import { accessTokenExpiry } from '../security.js';

export const PVP_DEFAULT = () => ({ wins: 0, losses: 0, draws: 0, kills: 0, deaths: 0, points: 1000 });

/** Yeni çevrimiçi karakter: tek oyunculu "Yeni Oyun" ile aynı başlangıç ekipmanı */
export function starterCharacter(charName) {
  const c = { ...createNewState(), name: charName };
  c.equipment = {
    weapon: generateItem('weapon', 1, 'common', { name: 'Basit Demir Kılıç' }),
    armor: generateItem('armor', 1, 'common', { name: 'Yıpranmış Deri Zırh' }),
  };
  c.inventory = [makeConsumable('hp_potion', 3), makeConsumable('mp_potion', 2)];
  c.quests = { active: { m1: 0 }, done: [] };
  return c;
}

export class StoreError extends Error {
  constructor(message, code) {
    super(message);
    this.code = code;
  }
}

/** Veritabanı satırını oyun sunucusunun kullandığı hesap nesnesine çevirir */
function rowToAccount(row) {
  if (!row) return null;
  const base = createNewState();
  const ch = row.character && typeof row.character === 'object' ? row.character : {};
  const character = { ...base, ...ch, name: row.char_name };
  character.level = row.level ?? character.level;
  character.xp = Number(row.xp ?? character.xp);
  character.gold = Number(row.gold ?? character.gold);
  if (!ch.statVer) delete character.statVer; // varsayılan durumdan gelen sürüm taşımayı atlatmasın
  migrateCharacter(character); // eski (4 özellik, Sv60 eğrisi) kayıtlar yeni sisteme
  return {
    id: row.id,
    charName: row.char_name,
    character,
    pvp: {
      wins: row.pvp_wins | 0, losses: row.pvp_losses | 0, draws: row.pvp_draws | 0,
      kills: row.pvp_kills | 0, deaths: row.pvp_deaths | 0, points: row.pvp_points ?? 1000,
    },
    budgets: row.budgets && Object.keys(row.budgets).length ? row.budgets : freshBudgets(),
    createdAt: row.created_at,
  };
}

export class SupabaseStore {
  constructor(url, serviceKey) {
    this.db = createClient(url, serviceKey, {
      auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
      global: { headers: { 'x-client-info': 'dragonfall-server' } },
    });
    this.tokenCache = new Map();
  }

  async rpc(fn, args) {
    const { data, error } = await this.db.rpc(fn, args);
    if (error) throw new StoreError(`${fn}: ${error.message}`, error.code);
    return data;
  }

  // ------------------------------------------------------------ Kimlik doğrulama
  /** Supabase Auth erişim anahtarını doğrular → { id, email, meta } | null */
  async verifyToken(token) {
    if (typeof token !== 'string' || token.length < 20 || token.length > 4096) return null;
    const now = Date.now();
    const c = this.tokenCache.get(token);
    if (c && c.until > now) return c.user;
    const { data, error } = await this.db.auth.getUser(token);
    if (error || !data?.user) {
      // Supabase'e ulaşılamıyorsa (ağ hatası) hatayı yukarı bildir; geçersiz anahtar ise null
      if (error && (error.status === undefined || error.status >= 500) && error.name === 'AuthRetryableFetchError') {
        throw new StoreError('Supabase Auth\'a ulaşılamadı', 'AUTH_UNREACHABLE');
      }
      return null;
    }
    const user = { id: data.user.id, email: data.user.email, meta: data.user.user_metadata || {} };
    const exp = accessTokenExpiry(token) || now + 300000;
    this.tokenCache.set(token, { user, until: Math.min(exp, now + 10 * 60000) });
    if (this.tokenCache.size > 3000) for (const [k, v] of this.tokenCache) if (v.until <= now) this.tokenCache.delete(k);
    return user;
  }

  // ------------------------------------------------------------ Profil / karakter
  async getAccount(id) {
    return rowToAccount(await this.rpc('df_get_profile', { p_id: id }));
  }

  async charNameTaken(name) {
    return !!(await this.rpc('df_char_name_taken', { p_name: name }));
  }

  async createAccount(id, charName) {
    const character = starterCharacter(charName);
    const res = await this.rpc('df_create_profile', {
      p_id: id,
      p_char_name: charName,
      p_data: { character, derived: computeDerived(character), budgets: freshBudgets(), pvp: { ...PVP_DEFAULT(), title: titleFor(1000) } },
    });
    if (res && res.error) return { error: res.error };
    return { account: rowToAccount(res) };
  }

  /** Kısmi kayıt: { character?, pvp?, budgets? } */
  async save(id, { character, pvp, budgets } = {}) {
    const data = {};
    if (character) {
      data.character = character;
      data.derived = computeDerived(character);
    }
    if (pvp) data.pvp = { ...pvp, title: titleFor(pvp.points) };
    if (budgets) data.budgets = budgets;
    return this.rpc('df_save', { p_id: id, p_data: data });
  }

  // ------------------------------------------------------------ PvP kayıtları
  /** Öldürmeyi kaydeder, aynı çiftin pencere içindeki ÖNCEKİ öldürme sayısını döndürür */
  async recordKill(killerId, victimId, killerLevel, victimLevel, windowMs) {
    return this.rpc('df_record_kill', {
      p_killer: killerId, p_victim: victimId, p_killer_level: killerLevel, p_victim_level: victimLevel,
      p_window_seconds: Math.round(windowMs / 1000),
    });
  }

  async duelPairCount(aId, bId, windowMs) {
    return this.rpc('df_duel_pair_count', { p_a: aId, p_b: bId, p_window_seconds: Math.round(windowMs / 1000) });
  }

  /** Düello sonucunu ve iki oyuncunun son durumunu tek işlemde yazar */
  async recordDuel(rec, aState, bState) {
    const p = { ...rec };
    const pack = ({ character, pvp }) => ({ character, derived: computeDerived(character), pvp: { ...pvp, title: titleFor(pvp.points) } });
    if (aState) p.a_save = pack(aState);
    if (bState) p.b_save = pack(bState);
    return this.rpc('df_record_duel', { p });
  }

  async leaderboard(sort, limit = 10) {
    return (await this.rpc('df_leaderboard', { p_sort: sort, p_limit: limit })) || [];
  }

  // ---------------------------------------------------------------- Parti / arkadaş (003_coop.sql)
  partyOf(userId) { return this.rpc('df_party_of', { p_user: userId }); }
  partyGet(partyId) { return this.rpc('df_party_get', { p_party: partyId }); }
  partyCreate(userId, role) { return this.rpc('df_party_create', { p_user: userId, p_role: role }); }
  partyInvite(partyId, from, to, ttl, max) { return this.rpc('df_party_invite', { p_party: partyId, p_from: from, p_to: to, p_ttl_seconds: ttl, p_max: max }); }
  partyAccept(partyId, userId, max) { return this.rpc('df_party_accept', { p_party: partyId, p_user: userId, p_max: max }); }
  partyDecline(partyId, userId) { return this.rpc('df_party_decline', { p_party: partyId, p_user: userId }); }
  partyLeave(userId) { return this.rpc('df_party_leave', { p_user: userId }); }
  partyKick(partyId, leader, target) { return this.rpc('df_party_kick', { p_party: partyId, p_leader: leader, p_target: target }); }
  partySetLeader(partyId, leader, target) { return this.rpc('df_party_set_leader', { p_party: partyId, p_leader: leader, p_target: target }); }
  partySetRole(userId, role) { return this.rpc('df_party_set_role', { p_user: userId, p_role: role }); }
  findProfile(name) { return this.rpc('df_find_profile', { p_name: name }); }
  friendRequest(from, to, max) { return this.rpc('df_friend_request', { p_from: from, p_to: to, p_max: max }); }
  friendAccept(userId, from) { return this.rpc('df_friend_accept', { p_user: userId, p_from: from }); }
  friendRemove(userId, other) { return this.rpc('df_friend_remove', { p_user: userId, p_other: other }); }
  async friendsOf(userId) { return (await this.rpc('df_friends_of', { p_user: userId })) || []; }

  async ping() {
    await this.rpc('df_leaderboard', { p_sort: 'wins', p_limit: 1 });
    return true;
  }
}

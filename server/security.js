// Küçük güvenlik yardımcıları: anahtar türü kontrolü, hız sınırı, karakter adı kuralı.

/** JWT'nin gövdesini (imza doğrulamadan) okur – yalnızca anahtar TÜRÜNÜ anlamak için. */
function jwtPayload(token) {
  try {
    const part = String(token).split('.')[1];
    return part ? JSON.parse(Buffer.from(part, 'base64url').toString('utf8')) : null;
  } catch {
    return null;
  }
}

/** Gizli (sunucuya özel) bir Supabase anahtarı mı? */
export function isSecretKey(key) {
  if (!key) return false;
  if (key.startsWith('sb_secret_')) return true;
  const p = jwtPayload(key);
  return !!p && p.role === 'service_role';
}

/** Tarayıcıya gönderilmesi güvenli (anon / publishable) anahtar mı? */
export function isPublicKey(key) {
  if (!key || isSecretKey(key)) return false;
  if (key.startsWith('sb_publishable_')) return true;
  const p = jwtPayload(key);
  return !!p && p.role === 'anon';
}

export function accessTokenExpiry(token) {
  const p = jwtPayload(token);
  return p && Number.isFinite(p.exp) ? p.exp * 1000 : 0;
}

// Basit IP başına hız sınırı
const hits = new Map();
export function rateLimit(key, max, windowMs) {
  const now = Date.now();
  const arr = (hits.get(key) || []).filter((t) => now - t < windowMs);
  arr.push(now);
  hits.set(key, arr);
  if (hits.size > 5000) for (const [k, v] of hits) if (!v.length || now - v[v.length - 1] > windowMs) hits.delete(k);
  return arr.length <= max;
}

// Karakter adı: 3–16 karakter, harf (Türkçe dahil), rakam, alt çizgi
export const CHAR_NAME_RE = /^[A-Za-z0-9_ÇĞİÖŞÜçğıöşü]{3,16}$/;
const BANNED = ['admin', 'moderator', 'sistem', 'system', 'gm_', 'dragonfall'];

export function checkCharName(name) {
  const n = String(name || '').trim();
  if (!CHAR_NAME_RE.test(n)) return { ok: false, reason: 'Karakter adı 3-16 karakter olmalı; yalnızca harf, rakam ve _ kullanılabilir.' };
  const low = n.toLocaleLowerCase('tr');
  if (BANNED.some((b) => low.startsWith(b))) return { ok: false, reason: 'Bu karakter adı kullanılamaz.' };
  return { ok: true, name: n };
}

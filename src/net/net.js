// Ağ katmanı (tarayıcı):
//  - Supabase Auth: e-posta + şifre ile kayıt/giriş. Tarayıcı YALNIZCA herkese açık
//    anon/publishable anahtarı kullanır (sunucudaki /api/config'ten gelir).
//  - Oyun sunucusu REST uçları: /api/me, /api/profile, /api/charname, /api/leaderboard
//  - Socket.IO: gerçek zamanlı lobi/PvP. Her bağlantı denemesinde güncel erişim anahtarı gönderilir.
import { io } from 'socket.io-client';

const AUTH_ERRORS = {
  invalid_credentials: 'E-posta veya şifre hatalı.',
  email_not_confirmed: 'E-posta adresin henüz onaylanmamış. Gelen kutundaki onay bağlantısına tıkla, sonra giriş yap.',
  user_already_exists: 'Bu e-posta ile zaten bir hesap var. Giriş yapmayı dene.',
  weak_password: 'Şifre çok zayıf (en az 6 karakter).',
  validation_failed: 'Geçersiz e-posta adresi.',
  over_email_send_rate_limit: 'Çok fazla deneme yapıldı. Birkaç dakika sonra tekrar dene.',
  over_request_rate_limit: 'Çok fazla deneme yapıldı. Biraz bekle.',
  signup_disabled: 'Bu sunucuda yeni kayıtlar kapalı.',
  email_address_invalid: 'Bu e-posta adresi kabul edilmiyor.',
};

export function authErrorText(err) {
  if (!err) return '';
  if (err.code && AUTH_ERRORS[err.code]) return AUTH_ERRORS[err.code];
  const m = String(err.message || err);
  if (/invalid login/i.test(m)) return AUTH_ERRORS.invalid_credentials;
  if (/not confirmed/i.test(m)) return AUTH_ERRORS.email_not_confirmed;
  if (/already registered/i.test(m)) return AUTH_ERRORS.user_already_exists;
  if (/password/i.test(m) && /least|weak|short/i.test(m)) return AUTH_ERRORS.weak_password;
  if (/fetch|network|failed to/i.test(m)) return 'Giriş sunucusuna ulaşılamadı. İnternet bağlantını kontrol et.';
  return m;
}

export class NetClient {
  constructor() {
    this.cfg = null;
    this.sb = null;
    this.session = null;
    this.socket = null;
  }

  async config(force = false) {
    if (this.cfg && !force) return this.cfg;
    try {
      const r = await fetch('/api/config', { cache: 'no-store' });
      if (!r.ok) throw new Error(String(r.status));
      this.cfg = await r.json();
    } catch {
      this.cfg = { multiplayer: false, reason: 'Oyun sunucusuna ulaşılamadı. Çevrimiçi mod için oyunu "npm run dev" veya "npm start" ile çalıştır (statik barındırmada çevrimiçi mod yoktur).' };
    }
    return this.cfg;
  }

  /** Supabase istemcisini (yalnızca gerektiğinde) yükler */
  async auth() {
    if (this.sb) return this.sb;
    const cfg = await this.config();
    if (!cfg.multiplayer) throw new Error(cfg.reason || 'Çok oyunculu mod kapalı.');
    const { createClient } = await import('@supabase/supabase-js');
    this.sb = createClient(cfg.supabaseUrl, cfg.supabaseKey, {
      auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true, storageKey: 'dragonfall-auth' },
    });
    this.sb.auth.onAuthStateChange((_ev, session) => { this.session = session; });
    const { data } = await this.sb.auth.getSession();
    this.session = data.session;
    return this.sb;
  }

  /** Geçerli (gerekirse yenilenmiş) erişim anahtarı */
  async token() {
    if (!this.sb) return '';
    const { data } = await this.sb.auth.getSession();
    this.session = data.session;
    return data.session?.access_token || '';
  }

  get email() {
    return this.session?.user?.email || '';
  }

  async signIn(email, password) {
    const sb = await this.auth();
    const { data, error } = await sb.auth.signInWithPassword({ email: email.trim(), password });
    if (error) throw new Error(authErrorText(error));
    this.session = data.session;
    return data;
  }

  /** Kayıt: e-posta onayı açıksa oturum dönmez → needsConfirm */
  async signUp(email, password, charName) {
    const sb = await this.auth();
    const { data, error } = await sb.auth.signUp({
      email: email.trim(), password,
      options: { data: { char_name: charName }, emailRedirectTo: location.origin + location.pathname },
    });
    if (error) throw new Error(authErrorText(error));
    // Supabase, kayıtlı e-posta için (onay açıkken) kimliksiz kullanıcı döndürebilir
    if (data.user && Array.isArray(data.user.identities) && data.user.identities.length === 0 && !data.session) {
      throw new Error(AUTH_ERRORS.user_already_exists);
    }
    this.session = data.session;
    return { needsConfirm: !data.session };
  }

  async signOut() {
    this.disconnect();
    if (this.sb) await this.sb.auth.signOut().catch(() => {});
    this.session = null;
  }

  async api(path, { method = 'GET', body } = {}) {
    const headers = { 'Content-Type': 'application/json' };
    const tok = await this.token();
    if (tok) headers.Authorization = `Bearer ${tok}`;
    let r;
    try {
      r = await fetch(path, { method, headers, body: body ? JSON.stringify(body) : undefined });
    } catch {
      return { status: 0, body: { message: 'Sunucuya ulaşılamadı.' } };
    }
    let data = null;
    try { data = await r.json(); } catch { /* boş */ }
    return { status: r.status, body: data || {} };
  }

  me() { return this.api('/api/me'); }
  createProfile(charName) { return this.api('/api/profile', { method: 'POST', body: { charName } }); }
  checkName(name) { return this.api(`/api/charname?name=${encodeURIComponent(name)}`); }

  /** Socket.IO bağlantısı (otomatik yeniden bağlanma) */
  connect() {
    this.disconnect();
    const s = io({
      path: '/socket.io',
      transports: ['websocket', 'polling'],
      reconnection: true,
      reconnectionDelay: 700,
      reconnectionDelayMax: 4000,
      timeout: 10000,
      auth: (cb) => { this.token().then((token) => cb({ token })).catch(() => cb({ token: '' })); },
    });
    this.socket = s;
    return s;
  }

  disconnect() {
    if (this.socket) {
      this.socket.removeAllListeners();
      this.socket.disconnect();
      this.socket = null;
    }
  }
}

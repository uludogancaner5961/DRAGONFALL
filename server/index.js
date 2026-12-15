// DRAGONFALL sunucusu
//   npm run dev   → Vite (anında yenileme) + API + Socket.IO tek süreçte, http://localhost:3000
//   npm start     → derle (gerekirse) + üretim sunucusu
//
// Tek oyunculu mod Supabase olmadan da çalışır. Çok oyunculu mod için .env içinde
// SUPABASE_URL, SUPABASE_ANON_KEY ve SUPABASE_SERVICE_ROLE_KEY tanımlanmalıdır.
import http from 'node:http';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import express from 'express';
import { Server as IOServer } from 'socket.io';
import { CONFIG } from './config.js';
import { SupabaseStore } from './store/supabaseStore.js';
import { GameServer } from './game/gameServer.js';
import { isSecretKey, isPublicKey, rateLimit, checkCharName } from './security.js';

// ------------------------------------------------------------------ Supabase yapılandırma kontrolü
let mpError = '';
if (!CONFIG.supabaseUrl || !CONFIG.supabaseAnonKey || !CONFIG.supabaseServiceKey) {
  mpError = 'Sunucuda Supabase ayarlanmamış (SUPABASE_URL, SUPABASE_ANON_KEY, SUPABASE_SERVICE_ROLE_KEY).';
} else if (isSecretKey(CONFIG.supabaseAnonKey)) {
  // Yanlışlıkla gizli anahtar SUPABASE_ANON_KEY'e yazılmışsa ASLA tarayıcıya gönderme
  mpError = 'SUPABASE_ANON_KEY bir GİZLİ anahtar (service_role / sb_secret). Güvenlik için çok oyunculu mod kapatıldı.';
} else if (!isSecretKey(CONFIG.supabaseServiceKey)) {
  mpError = 'SUPABASE_SERVICE_ROLE_KEY bir gizli anahtar değil (service_role ya da sb_secret_... olmalı).';
} else if (!isPublicKey(CONFIG.supabaseAnonKey)) {
  console.warn('[supabase] SUPABASE_ANON_KEY tanınmayan biçimde; anon ya da sb_publishable_... olmalı.');
}

const store = mpError ? null : new SupabaseStore(CONFIG.supabaseUrl, CONFIG.supabaseServiceKey);
if (mpError) console.warn(`[supabase] Çok oyunculu mod KAPALI: ${mpError}`);
else {
  store.ping()
    .then(() => console.log('[supabase] Bağlantı tamam.'))
    .catch((e) => console.error(`[supabase] Veritabanı hatası: ${e.message}\n  → supabase/schema.sql dosyasını Supabase SQL Editor'da çalıştırdınız mı?`));
}

// ------------------------------------------------------------------ Express
const app = express();
app.disable('x-powered-by');
app.set('trust proxy', 1);
app.use((req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  next();
});
app.use('/api', express.json({ limit: '32kb' }));

const ip = (req) => req.ip || req.socket.remoteAddress || '?';
const bearer = (req) => (req.headers.authorization || '').replace(/^Bearer\s+/i, '');

app.get('/api/health', (req, res) => res.json({ ok: true, multiplayer: !!store, online: game ? game.sessions.size : 0 }));
app.get('/healthz', (req, res) => res.type('text').send('ok'));

// Tarayıcıya YALNIZCA herkese açık değerler gider (URL + anon/publishable anahtar)
app.get('/api/config', (req, res) => {
  res.set('Cache-Control', 'no-store');
  if (!store) return res.json({ multiplayer: false, reason: mpError });
  res.json({ multiplayer: true, supabaseUrl: CONFIG.supabaseUrl, supabaseKey: CONFIG.supabaseAnonKey });
});

function needStore(req, res, next) {
  if (!store) return res.status(503).json({ error: 'MP_DISABLED', message: mpError });
  next();
}

async function needUser(req, res, next) {
  try {
    const user = await store.verifyToken(bearer(req));
    if (!user) return res.status(401).json({ error: 'AUTH', message: 'Oturum geçersiz, tekrar giriş yap.' });
    req.user = user;
    next();
  } catch (e) {
    res.status(503).json({ error: 'AUTH_UNREACHABLE', message: 'Giriş sunucusuna ulaşılamadı.' });
  }
}

const wrap = (fn) => (req, res) => fn(req, res).catch((e) => {
  console.error(`[api] ${req.method} ${req.path}:`, e.message);
  res.status(500).json({ error: 'SERVER', message: 'Sunucu hatası, daha sonra tekrar dene.' });
});

// Karakter adı uygun mu? (kayıt formu için)
app.get('/api/charname', needStore, wrap(async (req, res) => {
  if (!rateLimit(`cn:${ip(req)}`, 30, 60000)) return res.status(429).json({ error: 'RATE', message: 'Çok fazla istek.' });
  const c = checkCharName(req.query.name);
  if (!c.ok) return res.json({ available: false, reason: c.reason });
  const taken = await store.charNameTaken(c.name);
  res.json({ available: !taken, reason: taken ? 'Bu karakter adı alınmış.' : '' });
}));

function accountView(acc) {
  return { charName: acc.charName, character: acc.character, pvp: acc.pvp, createdAt: acc.createdAt };
}

// Giriş yapmış oyuncunun hesabı (farklı cihazdan girişte karakter buradan gelir)
app.get('/api/me', needStore, needUser, wrap(async (req, res) => {
  const live = game.sessions.get(req.user.id);
  const acc = live ? live.account : await store.getAccount(req.user.id);
  // ilk giriş: henüz karakter yok (hata değil; istemci karakter adı sorar)
  if (!acc) return res.json({ noProfile: true, suggested: String(req.user.meta.char_name || '').slice(0, 16), email: req.user.email });
  res.json(accountView(acc));
}));

// İlk girişte karakter oluşturma
app.post('/api/profile', needStore, needUser, wrap(async (req, res) => {
  if (!rateLimit(`pf:${ip(req)}`, 10, 60000)) return res.status(429).json({ error: 'RATE', message: 'Çok fazla deneme.' });
  const c = checkCharName(req.body && req.body.charName);
  if (!c.ok) return res.status(400).json({ error: 'BAD_NAME', message: c.reason });
  const r = await store.createAccount(req.user.id, c.name);
  if (r.error === 'DUP_CHAR') return res.status(409).json({ error: 'DUP_CHAR', message: 'Bu karakter adı alınmış.' });
  if (r.error === 'EXISTS') return res.status(409).json({ error: 'EXISTS', message: 'Bu hesabın zaten bir karakteri var.' });
  if (r.error) return res.status(400).json({ error: r.error, message: 'Karakter oluşturulamadı.' });
  console.log(`[hesap] yeni karakter: ${c.name}`);
  res.status(201).json(accountView(r.account));
}));

app.get('/api/leaderboard', needStore, wrap(async (req, res) => {
  if (!rateLimit(`lb:${ip(req)}`, 60, 60000)) return res.status(429).json({ error: 'RATE' });
  res.json(await game.leaderboard(String(req.query.sort || 'wins')));
}));

app.use('/api', (req, res) => res.status(404).json({ error: 'NOT_FOUND' }));

// ------------------------------------------------------------------ HTTP + Socket.IO
const server = http.createServer(app);
const io = new IOServer(server, {
  path: '/socket.io',
  serveClient: false,
  maxHttpBufferSize: 300 * 1024, // karakter senkronu için yeterli, daha büyüğü reddedilir
  pingInterval: 10000,
  pingTimeout: 8000,
  destroyUpgrade: false, // geliştirme modunda Vite HMR aynı sunucuyu paylaşır
  connectionStateRecovery: { maxDisconnectionDuration: 0 },
});

const game = new GameServer(io, store);

if (store) {
  io.use(async (socket, next) => {
    try {
      const addr = socket.handshake.address;
      if (!rateLimit(`ws:${addr}`, 30, 60000)) return next(new Error('RATE'));
      const user = await store.verifyToken(socket.handshake.auth && socket.handshake.auth.token);
      if (!user) return next(new Error('AUTH'));
      socket.data.userId = user.id;
      // hesap bağlantıdan ÖNCE yüklenir; böylece olay dinleyicileri bağlantı anında hazırdır
      if (!game.sessions.has(user.id)) {
        const account = await store.getAccount(user.id);
        if (!account) return next(new Error('NO_PROFILE'));
        socket.data.account = account;
      }
      next();
    } catch (e) {
      next(new Error('AUTH_UNREACHABLE'));
    }
  });
  io.on('connection', (socket) => {
    try {
      game.onConnection(socket);
    } catch (e) {
      console.error('[game] bağlantı hatası:', e);
      socket.emit('kicked', 'Sunucu hatası, tekrar dene.');
      socket.disconnect(true);
    }
  });
  game.start();
} else {
  io.use((socket, next) => next(new Error('MP_DISABLED')));
}

// ------------------------------------------------------------------ Oyun dosyaları
const MIME_CACHE = /-[A-Za-z0-9_-]{8,}\.(js|css|woff2?)$/;

if (CONFIG.dev) {
  const { createServer } = await import('vite');
  const vite = await createServer({
    root: CONFIG.root,
    server: { middlewareMode: true, ws: { server } },
    appType: 'spa',
  });
  app.use(vite.middlewares);
} else {
  if (!existsSync(join(CONFIG.distDir, 'index.html'))) {
    console.log('[server] dist/ bulunamadı, derleniyor (vite build)…');
    const { build } = await import('vite');
    await build({ root: CONFIG.root, logLevel: 'warn' });
  }
  app.use(express.static(CONFIG.distDir, {
    index: 'index.html',
    setHeaders(res, file) {
      res.setHeader('Cache-Control', MIME_CACHE.test(file) ? 'public, max-age=31536000, immutable' : 'no-cache');
    },
  }));
  // Uzantısız bilinmeyen yollar oyunun ana sayfasına
  app.use((req, res, next) => {
    if (req.method !== 'GET' || /\.[a-z0-9]+$/i.test(req.path)) return next();
    res.setHeader('Cache-Control', 'no-cache');
    res.sendFile(join(CONFIG.distDir, 'index.html'));
  });
}

server.listen(CONFIG.port, CONFIG.host, () => {
  console.log(`[server] DRAGONFALL ${CONFIG.dev ? '(geliştirme)' : ''} → http://localhost:${CONFIG.port}`);
  console.log(`[server] Çok oyunculu: ${store ? 'AÇIK (Supabase)' : 'KAPALI'}`);
});

const shutdown = async () => {
  console.log('[server] kapatılıyor, oyuncular kaydediliyor…');
  try {
    await game.saveAll();
  } catch {}
  process.exit(0);
};
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);

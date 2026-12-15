// Sunucu ayarları. Değerler ortam değişkenlerinden ya da proje kökündeki .env
// dosyasından okunur (bkz. .env.example).
//
//   SUPABASE_URL               https://<proje>.supabase.co
//   SUPABASE_ANON_KEY          anon (eski) ya da publishable (sb_publishable_...) anahtar
//                              → tarayıcıya gönderilir, RLS ile korunur
//   SUPABASE_SERVICE_ROLE_KEY  service_role (eski) ya da secret (sb_secret_...) anahtar
//                              → YALNIZCA sunucuda kalır, asla tarayıcıya gönderilmez
//   PORT                       HTTP portu (Render otomatik verir)
//
// Alternatif adlar: SUPABASE_PUBLISHABLE_KEY, SUPABASE_SECRET_KEY
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { existsSync } from 'node:fs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');

const envFile = join(ROOT, '.env');
if (existsSync(envFile) && typeof process.loadEnvFile === 'function') {
  try {
    process.loadEnvFile(envFile);
  } catch (e) {
    console.warn('[config] .env okunamadı:', e.message);
  }
}

const env = (...names) => {
  for (const n of names) {
    const v = process.env[n];
    if (v && v.trim()) return v.trim();
  }
  return '';
};

export const CONFIG = {
  root: ROOT,
  distDir: join(ROOT, 'dist'),
  port: Number(process.env.PORT) || 3000,
  host: process.env.HOST || '0.0.0.0',
  dev: process.argv.includes('--dev') || process.env.DF_DEV === '1',
  isProd: process.env.NODE_ENV === 'production',
  supabaseUrl: env('SUPABASE_URL').replace(/\/+$/, ''),
  supabaseAnonKey: env('SUPABASE_ANON_KEY', 'SUPABASE_PUBLISHABLE_KEY'),
  supabaseServiceKey: env('SUPABASE_SERVICE_ROLE_KEY', 'SUPABASE_SECRET_KEY'),
};

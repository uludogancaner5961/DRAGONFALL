-- =====================================================================
-- DRAGONFALL — Migration 002: Genişleme (Sv100, yeni XP eğrisi, 7 özellik)
-- =====================================================================
-- Ne yapar?
--   1) Seviye sınırı: 1–100 (CHECK).
--   2) Mevcut karakterleri yeni sisteme taşır (yalnızca character.statVer < 2 olanlar, tekrar
--      çalıştırmak güvenlidir):
--        - özelliklerin anlamı değiştiği için (DEX/END/LUK eklendi, kritik AGI'den DEX'e geçti)
--          TÜM özellik puanları iade edilir: 7 özellik 5 tabana döner, statPoints = 5·(Sv−1)
--          (seviye başına puan 3 → 5; oyuncu puanlarını yeniden ya da hazır yapılarla dağıtır),
--        - seviye içindeki XP oranı korunarak yeni XP eğrisine aktarılır,
--        - character.statVer = 2 yazılır.
--   Sunucu aynı taşımayı src/shared/rules.js → migrateCharacter ile de yapar; bu dosyayı
--   çalıştırmasanız bile eski karakterler ilk girişte taşınır. SQL sürümü, sıralama tablosundaki
--   XP sütununun da hemen doğru olmasını sağlar.
--
-- Nasıl çalıştırılır? Supabase Dashboard → SQL Editor → bu dosyanın tamamını yapıştır → Run.
-- (Yeni kurulumda önce schema.sql, sonra bu dosya.)
-- =====================================================================

-- 1) Seviye sınırı ------------------------------------------------------
alter table public.df_profiles drop constraint if exists df_profiles_level_max;
alter table public.df_profiles add constraint df_profiles_level_max check (level between 1 and 100);

-- 2) Karakter taşıma ----------------------------------------------------
-- Geçici yardımcı: tek bir karakter jsonb'sini taşır (rules.js → migrateCharacter ile aynı kurallar)
create or replace function public.df__migrate_char_v2(c jsonb, p_level integer, p_xp bigint)
returns jsonb
language plpgsql
immutable
set search_path = ''
as $$
declare
  lv       integer := least(100, greatest(1, coalesce(p_level, 1)));
  old_next numeric;
  new_next numeric;
  frac     numeric;
  new_xp   bigint;
begin
  old_next := floor(60 * power(lv::numeric, 1.5) + 40);
  new_next := round((10 + 6 * (lv - 1) + 0.12 * (lv - 1) ^ 2) * (5 + 1.5 * lv + 0.04 * lv ^ 2));
  frac := least(0.999, greatest(0, coalesce(p_xp, 0)::numeric / old_next));
  new_xp := case when lv >= 100 then 0 else floor(frac * new_next)::bigint end;

  return c || jsonb_build_object(
    'stats', '{"str":5,"vit":5,"agi":5,"int":5,"dex":5,"end":5,"luk":5}'::jsonb,
    'statPoints', 5 * (lv - 1), 'level', lv, 'xp', new_xp, 'statVer', 2);
end;
$$;

update public.df_profiles p set
  character = m.nc,
  level     = (m.nc ->> 'level')::integer,
  xp        = (m.nc ->> 'xp')::bigint
from (
  select id, public.df__migrate_char_v2(character, level, xp) as nc
  from public.df_profiles
  where coalesce((character ->> 'statVer')::integer, 1) < 2
) m
where p.id = m.id;

drop function public.df__migrate_char_v2(jsonb, integer, bigint);

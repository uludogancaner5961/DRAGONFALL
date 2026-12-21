-- =====================================================================
-- DRAGONFALL – Supabase veritabanı şeması
-- =====================================================================
-- Kurulum: Supabase panelinde  SQL Editor → New query  → bu dosyanın
-- tamamını yapıştırıp RUN. Dosya tekrar çalıştırılabilir (idempotent);
-- güncellemelerde yeniden çalıştırmak güvenlidir, veriler silinmez.
--
-- Tablolar "df_" ön ekiyle oluşturulur; projenizde zaten "profiles" gibi
-- tablolar varsa çakışmaz.
--
-- GÜVENLİK MODELİ
--   * Hesap/giriş: Supabase Auth (auth.users).
--   * Tarayıcı yalnızca anon / publishable anahtarı bilir.
--   * Tüm tablolarda RLS açık. İstemcilere (anon, authenticated) HİÇBİR
--     yazma (INSERT/UPDATE/DELETE) izni ve politikası verilmez.
--     Oyuncu kendi seviyesini, XP'sini, altınını, PvP skorunu değiştiremez.
--   * Yazmaları yalnızca oyun sunucusu (Node.js) gizli anahtarla
--     (service_role / sb_secret_...) ve aşağıdaki df_* fonksiyonlarıyla yapar.
--   * Giriş yapmış oyuncu yalnızca KENDİ profilini ve KENDİ düellolarını
--     okuyabilir. Sıralama tablosu, yalnızca herkese açık sütunları
--     döndüren df_leaderboard() fonksiyonuyla okunur.
-- =====================================================================

-- ---------------------------------------------------------------------
-- 1) Oyuncu profili + karakter
-- ---------------------------------------------------------------------
create table if not exists public.df_profiles (
  id              uuid primary key references auth.users (id) on delete cascade,
  char_name       text not null,
  char_name_lower text generated always as (lower(char_name)) stored,

  -- karakter özeti (sıralama/profil için ayrı sütunlar)
  level           integer not null default 1,
  xp              bigint  not null default 0,
  gold            bigint  not null default 0,
  max_hp          integer not null default 0,
  max_mp          integer not null default 0,
  attack          integer not null default 0,
  magic           integer not null default 0,
  defense         integer not null default 0,
  power           integer not null default 0,
  equipment       jsonb   not null default '{}'::jsonb,   -- kuşanılmış ekipman
  skills          jsonb   not null default '{}'::jsonb,   -- açılmış yetenekler ve seviyeleri

  -- tam kayıt (özellik puanları, envanter, görevler, bölgeler, gölgeler…)
  character       jsonb   not null default '{}'::jsonb,
  -- sunucu tarafı hile koruması: zamana bağlı XP/altın/nadir eşya kovaları
  budgets         jsonb   not null default '{}'::jsonb,

  -- PvP
  pvp_wins        integer not null default 0,
  pvp_losses      integer not null default 0,
  pvp_draws       integer not null default 0,
  pvp_kills       integer not null default 0,
  pvp_deaths      integer not null default 0,
  pvp_points      integer not null default 1000,
  pvp_title       text    not null default 'Acemi Gladyatör',

  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  last_seen_at    timestamptz,

  constraint df_profiles_char_name_len   check (char_length(char_name) between 3 and 16),
  constraint df_profiles_char_name_chars check (char_name ~ '^[A-Za-z0-9_ÇĞİÖŞÜçğıöşü]+$'),
  constraint df_profiles_level_min       check (level >= 1),
  constraint df_profiles_level_max       check (level between 1 and 100),
  constraint df_profiles_nonneg          check (xp >= 0 and gold >= 0 and pvp_points >= 0
                                                and pvp_wins >= 0 and pvp_losses >= 0 and pvp_draws >= 0
                                                and pvp_kills >= 0 and pvp_deaths >= 0)
);

create unique index if not exists df_profiles_char_name_lower_key on public.df_profiles (char_name_lower);
create index if not exists df_profiles_wins_idx   on public.df_profiles (pvp_wins desc, pvp_points desc);
create index if not exists df_profiles_points_idx on public.df_profiles (pvp_points desc, pvp_wins desc);
create index if not exists df_profiles_level_idx  on public.df_profiles (level desc, xp desc);

-- ---------------------------------------------------------------------
-- 2) Düello sonuçları (kalıcı geçmiş)
-- ---------------------------------------------------------------------
create table if not exists public.df_duel_results (
  id              bigint generated always as identity primary key,
  player_a        uuid references public.df_profiles (id) on delete set null,
  player_b        uuid references public.df_profiles (id) on delete set null,
  winner_id       uuid references public.df_profiles (id) on delete set null,
  a_name          text not null,
  b_name          text not null,
  a_level         integer not null,
  b_level         integer not null,
  reason          text not null check (reason in ('ko', 'time', 'disconnect', 'draw')),
  duration_ms     integer not null default 0,
  a_hp_pct        real,
  b_hp_pct        real,
  a_points_delta  integer not null default 0,
  b_points_delta  integer not null default 0,
  rewards         jsonb not null default '{}'::jsonb,
  pair_count      integer not null default 0,   -- aynı çiftin son 24 saatteki önceki düello sayısı
  created_at      timestamptz not null default now()
);

create index if not exists df_duel_results_a_idx on public.df_duel_results (player_a, created_at desc);
create index if not exists df_duel_results_b_idx on public.df_duel_results (player_b, created_at desc);
create index if not exists df_duel_results_pair_idx
  on public.df_duel_results (least(player_a, player_b), greatest(player_a, player_b), created_at desc);

-- ---------------------------------------------------------------------
-- 3) Serbest PvP öldürme kayıtları (ödül kasma koruması, 7 gün tutulur)
-- ---------------------------------------------------------------------
create table if not exists public.df_pvp_kills (
  id            bigint generated always as identity primary key,
  killer_id     uuid references public.df_profiles (id) on delete cascade,
  victim_id     uuid references public.df_profiles (id) on delete cascade,
  killer_level  integer not null,
  victim_level  integer not null,
  pair_count    integer not null default 0,
  created_at    timestamptz not null default now()
);

create index if not exists df_pvp_kills_pair_idx on public.df_pvp_kills (killer_id, victim_id, created_at desc);
create index if not exists df_pvp_kills_time_idx on public.df_pvp_kills (created_at);

-- ---------------------------------------------------------------------
-- 4) Satır düzeyi güvenlik (RLS) ve yetkiler
-- ---------------------------------------------------------------------
alter table public.df_profiles     enable row level security;
alter table public.df_duel_results enable row level security;
alter table public.df_pvp_kills    enable row level security;

-- Supabase yeni tablolara varsayılan olarak anon/authenticated için tüm
-- yetkileri verir; RLS'e ek olarak yetkileri de daraltıyoruz.
revoke all on table public.df_profiles, public.df_duel_results, public.df_pvp_kills from public, anon, authenticated;
grant select on table public.df_profiles, public.df_duel_results to authenticated;
grant all on table public.df_profiles, public.df_duel_results, public.df_pvp_kills to service_role;

drop policy if exists "df_profiles_select_own" on public.df_profiles;
create policy "df_profiles_select_own" on public.df_profiles
  for select to authenticated
  using ((select auth.uid()) = id);

drop policy if exists "df_duel_results_select_own" on public.df_duel_results;
create policy "df_duel_results_select_own" on public.df_duel_results
  for select to authenticated
  using ((select auth.uid()) in (player_a, player_b));

-- df_pvp_kills: politika YOK → istemciler okuyamaz da yazamaz da.
-- Hiçbir tabloda INSERT / UPDATE / DELETE politikası yoktur.

-- ---------------------------------------------------------------------
-- 5) Sunucu fonksiyonları (yalnızca service_role çalıştırabilir)
-- ---------------------------------------------------------------------

-- Profil satırını JSON olarak döndürür (yoksa null)
create or replace function public.df_get_profile(p_id uuid)
returns jsonb
language sql
stable
set search_path = ''
as $$
  select to_jsonb(p) from public.df_profiles p where p.id = p_id;
$$;

-- Karakter adı alınmış mı? (büyük/küçük harf duyarsız)
create or replace function public.df_char_name_taken(p_name text)
returns boolean
language sql
stable
set search_path = ''
as $$
  select exists (select 1 from public.df_profiles where char_name_lower = lower(p_name));
$$;

-- Profil alanlarını günceller. p_data içinde yalnızca gönderilen kısımlar değişir:
--   { "character": {...}, "derived": {...}, "pvp": {...}, "budgets": {...} }
create or replace function public.df_save(p_id uuid, p_data jsonb)
returns boolean
language plpgsql
set search_path = ''
as $$
declare
  c jsonb := nullif(p_data -> 'character', 'null'::jsonb);
  d jsonb := nullif(p_data -> 'derived', 'null'::jsonb);
  v jsonb := nullif(p_data -> 'pvp', 'null'::jsonb);
  b jsonb := nullif(p_data -> 'budgets', 'null'::jsonb);
begin
  update public.df_profiles set
    character    = coalesce(c, character),
    level        = coalesce((c ->> 'level')::integer, level),
    xp           = coalesce((c ->> 'xp')::bigint, xp),
    gold         = coalesce((c ->> 'gold')::bigint, gold),
    equipment    = coalesce(nullif(c -> 'equipment', 'null'::jsonb), equipment),
    skills       = coalesce(nullif(c -> 'skills', 'null'::jsonb), skills),
    max_hp       = coalesce((d ->> 'maxHp')::integer, max_hp),
    max_mp       = coalesce((d ->> 'maxMp')::integer, max_mp),
    attack       = coalesce((d ->> 'attack')::integer, attack),
    magic        = coalesce((d ->> 'magic')::integer, magic),
    defense      = coalesce((d ->> 'defense')::integer, defense),
    power        = coalesce((d ->> 'power')::integer, power),
    budgets      = coalesce(b, budgets),
    pvp_wins     = coalesce((v ->> 'wins')::integer, pvp_wins),
    pvp_losses   = coalesce((v ->> 'losses')::integer, pvp_losses),
    pvp_draws    = coalesce((v ->> 'draws')::integer, pvp_draws),
    pvp_kills    = coalesce((v ->> 'kills')::integer, pvp_kills),
    pvp_deaths   = coalesce((v ->> 'deaths')::integer, pvp_deaths),
    pvp_points   = coalesce((v ->> 'points')::integer, pvp_points),
    pvp_title    = coalesce(v ->> 'title', pvp_title),
    updated_at   = now(),
    last_seen_at = now()
  where id = p_id;
  return found;
end;
$$;

-- Yeni karakter oluşturur. Hata durumunda {"error": "..."} döner.
create or replace function public.df_create_profile(p_id uuid, p_char_name text, p_data jsonb)
returns jsonb
language plpgsql
set search_path = ''
as $$
begin
  if exists (select 1 from public.df_profiles where id = p_id) then
    return jsonb_build_object('error', 'EXISTS');
  end if;
  begin
    insert into public.df_profiles (id, char_name) values (p_id, p_char_name);
  exception
    when unique_violation then return jsonb_build_object('error', 'DUP_CHAR');
    when check_violation       then return jsonb_build_object('error', 'BAD_NAME');
    when foreign_key_violation then return jsonb_build_object('error', 'NO_USER');  -- auth.users'ta yok
  end;
  perform public.df_save(p_id, p_data);
  return public.df_get_profile(p_id);
end;
$$;

-- Serbest PvP öldürmesini kaydeder; aynı katil→kurban çiftinin pencere içindeki
-- ÖNCEKİ öldürme sayısını döndürür (ödül çarpanı sunucuda buna göre seçilir).
create or replace function public.df_record_kill(
  p_killer uuid, p_victim uuid, p_killer_level integer, p_victim_level integer, p_window_seconds integer
)
returns integer
language plpgsql
set search_path = ''
as $$
declare
  n integer;
begin
  select count(*) into n from public.df_pvp_kills
   where killer_id = p_killer and victim_id = p_victim
     and created_at > now() - make_interval(secs => p_window_seconds);
  insert into public.df_pvp_kills (killer_id, victim_id, killer_level, victim_level, pair_count)
  values (p_killer, p_victim, p_killer_level, p_victim_level, n);
  -- eski kayıtları temizle (7 gün)
  delete from public.df_pvp_kills where created_at < now() - interval '7 days';
  return n;
end;
$$;

-- İki oyuncu arasında pencere içinde kaç ÖDÜLLÜ (kazananı olan) düello yapılmış?
create or replace function public.df_duel_pair_count(p_a uuid, p_b uuid, p_window_seconds integer)
returns integer
language sql
stable
set search_path = ''
as $$
  select count(*)::integer from public.df_duel_results
   where least(player_a, player_b) = least(p_a, p_b)
     and greatest(player_a, player_b) = greatest(p_a, p_b)
     and winner_id is not null
     and created_at > now() - make_interval(secs => p_window_seconds);
$$;

-- Düello sonucunu ve iki oyuncunun güncel durumunu TEK işlemde kaydeder.
create or replace function public.df_record_duel(p jsonb)
returns bigint
language plpgsql
set search_path = ''
as $$
declare
  v_id bigint;
begin
  insert into public.df_duel_results (
    player_a, player_b, winner_id, a_name, b_name, a_level, b_level, reason, duration_ms,
    a_hp_pct, b_hp_pct, a_points_delta, b_points_delta, rewards, pair_count
  ) values (
    (p ->> 'a_id')::uuid, (p ->> 'b_id')::uuid, nullif(p ->> 'winner_id', '')::uuid,
    p ->> 'a_name', p ->> 'b_name', (p ->> 'a_level')::integer, (p ->> 'b_level')::integer,
    p ->> 'reason', coalesce((p ->> 'duration_ms')::integer, 0),
    (p ->> 'a_hp_pct')::real, (p ->> 'b_hp_pct')::real,
    coalesce((p ->> 'a_points_delta')::integer, 0), coalesce((p ->> 'b_points_delta')::integer, 0),
    coalesce(p -> 'rewards', '{}'::jsonb), coalesce((p ->> 'pair_count')::integer, 0)
  ) returning id into v_id;
  if p ? 'a_save' then perform public.df_save((p ->> 'a_id')::uuid, p -> 'a_save'); end if;
  if p ? 'b_save' then perform public.df_save((p ->> 'b_id')::uuid, p -> 'b_save'); end if;
  return v_id;
end;
$$;

-- ---------------------------------------------------------------------
-- 6) Sıralama (herkese açık, yalnızca güvenli sütunlar)
--    p_sort: 'wins' | 'points' | 'level' | 'winrate'  (winrate için en az 5 maç)
-- ---------------------------------------------------------------------
create or replace function public.df_leaderboard(p_sort text default 'wins', p_limit integer default 10)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  lim integer := least(greatest(coalesce(p_limit, 10), 1), 50);
  res jsonb;
begin
  with base as (
    select char_name, level, xp, pvp_points, pvp_wins, pvp_losses, pvp_draws, pvp_kills, pvp_deaths,
           pvp_title, created_at,
           case when pvp_wins + pvp_losses > 0
                then round(100.0 * pvp_wins / (pvp_wins + pvp_losses), 1) else 0 end as win_rate
      from public.df_profiles
  ), picked as (
    select * from (
      select b.*, row_number() over (
        order by
          case p_sort when 'points'  then b.pvp_points::numeric
                      when 'level'   then b.level::numeric
                      when 'winrate' then b.win_rate
                      else b.pvp_wins::numeric end desc,
          case p_sort when 'level' then b.xp::numeric else b.pvp_wins::numeric end desc,
          b.pvp_points desc, b.level desc, b.created_at asc
      ) as rank
      from base b
      where p_sort <> 'winrate' or b.pvp_wins + b.pvp_losses >= 5
    ) r where r.rank <= lim
  )
  select coalesce(jsonb_agg(jsonb_build_object(
           'rank', rank, 'name', char_name, 'level', level, 'points', pvp_points,
           'wins', pvp_wins, 'losses', pvp_losses, 'draws', pvp_draws,
           'kills', pvp_kills, 'deaths', pvp_deaths, 'winRate', win_rate, 'title', pvp_title
         ) order by rank), '[]'::jsonb)
    into res
    from picked;
  return res;
end;
$$;

-- ---------------------------------------------------------------------
-- 7) Fonksiyon yetkileri
--    Supabase yeni fonksiyonlara varsayılan olarak anon/authenticated
--    çalıştırma yetkisi verir; sunucu fonksiyonlarından geri alıyoruz.
-- ---------------------------------------------------------------------
revoke execute on function public.df_get_profile(uuid)                                  from public, anon, authenticated;
revoke execute on function public.df_char_name_taken(text)                              from public, anon, authenticated;
revoke execute on function public.df_save(uuid, jsonb)                                  from public, anon, authenticated;
revoke execute on function public.df_create_profile(uuid, text, jsonb)                  from public, anon, authenticated;
revoke execute on function public.df_record_kill(uuid, uuid, integer, integer, integer) from public, anon, authenticated;
revoke execute on function public.df_duel_pair_count(uuid, uuid, integer)               from public, anon, authenticated;
revoke execute on function public.df_record_duel(jsonb)                                 from public, anon, authenticated;

grant execute on function public.df_get_profile(uuid)                                  to service_role;
grant execute on function public.df_char_name_taken(text)                              to service_role;
grant execute on function public.df_save(uuid, jsonb)                                  to service_role;
grant execute on function public.df_create_profile(uuid, text, jsonb)                  to service_role;
grant execute on function public.df_record_kill(uuid, uuid, integer, integer, integer) to service_role;
grant execute on function public.df_duel_pair_count(uuid, uuid, integer)               to service_role;
grant execute on function public.df_record_duel(jsonb)                                 to service_role;

revoke execute on function public.df_leaderboard(text, integer) from public;
grant  execute on function public.df_leaderboard(text, integer) to anon, authenticated, service_role;

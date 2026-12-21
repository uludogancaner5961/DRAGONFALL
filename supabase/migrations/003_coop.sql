-- =====================================================================
-- DRAGONFALL — Migration 003: Parti, parti davetleri, arkadaşlar
-- =====================================================================
-- Supabase Dashboard → SQL Editor → bu dosyanın tamamı → Run. Tekrar çalıştırmak güvenlidir.
-- Sıra: schema.sql → 002_expansion.sql → 003_coop.sql
--
-- Güvenlik: tablolarda RLS açık; istemciler yalnızca KENDİ satırlarını okuyabilir, hiçbir
-- yazma yetkisi yoktur. Tüm değişiklikler oyun sunucusunun service_role ile çağırdığı
-- df_party_* / df_friend_* fonksiyonlarından geçer (üye sınırı, lider kontrolü burada da yapılır).
-- =====================================================================

create table if not exists public.df_parties (
  id         uuid primary key default gen_random_uuid(),
  leader_id  uuid references public.df_profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.df_party_members (
  user_id   uuid primary key references public.df_profiles (id) on delete cascade, -- oyuncu aynı anda tek partide
  party_id  uuid not null references public.df_parties (id) on delete cascade,
  role      text not null default 'warrior' check (role in ('warrior', 'tank', 'mage', 'assassin', 'support')),
  joined_at timestamptz not null default clock_timestamp()
);
create index if not exists df_party_members_party_idx on public.df_party_members (party_id, joined_at);

create table if not exists public.df_party_invites (
  party_id   uuid not null references public.df_parties (id) on delete cascade,
  to_id      uuid not null references public.df_profiles (id) on delete cascade,
  from_id    uuid not null references public.df_profiles (id) on delete cascade,
  expires_at timestamptz not null,
  primary key (party_id, to_id)
);

create table if not exists public.df_friends (
  user_id    uuid not null references public.df_profiles (id) on delete cascade,
  friend_id  uuid not null references public.df_profiles (id) on delete cascade,
  status     text not null check (status in ('pending', 'accepted')),
  created_at timestamptz not null default now(),
  primary key (user_id, friend_id),
  constraint df_friends_not_self check (user_id <> friend_id)
);
create index if not exists df_friends_friend_idx on public.df_friends (friend_id);

-- ---------------------------------------------------------------- RLS ve yetkiler
alter table public.df_parties       enable row level security;
alter table public.df_party_members enable row level security;
alter table public.df_party_invites enable row level security;
alter table public.df_friends       enable row level security;

revoke all on table public.df_parties, public.df_party_members, public.df_party_invites, public.df_friends from public, anon, authenticated;
grant select on table public.df_parties, public.df_party_members, public.df_party_invites, public.df_friends to authenticated;
grant all on table public.df_parties, public.df_party_members, public.df_party_invites, public.df_friends to service_role;

drop policy if exists "df_party_members_select_own" on public.df_party_members;
create policy "df_party_members_select_own" on public.df_party_members
  for select to authenticated using ((select auth.uid()) = user_id);

drop policy if exists "df_parties_select_own" on public.df_parties;
create policy "df_parties_select_own" on public.df_parties
  for select to authenticated
  using (exists (select 1 from public.df_party_members m where m.party_id = id and m.user_id = (select auth.uid())));

drop policy if exists "df_party_invites_select_own" on public.df_party_invites;
create policy "df_party_invites_select_own" on public.df_party_invites
  for select to authenticated using ((select auth.uid()) in (to_id, from_id));

drop policy if exists "df_friends_select_own" on public.df_friends;
create policy "df_friends_select_own" on public.df_friends
  for select to authenticated using ((select auth.uid()) in (user_id, friend_id));

-- ---------------------------------------------------------------- Parti fonksiyonları
create or replace function public.df_party_get(p_party uuid)
returns jsonb language sql stable set search_path = '' as $$
  select case when p.id is null then null else jsonb_build_object(
    'id', p.id, 'leader_id', p.leader_id,
    'members', coalesce((
      select jsonb_agg(jsonb_build_object('id', m.user_id, 'name', pr.char_name, 'level', pr.level, 'role', m.role) order by m.joined_at)
      from public.df_party_members m join public.df_profiles pr on pr.id = m.user_id
      where m.party_id = p.id), '[]'::jsonb)) end
  from (select p_party as pid) x left join public.df_parties p on p.id = x.pid;
$$;

create or replace function public.df_party_of(p_user uuid)
returns jsonb language sql stable set search_path = '' as $$
  select public.df_party_get((select party_id from public.df_party_members where user_id = p_user));
$$;

create or replace function public.df_party_create(p_user uuid, p_role text default 'warrior')
returns jsonb language plpgsql set search_path = '' as $$
declare pid uuid;
begin
  if exists (select 1 from public.df_party_members where user_id = p_user) then
    return jsonb_build_object('error', 'IN_PARTY');
  end if;
  insert into public.df_parties (leader_id) values (p_user) returning id into pid;
  insert into public.df_party_members (user_id, party_id, role) values (p_user, pid, coalesce(p_role, 'warrior'));
  return public.df_party_get(pid);
exception when unique_violation then return jsonb_build_object('error', 'IN_PARTY');
end;
$$;

create or replace function public.df_party_invite(p_party uuid, p_from uuid, p_to uuid, p_ttl_seconds integer, p_max integer)
returns jsonb language plpgsql set search_path = '' as $$
declare exp timestamptz := now() + make_interval(secs => greatest(10, least(600, p_ttl_seconds)));
begin
  if not exists (select 1 from public.df_party_members where user_id = p_from and party_id = p_party) then
    return jsonb_build_object('error', 'NOT_MEMBER');
  end if;
  if exists (select 1 from public.df_party_members where user_id = p_to) then
    return jsonb_build_object('error', 'TARGET_IN_PARTY');
  end if;
  if (select count(*) from public.df_party_members where party_id = p_party) >= p_max then
    return jsonb_build_object('error', 'FULL');
  end if;
  insert into public.df_party_invites (party_id, to_id, from_id, expires_at) values (p_party, p_to, p_from, exp)
  on conflict (party_id, to_id) do update set from_id = excluded.from_id, expires_at = excluded.expires_at;
  return jsonb_build_object('ok', true, 'expires_at', exp);
exception when foreign_key_violation then return jsonb_build_object('error', 'NO_PLAYER');
end;
$$;

create or replace function public.df_party_accept(p_party uuid, p_user uuid, p_max integer)
returns jsonb language plpgsql set search_path = '' as $$
begin
  perform 1 from public.df_parties where id = p_party for update; -- aynı anda iki kabul üye sınırını aşamasın
  if not found then return jsonb_build_object('error', 'NO_PARTY'); end if;
  if not exists (select 1 from public.df_party_invites where party_id = p_party and to_id = p_user and expires_at > now()) then
    return jsonb_build_object('error', 'NO_INVITE');
  end if;
  if exists (select 1 from public.df_party_members where user_id = p_user) then
    return jsonb_build_object('error', 'IN_PARTY');
  end if;
  if (select count(*) from public.df_party_members where party_id = p_party) >= p_max then
    return jsonb_build_object('error', 'FULL');
  end if;
  insert into public.df_party_members (user_id, party_id) values (p_user, p_party);
  delete from public.df_party_invites where to_id = p_user;
  update public.df_parties set updated_at = now() where id = p_party;
  return public.df_party_get(p_party);
exception when unique_violation then return jsonb_build_object('error', 'IN_PARTY');
end;
$$;

create or replace function public.df_party_decline(p_party uuid, p_user uuid)
returns void language sql set search_path = '' as $$
  delete from public.df_party_invites where party_id = p_party and to_id = p_user;
$$;

-- Ayrılma (ve atılma, bağlantı kopması sonrası temizlik): lider ayrılırsa en eski üye lider olur,
-- son üye ayrılırsa parti silinir.
create or replace function public.df_party_leave(p_user uuid)
returns jsonb language plpgsql set search_path = '' as $$
declare pid uuid; was_leader boolean; nl uuid;
begin
  delete from public.df_party_members where user_id = p_user returning party_id into pid;
  if pid is null then return jsonb_build_object('error', 'NOT_IN_PARTY'); end if;
  perform 1 from public.df_parties where id = pid for update;
  if not exists (select 1 from public.df_party_members where party_id = pid) then
    delete from public.df_parties where id = pid;
    return jsonb_build_object('party_id', pid, 'dissolved', true);
  end if;
  select leader_id = p_user into was_leader from public.df_parties where id = pid;
  if was_leader then
    select user_id into nl from public.df_party_members where party_id = pid order by joined_at limit 1;
    update public.df_parties set leader_id = nl, updated_at = now() where id = pid;
  end if;
  return jsonb_build_object('party_id', pid, 'dissolved', false, 'party', public.df_party_get(pid));
end;
$$;

create or replace function public.df_party_kick(p_party uuid, p_leader uuid, p_target uuid)
returns jsonb language plpgsql set search_path = '' as $$
begin
  if not exists (select 1 from public.df_parties where id = p_party and leader_id = p_leader) then
    return jsonb_build_object('error', 'NOT_LEADER');
  end if;
  if p_target = p_leader then return jsonb_build_object('error', 'SELF'); end if;
  delete from public.df_party_members where party_id = p_party and user_id = p_target;
  if not found then return jsonb_build_object('error', 'NOT_MEMBER'); end if;
  return public.df_party_get(p_party);
end;
$$;

create or replace function public.df_party_set_leader(p_party uuid, p_leader uuid, p_target uuid)
returns jsonb language plpgsql set search_path = '' as $$
begin
  if not exists (select 1 from public.df_party_members where party_id = p_party and user_id = p_target) then
    return jsonb_build_object('error', 'NOT_MEMBER');
  end if;
  -- p_leader null: sunucunun kendisi devrediyor (lider çevrimdışı kaldı)
  update public.df_parties set leader_id = p_target, updated_at = now()
  where id = p_party and (p_leader is null or leader_id = p_leader);
  if not found then return jsonb_build_object('error', 'NOT_LEADER'); end if;
  return public.df_party_get(p_party);
end;
$$;

create or replace function public.df_party_set_role(p_user uuid, p_role text)
returns jsonb language plpgsql set search_path = '' as $$
declare pid uuid;
begin
  update public.df_party_members set role = p_role where user_id = p_user returning party_id into pid;
  if pid is null then return jsonb_build_object('error', 'NOT_IN_PARTY'); end if;
  return public.df_party_get(pid);
exception when check_violation then return jsonb_build_object('error', 'BAD_ROLE');
end;
$$;

-- ---------------------------------------------------------------- Arkadaşlar
create or replace function public.df_find_profile(p_name text)
returns jsonb language sql stable set search_path = '' as $$
  select jsonb_build_object('id', id, 'name', char_name, 'level', level) from public.df_profiles where char_name_lower = lower(p_name);
$$;

create or replace function public.df_friend_request(p_from uuid, p_to uuid, p_max integer)
returns jsonb language plpgsql set search_path = '' as $$
begin
  if p_from = p_to then return jsonb_build_object('error', 'SELF'); end if;
  if exists (select 1 from public.df_friends where user_id = p_from and friend_id = p_to and status = 'accepted') then
    return jsonb_build_object('error', 'ALREADY');
  end if;
  if (select count(*) from public.df_friends where user_id = p_from) >= p_max then
    return jsonb_build_object('error', 'LIMIT');
  end if;
  -- karşı taraf zaten istek göndermişse doğrudan arkadaş olun
  if exists (select 1 from public.df_friends where user_id = p_to and friend_id = p_from and status = 'pending') then
    update public.df_friends set status = 'accepted' where user_id = p_to and friend_id = p_from;
    insert into public.df_friends (user_id, friend_id, status) values (p_from, p_to, 'accepted')
    on conflict (user_id, friend_id) do update set status = 'accepted';
    return jsonb_build_object('status', 'accepted');
  end if;
  insert into public.df_friends (user_id, friend_id, status) values (p_from, p_to, 'pending')
  on conflict (user_id, friend_id) do nothing;
  return jsonb_build_object('status', 'pending');
exception when foreign_key_violation then return jsonb_build_object('error', 'NO_PLAYER');
end;
$$;

create or replace function public.df_friend_accept(p_user uuid, p_from uuid)
returns jsonb language plpgsql set search_path = '' as $$
begin
  update public.df_friends set status = 'accepted' where user_id = p_from and friend_id = p_user and status = 'pending';
  if not found then return jsonb_build_object('error', 'NO_REQUEST'); end if;
  insert into public.df_friends (user_id, friend_id, status) values (p_user, p_from, 'accepted')
  on conflict (user_id, friend_id) do update set status = 'accepted';
  return jsonb_build_object('status', 'accepted');
end;
$$;

create or replace function public.df_friend_remove(p_user uuid, p_other uuid)
returns void language sql set search_path = '' as $$
  delete from public.df_friends where (user_id = p_user and friend_id = p_other) or (user_id = p_other and friend_id = p_user);
$$;

-- status: accepted | incoming (bana gelen istek) | outgoing (benim gönderdiğim)
create or replace function public.df_friends_of(p_user uuid)
returns jsonb language sql stable set search_path = '' as $$
  select coalesce(jsonb_agg(x order by x ->> 'name'), '[]'::jsonb) from (
    select jsonb_build_object('id', pr.id, 'name', pr.char_name, 'level', pr.level,
             'status', case when f.status = 'accepted' then 'accepted' else 'outgoing' end) as x
    from public.df_friends f join public.df_profiles pr on pr.id = f.friend_id
    where f.user_id = p_user
    union all
    select jsonb_build_object('id', pr.id, 'name', pr.char_name, 'level', pr.level, 'status', 'incoming')
    from public.df_friends f join public.df_profiles pr on pr.id = f.user_id
    where f.friend_id = p_user and f.status = 'pending'
  ) s;
$$;

-- ---------------------------------------------------------------- Fonksiyon yetkileri (yalnızca sunucu)
do $$
declare f text;
begin
  foreach f in array array[
    'df_party_get(uuid)', 'df_party_of(uuid)', 'df_party_create(uuid, text)',
    'df_party_invite(uuid, uuid, uuid, integer, integer)', 'df_party_accept(uuid, uuid, integer)',
    'df_party_decline(uuid, uuid)', 'df_party_leave(uuid)', 'df_party_kick(uuid, uuid, uuid)',
    'df_party_set_leader(uuid, uuid, uuid)', 'df_party_set_role(uuid, text)', 'df_find_profile(text)',
    'df_friend_request(uuid, uuid, integer)', 'df_friend_accept(uuid, uuid)', 'df_friend_remove(uuid, uuid)',
    'df_friends_of(uuid)'
  ] loop
    execute format('revoke execute on function public.%s from public, anon, authenticated', f);
    execute format('grant execute on function public.%s to service_role', f);
  end loop;
end $$;

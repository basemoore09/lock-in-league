-- Lock In League: tables, security rules and photo storage.
-- Run once in the Supabase dashboard: SQL Editor -> New query -> paste -> Run.
-- Use a dedicated Supabase project. Every object here is prefixed lil_.

-- 1. Tables
create table if not exists public.lil_leagues (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(name) between 1 and 40),
  invite_code text not null unique,
  owner uuid not null references auth.users(id) on delete cascade,
  season_start date not null,
  regular_weeks int not null default 10 check (regular_weeks between 2 and 20),
  tz text not null default 'America/New_York',
  created_at timestamptz not null default now()
);

create table if not exists public.lil_members (
  league_id uuid not null references public.lil_leagues(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  display_name text not null check (char_length(display_name) between 1 and 20),
  joined_at timestamptz not null default now(),
  primary key (league_id, user_id)
);

create table if not exists public.lil_logs (
  id uuid primary key default gen_random_uuid(),
  league_id uuid not null references public.lil_leagues(id) on delete cascade,
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  day date not null,
  kind text not null check (kind in ('wk','sl0','sl1','sl2','sl3','rest','st','gA','gB','gC','sc1','sc2','sc3','sc6','scx','rd','cl','jk')),
  minutes int check (minutes between 1 and 600),
  note text check (char_length(note) <= 80),
  has_photo boolean not null default false,
  photo_path text,
  created_at timestamptz not null default now(),
  check ((kind in ('wk','st','rd')) = (minutes is not null))
);
create index if not exists lil_logs_league_day on public.lil_logs (league_id, day);

create table if not exists public.lil_caps (
  log_id uuid not null references public.lil_logs(id) on delete cascade,
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  league_id uuid not null references public.lil_leagues(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (log_id, user_id)
);
create index if not exists lil_caps_league on public.lil_caps (league_id);

-- 2. Helpers (security definer so policies can check membership without recursion)
create or replace function public.lil_is_member(l uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.lil_members where league_id = l and user_id = auth.uid());
$$;

create or replace function public.lil_is_member_txt(t text) returns boolean
language sql stable security definer set search_path = public as $$
  select case when t ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
              then public.lil_is_member(t::uuid) else false end;
$$;

create or replace function public.lil_today(l uuid) returns date
language sql stable security definer set search_path = public as $$
  select (now() at time zone (select tz from public.lil_leagues where id = l))::date;
$$;

create or replace function public.lil_photo_exists(p text) returns boolean
language sql stable security definer set search_path = public, storage as $$
  select exists (select 1 from storage.objects where bucket_id = 'lil-proof' and name = p);
$$;

-- 3. Create / join leagues (the only way to add leagues and members)
create or replace function public.lil_create_league(p_name text, p_display text) returns uuid
language plpgsql security definer set search_path = public as $$
declare lid uuid; code text; tz text := 'America/New_York';
begin
  if auth.uid() is null then raise exception 'Sign in first'; end if;
  if (select count(*) from lil_leagues where owner = auth.uid()) >= 3 then
    raise exception 'You can run up to 3 leagues';
  end if;
  code := upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 10));
  insert into lil_leagues (name, invite_code, owner, season_start, tz)
  values (trim(p_name), code, auth.uid(), date_trunc('week', (now() at time zone tz))::date, tz)
  returning id into lid;
  insert into lil_members (league_id, user_id, display_name) values (lid, auth.uid(), trim(p_display));
  return lid;
end $$;

create or replace function public.lil_join_league(p_code text, p_display text) returns uuid
language plpgsql security definer set search_path = public as $$
declare lid uuid;
begin
  if auth.uid() is null then raise exception 'Sign in first'; end if;
  select id into lid from lil_leagues where invite_code = upper(trim(p_code));
  if lid is null then raise exception 'No league with that code'; end if;
  if exists (select 1 from lil_members where league_id = lid and user_id = auth.uid()) then return lid; end if;
  if (select count(*) from lil_members where league_id = lid) >= 12 then raise exception 'That league is full (12 max)'; end if;
  insert into lil_members (league_id, user_id, display_name) values (lid, auth.uid(), trim(p_display));
  return lid;
end $$;

-- Clears photo links on your own logs older than 14 days (the app deletes the files first).
create or replace function public.lil_clear_old_photos() returns int
language sql security definer set search_path = public as $$
  with u as (
    update lil_logs set photo_path = null
     where user_id = auth.uid() and photo_path is not null and created_at < now() - interval '14 days'
    returning 1)
  select count(*)::int from u;
$$;

revoke all on function public.lil_is_member(uuid), public.lil_is_member_txt(text), public.lil_today(uuid),
  public.lil_photo_exists(text), public.lil_create_league(text, text), public.lil_join_league(text, text),
  public.lil_clear_old_photos() from public, anon;
grant execute on function public.lil_is_member(uuid), public.lil_is_member_txt(text), public.lil_today(uuid),
  public.lil_photo_exists(text), public.lil_create_league(text, text), public.lil_join_league(text, text),
  public.lil_clear_old_photos() to authenticated;

-- 4. Row level security
alter table public.lil_leagues enable row level security;
alter table public.lil_members enable row level security;
alter table public.lil_logs enable row level security;
alter table public.lil_caps enable row level security;

revoke all on public.lil_leagues, public.lil_members, public.lil_logs, public.lil_caps from anon, authenticated;
grant select on public.lil_leagues to authenticated;
grant update (name) on public.lil_leagues to authenticated;
grant select, delete on public.lil_members to authenticated;
grant update (display_name) on public.lil_members to authenticated;
grant select, insert, delete on public.lil_logs, public.lil_caps to authenticated;

drop policy if exists lil_leagues_read on public.lil_leagues;
create policy lil_leagues_read on public.lil_leagues for select to authenticated using (public.lil_is_member(id));
drop policy if exists lil_leagues_rename on public.lil_leagues;
create policy lil_leagues_rename on public.lil_leagues for update to authenticated
  using (owner = auth.uid()) with check (owner = auth.uid());

drop policy if exists lil_members_read on public.lil_members;
create policy lil_members_read on public.lil_members for select to authenticated using (public.lil_is_member(league_id));
drop policy if exists lil_members_rename on public.lil_members;
create policy lil_members_rename on public.lil_members for update to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid());
drop policy if exists lil_members_leave on public.lil_members;
create policy lil_members_leave on public.lil_members for delete to authenticated using (user_id = auth.uid());

drop policy if exists lil_logs_read on public.lil_logs;
create policy lil_logs_read on public.lil_logs for select to authenticated using (public.lil_is_member(league_id));
drop policy if exists lil_logs_add on public.lil_logs;
create policy lil_logs_add on public.lil_logs for insert to authenticated with check (
  user_id = auth.uid()
  and public.lil_is_member(league_id)
  and day between public.lil_today(league_id) - 1 and public.lil_today(league_id)
  and created_at > now() - interval '5 minutes'
  and (
    (not has_photo and photo_path is null)
    or (has_photo and photo_path like league_id::text || '/' || auth.uid()::text || '/%' and public.lil_photo_exists(photo_path))
  )
);
drop policy if exists lil_logs_delete on public.lil_logs;
create policy lil_logs_delete on public.lil_logs for delete to authenticated using (user_id = auth.uid());

drop policy if exists lil_caps_read on public.lil_caps;
create policy lil_caps_read on public.lil_caps for select to authenticated using (public.lil_is_member(league_id));
drop policy if exists lil_caps_add on public.lil_caps;
create policy lil_caps_add on public.lil_caps for insert to authenticated with check (
  user_id = auth.uid()
  and public.lil_is_member(league_id)
  and exists (select 1 from public.lil_logs g where g.id = log_id and g.league_id = lil_caps.league_id and g.user_id <> auth.uid())
);
drop policy if exists lil_caps_delete on public.lil_caps;
create policy lil_caps_delete on public.lil_caps for delete to authenticated using (user_id = auth.uid());

-- 5. Private photo storage: <league_id>/<user_id>/<file>.jpg, JPEG only, 2 MB max
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('lil-proof', 'lil-proof', false, 2097152, array['image/jpeg'])
on conflict (id) do update set public = false, file_size_limit = 2097152, allowed_mime_types = array['image/jpeg'];

drop policy if exists lil_proof_read on storage.objects;
create policy lil_proof_read on storage.objects for select to authenticated
  using (bucket_id = 'lil-proof' and public.lil_is_member_txt((storage.foldername(name))[1]));
drop policy if exists lil_proof_add on storage.objects;
create policy lil_proof_add on storage.objects for insert to authenticated
  with check (bucket_id = 'lil-proof' and (storage.foldername(name))[2] = auth.uid()::text
              and public.lil_is_member_txt((storage.foldername(name))[1]));
drop policy if exists lil_proof_delete on storage.objects;
create policy lil_proof_delete on storage.objects for delete to authenticated
  using (bucket_id = 'lil-proof' and (storage.foldername(name))[2] = auth.uid()::text);

-- Vitea Studios: everything the website and the admin panel store.
-- The site talks to these tables directly, so the policies below ARE the security.

create schema if not exists private;                      -- not reachable through the API
revoke all on schema private from public;
grant usage on schema private to anon, authenticated;

create function private.ok_url(u text) returns boolean language sql immutable set search_path = '' as
$$ select length(u) <= 300 and (u = '' or u ~ '^https://[^[:space:]"''<>]+$' or u ~ '^/([^/[:space:]"''<>][^[:space:]"''<>]*)?$') $$;

/* ---------- Tables ---------- */
create table public.admins (user_id uuid primary key references auth.users (id) on delete cascade);

create table public.settings (
  id boolean primary key default true check (id),         -- always exactly one row
  applications boolean not null default true,
  traffic boolean not null default true
);
create table public.roles (
  role text primary key check (role in ('staff', 'developer', 'manager', 'creator')),
  open boolean not null default true
);
create table public.blocked (
  discord text primary key check (discord ~ '^[a-z0-9._]{2,32}$'),
  why text not null default '' check (length(why) <= 200),
  created_at timestamptz not null default now()
);
create table public.applications (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  role text not null references public.roles (role),
  discord text not null check (discord ~ '^[a-z0-9._]{2,32}$'),
  roblox text not null check (roblox ~ '^[A-Za-z0-9_]{3,20}$'),
  email text check (length(email) <= 120 and email ~ '^[^ @]+@[^ @]+\.[^ @]+$'),
  zone text not null check (length(zone) between 1 and 60),
  hours int not null check (hours between 1 and 60),
  about text not null check (length(about) between 30 and 1500),
  why text not null check (length(why) between 30 and 1500),
  skill text check (length(skill) <= 40),
  work text check (length(work) <= 300 and work ~ '^https://[^[:space:]"''<>]+$'),
  platform text check (platform in ('youtube', 'tiktok')),
  channel text check (length(channel) <= 200),
  followers int,
  age_ok boolean not null check (age_ok),
  status text not null default 'new' check (status in ('new', 'review', 'interview', 'accepted', 'declined')),
  note text not null default '' check (length(note) <= 2000),
  unique (role, discord),
  constraint developer_shows_work check (role <> 'developer' or work is not null),
  constraint creator_minimum check (role <> 'creator' or coalesce(
    (platform = 'youtube' and followers >= 500 and channel ~ '^https://(www\.|m\.)?youtube\.com/[^[:space:]"''<>]+$') or
    (platform = 'tiktok' and followers >= 1000 and channel ~ '^https://(www\.)?tiktok\.com/@[^[:space:]"''<>]+$'), false))
);
create index on public.applications (created_at);

create table public.visits (
  id bigint generated always as identity primary key,
  created_at timestamptz not null default now(),
  path text not null check (length(path) <= 80 and path like '/%'),
  referrer text not null check (length(referrer) <= 80),
  device text not null check (device in ('mobile', 'tablet', 'desktop')),
  zone text not null check (length(zone) <= 60),
  fresh boolean not null
);
create index on public.visits (created_at);

create table public.reports (
  id bigint generated always as identity primary key,
  created_at timestamptz not null default now(),
  kind text not null check (kind in ('probe', 'login', 'bot', 'denied')),
  path text not null check (length(path) <= 120),
  detail text not null default '' check (length(detail) <= 120)
);
create index on public.reports (created_at);

create table public.audit (
  id bigint generated always as identity primary key,
  created_at timestamptz not null default now(),
  user_id uuid not null,
  who text not null,
  what text not null
);
create table public.events (
  id text primary key default gen_random_uuid()::text,
  title text not null check (length(title) between 1 and 80),
  text text not null default '' check (length(text) <= 600),
  starts timestamptz not null,
  ends timestamptz not null check (ends > starts),
  link text not null default '' check (private.ok_url(link)),
  visible boolean not null default true
);
create table public.partners (
  id text primary key default gen_random_uuid()::text,
  name text not null check (length(name) between 1 and 60),
  text text not null default '' check (length(text) <= 160),
  url text not null check (url <> '' and private.ok_url(url)),
  logo text not null default '' check (private.ok_url(logo)),
  position int not null default 99,
  visible boolean not null default true
);
create table public.frames (
  id text primary key default gen_random_uuid()::text,
  name text not null check (length(name) between 1 and 60),
  text text not null default '' check (length(text) <= 240),
  image text not null check (image <> '' and private.ok_url(image)),
  video text not null default '' check (private.ok_url(video)),
  place_id text not null default '' check (place_id ~ '^[0-9]{0,20}$'),
  universe_id text not null default '' check (universe_id ~ '^[0-9]{0,20}$'),
  position int not null default 99,
  visible boolean not null default true
);
create table public.reviews (
  id bigint generated always as identity primary key,
  created_at timestamptz not null default now(),          -- set here, never by the visitor
  name text not null check (length(trim(name)) between 1 and 32),
  stars int not null check (stars between 1 and 5),
  text text not null check (length(text) between 5 and 300)
);
create index on public.reviews (created_at);

/* ---------- Who may do what ---------- */
create function private.is_admin() returns boolean language sql stable security definer set search_path = '' as
$$ select exists (select 1 from public.admins where user_id = (select auth.uid())) $$;

-- The "last hour" limits stop a script from filling the database
create function private.can_apply(r text, d text) returns boolean language sql stable security definer set search_path = '' as
$$ select (select applications from public.settings)
      and exists (select 1 from public.roles where role = r and open)
      and not exists (select 1 from public.blocked where discord = d)
      and (select count(*) from public.applications where created_at > now() - interval '1 hour') < 60 $$;
create function private.can_count() returns boolean language sql stable security definer set search_path = '' as
$$ select (select traffic from public.settings) and (select count(*) from public.visits where created_at > now() - interval '1 minute') < 600 $$;
create function private.can_report() returns boolean language sql stable security definer set search_path = '' as
$$ select (select count(*) from public.reports where created_at > now() - interval '1 hour') < 200 $$;
create function private.can_review() returns boolean language sql stable security definer set search_path = '' as
$$ select (select count(*) from public.reviews where created_at > now() - interval '1 hour') < 30 $$;

revoke all on all tables in schema public from anon, authenticated;
revoke all on all functions in schema private from public;
grant execute on all functions in schema private to anon, authenticated;

do $$ declare t text; begin
  foreach t in array array['admins','settings','roles','blocked','applications','visits','reports','audit','events','partners','frames','reviews'] loop
    execute format('alter table public.%I enable row level security', t);
  end loop;
  -- content the public can see and admins can edit
  foreach t in array array['events','partners','frames'] loop
    execute format('grant select on public.%I to anon, authenticated', t);
    execute format('grant insert, update, delete on public.%I to authenticated', t);
    execute format('create policy "see visible" on public.%I for select to anon, authenticated using (visible or (select private.is_admin()))', t);
    execute format('create policy "admins add" on public.%I for insert to authenticated with check ((select private.is_admin()))', t);
    execute format('create policy "admins edit" on public.%I for update to authenticated using ((select private.is_admin())) with check ((select private.is_admin()))', t);
    execute format('create policy "admins delete" on public.%I for delete to authenticated using ((select private.is_admin()))', t);
  end loop;
  foreach t in array array['settings','roles'] loop
    execute format('grant select on public.%I to anon, authenticated', t);
    execute format('create policy "everyone reads" on public.%I for select to anon, authenticated using (true)', t);
    execute format('create policy "admins edit" on public.%I for update to authenticated using ((select private.is_admin())) with check ((select private.is_admin()))', t);
  end loop;
  -- things only admins can read
  foreach t in array array['applications','visits','reports','audit','blocked'] loop
    execute format('grant select on public.%I to authenticated', t);
    execute format('create policy "admins read" on public.%I for select to authenticated using ((select private.is_admin()))', t);
  end loop;
  foreach t in array array['applications','visits','reports','blocked','reviews'] loop
    execute format('grant delete on public.%I to authenticated', t);
    execute format('create policy "admins delete" on public.%I for delete to authenticated using ((select private.is_admin()))', t);
  end loop;
end $$;

grant update (applications, traffic) on public.settings to authenticated;
grant update (open) on public.roles to authenticated;

grant select on public.admins to authenticated;            -- the list itself can only be changed from the Supabase dashboard
create policy "own row" on public.admins for select to authenticated using (user_id = (select auth.uid()));

grant insert (discord, why) on public.blocked to authenticated;
create policy "admins block" on public.blocked for insert to authenticated with check ((select private.is_admin()));

-- visitors can't send a status, a note or a date: those columns aren't theirs to write
grant insert (role, discord, roblox, email, zone, hours, about, why, skill, work, platform, channel, followers, age_ok) on public.applications to anon, authenticated;
create policy "anyone applies" on public.applications for insert to anon, authenticated with check (private.can_apply(role, discord));
grant update (status, note) on public.applications to authenticated;
create policy "admins edit" on public.applications for update to authenticated using ((select private.is_admin())) with check ((select private.is_admin()));

grant insert (path, referrer, device, zone, fresh) on public.visits to anon, authenticated;
create policy "count visits" on public.visits for insert to anon, authenticated with check ((select private.can_count()));
grant insert (kind, path, detail) on public.reports to anon, authenticated;
create policy "send reports" on public.reports for insert to anon, authenticated with check ((select private.can_report()));

grant select on public.reviews to anon, authenticated;
create policy "everyone reads" on public.reviews for select to anon, authenticated using (true);
grant insert (name, stars, text) on public.reviews to anon, authenticated;
create policy "anyone reviews" on public.reviews for insert to anon, authenticated with check ((select private.can_review()));

/* ---------- Change log: written by the database itself, so it can't be skipped or edited from the panel ---------- */
create function private.log_change() returns trigger language plpgsql security definer set search_path = '' as $$
declare
  o jsonb := case when tg_op <> 'INSERT' then to_jsonb(old) end;
  n jsonb := case when tg_op <> 'DELETE' then to_jsonb(new) end;
  r jsonb := coalesce(n, o);
  label text := coalesce(r ->> 'title', r ->> 'name', '');
  thing text := case tg_table_name when 'events' then 'event' when 'partners' then 'partner' when 'frames' then 'game' end;
  said text[] := '{}';
begin
  if auth.uid() is null or o is not distinct from n then return null; end if;
  if tg_table_name = 'applications' then
    if tg_op = 'DELETE' then said := said || format('Deleted %s''s %s application', r ->> 'discord', r ->> 'role');
    else
      if o ->> 'status' <> n ->> 'status' then said := said || format('Set %s (%s) to %s', r ->> 'discord', r ->> 'role', n ->> 'status'); end if;
      if o ->> 'note' <> n ->> 'note' then said := said || format('Edited the note on %s', r ->> 'discord'); end if;
    end if;
  elsif tg_table_name = 'settings' then
    if o -> 'applications' <> n -> 'applications' then said := said || ('Turned applications ' || case when (n ->> 'applications')::boolean then 'on' else 'off' end); end if;
    if o -> 'traffic' <> n -> 'traffic' then said := said || ('Turned visit counting ' || case when (n ->> 'traffic')::boolean then 'on' else 'off' end); end if;
  elsif tg_table_name = 'roles' then said := said || format('%s the %s role', case when (n ->> 'open')::boolean then 'Opened' else 'Closed' end, r ->> 'role');
  elsif tg_table_name = 'blocked' then said := said || format('%s %s', case tg_op when 'DELETE' then 'Unblocked' else 'Blocked' end, r ->> 'discord');
  elsif tg_table_name = 'reviews' then said := said || format('Deleted the review by %s', label);
  else said := said || format('%s the %s "%s"', case
      when tg_op = 'INSERT' then 'Added' when tg_op = 'DELETE' then 'Deleted'
      when o - 'position' = n - 'position' then 'Moved'
      when o - 'visible' = n - 'visible' then case when (n ->> 'visible')::boolean then 'Showed' else 'Hid' end
      else 'Edited' end, thing, label);
  end if;
  insert into public.audit (user_id, who, what) select auth.uid(), coalesce(auth.jwt() ->> 'email', 'unknown'), x from unnest(said) x;
  return null;
end $$;
create function private.log_clear() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is not null and exists (select 1 from gone) then
    insert into public.audit (user_id, who, what) select auth.uid(), coalesce(auth.jwt() ->> 'email', 'unknown'), format('Deleted %s %s', count(*), tg_argv[0]) from gone;
  end if;
  return null;
end $$;
revoke all on function private.log_change(), private.log_clear() from public, anon, authenticated;

create trigger log after update or delete on public.applications for each row execute function private.log_change();
create trigger log after update on public.settings for each row execute function private.log_change();
create trigger log after update on public.roles for each row execute function private.log_change();
create trigger log after insert or delete on public.blocked for each row execute function private.log_change();
create trigger log after delete on public.reviews for each row execute function private.log_change();
create trigger log after insert or update or delete on public.events for each row execute function private.log_change();
create trigger log after insert or update or delete on public.partners for each row execute function private.log_change();
create trigger log after insert or update or delete on public.frames for each row execute function private.log_change();
create trigger log after delete on public.visits referencing old table as gone for each statement execute function private.log_clear('old visits');
create trigger log after delete on public.reports referencing old table as gone for each statement execute function private.log_clear('security reports');

/* ---------- Traffic numbers for the panel (row security still applies: only admins get real numbers) ---------- */
create function public.traffic(days int) returns jsonb language sql stable security invoker set search_path = '' as $$
  with span as (select (now() at time zone 'utc')::date as today, least(greatest(days, 1), 90) as n),
  v as (select (created_at at time zone 'utc')::date as day, x.* from public.visits x, span where created_at >= (today - (n - 1))::timestamp at time zone 'utc'),
  d as (select g::date as day from span, generate_series((today - (n - 1))::timestamp, today::timestamp, interval '1 day') g),
  tops as (
    select k, val, count(*) as c, row_number() over (partition by k order by count(*) desc, val) as rank
    from v, lateral (values ('pages', path, true), ('sources', referrer, fresh), ('devices', device, fresh), ('zones', zone, fresh)) as t (k, val, counts)
    where counts group by k, val)
  select jsonb_build_object(
    'days', (select jsonb_agg(jsonb_build_object('id', day, 'views', views, 'visits', visits) order by day)
             from (select d.day, count(v.id) as views, count(v.id) filter (where v.fresh) as visits from d left join v on v.day = d.day group by d.day) s),
    'tops', coalesce((select jsonb_object_agg(k, list) from (select k, jsonb_agg(jsonb_build_array(val, c) order by rank) as list from tops where rank <= 8 group by k) s), '{}'))
$$;
revoke all on function public.traffic(int) from public, anon;
grant execute on function public.traffic(int) to authenticated;

/* ---------- What the site shows today ---------- */
insert into public.settings default values;
insert into public.roles (role) values ('staff'), ('developer'), ('manager'), ('creator');
insert into public.partners (id, name, text, url, logo, position) values
  ('midnightwebs', 'Midnight Webs', 'Builds and hosts this website.', 'https://midnightwebs.com', '/midnight-webs-mark.webp', 0),
  ('axsoc', 'AxSOC', 'Cybersecurity.', 'https://axsoc.onrender.com', '/partners/axsoc-logo.webp', 1);
insert into public.frames (id, name, text, image, video, place_id, universe_id, position) values
  ('snipe', 'Snipe for Baddies', 'Line up the shot, crack the egg and see who you get. 20 worlds, rival raids and a club that grows with you.', '/media/snipe.webp', '/media/snipe.mp4', '', '', 0),
  ('microwave', 'Microwave an Egg', 'The hotter it gets, the rarer the pet. Open the door too late and the whole thing blows up.', '/media/microwave.webp', '/media/microwave.mp4', '', '', 1),
  ('eggs', 'Catch Falling Eggs', 'Run under the rain with a basket on your head, stack a wobbling tower and hatch it all at once.', '/media/eggs.webp', '/media/eggs.mp4', '', '', 2),
  ('donations', 'PLS DONATE V', 'Set up a stand, ask nicely and go from broke to billionaire with robux that aren''t real.', '/modded-donations/thumb-3.webp', '', '100075488693161', '10772901269', 3);

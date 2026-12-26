-- YM Dallas Tournament Hub: schema, security and match logic.
--
-- Security model
--   * Row Level Security is on for every table; the browser can only SELECT.
--   * Every write goes through a SECURITY DEFINER function that checks the caller's role.
--   * Errors carry a machine-readable code in HINT and a readable MESSAGE.

create schema if not exists private;
revoke all on schema private from public;
grant usage on schema private to anon, authenticated;

-- Functions are not callable unless granted explicitly at the end of this file.
alter default privileges in schema public revoke execute on functions from public;
alter default privileges in schema public revoke execute on functions from anon, authenticated;
alter default privileges in schema private revoke execute on functions from public;

------------------------------------------------------------------------------- tables

create table public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  email text not null,
  role text not null check (role in ('owner', 'scorekeeper')),
  created_at timestamptz not null default now()
);

create table public.events (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(name) between 1 and 80),
  tagline text not null default '' check (char_length(tagline) <= 160),
  event_date date,
  location text not null default '' check (char_length(location) <= 120),
  featured boolean not null default false,
  created_at timestamptz not null default now()
);
create unique index events_one_featured on public.events (featured) where featured;

create table public.tournaments (
  id uuid primary key default gen_random_uuid(),
  event_id uuid not null references public.events (id) on delete restrict,
  slug text not null unique check (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$' and char_length(slug) <= 80),
  name text not null check (char_length(name) between 1 and 80),
  sport text not null check (sport in ('soccer', 'basketball', 'volleyball', 'football', 'other')),
  starts_at timestamptz,
  location text not null default '' check (char_length(location) <= 120),
  courts text[] not null default '{}' check (cardinality(courts) <= 12),
  match_minutes int not null default 20 check (match_minutes between 1 and 240),
  rest_minutes int not null default 5 check (rest_minutes between 0 and 240),
  format text not null default 'single' check (format in ('single', 'double')),
  third_place boolean not null default false,
  bracket_reset boolean not null default true,
  published boolean not null default false,
  archived boolean not null default false,
  is_demo boolean not null default false,
  status text not null default 'upcoming' check (status in ('upcoming', 'in_progress', 'completed')),
  champion_id uuid,
  setup_version int not null default 1,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index tournaments_event on public.tournaments (event_id);

create table public.teams (
  id uuid primary key default gen_random_uuid(),
  tournament_id uuid not null references public.tournaments (id) on delete cascade,
  name text not null check (char_length(name) between 1 and 40),
  seed int not null check (seed between 1 and 64),
  color text check (color ~ '^#[0-9a-fA-F]{6}$'),
  -- Small image stored inline (the app shrinks uploads to 96px).
  logo text check (logo ~ '^data:image/(png|webp|jpeg);base64,[A-Za-z0-9+/=]+$' and char_length(logo) <= 60000),
  unique (tournament_id, seed) deferrable initially deferred
);

create table public.matches (
  id uuid primary key default gen_random_uuid(),
  tournament_id uuid not null references public.tournaments (id) on delete cascade,
  key text not null,
  bracket text not null check (bracket in ('W', 'L', 'T', 'F')),
  round int not null check (round > 0),
  position int not null check (position > 0),
  number int not null check (number > 0),
  team_a uuid references public.teams (id),
  team_b uuid references public.teams (id),
  score_a int check (score_a between 0 and 999),
  score_b int check (score_b between 0 and 999),
  tiebreak_a int check (tiebreak_a between 0 and 999),
  tiebreak_b int check (tiebreak_b between 0 and 999),
  status text not null default 'scheduled' check (status in ('scheduled', 'in_progress', 'completed', 'skipped')),
  winner_id uuid references public.teams (id),
  next_win_key text,
  next_win_slot text check (next_win_slot in ('a', 'b')),
  next_lose_key text,
  next_lose_slot text check (next_lose_slot in ('a', 'b')),
  scheduled_at timestamptz,
  location text not null default '' check (char_length(location) <= 60),
  version int not null default 1,
  updated_at timestamptz not null default now(),
  unique (tournament_id, key),
  unique (tournament_id, number),
  check (team_a is null or team_a is distinct from team_b),
  check (status not in ('in_progress', 'completed') or (team_a is not null and team_b is not null)),
  check ((status = 'completed') = (winner_id is not null)),
  check (winner_id is null or winner_id in (team_a, team_b))
);
create index matches_team_a on public.matches (team_a);
create index matches_team_b on public.matches (team_b);

create table public.score_audit (
  id bigint generated always as identity primary key,
  tournament_id uuid not null references public.tournaments (id) on delete cascade,
  match_id uuid references public.matches (id) on delete set null,
  match_number int,
  action text not null,
  before jsonb,
  after jsonb,
  actor_id uuid,
  actor_email text not null default '',
  created_at timestamptz not null default clock_timestamp()
);
create index score_audit_tournament on public.score_audit (tournament_id, id desc);

------------------------------------------------------------------------------- helpers

create function private.fail(p_code text, p_message text) returns void
language plpgsql set search_path = '' as $$
begin
  raise exception using errcode = 'P0001', message = p_message, hint = p_code;
end $$;

create function private.my_role() returns text
language sql stable security definer set search_path = '' as $$
  select role from public.profiles where id = (select auth.uid())
$$;

create function private.require_role(variadic p_roles text[]) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not coalesce(private.my_role() = any (p_roles), false) then
    raise exception using errcode = '42501', hint = 'FORBIDDEN',
      message = 'Your account does not have permission to do this.';
  end if;
end $$;

create function private.slugify(p text) returns text
language sql immutable set search_path = '' as $$
  select left(trim(both '-' from regexp_replace(lower(p), '[^a-z0-9]+', '-', 'g')), 60)
$$;

create function private.has_results(p_tid uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.matches
                 where tournament_id = p_tid and status in ('in_progress', 'completed'))
$$;

/* Lock a tournament so concurrent admin actions on it run one at a time. */
create function private.lock_tournament(p_tid uuid) returns public.tournaments
language plpgsql security definer set search_path = '' as $$
declare t public.tournaments;
begin
  select * into t from public.tournaments where id = p_tid for update;
  if t.id is null then perform private.fail('NOT_FOUND', 'That tournament no longer exists.'); end if;
  return t;
end $$;

create function private.check_setup(t public.tournaments, p_version int) returns void
language plpgsql set search_path = '' as $$
begin
  if p_version is distinct from t.setup_version then
    perform private.fail('CONFLICT', 'Someone else changed this tournament. Reload to see the latest version.');
  end if;
end $$;

/* Recompute status and champion. Also the row change that Realtime broadcasts. */
create function private.touch(p_tid uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare v_champion uuid; v_open int; v_started int;
begin
  select winner_id into v_champion from public.matches f
   where tournament_id = p_tid and bracket = 'F' and status = 'completed'
     and not exists (select 1 from public.matches n where n.tournament_id = p_tid and n.bracket = 'F'
                     and n.round > f.round and n.status <> 'skipped')
   limit 1;
  select count(*) filter (where status in ('scheduled', 'in_progress')),
         count(*) filter (where status in ('in_progress', 'completed'))
    into v_open, v_started from public.matches where tournament_id = p_tid;
  update public.tournaments set
    champion_id = v_champion,
    status = case when v_champion is not null and v_open = 0 then 'completed'
                  when v_started > 0 then 'in_progress' else 'upcoming' end,
    updated_at = clock_timestamp()
  where id = p_tid;
end $$;

create function private.snapshot(m public.matches) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'status', m.status, 'score_a', m.score_a, 'score_b', m.score_b,
    'tiebreak_a', m.tiebreak_a, 'tiebreak_b', m.tiebreak_b,
    'team_a', (select name from public.teams where id = m.team_a),
    'team_b', (select name from public.teams where id = m.team_b),
    'winner', (select name from public.teams where id = m.winner_id))
$$;

create function private.audit(p_action text, p_before public.matches, p_after public.matches) returns void
language sql security definer set search_path = '' as $$
  insert into public.score_audit (tournament_id, match_id, match_number, action, before, after, actor_id, actor_email)
  values (p_before.tournament_id, p_before.id, p_before.number, p_action,
          private.snapshot(p_before), private.snapshot(p_after), auth.uid(),
          coalesce((select email from public.profiles where id = auth.uid()), ''))
$$;

/* Later matches that already started and depend on this match's outcome. */
create function private.affected(m public.matches) returns jsonb
language sql stable security definer set search_path = '' as $$
  with recursive down as (
    select t.* from public.matches t
     where t.tournament_id = m.tournament_id
       and (t.key in (m.next_win_key, m.next_lose_key) or (m.key = 'F1' and t.key = 'F2'))
       and t.status in ('in_progress', 'completed')
    union
    select t.* from down d join public.matches t
        on t.tournament_id = d.tournament_id
       and (t.key in (d.next_win_key, d.next_lose_key) or (d.key = 'F1' and t.key = 'F2'))
     where d.status = 'completed' and t.status in ('in_progress', 'completed')
  )
  select coalesce(jsonb_agg(private.snapshot(x) || jsonb_build_object('number', x.number) order by x.number), '[]')
    from (select t.* from public.matches t where t.id in (select id from down)) x
$$;

/* Undo a completed match's effect on later matches, clearing any that were played. */
create function private.retract(m public.matches) returns void
language plpgsql security definer set search_path = '' as $$
declare t public.matches; v_new public.matches;
begin
  for t in select * from public.matches
            where tournament_id = m.tournament_id
              and (key in (m.next_win_key, m.next_lose_key) or (m.key = 'F1' and key = 'F2'))
            order by number
  loop
    -- Re-read: an earlier pass may already have cleared this match through another path.
    select * into t from public.matches where id = t.id;
    if t.status = 'completed' then perform private.retract(t); end if;
    update public.matches set
      team_a = case when m.key = 'F1'
                      or (key = m.next_win_key and m.next_win_slot = 'a')
                      or (key = m.next_lose_key and m.next_lose_slot = 'a') then null else team_a end,
      team_b = case when m.key = 'F1'
                      or (key = m.next_win_key and m.next_win_slot = 'b')
                      or (key = m.next_lose_key and m.next_lose_slot = 'b') then null else team_b end,
      score_a = null, score_b = null, tiebreak_a = null, tiebreak_b = null,
      winner_id = null, status = 'scheduled', version = version + 1, updated_at = clock_timestamp()
    where id = t.id returning * into v_new;
    if t.status in ('in_progress', 'completed') then perform private.audit('cleared', t, v_new); end if;
  end loop;
end $$;

/* Move the winner (and loser) of a completed match to the next matches. */
create function private.advance(m public.matches) returns void
language plpgsql security definer set search_path = '' as $$
declare v_loser uuid := case when m.winner_id = m.team_a then m.team_b else m.team_a end;
begin
  update public.matches set
    team_a = case when m.next_win_slot = 'a' then m.winner_id else team_a end,
    team_b = case when m.next_win_slot = 'b' then m.winner_id else team_b end,
    version = version + 1, updated_at = clock_timestamp()
  where tournament_id = m.tournament_id and key = m.next_win_key;
  update public.matches set
    team_a = case when m.next_lose_slot = 'a' then v_loser else team_a end,
    team_b = case when m.next_lose_slot = 'b' then v_loser else team_b end,
    version = version + 1, updated_at = clock_timestamp()
  where tournament_id = m.tournament_id and key = m.next_lose_key;
  -- The second grand final is needed only when the losers' bracket team wins the first.
  if m.key = 'F1' then
    update public.matches set
      team_a = case when m.winner_id = m.team_b then m.team_a end,
      team_b = case when m.winner_id = m.team_b then m.team_b end,
      status = case when m.winner_id = m.team_b then 'scheduled' else 'skipped' end,
      version = version + 1, updated_at = clock_timestamp()
    where tournament_id = m.tournament_id and key = 'F2';
  end if;
end $$;

------------------------------------------------------------------------------- reads

create function public.get_my_role() returns text
language sql stable security invoker set search_path = '' as $$ select private.my_role() $$;

create function private.summary(t public.tournaments) returns jsonb
language sql stable security invoker set search_path = '' as $$
  select to_jsonb(t) || jsonb_build_object(
    'event_name', (select name from public.events where id = t.event_id),
    'champion', (select jsonb_build_object('name', name, 'color', color, 'logo', logo)
                   from public.teams where id = t.champion_id),
    'team_count', (select count(*) from public.teams where tournament_id = t.id),
    'match_count', (select count(*) from public.matches where tournament_id = t.id and status <> 'skipped'),
    'completed_count', (select count(*) from public.matches where tournament_id = t.id and status = 'completed'),
    'live_count', (select count(*) from public.matches where tournament_id = t.id and status = 'in_progress'))
$$;

/* Everything the public site lists. Published only, even for signed-in admins. */
create function public.list_public() returns jsonb
language sql stable security invoker set search_path = '' as $$
  select jsonb_build_object(
    'events', (select coalesce(jsonb_agg(to_jsonb(e) order by e.featured desc, e.event_date desc nulls last), '[]')
                 from public.events e
                where e.featured or exists (select 1 from public.tournaments t where t.event_id = e.id and t.published)),
    'tournaments', (select coalesce(jsonb_agg(private.summary(t) order by t.starts_at nulls last, t.created_at), '[]')
                      from public.tournaments t where t.published))
$$;

/* One consistent snapshot of a tournament, by slug or id. RLS hides unpublished ones from the public. */
create function public.get_tournament(p_ref text) returns jsonb
language sql stable security invoker set search_path = '' as $$
  select jsonb_build_object(
    'tournament', private.summary(t),
    'event', (select to_jsonb(e) from public.events e where e.id = t.event_id),
    'teams', (select coalesce(jsonb_agg(to_jsonb(x) order by x.seed), '[]') from public.teams x where x.tournament_id = t.id),
    'matches', (select coalesce(jsonb_agg(to_jsonb(m) order by m.number), '[]') from public.matches m where m.tournament_id = t.id))
  from public.tournaments t where t.slug = p_ref or t.id::text = p_ref
$$;

create function public.list_admin() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  perform private.require_role('owner', 'scorekeeper');
  return jsonb_build_object(
    'events', (select coalesce(jsonb_agg(to_jsonb(e) order by e.featured desc, e.event_date desc nulls last), '[]') from public.events e),
    'tournaments', (select coalesce(jsonb_agg(private.summary(t) order by t.starts_at nulls last, t.created_at), '[]') from public.tournaments t));
end $$;

create function public.list_audit(p_tournament_id uuid) returns jsonb
language sql stable security invoker set search_path = '' as $$
  select coalesce(jsonb_agg(to_jsonb(a) order by a.id desc), '[]')
    from (select * from public.score_audit where tournament_id = p_tournament_id order by id desc limit 200) a
$$;

create function public.list_people() returns jsonb
language sql stable security invoker set search_path = '' as $$
  select coalesce(jsonb_agg(to_jsonb(p) order by p.role, p.email), '[]') from public.profiles p
$$;

------------------------------------------------------------------------------- setup (owners)

create function public.save_event(p_id uuid, p jsonb) returns uuid
language plpgsql security definer set search_path = '' as $$
declare v_id uuid := p_id; v_featured boolean := coalesce((p ->> 'featured')::boolean, false);
begin
  perform private.require_role('owner');
  if coalesce(trim(p ->> 'name'), '') = '' then perform private.fail('INVALID', 'Give the event a name.'); end if;
  if v_featured then update public.events set featured = false where featured and id is distinct from p_id; end if;
  if p_id is null then
    insert into public.events (name, tagline, event_date, location, featured)
    values (trim(p ->> 'name'), coalesce(trim(p ->> 'tagline'), ''), nullif(p ->> 'event_date', '')::date,
            coalesce(trim(p ->> 'location'), ''), v_featured) returning id into v_id;
  else
    update public.events set name = trim(p ->> 'name'), tagline = coalesce(trim(p ->> 'tagline'), ''),
      event_date = nullif(p ->> 'event_date', '')::date, location = coalesce(trim(p ->> 'location'), ''),
      featured = v_featured where id = p_id;
    if not found then perform private.fail('NOT_FOUND', 'That event no longer exists.'); end if;
  end if;
  return v_id;
end $$;

create function public.delete_event(p_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform private.require_role('owner');
  if exists (select 1 from public.tournaments where event_id = p_id) then
    perform private.fail('INVALID', 'Move or delete this event''s tournaments first.');
  end if;
  delete from public.events where id = p_id;
end $$;

create function public.save_tournament(p_id uuid, p_setup_version int, p jsonb) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  t public.tournaments; v_id uuid; v_slug text; v_base text; n int := 1;
  v_courts text[]; v_format text := coalesce(p ->> 'format', 'single');
  v_third boolean := coalesce((p ->> 'third_place')::boolean, false);
  v_reset boolean := coalesce((p ->> 'bracket_reset')::boolean, true);
begin
  perform private.require_role('owner');
  if coalesce(trim(p ->> 'name'), '') = '' then perform private.fail('INVALID', 'Give the tournament a name.'); end if;
  if (p ->> 'event_id') is null then perform private.fail('INVALID', 'Choose an event.'); end if;
  if v_format = 'double' then v_third := false; end if;
  select coalesce(array_agg(trim(c) order by o), '{}') into v_courts
    from jsonb_array_elements_text(coalesce(p -> 'courts', '[]')) with ordinality x(c, o) where trim(c) <> '';
  v_base := private.slugify(coalesce(nullif(trim(p ->> 'slug'), ''), p ->> 'name'));
  if v_base = '' then v_base := 'tournament'; end if;
  v_slug := v_base;
  while exists (select 1 from public.tournaments where slug = v_slug and id is distinct from p_id) loop
    n := n + 1; v_slug := v_base || '-' || n;
  end loop;

  if p_id is null then
    insert into public.tournaments (event_id, slug, name, sport, starts_at, location, courts, match_minutes,
                                    rest_minutes, format, third_place, bracket_reset, is_demo)
    values ((p ->> 'event_id')::uuid, v_slug, trim(p ->> 'name'), p ->> 'sport', nullif(p ->> 'starts_at', '')::timestamptz,
            coalesce(trim(p ->> 'location'), ''), v_courts, coalesce((p ->> 'match_minutes')::int, 20),
            coalesce((p ->> 'rest_minutes')::int, 5), v_format, v_third, v_reset, coalesce((p ->> 'is_demo')::boolean, false))
    returning id into v_id;
    return v_id;
  end if;

  t := private.lock_tournament(p_id);
  perform private.check_setup(t, p_setup_version);
  if (t.format, t.third_place, t.bracket_reset) is distinct from (v_format, v_third, v_reset)
     and exists (select 1 from public.matches where tournament_id = p_id) then
    if private.has_results(p_id) then
      perform private.fail('HAS_RESULTS', 'This bracket already has results. Clear the bracket before changing its format.');
    end if;
    delete from public.matches where tournament_id = p_id;
  end if;
  update public.tournaments set
    event_id = (p ->> 'event_id')::uuid, slug = v_slug, name = trim(p ->> 'name'), sport = p ->> 'sport',
    starts_at = nullif(p ->> 'starts_at', '')::timestamptz, location = coalesce(trim(p ->> 'location'), ''),
    courts = v_courts, match_minutes = coalesce((p ->> 'match_minutes')::int, match_minutes),
    rest_minutes = coalesce((p ->> 'rest_minutes')::int, rest_minutes),
    format = v_format, third_place = v_third, bracket_reset = v_reset, setup_version = setup_version + 1
  where id = p_id;
  perform private.touch(p_id);
  return p_id;
end $$;

/* Replace the team list. Array order is seed order. */
create function public.save_teams(p_tournament_id uuid, p_setup_version int, p_teams jsonb) returns void
language plpgsql security definer set search_path = '' as $$
declare t public.tournaments; v_structural boolean;
begin
  perform private.require_role('owner');
  t := private.lock_tournament(p_tournament_id);
  perform private.check_setup(t, p_setup_version);
  if jsonb_array_length(p_teams) > 64 then perform private.fail('INVALID', 'A tournament can have up to 64 teams.'); end if;

  create temp table if not exists incoming_teams (id uuid, name text, seed int, color text, logo text, is_new boolean) on commit drop;
  truncate pg_temp.incoming_teams;
  insert into pg_temp.incoming_teams
  select coalesce(nullif(x ->> 'id', '')::uuid, gen_random_uuid()), trim(coalesce(x ->> 'name', '')), o::int,
         nullif(x ->> 'color', ''), nullif(x ->> 'logo', ''), nullif(x ->> 'id', '') is null
    from jsonb_array_elements(p_teams) with ordinality e(x, o);

  if exists (select 1 from pg_temp.incoming_teams where name = '') then
    perform private.fail('INVALID', 'Every team needs a name.');
  end if;
  if exists (select 1 from pg_temp.incoming_teams where char_length(name) > 40) then
    perform private.fail('INVALID', 'Team names can be up to 40 characters.');
  end if;
  if exists (select 1 from pg_temp.incoming_teams group by lower(name) having count(*) > 1) then
    perform private.fail('INVALID', 'Two teams have the same name.');
  end if;
  if exists (select 1 from pg_temp.incoming_teams i where not is_new
             and not exists (select 1 from public.teams where id = i.id and tournament_id = p_tournament_id)) then
    perform private.fail('CONFLICT', 'The team list changed. Reload to see the latest version.');
  end if;

  select exists (
    (select id, seed from public.teams where tournament_id = p_tournament_id
     except select id, seed from pg_temp.incoming_teams)
    union all
    (select id, seed from pg_temp.incoming_teams
     except select id, seed from public.teams where tournament_id = p_tournament_id)
  ) into v_structural;
  if v_structural and exists (select 1 from public.matches where tournament_id = p_tournament_id) then
    if private.has_results(p_tournament_id) then
      perform private.fail('HAS_RESULTS', 'Games have been played. You can rename teams, but clear the bracket before adding, removing or reseeding them.');
    end if;
    delete from public.matches where tournament_id = p_tournament_id;
  end if;

  delete from public.teams where tournament_id = p_tournament_id
     and id not in (select id from pg_temp.incoming_teams);
  update public.teams x set name = i.name, seed = i.seed, color = i.color, logo = i.logo
    from pg_temp.incoming_teams i where x.id = i.id and x.tournament_id = p_tournament_id;
  insert into public.teams (id, tournament_id, name, seed, color, logo)
  select id, p_tournament_id, name, seed, color, logo from pg_temp.incoming_teams where is_new;

  update public.tournaments set setup_version = setup_version + 1 where id = p_tournament_id;
  perform private.touch(p_tournament_id);
end $$;

/* Store a bracket built by the app's engine, after checking that it is complete and consistent. */
create function public.save_bracket(p_tournament_id uuid, p_setup_version int, p_matches jsonb) returns void
language plpgsql security definer set search_path = '' as $$
declare t public.tournaments; v_teams int; v_expected int; v_slots int; v_fed int;
begin
  perform private.require_role('owner');
  t := private.lock_tournament(p_tournament_id);
  perform private.check_setup(t, p_setup_version);
  if private.has_results(p_tournament_id) then
    perform private.fail('HAS_RESULTS', 'This bracket already has results. Clear it before building a new one.');
  end if;
  delete from public.matches where tournament_id = p_tournament_id;
  insert into public.matches (tournament_id, key, bracket, round, position, number, team_a, team_b,
                              next_win_key, next_win_slot, next_lose_key, next_lose_slot)
  select p_tournament_id, key, bracket, round, position, number, "teamA", "teamB",
         "nextWinKey", "nextWinSlot", "nextLoseKey", "nextLoseSlot"
    from jsonb_to_recordset(p_matches) as x(key text, bracket text, round int, position int, number int,
         "teamA" uuid, "teamB" uuid, "nextWinKey" text, "nextWinSlot" text, "nextLoseKey" text, "nextLoseSlot" text);

  select count(*) into v_teams from public.teams where tournament_id = p_tournament_id;
  v_expected := case when t.format = 'single' then v_teams - 1 + (t.third_place and v_teams >= 4)::int
                     else 2 * v_teams - 2 + t.bracket_reset::int end;
  -- Every slot (apart from the deciding final's) must be filled exactly once: by a team or by an earlier match.
  with s as (
    select next_win_key k, next_win_slot sl, number n from public.matches where tournament_id = p_tournament_id and next_win_key is not null
    union all
    select next_lose_key, next_lose_slot, number from public.matches where tournament_id = p_tournament_id and next_lose_key is not null
  ), valid as (
    select distinct s.k, s.sl from s join public.matches m on m.tournament_id = p_tournament_id and m.key = s.k
     where m.number > s.n and case s.sl when 'a' then m.team_a else m.team_b end is null and s.sl is not null
  )
  select (select count(*) from s), (select count(*) from valid) into v_slots, v_fed;

  if v_teams < (case when t.format = 'single' then 2 else 3 end)
     or (select count(*) from public.matches where tournament_id = p_tournament_id) <> v_expected
     or v_slots <> v_fed
     or v_fed + v_teams <> 2 * (select count(*) from public.matches where tournament_id = p_tournament_id and key <> 'F2')
     or (select count(*) from public.matches where tournament_id = p_tournament_id and key = 'F1' and bracket = 'F') <> 1
     or (select count(distinct x) from (
           select team_a x from public.matches where tournament_id = p_tournament_id
           union all select team_b from public.matches where tournament_id = p_tournament_id) q
         join public.teams tm on tm.id = q.x and tm.tournament_id = p_tournament_id) <> v_teams
  then
    perform private.fail('INVALID', 'The bracket does not match the team list. Reload and build it again.');
  end if;
  update public.tournaments set setup_version = setup_version + 1 where id = p_tournament_id;
  perform private.touch(p_tournament_id);
end $$;

/* Remove the whole bracket, results included. Audit history is kept. */
create function public.clear_bracket(p_tournament_id uuid, p_setup_version int) returns void
language plpgsql security definer set search_path = '' as $$
declare t public.tournaments; m public.matches;
begin
  perform private.require_role('owner');
  t := private.lock_tournament(p_tournament_id);
  perform private.check_setup(t, p_setup_version);
  for m in select * from public.matches where tournament_id = p_tournament_id
              and status in ('in_progress', 'completed') order by number loop
    perform private.audit('bracket_cleared', m, null);
  end loop;
  delete from public.matches where tournament_id = p_tournament_id;
  update public.tournaments set setup_version = setup_version + 1 where id = p_tournament_id;
  perform private.touch(p_tournament_id);
end $$;

create function public.set_tournament_flags(p_id uuid, p_published boolean, p_archived boolean) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform private.require_role('owner');
  perform private.lock_tournament(p_id);
  update public.tournaments set published = coalesce(p_published, published),
    archived = coalesce(p_archived, archived) where id = p_id;
  perform private.touch(p_id);
end $$;

create function public.delete_tournament(p_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform private.require_role('owner');
  perform private.lock_tournament(p_id);
  delete from public.matches where tournament_id = p_id;
  delete from public.tournaments where id = p_id;
end $$;

create function public.set_admin_role(p_email text, p_role text) returns void
language plpgsql security definer set search_path = '' as $$
declare v_id uuid;
begin
  perform private.require_role('owner');
  lock table public.profiles in share row exclusive mode;
  select id into v_id from auth.users where lower(email) = lower(trim(p_email));
  if v_id is null then
    perform private.fail('NOT_FOUND', 'No account uses that email yet. Create it in Supabase first (Authentication > Users > Add user).');
  end if;
  if p_role is null then delete from public.profiles where id = v_id;
  else
    insert into public.profiles (id, email, role) values (v_id, lower(trim(p_email)), p_role)
    on conflict (id) do update set role = excluded.role, email = excluded.email;
  end if;
  if not exists (select 1 from public.profiles where role = 'owner') then
    perform private.fail('INVALID', 'There must always be at least one owner.');
  end if;
end $$;

/* First-time setup only: run from the Supabase SQL editor. Not callable from the browser. */
create function private.make_owner(p_email text) returns text
language plpgsql security definer set search_path = '' as $$
begin
  insert into public.profiles (id, email, role)
  select id, lower(email), 'owner' from auth.users where lower(email) = lower(trim(p_email))
  on conflict (id) do update set role = 'owner';
  if not found then raise exception 'No user with email %. Add them under Authentication > Users first.', p_email; end if;
  return p_email || ' is now an owner';
end $$;

------------------------------------------------------------------------------- match day (owners and scorekeepers)

/*
 * The only way to change a score, status or winner. Atomic: score, advancement, status and audit log
 * are saved together. Returns {ok: true, match} or {ok: false, affected: [...]} when a correction would
 * clear later games and p_confirm is false.
 */
create function public.score_match(
  p_match_id uuid, p_version int, p_status text, p_score_a int, p_score_b int,
  p_tiebreak_a int, p_tiebreak_b int, p_winner_slot text, p_confirm boolean
) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  t public.tournaments; m public.matches; v_new public.matches; v_tid uuid;
  v_winner uuid; v_affected jsonb; v_changed boolean;
begin
  perform private.require_role('owner', 'scorekeeper');
  select tournament_id into v_tid from public.matches where id = p_match_id;
  if v_tid is null then perform private.fail('NOT_FOUND', 'This match no longer exists. The bracket may have been rebuilt.'); end if;
  t := private.lock_tournament(v_tid);
  if t.archived then perform private.fail('INVALID', 'This tournament is archived. Unarchive it to change scores.'); end if;
  select * into m from public.matches where id = p_match_id for update;
  if m.id is null then perform private.fail('NOT_FOUND', 'This match no longer exists. The bracket may have been rebuilt.'); end if;
  if p_version is distinct from m.version then
    perform private.fail('CONFLICT', 'Someone else just updated this match. Check the latest score and try again.');
  end if;
  if p_status is null or p_status not in ('scheduled', 'in_progress', 'completed') then
    perform private.fail('INVALID', 'Unknown match status.');
  end if;
  if m.team_a is null or m.team_b is null or m.status = 'skipped' then
    perform private.fail('NOT_READY', 'Both teams must be decided before this match can be scored.');
  end if;

  if p_status = 'scheduled' then
    p_score_a := null; p_score_b := null; p_tiebreak_a := null; p_tiebreak_b := null;
  else
    if p_status = 'in_progress' then p_score_a := coalesce(p_score_a, 0); p_score_b := coalesce(p_score_b, 0); end if;
    if p_score_a is null or p_score_b is null or p_score_a not between 0 and 999 or p_score_b not between 0 and 999
       or p_tiebreak_a not between 0 and 999 or p_tiebreak_b not between 0 and 999 then
      perform private.fail('INVALID', 'Scores must be whole numbers from 0 to 999.');
    end if;
    if p_score_a <> p_score_b or p_status = 'in_progress' then p_tiebreak_a := null; p_tiebreak_b := null; end if;
  end if;
  if p_status = 'completed' then
    v_winner := case
      when p_score_a > p_score_b then m.team_a
      when p_score_b > p_score_a then m.team_b
      when p_tiebreak_a > p_tiebreak_b then m.team_a
      when p_tiebreak_b > p_tiebreak_a then m.team_b
      when p_winner_slot = 'a' then m.team_a
      when p_winner_slot = 'b' then m.team_b end;
    if v_winner is null then
      perform private.fail('TIED', 'The score is tied. Enter a tiebreaker or choose the winner.');
    end if;
  end if;

  v_changed := m.winner_id is distinct from v_winner;
  if m.status = 'completed' and v_changed then
    v_affected := private.affected(m);
    if jsonb_array_length(v_affected) > 0 and not coalesce(p_confirm, false) then
      return jsonb_build_object('ok', false, 'affected', v_affected);
    end if;
    perform private.retract(m);
  end if;

  update public.matches set status = p_status, score_a = p_score_a, score_b = p_score_b,
    tiebreak_a = p_tiebreak_a, tiebreak_b = p_tiebreak_b, winner_id = v_winner,
    version = version + 1, updated_at = clock_timestamp()
  where id = m.id returning * into v_new;
  if v_winner is not null and v_changed then perform private.advance(v_new); end if;
  perform private.audit(
    case when m.status = 'completed' and p_status = 'completed' then 'corrected'
         when m.status = 'completed' then 'reopened'
         when p_status = 'completed' then 'finalized'
         when m.status = 'scheduled' and p_status = 'in_progress' then 'started'
         when p_status = 'scheduled' then 'reset'
         else 'score' end, m, v_new);
  perform private.touch(v_tid);
  return jsonb_build_object('ok', true, 'match', to_jsonb(v_new));
end $$;

/* Set times and places: [{id, scheduled_at, location}]. Does not affect scores or match versions. */
create function public.save_schedule(p_tournament_id uuid, p_items jsonb) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform private.require_role('owner', 'scorekeeper');
  perform private.lock_tournament(p_tournament_id);
  update public.matches m set scheduled_at = x.scheduled_at, location = coalesce(trim(x.location), '')
    from jsonb_to_recordset(p_items) as x(id uuid, scheduled_at timestamptz, location text)
   where m.id = x.id and m.tournament_id = p_tournament_id;
  perform private.touch(p_tournament_id);
end $$;

------------------------------------------------------------------------------- row level security

alter table public.profiles enable row level security;
alter table public.events enable row level security;
alter table public.tournaments enable row level security;
alter table public.teams enable row level security;
alter table public.matches enable row level security;
alter table public.score_audit enable row level security;

create policy "own profile, or all for owners" on public.profiles for select to authenticated
  using (id = (select auth.uid()) or (select private.my_role()) = 'owner');
create policy "published tournaments, or all for staff" on public.tournaments for select to anon, authenticated
  using (published or (select private.my_role()) is not null);
create policy "visible events" on public.events for select to anon, authenticated
  using (featured or (select private.my_role()) is not null
         or exists (select 1 from public.tournaments t where t.event_id = events.id and t.published));
create policy "teams of visible tournaments" on public.teams for select to anon, authenticated
  using ((select private.my_role()) is not null
         or exists (select 1 from public.tournaments t where t.id = teams.tournament_id and t.published));
create policy "matches of visible tournaments" on public.matches for select to anon, authenticated
  using ((select private.my_role()) is not null
         or exists (select 1 from public.tournaments t where t.id = matches.tournament_id and t.published));
create policy "audit log for staff" on public.score_audit for select to authenticated
  using ((select private.my_role()) is not null);

------------------------------------------------------------------------------- grants

revoke all on all tables in schema public from anon, authenticated;
grant select on public.events, public.tournaments, public.teams, public.matches to anon, authenticated;
grant select on public.profiles, public.score_audit to authenticated;

revoke execute on all functions in schema public from public, anon, authenticated;
revoke execute on all functions in schema private from public, anon, authenticated;
grant execute on function private.my_role(), private.summary(public.tournaments) to anon, authenticated;
grant execute on function public.get_my_role(), public.list_public(), public.get_tournament(text) to anon, authenticated;
grant execute on function
  public.list_admin(), public.list_audit(uuid), public.list_people(),
  public.save_event(uuid, jsonb), public.delete_event(uuid),
  public.save_tournament(uuid, int, jsonb), public.save_teams(uuid, int, jsonb),
  public.save_bracket(uuid, int, jsonb), public.clear_bracket(uuid, int),
  public.set_tournament_flags(uuid, boolean, boolean), public.delete_tournament(uuid),
  public.set_admin_role(text, text), public.save_schedule(uuid, jsonb),
  public.score_match(uuid, int, text, int, int, int, int, text, boolean)
to authenticated;

------------------------------------------------------------------------------- realtime

-- Every change touches the tournament row, so one table is enough to signal "refresh".
alter publication supabase_realtime add table public.tournaments;

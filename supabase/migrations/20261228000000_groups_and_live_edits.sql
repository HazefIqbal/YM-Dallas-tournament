-- Group stage, and changing a bracket after games have been played.
-- Safe to run on a live database: no teams, games or scores are changed. Run it once.

begin;

------------------------------------------------------------------------------- tables

alter table public.tournaments drop constraint tournaments_format_check;
alter table public.tournaments
  add constraint tournaments_format_check check (format in ('single', 'double', 'groups')),
  add column group_count int not null default 2 check (group_count between 1 and 16),
  add column group_games int not null default 3 check (group_games between 1 and 15),
  add column playoff_teams int not null default 4 check (playoff_teams between 2 and 64);

alter table public.teams add column group_label text check (group_label ~ '^[A-P]$');

-- G = group game, P = finished game kept from a bracket that was redrawn.
alter table public.matches drop constraint matches_bracket_check;
alter table public.matches add constraint matches_bracket_check check (bracket in ('W', 'L', 'T', 'F', 'G', 'P'));

-- A finished game has a winner, except that group games can be drawn.
do $$
declare v_name text;
begin
  select conname into strict v_name from pg_constraint
   where conrelid = 'public.matches'::regclass and contype = 'c'
     and pg_get_constraintdef(oid) like '%winner_id IS NOT NULL%' and pg_get_constraintdef(oid) like '%completed%';
  execute format('alter table public.matches drop constraint %I', v_name);
end $$;
alter table public.matches add constraint matches_winner_when_completed check (
  case when winner_id is not null then status = 'completed'
       else status <> 'completed' or (bracket = 'G' and score_a = score_b) end);

------------------------------------------------------------------------------- helpers

create function private.insert_matches(p_tid uuid, p_matches jsonb, p_offset int) returns void
language sql security definer set search_path = '' as $$
  insert into public.matches (tournament_id, key, bracket, round, position, number, team_a, team_b,
                              next_win_key, next_win_slot, next_lose_key, next_lose_slot)
  select p_tid, key, bracket, round, position, number + p_offset, "teamA", "teamB",
         "nextWinKey", "nextWinSlot", "nextLoseKey", "nextLoseSlot"
    from jsonb_to_recordset(p_matches) as x(key text, bracket text, round int, position int, number int,
         "teamA" uuid, "teamB" uuid, "nextWinKey" text, "nextWinSlot" text, "nextLoseKey" text, "nextLoseSlot" text)
$$;

/* Is the unplayed elimination bracket complete, with every slot filled exactly once by a team or an earlier match? */
create function private.valid_knockout(p_tid uuid, p_teams int, p_expected int) returns boolean
language sql stable security definer set search_path = '' as $$
  with k as (select * from public.matches where tournament_id = p_tid and bracket in ('W', 'L', 'T', 'F')),
  s as (
    select next_win_key k, next_win_slot sl, number n from k where next_win_key is not null
    union all
    select next_lose_key, next_lose_slot, number from k where next_lose_key is not null
  ), valid as (
    select distinct s.k, s.sl from s join k m on m.key = s.k
     where m.number > s.n and case s.sl when 'a' then m.team_a else m.team_b end is null and s.sl is not null
  )
  select (select count(*) from k) = p_expected
     and (select count(*) from s) = (select count(*) from valid)
     and (select count(*) from valid) + p_teams = 2 * (select count(*) from k where key <> 'F2')
     and (select count(*) from k where key = 'F1' and bracket = 'F') = 1
     and (select count(distinct q.x) from (select team_a x from k union all select team_b from k) q
           join public.teams tm on tm.id = q.x and tm.tournament_id = p_tid) = p_teams
$$;

create function private.valid_groups(p_tid uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  with g as (select * from public.matches where tournament_id = p_tid),
  members as (select team_a id, substr(key, 2, 1) label from g union select team_b, substr(key, 2, 1) from g)
  select exists (select 1 from g)
     and not exists (select 1 from g where bracket <> 'G' or key !~ '^G[A-P]-[0-9]+$' or team_a is null or team_b is null
                        or next_win_key is not null or next_lose_key is not null)
     -- Every team is in exactly one group, and nobody else is.
     and (select count(*) from members) = (select count(*) from public.teams where tournament_id = p_tid)
     and (select count(*) from members m join public.teams tm on tm.id = m.id and tm.tournament_id = p_tid)
         = (select count(*) from public.teams where tournament_id = p_tid)
     and (select count(distinct id) from members) = (select count(*) from members)
     and not exists (select 1 from g group by least(team_a, team_b), greatest(team_a, team_b) having count(*) > 1)
$$;

create function private.log_note(p_tid uuid, p_action text, p_note text) returns void
language sql security definer set search_path = '' as $$
  insert into public.score_audit (tournament_id, action, after, actor_id, actor_email)
  values (p_tid, p_action, jsonb_build_object('note', p_note), auth.uid(),
          coalesce((select email from public.profiles where id = auth.uid()), ''))
$$;

------------------------------------------------------------------------------- updated functions

create or replace function public.save_tournament(p_id uuid, p_setup_version int, p jsonb) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  t public.tournaments; v_id uuid; v_slug text; v_base text; n int := 1;
  v_courts text[]; v_format text := coalesce(p ->> 'format', 'single');
  v_third boolean := coalesce((p ->> 'third_place')::boolean, false);
  v_reset boolean := coalesce((p ->> 'bracket_reset')::boolean, true);
  v_groups int := (p ->> 'group_count')::int; v_games int := (p ->> 'group_games')::int; v_playoff int := (p ->> 'playoff_teams')::int;
begin
  perform private.require_role('owner');
  if coalesce(trim(p ->> 'name'), '') = '' then perform private.fail('INVALID', 'Give the tournament a name.'); end if;
  if (p ->> 'event_id') is null then perform private.fail('INVALID', 'Choose an event.'); end if;
  if v_groups not between 1 and 16 then perform private.fail('INVALID', 'Use 1 to 16 groups.'); end if;
  if v_games not between 1 and 15 then perform private.fail('INVALID', 'Teams can play 1 to 15 group games.'); end if;
  if v_playoff not between 2 and 64 then perform private.fail('INVALID', 'The playoffs need 2 to 64 teams.'); end if;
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
                                    rest_minutes, format, third_place, bracket_reset, is_demo,
                                    group_count, group_games, playoff_teams)
    values ((p ->> 'event_id')::uuid, v_slug, trim(p ->> 'name'), p ->> 'sport', nullif(p ->> 'starts_at', '')::timestamptz,
            coalesce(trim(p ->> 'location'), ''), v_courts, coalesce((p ->> 'match_minutes')::int, 20),
            coalesce((p ->> 'rest_minutes')::int, 5), v_format, v_third, v_reset, coalesce((p ->> 'is_demo')::boolean, false),
            coalesce(v_groups, 2), coalesce(v_games, 3), coalesce(v_playoff, 4))
    returning id into v_id;
    return v_id;
  end if;

  t := private.lock_tournament(p_id);
  perform private.check_setup(t, p_setup_version);
  v_groups := coalesce(v_groups, t.group_count); v_games := coalesce(v_games, t.group_games);
  if ((t.format, t.third_place, t.bracket_reset) is distinct from (v_format, v_third, v_reset)
      or (v_format = 'groups' and (t.group_count, t.group_games) is distinct from (v_groups, v_games)))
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
    format = v_format, third_place = v_third, bracket_reset = v_reset,
    group_count = v_groups, group_games = v_games, playoff_teams = coalesce(v_playoff, playoff_teams),
    setup_version = setup_version + 1
  where id = p_id;
  perform private.touch(p_id);
  return p_id;
end $$;

/* Store a bracket or group stage built by the app's engine, after checking that it is complete and consistent. */
create or replace function public.save_bracket(p_tournament_id uuid, p_setup_version int, p_matches jsonb) returns void
language plpgsql security definer set search_path = '' as $$
declare t public.tournaments; v_teams int; v_ok boolean;
begin
  perform private.require_role('owner');
  t := private.lock_tournament(p_tournament_id);
  perform private.check_setup(t, p_setup_version);
  if private.has_results(p_tournament_id) then
    perform private.fail('HAS_RESULTS', 'This bracket already has results. Clear it before building a new one.');
  end if;
  delete from public.matches where tournament_id = p_tournament_id;
  perform private.insert_matches(p_tournament_id, p_matches, 0);
  select count(*) into v_teams from public.teams where tournament_id = p_tournament_id;
  v_ok := case t.format
    when 'groups' then private.valid_groups(p_tournament_id)
    when 'single' then v_teams >= 2 and private.valid_knockout(p_tournament_id, v_teams, v_teams - 1 + (t.third_place and v_teams >= 4)::int)
    else v_teams >= 3 and private.valid_knockout(p_tournament_id, v_teams, 2 * v_teams - 2 + t.bracket_reset::int) end;
  if not coalesce(v_ok, false) then
    perform private.fail('INVALID', 'The bracket does not match the team list. Reload and build it again.');
  end if;
  update public.teams x set group_label =
    (select min(substr(m.key, 2, 1)) from public.matches m where m.bracket = 'G' and x.id in (m.team_a, m.team_b)
        and m.tournament_id = p_tournament_id)
   where x.tournament_id = p_tournament_id;
  update public.tournaments set setup_version = setup_version + 1 where id = p_tournament_id;
  perform private.touch(p_tournament_id);
end $$;

create or replace function public.score_match(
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
    -- Group games may end level. Every other game needs a winner.
    if m.bracket = 'G' then
      p_tiebreak_a := null; p_tiebreak_b := null;
      if p_score_a = p_score_b then v_winner := null; end if;
    elsif v_winner is null then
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

------------------------------------------------------------------------------- changing a running tournament (owners)

/*
 * Replace everything that has not been played with a new single-elimination bracket: the playoffs after a
 * group stage, or a shorter finish for any bracket. Finished games and their scores are kept.
 * p_completed is how many finished games the owner was looking at, so a result that just came in is not missed.
 */
create function public.redraw_bracket(p_tournament_id uuid, p_setup_version int, p_completed int, p_matches jsonb) returns void
language plpgsql security definer set search_path = '' as $$
declare t public.tournaments; v_done int; v_dropped int; v_teams int; v_third int; v_last int;
begin
  perform private.require_role('owner');
  t := private.lock_tournament(p_tournament_id);
  perform private.check_setup(t, p_setup_version);
  if t.archived then perform private.fail('INVALID', 'This tournament is archived. Unarchive it to change the bracket.'); end if;
  if t.status = 'completed' then perform private.fail('INVALID', 'This tournament already has a champion.'); end if;
  if exists (select 1 from public.matches where tournament_id = p_tournament_id and status = 'in_progress') then
    perform private.fail('INVALID', 'A game is being played. Finish or reset it first.');
  end if;
  select count(*) filter (where status = 'completed'), count(*) filter (where status = 'scheduled')
    into v_done, v_dropped from public.matches where tournament_id = p_tournament_id;
  if v_done = 0 then perform private.fail('INVALID', 'No games have been played. Change the teams or settings instead.'); end if;
  if v_done is distinct from p_completed then
    perform private.fail('CONFLICT', 'Another result just came in. Check the teams again before drawing.');
  end if;

  delete from public.matches where tournament_id = p_tournament_id and status <> 'completed';
  update public.matches set key = 'P' || number, bracket = 'P', next_win_key = null, next_win_slot = null,
    next_lose_key = null, next_lose_slot = null, version = version + 1, updated_at = clock_timestamp()
   where tournament_id = p_tournament_id and bracket not in ('G', 'P');
  select max(number) into v_last from public.matches where tournament_id = p_tournament_id;
  perform private.insert_matches(p_tournament_id, p_matches, v_last);

  select count(distinct x) into v_teams from (
    select team_a x from public.matches where tournament_id = p_tournament_id and bracket in ('W', 'T', 'F')
    union all select team_b from public.matches where tournament_id = p_tournament_id and bracket in ('W', 'T', 'F')) q;
  select count(*) into v_third from public.matches where tournament_id = p_tournament_id and bracket = 'T';
  if v_teams < 2 or v_third > (v_teams >= 4)::int
     or (select count(*) from public.matches where tournament_id = p_tournament_id) <> v_done + v_teams - 1 + v_third
     or not coalesce(private.valid_knockout(p_tournament_id, v_teams, v_teams - 1 + v_third), false) then
    perform private.fail('INVALID', 'That bracket is not complete. Reload and try again.');
  end if;
  perform private.log_note(p_tournament_id, 'redrawn',
    v_teams || ' teams in the new bracket. Kept ' || v_done || ' finished games and dropped ' || v_dropped || ' unplayed.');
  update public.tournaments set setup_version = setup_version + 1 where id = p_tournament_id;
  perform private.touch(p_tournament_id);
end $$;

/*
 * Put a different team in a game that has not started. In a bracket, a team that is still playing trades
 * places; a team that is out takes the spot. In a group, only this game changes.
 */
create function public.change_match_team(p_match_id uuid, p_version int, p_slot text, p_team_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare t public.tournaments; m public.matches; o public.matches; v_new public.matches; v_tid uuid; v_old uuid; v_other_slot text;
begin
  perform private.require_role('owner');
  select tournament_id into v_tid from public.matches where id = p_match_id;
  if v_tid is null then perform private.fail('NOT_FOUND', 'This match no longer exists. The bracket may have been rebuilt.'); end if;
  t := private.lock_tournament(v_tid);
  if t.archived then perform private.fail('INVALID', 'This tournament is archived. Unarchive it to change games.'); end if;
  select * into m from public.matches where id = p_match_id;
  if m.id is null then perform private.fail('NOT_FOUND', 'This match no longer exists. The bracket may have been rebuilt.'); end if;
  if p_version is distinct from m.version then
    perform private.fail('CONFLICT', 'Someone else just updated this match. Check it and try again.');
  end if;
  if m.status <> 'scheduled' then perform private.fail('INVALID', 'Only games that have not started can be changed.'); end if;
  if p_slot is null or p_slot not in ('a', 'b') then perform private.fail('INVALID', 'Choose which team to change.'); end if;
  v_old := case p_slot when 'a' then m.team_a else m.team_b end;
  if v_old is null then perform private.fail('NOT_READY', 'That spot is waiting for an earlier game.'); end if;
  if not exists (select 1 from public.teams where id = p_team_id and tournament_id = v_tid) then
    perform private.fail('INVALID', 'Choose a team from this tournament.');
  end if;
  if p_team_id in (m.team_a, m.team_b) then perform private.fail('INVALID', 'That team is already in this game.'); end if;

  if m.bracket = 'G' then
    if (select count(distinct group_label) from public.teams where id in (v_old, p_team_id)) <> 1 then
      perform private.fail('INVALID', 'Group games are between teams in the same group.');
    end if;
  else
    if exists (select 1 from public.matches where tournament_id = v_tid and status = 'in_progress' and p_team_id in (team_a, team_b)) then
      perform private.fail('INVALID', 'That team is playing right now.');
    end if;
    select * into o from public.matches where tournament_id = v_tid and status = 'scheduled' and p_team_id in (team_a, team_b) limit 1;
    if o.id is not null then
      if o.bracket <> m.bracket then
        perform private.fail('INVALID', 'That team is in a different part of the bracket. Redraw the remaining games instead.');
      end if;
      v_other_slot := case when o.team_a = p_team_id then 'a' else 'b' end;
      update public.matches set team_a = case v_other_slot when 'a' then v_old else team_a end,
        team_b = case v_other_slot when 'b' then v_old else team_b end,
        version = version + 1, updated_at = clock_timestamp() where id = o.id returning * into v_new;
      perform private.audit('teams_changed', o, v_new);
      -- The games that decided these two spots now lead to each other's, so a later correction still lands correctly.
      update public.matches f set
        next_win_key = case when (f.next_win_key, f.next_win_slot) = (m.key, p_slot) then o.key
                            when (f.next_win_key, f.next_win_slot) = (o.key, v_other_slot) then m.key else f.next_win_key end,
        next_win_slot = case when (f.next_win_key, f.next_win_slot) = (m.key, p_slot) then v_other_slot
                             when (f.next_win_key, f.next_win_slot) = (o.key, v_other_slot) then p_slot else f.next_win_slot end,
        next_lose_key = case when (f.next_lose_key, f.next_lose_slot) = (m.key, p_slot) then o.key
                             when (f.next_lose_key, f.next_lose_slot) = (o.key, v_other_slot) then m.key else f.next_lose_key end,
        next_lose_slot = case when (f.next_lose_key, f.next_lose_slot) = (m.key, p_slot) then v_other_slot
                              when (f.next_lose_key, f.next_lose_slot) = (o.key, v_other_slot) then p_slot else f.next_lose_slot end
      where f.tournament_id = v_tid
        and ((f.next_win_key, f.next_win_slot) in ((m.key, p_slot), (o.key, v_other_slot))
          or (f.next_lose_key, f.next_lose_slot) in ((m.key, p_slot), (o.key, v_other_slot)));
    end if;
  end if;
  update public.matches set team_a = case p_slot when 'a' then p_team_id else team_a end,
    team_b = case p_slot when 'b' then p_team_id else team_b end,
    version = version + 1, updated_at = clock_timestamp() where id = m.id returning * into v_new;
  perform private.audit('teams_changed', m, v_new);
  update public.tournaments set setup_version = setup_version + 1 where id = v_tid;
  perform private.touch(v_tid);
end $$;

create function public.add_group_game(p_tournament_id uuid, p_team_a uuid, p_team_b uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare t public.tournaments; v_label text; v_position int; v_number int;
begin
  perform private.require_role('owner');
  t := private.lock_tournament(p_tournament_id);
  if t.archived then perform private.fail('INVALID', 'This tournament is archived. Unarchive it to add games.'); end if;
  if not exists (select 1 from public.matches where tournament_id = p_tournament_id and bracket = 'G')
     or exists (select 1 from public.matches where tournament_id = p_tournament_id and bracket <> 'G') then
    perform private.fail('INVALID', 'Group games can only be added during the group stage.');
  end if;
  select min(group_label) into v_label from public.teams
   where tournament_id = p_tournament_id and id in (p_team_a, p_team_b)
  having count(*) = 2 and count(group_label) = 2 and count(distinct group_label) = 1;
  if v_label is null then perform private.fail('INVALID', 'Choose two different teams from the same group.'); end if;
  select coalesce(max(position) filter (where key like 'G' || v_label || '-%'), 0) + 1, max(number) + 1
    into v_position, v_number from public.matches where tournament_id = p_tournament_id;
  insert into public.matches (tournament_id, key, bracket, round, position, number, team_a, team_b)
  values (p_tournament_id, 'G' || v_label || '-' || v_position, 'G', 1, v_position, v_number, p_team_a, p_team_b);
  update public.tournaments set setup_version = setup_version + 1 where id = p_tournament_id;
  perform private.touch(p_tournament_id);
end $$;

create function public.remove_group_game(p_match_id uuid, p_version int) returns void
language plpgsql security definer set search_path = '' as $$
declare t public.tournaments; m public.matches; v_tid uuid;
begin
  perform private.require_role('owner');
  select tournament_id into v_tid from public.matches where id = p_match_id;
  if v_tid is null then perform private.fail('NOT_FOUND', 'This match no longer exists.'); end if;
  t := private.lock_tournament(v_tid);
  if t.archived then perform private.fail('INVALID', 'This tournament is archived. Unarchive it to change games.'); end if;
  select * into m from public.matches where id = p_match_id;
  if m.id is null then perform private.fail('NOT_FOUND', 'This match no longer exists.'); end if;
  if p_version is distinct from m.version then
    perform private.fail('CONFLICT', 'Someone else just updated this match. Check it and try again.');
  end if;
  if m.bracket <> 'G' or m.status <> 'scheduled' then
    perform private.fail('INVALID', 'Only group games that have not started can be removed.');
  end if;
  if (select count(*) from public.matches where tournament_id = v_tid) = 1 then
    perform private.fail('INVALID', 'This is the only game left. Clear the bracket instead.');
  end if;
  perform private.audit('removed', m, null);
  delete from public.matches where id = m.id;
  update public.tournaments set setup_version = setup_version + 1 where id = v_tid;
  perform private.touch(v_tid);
end $$;

------------------------------------------------------------------------------- grants

revoke execute on function
  private.insert_matches(uuid, jsonb, int), private.valid_knockout(uuid, int, int), private.valid_groups(uuid),
  private.log_note(uuid, text, text),
  public.redraw_bracket(uuid, int, int, jsonb), public.change_match_team(uuid, int, text, uuid),
  public.add_group_game(uuid, uuid, uuid), public.remove_group_game(uuid, int)
from public, anon, authenticated;
grant execute on function
  public.redraw_bracket(uuid, int, int, jsonb), public.change_match_team(uuid, int, text, uuid),
  public.add_group_game(uuid, uuid, uuid), public.remove_group_game(uuid, int)
to authenticated;

commit;

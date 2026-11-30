-- Equipas e ligas (Definições › Dados): join a team or league logged twice under different names
-- ("Sporting Clube Portugal" and "Sporting", "UEFA Champions League" and "Liga dos Campeões"), and
-- keep alternative names so the next import or logging links to the right one.
-- Spec: docs/specs/domain.md#teams-and-leagues.

-- Alternative names of a league, as `team_aliases` is for teams.
create table public.league_aliases (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users on delete cascade,
  league_id uuid not null references public.leagues on delete cascade,
  alias text not null,
  unique (user_id, alias)
);

alter table public.league_aliases enable row level security;

create policy "owner can do everything" on public.league_aliases for all to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));

create index on public.league_aliases (league_id);
create index on public.team_aliases (team_id);

-- Joins team `source_id` into `target_id`, in one transaction:
--   1. every event of `source_id` (home or away) moves to `target_id`;
--   2. events that become the same game (same two teams, either order, same day in `time_zone`)
--      are joined: the predictions move to the kept event (one with a score, else the oldest),
--      which takes the other's score and league when it has none, and the other is deleted;
--   3. `source_id`'s aliases move to `target_id`, and its name becomes one more alias;
--   4. `target_id` takes `source_id`'s league when it has none, and `source_id` is deleted.
-- Runs as the caller (RLS applies) and only sees the caller's rows.
-- Returns `{ "events": <events moved>, "joined": <duplicate events joined> }`.
create function public.merge_teams(source_id uuid, target_id uuid, time_zone text default 'UTC')
returns jsonb
language plpgsql
security invoker
set search_path = ''
as $$
declare
  src public.teams;
  dst public.teams;
  moved uuid[];
  joined integer := 0;
  dup record;
begin
  if source_id = target_id then
    raise exception 'merge_same' using errcode = '22023';
  end if;
  select * into src from public.teams t where t.id = source_id and t.user_id = auth.uid();
  select * into dst from public.teams t where t.id = target_id and t.user_id = auth.uid();
  if src.id is null or dst.id is null then
    raise exception 'merge_not_found' using errcode = 'P0002';
  end if;
  -- An unknown time zone fails here, before anything changes.
  perform now() at time zone time_zone;
  -- A game between the two would become a team playing itself.
  if exists (
    select 1 from public.events e
    where (e.home_team_id = source_id and e.away_team_id = target_id)
       or (e.home_team_id = target_id and e.away_team_id = source_id)
  ) then
    raise exception 'merge_teams_play_each_other' using errcode = '23514';
  end if;

  with home as (
    update public.events e set home_team_id = target_id where e.home_team_id = source_id
    returning e.id
  ), away as (
    update public.events e set away_team_id = target_id where e.away_team_id = source_id
    returning e.id
  )
  select coalesce(array_agg(id), '{}') into moved
  from (select id from home union all select id from away) m;

  -- Same game twice, where one of them just moved: keep one per game and day.
  for dup in
    select g.id, g.kept_id
    from (
      select
        e.id,
        first_value(e.id) over game as kept_id,
        bool_or(e.id = any (moved)) over (partition by
          least(e.home_team_id, e.away_team_id),
          greatest(e.home_team_id, e.away_team_id),
          (e.kickoff_at at time zone time_zone)::date
        ) as touched
      from public.events e
      where target_id in (e.home_team_id, e.away_team_id)
      window game as (
        partition by
          least(e.home_team_id, e.away_team_id),
          greatest(e.home_team_id, e.away_team_id),
          (e.kickoff_at at time zone time_zone)::date
        order by (e.home_score is not null and e.away_score is not null) desc, e.created_at, e.id
      )
    ) g
    where g.touched and g.id <> g.kept_id
  loop
    update public.predictions p set event_id = dup.kept_id where p.event_id = dup.id;
    update public.events k
    set
      home_score = case when k.home_score is null or k.away_score is null then d.home_score else k.home_score end,
      away_score = case when k.home_score is null or k.away_score is null then d.away_score else k.away_score end,
      league_id = coalesce(k.league_id, d.league_id)
    from public.events d
    where k.id = dup.kept_id and d.id = dup.id;
    delete from public.events e where e.id = dup.id;
    joined := joined + 1;
  end loop;

  update public.team_aliases a set team_id = target_id where a.team_id = source_id;
  insert into public.team_aliases (team_id, alias)
  select target_id, src.name
  where lower(src.name) <> lower(dst.name)
    and not exists (
      select 1 from public.team_aliases a
      where a.user_id = auth.uid() and lower(a.alias) = lower(src.name)
    );

  update public.teams t set league_id = coalesce(t.league_id, src.league_id)
  where t.id = target_id;
  delete from public.teams t where t.id = source_id;

  return jsonb_build_object('events', cardinality(moved), 'joined', joined);
end
$$;

-- Joins league `source_id` into `target_id`, in one transaction: its events and teams move to
-- `target_id`, its aliases too, its name becomes one more alias, `target_id` takes its country
-- when it has none, and `source_id` is deleted. Runs as the caller (RLS applies).
-- Returns `{ "events": <events moved> }`.
create function public.merge_leagues(source_id uuid, target_id uuid)
returns jsonb
language plpgsql
security invoker
set search_path = ''
as $$
declare
  src public.leagues;
  dst public.leagues;
  moved integer;
begin
  if source_id = target_id then
    raise exception 'merge_same' using errcode = '22023';
  end if;
  select * into src from public.leagues l where l.id = source_id and l.user_id = auth.uid();
  select * into dst from public.leagues l where l.id = target_id and l.user_id = auth.uid();
  if src.id is null or dst.id is null then
    raise exception 'merge_not_found' using errcode = 'P0002';
  end if;

  update public.events e set league_id = target_id where e.league_id = source_id;
  get diagnostics moved = row_count;
  update public.teams t set league_id = target_id where t.league_id = source_id;

  update public.league_aliases a set league_id = target_id where a.league_id = source_id;
  insert into public.league_aliases (league_id, alias)
  select target_id, src.name
  where lower(src.name) <> lower(dst.name)
    and not exists (
      select 1 from public.league_aliases a
      where a.user_id = auth.uid() and lower(a.alias) = lower(src.name)
    );

  update public.leagues l set country = coalesce(l.country, src.country) where l.id = target_id;
  delete from public.leagues l where l.id = source_id;

  return jsonb_build_object('events', moved);
end
$$;

revoke execute on function public.merge_teams(uuid, uuid, text) from public, anon;
revoke execute on function public.merge_leagues(uuid, uuid) from public, anon;
grant execute on function public.merge_teams(uuid, uuid, text) to authenticated;
grant execute on function public.merge_leagues(uuid, uuid) to authenticated;

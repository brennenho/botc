alter table public.game_events
  drop constraint game_events_kind_check,
  drop constraint game_events_check,
  add column player_status jsonb,
  add constraint game_events_kind_check check (
    kind in ('phase_started', 'reminder_placed', 'reminder_removed', 'player_status_changed')
  ),
  add check ((kind in ('reminder_placed', 'reminder_removed')) = (reminder is not null)),
  add check ((kind = 'player_status_changed') = (player_status is not null));

create or replace function public.botc_update_game(
  p_join_code text, p_storyteller_token_hash text, p_expected_version integer,
  p_phase text default null, p_day_number integer default null,
  p_seats jsonb default null, p_game_tokens jsonb default null
)
returns table (game_id text, game_version integer)
language plpgsql security definer
set search_path = ''
as $$
declare
  placements_before jsonb;
  placements_after jsonb;
  alive_before jsonb;
begin
  if p_game_tokens is not null or p_seats is not null then
    select public.botc_reminder_placements(g.id),
           case when p_seats is not null then
             (select jsonb_object_agg(s.id, s.alive) from public.seats s where s.game_id = g.id)
           end
    into placements_before, alive_before
    from public.games g
    where g.join_code = upper(btrim(p_join_code))
      and g.storyteller_token_hash = p_storyteller_token_hash
      and g.version = p_expected_version
    for update;
  end if;

  select patch.game_id, patch.game_version into game_id, game_version
  from public.botc_apply_game_patch(
    p_join_code, p_storyteller_token_hash, p_expected_version,
    p_phase, p_day_number, p_seats, p_game_tokens
  ) patch;

  if placements_before is not null then
    placements_after := public.botc_reminder_placements(game_id);
    with changes(kind, entity_id, reminder, player_status) as (
      select 'reminder_removed', r.key, r.value, null::jsonb
      from jsonb_each(placements_before) r
      where placements_after -> r.key -> 'seatId' is distinct from r.value -> 'seatId'
      union all
      select 'reminder_placed', r.key, r.value, null::jsonb
      from jsonb_each(placements_after) r
      where placements_before -> r.key -> 'seatId' is distinct from r.value -> 'seatId'
      union all
      select 'player_status_changed', s.id, null::jsonb,
             jsonb_build_object('seatId', s.id, 'playerName', s.player_name, 'alive', s.alive)
      from public.seats s
      where s.game_id = botc_update_game.game_id and (alive_before ->> s.id)::boolean <> s.alive
    )
    insert into public.game_events (game_id, game_version, ordinal, phase, day_number, kind, reminder, player_status)
    select g.id, g.version, row_number() over (
             order by case kind when 'reminder_removed' then 1 when 'reminder_placed' then 2 else 3 end, entity_id
           ), g.phase, g.day_number, changes.kind, changes.reminder, changes.player_status
    from public.games g cross join changes
    where g.id = botc_update_game.game_id;
  end if;
  return next;
end;
$$;

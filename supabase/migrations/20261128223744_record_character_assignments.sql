alter table public.game_events
  drop constraint game_events_kind_check,
  add constraint game_events_kind_check check (
    kind in ('phase_started', 'reminder_placed', 'reminder_removed', 'player_status_changed', 'character_assignments_changed')
  ),
  add column assignments jsonb,
  add check ((kind = 'character_assignments_changed') = (assignments is not null)),
  add check (jsonb_array_length(assignments) > 0);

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
  seats_before jsonb;
begin
  if p_game_tokens is not null or p_seats is not null then
    select public.botc_reminder_placements(g.id),
           case when p_seats is not null then
             (select jsonb_object_agg(s.id, jsonb_build_object('alive', s.alive, 'roleId', s.role_id))
              from public.seats s where s.game_id = g.id)
           end
    into placements_before, seats_before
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
    with changes(kind, entity_id, payload) as (
      select 'reminder_removed', r.key, r.value
      from jsonb_each(placements_before) r
      where placements_after -> r.key -> 'seatId' is distinct from r.value -> 'seatId'
      union all
      select 'reminder_placed', r.key, r.value
      from jsonb_each(placements_after) r
      where placements_before -> r.key -> 'seatId' is distinct from r.value -> 'seatId'
      union all
      select 'player_status_changed', s.id,
             jsonb_build_object('seatId', s.id, 'playerName', s.player_name, 'alive', s.alive)
      from public.seats s
      where s.game_id = botc_update_game.game_id and (seats_before -> s.id ->> 'alive')::boolean <> s.alive
      union all
      -- Each successful patch is one storyteller action. Keep its changed assignments in seat order.
      select 'character_assignments_changed', null,
             jsonb_agg(jsonb_build_object(
               'seatId', s.id, 'playerName', s.player_name,
               'fromRoleId', seats_before -> s.id ->> 'roleId', 'toRoleId', s.role_id
             ) order by s.seat_index)
      from public.seats s
      where p_seats is not null and s.game_id = botc_update_game.game_id
        and (seats_before -> s.id ->> 'roleId') is distinct from s.role_id
      having count(*) > 0
    )
    insert into public.game_events (game_id, game_version, ordinal, phase, day_number, kind, reminder, player_status, assignments)
    select g.id, g.version, row_number() over (
             order by case kind when 'reminder_removed' then 1 when 'reminder_placed' then 2
                                when 'player_status_changed' then 3 else 4 end, entity_id
           ), g.phase, g.day_number, kind,
           case when kind in ('reminder_removed', 'reminder_placed') then payload end,
           case when kind = 'player_status_changed' then payload end,
           case when kind = 'character_assignments_changed' then payload end
    from public.games g cross join changes
    where g.id = botc_update_game.game_id;
  end if;
  return next;
end;
$$;

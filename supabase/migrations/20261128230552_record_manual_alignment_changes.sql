alter table public.game_events
  drop constraint game_events_kind_check,
  add constraint game_events_kind_check check (
    kind in ('phase_started', 'reminder_placed', 'reminder_removed', 'player_status_changed',
             'character_assignments_changed', 'alignment_changed')
  ),
  add column alignment_change jsonb,
  add check ((kind = 'alignment_changed') = (alignment_change is not null));

create function public.botc_set_alignment(
  p_join_code text, p_storyteller_token_hash text, p_expected_version integer,
  p_seat_id text, p_alignment text
)
returns table (game_id text, game_version integer)
language plpgsql strict security definer
set search_path = ''
as $$
declare
  target public.seats%rowtype;
begin
  -- Take the same game lock and version check as every other storyteller action.
  select patch.game_id, patch.game_version into game_id, game_version
  from public.botc_update_game(p_join_code, p_storyteller_token_hash, p_expected_version) patch;

  select s.* into target from public.seats s
  where s.game_id = botc_set_alignment.game_id and s.id = p_seat_id;
  if not found then raise exception 'BOTC_FOREIGN_SEAT'; end if;

  if target.alignment <> p_alignment then
    update public.seats set alignment = p_alignment where id = target.id;
    insert into public.game_events (game_id, game_version, ordinal, phase, day_number, kind, alignment_change)
    select g.id, g.version, 1, g.phase, g.day_number, 'alignment_changed',
           jsonb_build_object('seatId', target.id, 'playerName', target.player_name,
                              'from', target.alignment, 'to', p_alignment)
    from public.games g where g.id = target.game_id;
  end if;
  return next;
end;
$$;

revoke all on function public.botc_set_alignment(text, text, integer, text, text) from public, anon, authenticated;
grant execute on function public.botc_set_alignment(text, text, integer, text, text) to service_role;

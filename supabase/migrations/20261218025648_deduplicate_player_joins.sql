create or replace function public.botc_join_game(
  p_join_code text,
  p_player_name text,
  p_player_token_hash text
)
returns table (game_id text, seat_id text, game_version integer)
language plpgsql
security definer
set search_path = ''
as $$
declare
  selected_game public.games%rowtype;
  selected_seat public.seats%rowtype;
  next_version integer;
begin
  if length(btrim(p_player_name)) < 1 or length(btrim(p_player_name)) > 40 then
    raise exception 'BOTC_INVALID_PLAYER_NAME';
  end if;

  if length(btrim(p_player_token_hash)) < 1 then
    raise exception 'BOTC_INVALID_PLAYER_CREDENTIAL';
  end if;

  select game.* into selected_game
  from public.games as game
  where game.join_code = upper(btrim(p_join_code))
  for update;

  if not found then
    raise exception 'BOTC_GAME_NOT_FOUND';
  end if;

  -- A retry can arrive after the last seat was claimed. Under the game
  -- lock, return that claim without changing the roster or publishing a version.
  select seat.* into selected_seat
  from public.seats as seat
  where seat.game_id = selected_game.id
    and seat.player_token_hash = p_player_token_hash;

  if found then
    return query select selected_game.id, selected_seat.id, null::integer;
    return;
  end if;

  select seat.* into selected_seat
  from public.seats as seat
  where seat.game_id = selected_game.id
    and seat.player_token_hash is null
  order by seat.seat_index
  for update skip locked
  limit 1;

  if not found then
    raise exception 'BOTC_NO_OPEN_SEATS';
  end if;

  update public.seats as seat
  set player_name = btrim(p_player_name),
      player_token_hash = p_player_token_hash,
      joined_at = now()
  where seat.id = selected_seat.id
    and seat.game_id = selected_game.id;

  next_version := selected_game.version + 1;

  update public.games as game
  set version = next_version,
      updated_at = now()
  where game.id = selected_game.id;

  return query select selected_game.id, selected_seat.id, next_version;
end;
$$;

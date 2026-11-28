begin;
create extension if not exists pgtap with schema extensions;
select plan(2);

select * from public.botc_create_game('status-test', 'STA234', 'tb', 5, repeat('a', 64));

create function pg_temp.seat(player_name text, alive boolean) returns jsonb language sql as $$
  select jsonb_build_array(jsonb_build_object(
    'id', 'status-seat', 'seatIndex', 0, 'playerName', player_name, 'alive', alive,
    'alignment', 'good', 'ghostVoteAvailable', true, 'isTraveller', false
  ));
$$;

select * from public.botc_update_game('STA234', repeat('a', 64), 1, p_seats => pg_temp.seat('Mira', true));
select * from public.botc_update_game('STA234', repeat('a', 64), 2, p_phase => 'night',
  p_seats => pg_temp.seat('Mira', false),
  p_game_tokens => '[{"id":"poison","tokenType":"reminder","seatId":"status-seat","label":"Poisoned","position":0}]');
select * from public.botc_update_game('STA234', repeat('a', 64), 3, p_seats => pg_temp.seat('Robin', false));
select throws_like(
  $$select * from public.botc_update_game('STA234', repeat('a', 64), 3, p_seats => pg_temp.seat('Robin', true))$$,
  '%BOTC_VERSION_CONFLICT%', 'a stale status change is rejected'
);
select * from public.botc_update_game('STA234', repeat('a', 64), 4, p_seats => pg_temp.seat('Robin', true));
select * from public.botc_update_game('STA234', repeat('a', 64), 5, p_seats => '[]');

select results_eq(
  $$select game_version, ordinal, kind, phase, player_status from public.game_events
    where game_id = 'status-test' order by game_version, ordinal$$,
  $$values
    (3, 0, 'phase_started', 'night', null::jsonb),
    (3, 1, 'reminder_placed', 'night', null::jsonb),
    (3, 2, 'player_status_changed', 'night', '{"seatId":"status-seat","playerName":"Mira","alive":false}'::jsonb),
    (5, 1, 'player_status_changed', 'night', '{"seatId":"status-seat","playerName":"Robin","alive":true}'::jsonb),
    (6, 1, 'reminder_removed', 'night', null::jsonb)$$,
  'only real status changes are logged, with the name at the time and a distinct ordinal'
);
select * from finish();
rollback;

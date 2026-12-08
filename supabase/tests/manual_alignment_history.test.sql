begin;
create extension if not exists pgtap with schema extensions;
select plan(4);

select * from public.botc_create_game('alignment-test', 'MAN234', 'tb', 5, repeat('a', 64));
select * from public.botc_update_game('MAN234', repeat('a', 64), 1, p_phase => 'night', p_seats =>
  '[{"id":"seat-a","seatIndex":0,"playerName":"Mira","roleId":"imp","alignment":"evil",
     "alive":true,"ghostVoteAvailable":true,"isTraveller":false}]');

select * from public.botc_set_alignment('MAN234', repeat('a', 64), 2, 'seat-a', 'evil');
select * from public.botc_set_alignment('MAN234', repeat('a', 64), 3, 'seat-a', 'good');
select * from public.botc_set_alignment('MAN234', repeat('a', 64), 4, 'seat-a', 'evil');
select throws_like(
  $$select * from public.botc_set_alignment('MAN234', repeat('a', 64), 4, 'seat-a', 'good')$$,
  '%BOTC_VERSION_CONFLICT%', 'a stale toggle is rejected'
);
select throws_like(
  $$select * from public.botc_set_alignment('MAN234', repeat('a', 64), 5, 'other-seat', 'good')$$,
  '%BOTC_FOREIGN_SEAT%', 'the target seat must belong to this game'
);
select results_eq(
  $$select game_version, kind, phase, day_number, alignment_change from public.game_events
    where game_id = 'alignment-test' order by game_version, ordinal$$,
  $$values
    (2, 'phase_started', 'night', 1, null::jsonb),
    (2, 'character_assignments_changed', 'night', 1, null::jsonb),
    (4, 'alignment_changed', 'night', 1, '{"seatId":"seat-a","playerName":"Mira","from":"evil","to":"good"}'::jsonb),
    (5, 'alignment_changed', 'night', 1, '{"seatId":"seat-a","playerName":"Mira","from":"good","to":"evil"}'::jsonb)$$,
  'only a manual change adds an alignment entry, in the phase when it happened'
);
select results_eq(
  $$select g.version, s.alignment from public.games g join public.seats s on s.game_id = g.id
    where g.id = 'alignment-test' and s.id = 'seat-a'$$,
  $$values (5, 'evil')$$,
  'failed toggles preserve the saved version and alignment'
);
select * from finish();
rollback;

begin;
create extension if not exists pgtap with schema extensions;
select plan(3);

select * from public.botc_create_game('assignment-test', 'SET234', 'tb', 5, repeat('a', 64));

create function pg_temp.assign_roles(version integer, roles text[], first_name text default 'Mira')
returns void language sql as $$
  select from public.botc_update_game('SET234', repeat('a', 64), version, p_seats => (
    select jsonb_agg(jsonb_build_object(
      'id', 'seat-' || n, 'seatIndex', n - 1, 'playerName', (array[first_name, 'Robin', 'Kit'])[n],
      'roleId', role_id, 'alive', true, 'alignment', 'good', 'ghostVoteAvailable', true, 'isTraveller', false
    ) order by n desc)
    from unnest(roles) with ordinality as r(role_id, n)
  ));
$$;

select pg_temp.assign_roles(1, array['chef', null, null]);
select pg_temp.assign_roles(2, array['chef', 'imp', 'empath']);
select pg_temp.assign_roles(3, array['chef', 'imp', 'empath'], 'Mae');
select throws_like(
  $$select pg_temp.assign_roles(3, array['monk', 'imp', 'empath'], 'Mae')$$,
  '%BOTC_VERSION_CONFLICT%', 'a stale reassignment is rejected'
);
select pg_temp.assign_roles(4, array['monk', 'imp', 'empath'], 'Mae');
select pg_temp.assign_roles(5, array['monk', null, 'empath'], 'Mae');
select pg_temp.assign_roles(6, array[null, null, null], 'Mae');

select results_eq(
  $$select game_version, jsonb_array_length(assignments) from public.game_events
    where game_id = 'assignment-test' and kind = 'character_assignments_changed' order by game_version$$,
  $$values (2, 1), (3, 2), (5, 1), (6, 1), (7, 2)$$,
  'each action produces one event containing only changed seats; renaming and retries add none'
);
select results_eq(
  $$select game_version, a->>'seatId', a->>'playerName', a->>'fromRoleId', a->>'toRoleId'
    from public.game_events cross join lateral jsonb_array_elements(assignments) with ordinality as changes(a,n)
    where game_id = 'assignment-test' order by game_version, n$$,
  $$values
    (2, 'seat-1', 'Mira', null, 'chef'),
    (3, 'seat-2', 'Robin', null, 'imp'), (3, 'seat-3', 'Kit', null, 'empath'),
    (5, 'seat-1', 'Mae', 'chef', 'monk'),
    (6, 'seat-2', 'Robin', 'imp', null),
    (7, 'seat-1', 'Mae', 'monk', null), (7, 'seat-3', 'Kit', 'empath', null)$$,
  'history preserves the original names and before/after roles in seat order'
);
select * from finish();
rollback;

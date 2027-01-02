-- Which parts of the first-login tour a person has seen (assets/tour.js).
--
-- On the account and not on the phone, so a new phone doesn't show it again.
--   basics  the hello and the stops everyone gets
--   invite  the extra stop for someone who runs a trip. Apart from the first, so
--           a person who joined someone else's trip gets it when they start one.
--   start   the stops over the form for a new trip
--
-- Safe to run with people in it: everyone starts as having seen none of it.

alter table public.profiles add column tours text[] not null default '{}'
  check (tours <@ array['basics', 'invite', 'start'] and cardinality(tours) <= 3);
-- The rule "own profile, change" already keeps this to the person's own row.
grant update (tours) on public.profiles to authenticated;

-- Adds to what is there, so two phones finishing at once both count.
create function public.mark_tour(p_seen text[]) returns void
language sql security invoker set search_path = '' as $$
  update public.profiles p
  set tours = (select coalesce(array_agg(distinct x), '{}') from unnest(p.tours || p_seen) x)
  where p.id = (select auth.uid())
$$;
revoke all on function public.mark_tour(text[]) from public, anon, authenticated;
grant execute on function public.mark_tour(text[]) to authenticated;

-- As it was, with 'tours' added.
create or replace function public.my_account() returns jsonb
language sql stable security invoker set search_path = '' as $$
  select jsonb_build_object('name', p.display_name, 'phone', p.phone, 'color', p.color, 'system_admin', p.is_system_admin, 'tours', to_jsonb(p.tours))
  from public.profiles p where p.id = (select auth.uid())
$$;

-- Takes the bingo game out completely, and touches nothing else.
do $$
declare f regprocedure;
begin
  for f in select p.oid::regprocedure from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname like 'bingo\_%' loop
    execute format('drop function %s', f);
  end loop;
end $$;
drop schema if exists bingo cascade;

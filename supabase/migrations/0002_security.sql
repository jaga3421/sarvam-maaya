do $$
declare t text;
begin
  foreach t in array array['profiles','workouts','set_results','mistakes','calls','push_devices','call_tokens','voice_usage'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on table public.%I from public, anon, authenticated', t);
    execute format('grant select, insert, update, delete on table public.%I to service_role', t);
  end loop;
  revoke all on all sequences in schema public from public, anon, authenticated;
  -- A signed-in user may read their own rows and write nothing. call_tokens and voice_usage stay server-only.
  foreach t in array array['profiles','workouts','set_results','mistakes','calls','push_devices'] loop
    execute format('grant select on table public.%I to authenticated', t);
    execute format(
      'create policy own_rows_read on public.%I for select to authenticated using ((select auth.uid()) = user_id)', t);
  end loop;
end $$;

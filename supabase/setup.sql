-- Made by `pnpm db:bundle` from supabase/migrations. Do not edit it.

begin;

-- 0001_tables.sql
create schema if not exists private;
revoke all on schema private from public;

create table public.profiles (
  user_id     uuid primary key references auth.users (id) on delete cascade,
  kind        text not null check (kind in ('sample', 'fresh', 'real')),
  persona     text,
  version     bigint not null default 1,
  profile     jsonb,
  consents    jsonb not null default '{}'::jsonb,
  rest_until  timestamptz,                          -- after an urgent pain report
  own_plan    jsonb,                                -- a plan of their own, from paper
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);

-- `seq` keeps the order in which things were added, because the app's lists are in that order.
create table public.workouts (
  id          uuid primary key,
  seq         bigint generated always as identity,
  user_id     uuid not null references public.profiles (user_id) on delete cascade,
  local_date  date not null,
  start_at    timestamptz not null,
  state       text not null check (state in ('planned', 'confirmed', 'in_progress', 'done', 'moved', 'skipped')),
  type        text not null check (type in ('calisthenics', 'yoga', 'resistance')),
  items       jsonb not null,
  virtual_pt  boolean not null default false,
  moved_from  uuid,
  reason      text,
  log         jsonb,
  created_at  timestamptz not null,
  done_at     timestamptz,
  own_day     smallint check (own_day between 0 and 6),   -- which day of their own plan it is
  unique (user_id, id)                              -- so that a set can only belong to the same person's workout
);
create index workouts_user_date on public.workouts (user_id, local_date);

create table public.set_results (
  id            uuid primary key,                   -- made on the phone
  seq           bigint generated always as identity,
  user_id       uuid not null references public.profiles (user_id) on delete cascade,
  workout_id    uuid not null,
  exercise_id   text not null,
  variant       text,
  source        text not null check (source in ('camera', 'simulated', 'voice', 'typed')),
  started_at    timestamptz not null,
  ended_at      timestamptz not null,
  reps          integer check (reps between 0 and 200),
  hold_seconds  double precision check (hold_seconds between 0 and 1800),
  weight_kg     double precision check (weight_kg between 0 and 200),
  per_rep       jsonb not null default '[]'::jsonb,
  faulty_reps   jsonb not null default '{}'::jsonb,
  focus_fault   text,
  rules_version text,
  quality       jsonb,
  foreign key (user_id, workout_id) references public.workouts (user_id, id)
);
create index set_results_user_time on public.set_results (user_id, ended_at);
create index set_results_workout on public.set_results (workout_id);

create table public.mistakes (
  id                    uuid primary key,
  seq                   bigint generated always as identity,
  user_id               uuid not null references public.profiles (user_id) on delete cascade,
  exercise_id           text not null,
  fault                 text not null,
  state                 text not null check (state in ('open', 'improving', 'fixed')),
  first_seen_at         timestamptz not null,
  last_seen_at          timestamptz not null,
  times_raised          integer not null default 0,
  baseline_rate         double precision not null check (baseline_rate between 0 and 1),
  latest_rate           double precision not null check (latest_rate between 0 and 1),
  opened_in_workout_id  uuid not null,
  latest_workout_id     uuid not null,
  unique (user_id, exercise_id, fault)
);

create table public.calls (
  id                uuid primary key,
  seq               bigint generated always as identity,
  user_id           uuid not null references public.profiles (user_id) on delete cascade,
  workout_id        uuid not null,                  -- without a reference: a call can outlive its old workout by some hours
  kind              text not null check (kind in ('pre_workout', 'reminder', 'post_workout')),
  due_at            timestamptz not null,
  state             text not null check (state in
                      ('scheduled', 'ringing', 'in_call', 'completed', 'moved', 'missed', 'cancelled', 'failed')),
  attempt           smallint not null check (attempt in (1, 2)),
  origin            text not null check (origin in ('plan', 'manual', 'retry', 'later')),
  engine            text check (engine in ('voice_agent', 'press_to_talk', 'scripted')),
  ringing_at        timestamptz,
  answered_at       timestamptz,
  connected_at      timestamptz,
  ended_at          timestamptz,
  ended_by          text,
  end_reason        text,
  token_hash        text,
  token_expires_at  timestamptz,
  interaction_id    text,
  outcome           jsonb,
  events            jsonb not null default '[]'::jsonb,
  replaced_by       uuid,
  mistake_id        uuid,                           -- the form point it brought up
  coach_line        jsonb                           -- a checked sentence about the last workout
);
create index calls_user_due on public.calls (user_id, due_at);
create index calls_live on public.calls (state, due_at) where state in ('scheduled', 'ringing', 'in_call');

-- Which call a token opens. Not on the call itself, because a token is linked before the call is answered, and a
-- second answer that fails must not take away the token of the first.
create table public.call_tokens (
  token_hash  text primary key,
  user_id     uuid not null references public.profiles (user_id) on delete cascade,
  call_id     uuid not null,
  expires_at  timestamptz not null
);
create index call_tokens_user on public.call_tokens (user_id);

create table public.push_devices (
  id          uuid primary key,
  seq         bigint generated always as identity,
  user_id     uuid not null references public.profiles (user_id) on delete cascade,
  endpoint    text not null unique,
  keys        jsonb not null,
  platform    text not null check (platform in ('ios', 'android', 'desktop')),
  created_at  timestamptz not null,
  last_ok_at  timestamptz,
  failures    integer not null default 0,
  last_status integer                               -- the push service's last answer, 0 for none
);
create index push_devices_user on public.push_devices (user_id);

-- Kept when a user is deleted, with the user removed, because the app-wide cap needs the totals.
create table public.voice_usage (
  call_id           uuid primary key,
  user_id           uuid references auth.users (id) on delete set null,
  usage_date        date not null,
  reserved_minutes  integer not null check (reserved_minutes between 0 and 10),
  settled_minutes   integer check (settled_minutes >= 0),
  live_until        timestamptz not null,
  created_at        timestamptz not null default now()
);
create index voice_usage_user_date on public.voice_usage (user_id, usage_date);
create index voice_usage_live on public.voice_usage (live_until) where settled_minutes is null;

-- 0002_security.sql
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

-- 0003_functions.sql
grant usage on schema private to authenticated, service_role;

create function private.iso(t timestamptz) returns text
language sql immutable parallel safe set search_path = ''
as $$ select to_char(t at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') $$;

-- Leaves out what is absent. Only at the top, because an answer saved inside `events` may hold a null of its own.
create function private.compact(j jsonb) returns jsonb
language sql immutable parallel safe set search_path = ''
as $$ select coalesce(jsonb_object_agg(key, value) filter (where value <> 'null'::jsonb), '{}'::jsonb) from jsonb_each(j) $$;

-- Whole user document. SECURITY INVOKER: row-level security decides what comes back.
-- Everything the person has: the app itself removes what is old, so the tables and the document are always the same.
create function public.load_user_doc(p_user_id uuid) returns jsonb
language sql stable security invoker set search_path = ''
as $$
  select private.compact(jsonb_build_object(
    'schema', 1, 'version', p.version, 'userId', p.user_id, 'kind', p.kind, 'persona', p.persona,
    'createdAt', private.iso(p.created_at), 'restUntil', private.iso(p.rest_until), 'ownPlan', p.own_plan))
    || jsonb_build_object(
    'profile', p.profile, 'consents', p.consents,
    'workouts', coalesce((select jsonb_agg(private.compact(jsonb_build_object(
        'id', w.id, 'date', w.local_date, 'startAt', private.iso(w.start_at), 'state', w.state, 'type', w.type,
        'virtualPt', w.virtual_pt, 'movedFrom', w.moved_from, 'reason', w.reason,
        'createdAt', private.iso(w.created_at), 'doneAt', private.iso(w.done_at),
        'items', w.items, 'log', w.log, 'ownDay', w.own_day))
        order by w.seq)
      from public.workouts w where w.user_id = p_user_id), '[]'::jsonb),
    'sets', coalesce((select jsonb_agg(private.compact(jsonb_build_object(
        'id', s.id, 'workoutId', s.workout_id, 'exerciseId', s.exercise_id, 'variant', s.variant, 'source', s.source,
        'startedAt', private.iso(s.started_at), 'endedAt', private.iso(s.ended_at), 'reps', s.reps,
        'holdSeconds', s.hold_seconds, 'weightKg', s.weight_kg, 'perRep', s.per_rep, 'faultyReps', s.faulty_reps,
        'focusFault', s.focus_fault, 'rulesVersion', s.rules_version, 'quality', s.quality))
        order by s.seq)
      from public.set_results s where s.user_id = p_user_id), '[]'::jsonb),
    'mistakes', coalesce((select jsonb_agg(jsonb_build_object(
        'id', m.id, 'exerciseId', m.exercise_id, 'fault', m.fault, 'state', m.state,
        'firstSeenAt', private.iso(m.first_seen_at), 'lastSeenAt', private.iso(m.last_seen_at),
        'timesRaised', m.times_raised, 'baselineRate', m.baseline_rate, 'latestRate', m.latest_rate,
        'openedInWorkoutId', m.opened_in_workout_id, 'latestWorkoutId', m.latest_workout_id)
        order by m.seq)
      from public.mistakes m where m.user_id = p_user_id), '[]'::jsonb),
    'calls', coalesce((select jsonb_agg(private.compact(jsonb_build_object(
        'id', c.id, 'workoutId', c.workout_id, 'kind', c.kind, 'dueAt', private.iso(c.due_at), 'state', c.state,
        'attempt', c.attempt, 'origin', c.origin, 'engine', c.engine, 'ringingAt', private.iso(c.ringing_at),
        'answeredAt', private.iso(c.answered_at), 'connectedAt', private.iso(c.connected_at),
        'endedAt', private.iso(c.ended_at), 'endedBy', c.ended_by, 'endReason', c.end_reason,
        'tokenHash', c.token_hash, 'tokenExpiresAt', private.iso(c.token_expires_at),
        'interactionId', c.interaction_id, 'outcome', c.outcome, 'replacedBy', c.replaced_by,
        'mistakeId', c.mistake_id, 'coachLine', c.coach_line, 'events', c.events))
        order by c.seq)
      from public.calls c where c.user_id = p_user_id), '[]'::jsonb),
    'devices', coalesce((select jsonb_agg(private.compact(jsonb_build_object(
        'id', d.id, 'endpoint', d.endpoint, 'keys', d.keys, 'platform', d.platform,
        'createdAt', private.iso(d.created_at), 'lastOkAt', private.iso(d.last_ok_at), 'failures', d.failures,
        'lastStatus', d.last_status))
        order by d.seq)
      from public.push_devices d where d.user_id = p_user_id), '[]'::jsonb))
  from public.profiles p where p.user_id = p_user_id
$$;

-- Compare-and-set. p_expected = 0 creates the user. Returns the new version, or 0 when someone else got there first.
-- A row that exists is written again in full, so no change can be lost. Only its ID and its place in the list stay.
-- Every row is written with p_user_id, whatever the payload says, and a row owned by someone else is never touched.
create function public.commit_user_doc(p_user_id uuid, p_expected bigint, p_changes jsonb) returns bigint
language plpgsql security invoker set search_path = ''
as $$
declare
  v bigint;
  n integer;
  touched integer := 0;
  endpoint_key bigint;
  expected integer := jsonb_array_length(coalesce(p_changes -> 'workouts', '[]'::jsonb))
                    + jsonb_array_length(coalesce(p_changes -> 'mistakes', '[]'::jsonb))
                    + jsonb_array_length(coalesce(p_changes -> 'calls', '[]'::jsonb));
begin
  -- Two people can save the same phones at once. Everybody waits in the same order, first for the phones and then for
  -- the people, so that nobody waits in a circle.
  for endpoint_key in
    select distinct hashtextextended(x ->> 'endpoint', 0) as k
    from jsonb_array_elements(coalesce(p_changes -> 'devices', '[]'::jsonb)) x order by k
  loop
    perform pg_advisory_xact_lock(endpoint_key);
  end loop;
  perform 1 from public.profiles p
  where p.user_id = p_user_id or p.user_id in (
    select d.user_id from public.push_devices d
      join jsonb_array_elements(coalesce(p_changes -> 'devices', '[]'::jsonb)) x on d.endpoint = x ->> 'endpoint')
  order by p.user_id for update;

  if p_expected = 0 then
    insert into public.profiles (user_id, kind, persona, version, profile, consents, rest_until, own_plan, created_at)
    values (p_user_id, p_changes ->> 'kind', p_changes ->> 'persona', 1,
            nullif(p_changes -> 'profile', 'null'::jsonb), coalesce(p_changes -> 'consents', '{}'::jsonb),
            (p_changes ->> 'restUntil')::timestamptz, nullif(p_changes -> 'ownPlan', 'null'::jsonb),
            coalesce((p_changes ->> 'createdAt')::timestamptz, now()))
    on conflict (user_id) do nothing;
    get diagnostics n = row_count;
    if n = 0 then return 0; end if;
    v := 1;
  else
    update public.profiles set
      version = version + 1, updated_at = now(),
      profile  = case when p_changes ? 'profile'  then nullif(p_changes -> 'profile', 'null'::jsonb) else profile end,
      consents = case when p_changes ? 'consents' then p_changes -> 'consents' else consents end,
      rest_until = case when p_changes ? 'restUntil' then (p_changes ->> 'restUntil')::timestamptz else rest_until end,
      own_plan = case when p_changes ? 'ownPlan'  then nullif(p_changes -> 'ownPlan', 'null'::jsonb) else own_plan end
    where user_id = p_user_id and version = p_expected
    returning version into v;
    if v is null then return 0; end if;
  end if;

  insert into public.workouts as t (id, user_id, local_date, start_at, state, type, items, virtual_pt, moved_from, reason,
                                    log, created_at, done_at, own_day)
  select x.id, p_user_id, x.date, x."startAt", x.state, x.type, x.items, coalesce(x."virtualPt", false), x."movedFrom",
         x.reason, x.log, x."createdAt", x."doneAt", x."ownDay"
  from rows from (jsonb_to_recordset(coalesce(p_changes -> 'workouts', '[]'::jsonb)) as (
    id uuid, date date, "startAt" timestamptz, state text, type text, items jsonb, "virtualPt" boolean, "movedFrom" uuid,
    reason text, log jsonb, "createdAt" timestamptz, "doneAt" timestamptz, "ownDay" smallint)) with ordinality as x
  order by x.ordinality
  on conflict (id) do update set
    local_date = excluded.local_date, start_at = excluded.start_at, state = excluded.state, type = excluded.type,
    items = excluded.items, virtual_pt = excluded.virtual_pt, moved_from = excluded.moved_from, reason = excluded.reason,
    log = excluded.log, created_at = excluded.created_at, done_at = excluded.done_at,
    own_day = excluded.own_day
  where t.user_id = p_user_id;
  get diagnostics n = row_count;
  touched := touched + n;

  insert into public.set_results as s (id, user_id, workout_id, exercise_id, variant, source, started_at, ended_at, reps,
                                  hold_seconds, weight_kg, per_rep, faulty_reps, focus_fault, rules_version, quality)
  select x.id, p_user_id, x."workoutId", x."exerciseId", x.variant, x.source, x."startedAt", x."endedAt", x.reps,
         x."holdSeconds", x."weightKg", coalesce(x."perRep", '[]'::jsonb), coalesce(x."faultyReps", '{}'::jsonb),
         x."focusFault", x."rulesVersion", x.quality
  from rows from (jsonb_to_recordset(coalesce(p_changes -> 'sets', '[]'::jsonb)) as (
    id uuid, "workoutId" uuid, "exerciseId" text, variant text, source text, "startedAt" timestamptz,
    "endedAt" timestamptz, reps integer, "holdSeconds" double precision, "weightKg" double precision, "perRep" jsonb, "faultyReps" jsonb,
    "focusFault" text, "rulesVersion" text, quality jsonb)) with ordinality as x
  order by x.ordinality
  -- A saved set never changes, except that its single reps go after a few days.
  on conflict (id) do update set per_rep = excluded.per_rep where s.user_id = p_user_id;
  -- Its ID comes from the phone, so it could be one that somebody else has.
  if exists (
    select 1 from public.set_results s join jsonb_array_elements(coalesce(p_changes -> 'sets', '[]'::jsonb)) x
      on s.id = (x ->> 'id')::uuid where s.user_id <> p_user_id
  ) then raise exception 'FOREIGN_ROW'; end if;

  insert into public.mistakes as t (id, user_id, exercise_id, fault, state, first_seen_at, last_seen_at, times_raised,
                                    baseline_rate, latest_rate, opened_in_workout_id, latest_workout_id)
  select x.id, p_user_id, x."exerciseId", x.fault, x.state, x."firstSeenAt", x."lastSeenAt", x."timesRaised",
         x."baselineRate", x."latestRate", x."openedInWorkoutId", x."latestWorkoutId"
  from rows from (jsonb_to_recordset(coalesce(p_changes -> 'mistakes', '[]'::jsonb)) as (
    id uuid, "exerciseId" text, fault text, state text, "firstSeenAt" timestamptz, "lastSeenAt" timestamptz,
    "timesRaised" integer, "baselineRate" double precision, "latestRate" double precision, "openedInWorkoutId" uuid,
    "latestWorkoutId" uuid)) with ordinality as x
  order by x.ordinality
  on conflict (id) do update set
    exercise_id = excluded.exercise_id, fault = excluded.fault, first_seen_at = excluded.first_seen_at,
    state = excluded.state, last_seen_at = excluded.last_seen_at, times_raised = excluded.times_raised,
    baseline_rate = excluded.baseline_rate, latest_rate = excluded.latest_rate,
    opened_in_workout_id = excluded.opened_in_workout_id, latest_workout_id = excluded.latest_workout_id
  where t.user_id = p_user_id;
  get diagnostics n = row_count;
  touched := touched + n;

  insert into public.calls as t (id, user_id, workout_id, kind, due_at, state, attempt, origin, engine, ringing_at,
                                 answered_at, connected_at, ended_at, ended_by, end_reason, token_hash, token_expires_at,
                                 interaction_id, outcome, events, replaced_by, mistake_id, coach_line)
  select x.id, p_user_id, x."workoutId", x.kind, x."dueAt", x.state, x.attempt, x.origin, x.engine, x."ringingAt",
         x."answeredAt", x."connectedAt", x."endedAt", x."endedBy", x."endReason", x."tokenHash", x."tokenExpiresAt",
         x."interactionId", x.outcome, coalesce(x.events, '[]'::jsonb), x."replacedBy",
         x."mistakeId", x."coachLine"
  from rows from (jsonb_to_recordset(coalesce(p_changes -> 'calls', '[]'::jsonb)) as (
    id uuid, "workoutId" uuid, kind text, "dueAt" timestamptz, state text, attempt smallint, origin text, engine text,
    "ringingAt" timestamptz, "answeredAt" timestamptz, "connectedAt" timestamptz, "endedAt" timestamptz, "endedBy" text,
    "endReason" text, "tokenHash" text, "tokenExpiresAt" timestamptz, "interactionId" text, outcome jsonb, events jsonb,
    "replacedBy" uuid, "mistakeId" uuid, "coachLine" jsonb)) with ordinality as x
  order by x.ordinality
  on conflict (id) do update set
    workout_id = excluded.workout_id, kind = excluded.kind, attempt = excluded.attempt, origin = excluded.origin,
    due_at = excluded.due_at, state = excluded.state, engine = excluded.engine, ringing_at = excluded.ringing_at,
    answered_at = excluded.answered_at, connected_at = excluded.connected_at, ended_at = excluded.ended_at,
    ended_by = excluded.ended_by, end_reason = excluded.end_reason, token_hash = excluded.token_hash,
    token_expires_at = excluded.token_expires_at, interaction_id = excluded.interaction_id, outcome = excluded.outcome,
    events = excluded.events, replaced_by = excluded.replaced_by,
    mistake_id = excluded.mistake_id, coach_line = excluded.coach_line
  where t.user_id = p_user_id;
  get diagnostics n = row_count;
  touched := touched + n;
  if touched <> expected then raise exception 'FOREIGN_ROW'; end if;

  -- A push endpoint belongs to one phone. If that phone signs in as someone else, the row moves with it. That changes
  -- the document of the person who had it, so their version rises too.
  update public.profiles p set version = p.version + 1, updated_at = now()
  where p.user_id <> p_user_id and p.user_id in (
    select d.user_id from public.push_devices d
      join jsonb_array_elements(coalesce(p_changes -> 'devices', '[]'::jsonb)) x on d.endpoint = x ->> 'endpoint');
  insert into public.push_devices (id, user_id, endpoint, keys, platform, created_at, last_ok_at, failures, last_status)
  select x.id, p_user_id, x.endpoint, x.keys, x.platform, x."createdAt", x."lastOkAt", coalesce(x.failures, 0),
         x."lastStatus"
  from rows from (jsonb_to_recordset(coalesce(p_changes -> 'devices', '[]'::jsonb)) as (
    id uuid, endpoint text, keys jsonb, platform text, "createdAt" timestamptz, "lastOkAt" timestamptz, failures integer, "lastStatus" integer)) with ordinality as x
  order by x.ordinality
  on conflict (endpoint) do update set
    id = excluded.id, user_id = excluded.user_id, keys = excluded.keys, platform = excluded.platform,
    created_at = excluded.created_at, last_ok_at = excluded.last_ok_at, failures = excluded.failures, last_status = excluded.last_status;

  -- What the app has removed because it is old. Sets go before the workout they belong to.
  delete from public.set_results s
  where s.user_id = p_user_id
    and s.id in (select e::uuid from jsonb_array_elements_text(coalesce(p_changes -> 'removedSets', '[]'::jsonb)) e);
  delete from public.calls c
  where c.user_id = p_user_id
    and c.id in (select e::uuid from jsonb_array_elements_text(coalesce(p_changes -> 'removedCalls', '[]'::jsonb)) e);
  delete from public.workouts w
  where w.user_id = p_user_id
    and w.id in (select e::uuid from jsonb_array_elements_text(coalesce(p_changes -> 'removedWorkouts', '[]'::jsonb)) e);

  delete from public.push_devices d
  where d.user_id = p_user_id
    and d.id in (select e::uuid from jsonb_array_elements_text(coalesce(p_changes -> 'removedDevices', '[]'::jsonb)) e);

  return v;
end $$;

-- Users with something for the minute timer to do. The rules themselves run in application code.
create function public.due_users(p_now timestamptz, p_ring_timeout interval, p_call_timeout interval, p_limit integer)
returns uuid[]
language sql stable security invoker set search_path = ''
as $$
  select coalesce(array_agg(d.user_id order by d.since), '{}') from (
    select c.user_id, min(c.due_at) as since from public.calls c
    where (c.state = 'scheduled' and c.due_at <= p_now)
       or (c.state = 'ringing' and coalesce(c.ringing_at, c.due_at) <= p_now - p_ring_timeout)
       or (c.state = 'in_call' and c.answered_at <= p_now - p_call_timeout)
    group by c.user_id order by min(c.due_at) limit p_limit
  ) d
$$;

-- Tokens that are over go at the same time, so nothing else has to clean them up.
create function public.link_token(p_token_hash text, p_user_id uuid, p_call_id uuid, p_seconds integer) returns void
language sql security invoker set search_path = ''
as $$
  delete from public.call_tokens where user_id = p_user_id and expires_at <= now();
  insert into public.call_tokens (token_hash, user_id, call_id, expires_at)
  values (p_token_hash, p_user_id, p_call_id, now() + make_interval(secs => p_seconds))
  on conflict (token_hash) do update set
    user_id = excluded.user_id, call_id = excluded.call_id, expires_at = excluded.expires_at;
$$;

create function public.find_token(p_token_hash text) returns jsonb
language sql stable security invoker set search_path = ''
as $$
  select jsonb_build_object('userId', user_id, 'callId', call_id) from public.call_tokens
  where token_hash = p_token_hash and expires_at > now()
$$;

-- What `reserve_minutes` would say about a new call now. Takes nothing.
create function public.check_minutes(p_user_id uuid, p_minutes integer, p_date date, p_now timestamptz,
                                     p_daily integer, p_app_day integer, p_build integer, p_live integer) returns text
language sql stable security invoker set search_path = ''
as $$
  select case
    when count(*) filter (where settled_minutes is null and live_until > p_now) >= p_live then 'live'
    when coalesce(sum(coalesce(settled_minutes, reserved_minutes))
                  filter (where user_id = p_user_id and usage_date = p_date), 0) + p_minutes > p_daily then 'daily'
    when coalesce(sum(coalesce(settled_minutes, reserved_minutes))
                  filter (where usage_date = p_date), 0) + p_minutes > p_app_day then 'app_day'
    when coalesce(sum(coalesce(settled_minutes, reserved_minutes)), 0) + p_minutes > p_build then 'build'
    else 'ok' end
  from public.voice_usage
$$;

create function public.reserve_minutes(p_user_id uuid, p_call_id uuid, p_minutes integer, p_date date, p_now timestamptz,
                                       p_daily integer, p_app_day integer, p_build integer, p_live integer) returns text
language plpgsql security invoker set search_path = ''
as $$
declare answer text;
begin
  perform pg_advisory_xact_lock(7401);               -- one reservation at a time, so the caps cannot be raced
  if exists (select 1 from public.voice_usage where call_id = p_call_id) then return 'ok'; end if;
  answer := public.check_minutes(p_user_id, p_minutes, p_date, p_now, p_daily, p_app_day, p_build, p_live);
  if answer = 'ok' then
    insert into public.voice_usage (call_id, user_id, usage_date, reserved_minutes, live_until)
    values (p_call_id, p_user_id, p_date, p_minutes, p_now + make_interval(mins => p_minutes + 1));
  end if;
  return answer;
end $$;

-- Only the first call counts. With 0 nothing was used, so the same call may reserve again and every cap is checked.
create function public.settle_minutes(p_call_id uuid, p_minutes integer) returns void
language plpgsql security invoker set search_path = ''
as $$
begin
  if p_minutes = 0 then
    delete from public.voice_usage where call_id = p_call_id and settled_minutes is null;
  else
    update public.voice_usage set settled_minutes = p_minutes where call_id = p_call_id and settled_minutes is null;
  end if;
end $$;

-- The call is over, so another one may go live. Its minutes stay reserved until `settle_minutes`.
create function public.release_minutes(p_call_id uuid) returns void
language sql security invoker set search_path = ''
as $$ update public.voice_usage set live_until = '-infinity' where call_id = p_call_id $$;

create function public.total_minutes() returns bigint
language sql stable security invoker set search_path = ''
as $$ select coalesce(sum(coalesce(settled_minutes, reserved_minutes)), 0) from public.voice_usage $$;

revoke execute on all functions in schema public, private from public, anon, authenticated;
grant execute on function private.iso(timestamptz), private.compact(jsonb), public.load_user_doc(uuid) to authenticated, service_role;
grant execute on function public.commit_user_doc(uuid, bigint, jsonb), public.due_users(timestamptz, interval, interval, integer),
  public.reserve_minutes(uuid, uuid, integer, date, timestamptz, integer, integer, integer, integer),
  public.check_minutes(uuid, integer, date, timestamptz, integer, integer, integer, integer),
  public.settle_minutes(uuid, integer), public.release_minutes(uuid), public.total_minutes(),
  public.link_token(text, uuid, uuid, integer), public.find_token(text) to service_role;

-- 0004_ring_cron.sql
-- It does nothing until the owner has added the two secrets, `app_url` and `cron_secret`, to the vault by hand.
-- They are never committed.
create extension if not exists pg_cron;
create extension if not exists pg_net;

select cron.schedule('maaya-ring-due', '* * * * *', $$
  select net.http_post(
    url := (select decrypted_secret from vault.decrypted_secrets where name = 'app_url') || '/api/internal/ring-due',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'Authorization', 'Bearer ' || (select decrypted_secret from vault.decrypted_secrets where name = 'cron_secret')),
    body := '{}'::jsonb,
    timeout_milliseconds := 10000
  )
  where (select count(*) from vault.decrypted_secrets where name in ('app_url', 'cron_secret')) = 2;
$$);

commit;

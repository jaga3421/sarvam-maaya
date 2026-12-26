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

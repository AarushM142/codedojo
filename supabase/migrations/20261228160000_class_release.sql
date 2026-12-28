-- Everything lives in a schema that Supabase's Data API does not expose. Only the API server connects.
create schema app;

create table app.classes (
  id          uuid primary key default gen_random_uuid(),
  owner_id    uuid not null,                       -- the Supabase Auth user id of the instructor
  name        text not null check (char_length(name) between 1 and 80),
  join_code   text not null unique check (join_code ~ '^[A-HJKMNP-Z2-9]{6}$'),
  archived_at timestamptz,
  created_at  timestamptz not null default now()
);
create index classes_owner on app.classes (owner_id, created_at desc);

create table app.assignments (
  id           uuid primary key default gen_random_uuid(),
  class_id     uuid not null references app.classes on delete cascade,
  title        text not null check (char_length(title) between 1 and 100),
  instructions text not null default '' check (char_length(instructions) <= 1000),
  lang         text not null check (lang in ('js', 'python')),
  calls        text[] not null check (cardinality(calls) between 2 and 5),
  closes_at    timestamptz,
  created_at   timestamptz not null default now()
);
create index assignments_class on app.assignments (class_id, created_at desc);

create table app.students (
  id         uuid primary key default gen_random_uuid(),
  class_id   uuid not null references app.classes on delete cascade,
  name       text not null check (char_length(name) between 1 and 60),
  name_key   text not null,                        -- trimmed, single spaces, NFKC, lower case
  token_hash text not null unique,                 -- SHA-256 of the token, in hex
  created_at timestamptz not null default now(),
  unique (class_id, name_key)
);

create table app.return_codes (
  student_id uuid primary key references app.students on delete cascade,  -- a new code replaces the old one
  code_hash  text not null unique,
  expires_at timestamptz not null,
  used_at    timestamptz
);

create table app.join_misses (
  id   bigint generated always as identity primary key,
  kind text not null check (kind in ('browser', 'address')),
  who  text not null check (char_length(who) <= 100),
  at   timestamptz not null default now()
);
create index join_misses_who on app.join_misses (kind, who, at);
create index join_misses_at on app.join_misses (at);

create table app.rounds (
  id            uuid primary key default gen_random_uuid(),
  assignment_id uuid not null references app.assignments on delete cascade,
  student_id    uuid not null references app.students on delete cascade,
  request_id    uuid not null,                     -- chosen by the browser, so a repeated request finds the first one
  n             smallint not null check (n >= 1),
  status        text not null check (status in ('ready', 'asking', 'revealed', 'finished', 'left', 'too_simple', 'used_up')),
  code          text not null check (char_length(code) <= 6000),
  questions     jsonb not null check (jsonb_typeof(questions) = 'array'),  -- whole questions, WITH answers
  size          smallint not null check (size in (0, 2, 3)),
  current       smallint not null default 0 check (current between 0 and 2),
  opened_at     timestamptz,                       -- when the current question was sent
  right_count   smallint not null default 0 check (right_count between 0 and size),
  created_at    timestamptz not null default now(),
  finished_at   timestamptz,
  unique (assignment_id, student_id, n),
  unique (student_id, request_id),
  check (jsonb_array_length(questions) = size),
  check ((size = 0) = (status in ('too_simple', 'used_up'))),
  check ((status = 'finished') = (finished_at is not null)),
  check (status <> 'asking' or opened_at is not null)
);
create index rounds_student on app.rounds (student_id);
create unique index rounds_one_open on app.rounds (assignment_id, student_id) where status in ('ready', 'asking', 'revealed');

create table app.answers (
  round_id  uuid not null references app.rounds on delete cascade,
  idx       smallint not null check (idx between 0 and 2),
  chosen    text[] not null,                       -- option ids; empty when time ran out
  is_right  boolean not null,
  seconds   smallint not null check (seconds between 0 and 90),
  timed_out boolean not null,
  at        timestamptz not null default now(),
  primary key (round_id, idx),
  check (not (timed_out and is_right))
);

-- Second wall, in case the schema is ever exposed: row level security on, no policies, no grants.
do $$
declare t text; r text;
begin
  for t in select tablename from pg_tables where schemaname = 'app' loop
    execute format('alter table app.%I enable row level security', t);
  end loop;
  foreach r in array array['anon', 'authenticated'] loop
    if exists (select 1 from pg_roles where rolname = r) then
      execute format('revoke all on schema app from %I', r);
      execute format('revoke all on all tables in schema app from %I', r);
    end if;
  end loop;
end $$;

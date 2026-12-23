-- CivitasCAT lives in its own two schemas, so it can share a Supabase project with other apps.
--   civitas          what the app reads and writes
--   civitas_private  helpers and server-only data
create schema civitas;
create schema civitas_private;

create type civitas.education_level  as enum ('SMA', 'D3', 'D4', 'S1', 'S2');
create type civitas.package_category as enum ('SKD', 'SKB', 'REMEDIAL');
create type civitas.subtest          as enum ('TWK', 'TIU', 'TKP', 'SKB');
create type civitas.difficulty       as enum ('EASY', 'MEDIUM', 'HOTS');
create type civitas.attempt_status   as enum ('IN_PROGRESS', 'SUBMITTED', 'EXPIRED');
create type civitas.verdict          as enum ('MS', 'TMS');
create type civitas.payment_status   as enum ('PENDING', 'SETTLEMENT');

-- Formations are invented for practice. Agencies and positions exist, the numbers do not come from BKN.
create table civitas.formations (
  id                    uuid primary key,
  agency_name           text not null check (length(agency_name) between 2 and 160),
  position_title        text not null check (length(position_title) between 2 and 160),
  placement_region      text not null check (length(placement_region) between 2 and 120),
  education_levels      jsonb not null check (jsonb_typeof(education_levels) = 'array' and jsonb_array_length(education_levels) > 0),
  required_majors       jsonb not null check (jsonb_typeof(required_majors) = 'array' and jsonb_array_length(required_majors) > 0),
  quota_count           integer not null check (quota_count > 0),
  historical_applicants integer not null check (historical_applicants >= 0),
  passing_grade_twk     integer not null default 65  check (passing_grade_twk between 0 and 150),
  passing_grade_tiu     integer not null default 80  check (passing_grade_tiu between 0 and 175),
  passing_grade_tkp     integer not null default 166 check (passing_grade_tkp between 0 and 225)
);

create table civitas.profiles (
  id                  uuid primary key references auth.users (id) on delete cascade,
  email               text not null,
  full_name           text not null check (length(full_name) between 1 and 80),
  education_level     civitas.education_level,
  major_name          text check (length(major_name) between 2 and 120),
  target_province     text check (length(target_province) between 2 and 60),
  target_formation_id uuid references civitas.formations (id) on delete set null,
  is_pro              boolean not null default false,
  demo_seeded_at      timestamptz,
  created_at          timestamptz not null default now()
);
create index on civitas.profiles (target_formation_id);

create table civitas.exam_packages (
  id               uuid primary key,
  slug             text not null unique check (slug ~ '^[a-z0-9-]{2,60}$'),
  title            text not null,
  description      text not null default '',
  category         civitas.package_category not null,
  duration_minutes integer not null check (duration_minutes between 1 and 240),
  total_questions  integer not null check (total_questions between 1 and 200),
  is_free          boolean not null default false,
  -- Only the full SKD tryout counts for the leaderboards. A short one cannot be compared with it.
  is_ranked        boolean not null default false,
  -- Null when the package has no passing grade, as with SKB.
  passing_grade_twk integer check (passing_grade_twk >= 0),
  passing_grade_tiu integer check (passing_grade_tiu >= 0),
  passing_grade_tkp integer check (passing_grade_tkp >= 0),
  created_at       timestamptz not null default now(),
  check (num_nonnulls(passing_grade_twk, passing_grade_tiu, passing_grade_tkp) in (0, 3))
);

create table civitas.questions (
  id            uuid primary key,
  package_id    uuid not null references civitas.exam_packages (id) on delete cascade,
  subtest       civitas.subtest not null,
  topic_tag     text not null check (length(topic_tag) between 2 and 60),
  difficulty    civitas.difficulty not null,
  question_text text not null check (length(question_text) >= 5),
  -- Drawn by the browser from a list of shapes, so a figure stays sharp and needs no image file.
  figure        jsonb,
  explanation   text not null check (length(explanation) >= 5),
  order_number  integer not null check (order_number > 0),
  unique (package_id, order_number)
);

create table civitas.question_options (
  id           uuid primary key,
  question_id  uuid not null references civitas.questions (id) on delete cascade,
  option_label text not null check (option_label in ('A', 'B', 'C', 'D', 'E')),
  option_text  text not null check (length(option_text) >= 1),
  figure       jsonb,
  score_value  integer not null check (score_value between 0 and 5),
  unique (question_id, option_label),
  unique (question_id, id)
);

create table civitas.exam_attempts (
  id               uuid primary key default gen_random_uuid(),
  user_id          uuid not null references civitas.profiles (id) on delete cascade,
  package_id       uuid not null references civitas.exam_packages (id) on delete restrict,
  formation_id     uuid references civitas.formations (id) on delete set null,
  status           civitas.attempt_status not null default 'IN_PROGRESS',
  started_at       timestamptz not null default now(),
  expires_at       timestamptz not null,
  submitted_at     timestamptz,
  score_twk        integer not null default 0 check (score_twk between 0 and 150),
  score_tiu        integer not null default 0 check (score_tiu between 0 and 175),
  score_tkp        integer not null default 0 check (score_tkp between 0 and 225),
  score_skb        integer not null default 0 check (score_skb between 0 and 500),
  total_score      integer not null generated always as (score_twk + score_tiu + score_tkp + score_skb) stored,
  -- Null while the exam runs, and for packages without a passing grade.
  is_passed_pg     boolean,
  tab_switch_count integer not null default 0 check (tab_switch_count >= 0),
  ai_diagnostic    jsonb,
  check (expires_at > started_at),
  check ((status = 'IN_PROGRESS') = (submitted_at is null)),
  check (submitted_at >= started_at)
);
create index on civitas.exam_attempts (user_id, submitted_at desc);
create index on civitas.exam_attempts (package_id);
create index on civitas.exam_attempts (formation_id);
-- One exam at a time: two tabs cannot start two clocks.
create unique index one_running_exam on civitas.exam_attempts (user_id) where status = 'IN_PROGRESS';

create table civitas.attempt_answers (
  id                 uuid primary key default gen_random_uuid(),
  attempt_id         uuid not null references civitas.exam_attempts (id) on delete cascade,
  question_id        uuid not null references civitas.questions (id) on delete restrict,
  selected_option_id uuid,
  is_flagged         boolean not null default false,
  time_spent_seconds integer not null default 0 check (time_spent_seconds >= 0),
  answered_at        timestamptz not null default now(),
  unique (attempt_id, question_id),
  -- The chosen option has to belong to this very question, or one five-point option could answer them all.
  foreign key (question_id, selected_option_id) references civitas.question_options (question_id, id) on delete restrict
);
create index on civitas.attempt_answers (question_id, selected_option_id);

create table civitas.sscasn_simulations (
  id           uuid primary key default gen_random_uuid(),
  user_id      uuid not null references civitas.profiles (id) on delete cascade,
  formation_id uuid not null references civitas.formations (id) on delete cascade,
  documents    jsonb not null default '{}',
  verdict      civitas.verdict,
  audit_notes  jsonb not null default '[]',
  created_at   timestamptz not null default now()
);
create index on civitas.sscasn_simulations (user_id, created_at desc);
create index on civitas.sscasn_simulations (formation_id);

create table civitas.payments (
  id                uuid primary key default gen_random_uuid(),
  user_id           uuid not null references civitas.profiles (id) on delete cascade,
  midtrans_order_id text not null unique,
  amount_idr        bigint not null check (amount_idr > 0),
  status            civitas.payment_status not null default 'PENDING',
  created_at        timestamptz not null default now()
);
create index on civitas.payments (user_id, created_at desc);

-- Invented competitors, so a new site has a leaderboard to stand in. The app always calls them simulated.
create table civitas_private.simulated_participants (
  id           uuid primary key,
  formation_id uuid not null references civitas.formations (id) on delete cascade,
  score_twk    integer not null check (score_twk between 0 and 150 and score_twk % 5 = 0),
  score_tiu    integer not null check (score_tiu between 0 and 175 and score_tiu % 5 = 0),
  score_tkp    integer not null check (score_tkp between 0 and 225)
);
create index on civitas_private.simulated_participants (formation_id);

create table civitas_private.settings (
  key   text primary key,
  value text not null
);

create table civitas_private.rate_limits (
  key          text not null,
  window_start timestamptz not null,
  hits         integer not null default 1,
  primary key (key, window_start)
);

-- An answer key with a mistake in it is worse than no question, so the database refuses one:
-- TWK, TIU and SKB have one option worth 5 and four worth 0, TKP has every value from 1 to 5 once.
-- Checked at commit, because options arrive one by one.
create function civitas_private.check_answer_key() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  v_row jsonb := to_jsonb(case when tg_op = 'DELETE' then old else new end);
  v_question uuid := coalesce(v_row ->> 'question_id', v_row ->> 'id')::uuid;
  v_subtest civitas.subtest;
  v_scores integer[];
begin
  select subtest into v_subtest from civitas.questions where id = v_question;
  if not found then return null; end if;
  select array_agg(score_value order by score_value) into v_scores from civitas.question_options where question_id = v_question;
  if v_scores is distinct from (case when v_subtest = 'TKP' then array[1, 2, 3, 4, 5] else array[0, 0, 0, 0, 5] end) then
    raise exception 'Question % has a broken answer key: % for %', v_question, v_scores, v_subtest using errcode = 'check_violation';
  end if;
  return null;
end $$;
create constraint trigger answer_key after insert or update or delete on civitas.question_options
  deferrable initially deferred for each row execute function civitas_private.check_answer_key();
create constraint trigger answer_key after insert or update of subtest on civitas.questions
  deferrable initially deferred for each row execute function civitas_private.check_answer_key();

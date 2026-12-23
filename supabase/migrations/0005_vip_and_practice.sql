-- Phase 4: VIP payments, the mistake bank, and practice sets written by the AI.

-- VIP ---------------------------------------------------------------------------------------------------------
alter type civitas.payment_status add value 'EXPIRED';
alter type civitas.payment_status add value 'CANCELLED';
alter type civitas.payment_status add value 'REFUNDED';

alter table civitas.payments
  -- Set for demo visitors, whose VIP lasts as long as their login session and never reaches the shared profile.
  add column session_key  text check (length(session_key) between 1 and 100),
  -- Opens the payment popup. Kept, because Midtrans refuses a second transaction with the same order id.
  add column snap_token   text,
  add column expires_at   timestamptz not null default now() + interval '1 day',
  add column payment_type text,
  add column paid_at      timestamptz;

drop policy own_read on civitas.payments;
create policy own_read on civitas.payments for select to civitas_member
  using (user_id = (select civitas_private.uid()) and (session_key is null or session_key = (select civitas_private.session_key())));

-- Every notification that changed something, once per transaction and status. Midtrans repeats them, and a "pending" and
-- a "settlement" of the same payment share a transaction id.
create table civitas_private.webhook_events (
  id                 uuid primary key default gen_random_uuid(),
  transaction_id     text not null,
  transaction_status text not null,
  order_id           text not null,
  payment_type       text,
  processed_at       timestamptz not null default now(),
  unique (transaction_id, transaction_status)
);
create index on civitas_private.webhook_events (order_id);

-- The one definition of VIP: a paid profile, or a payment made in this very demo session.
create function civitas_private.is_vip(p_user uuid, p_session text) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select from civitas.profiles where id = p_user and is_pro)
      or (p_session is not null and exists (select from civitas.payments where user_id = p_user and session_key = p_session and status = 'SETTLEMENT'))
$$;

-- For members, who may ask about nobody but themselves.
create function civitas.am_vip() returns boolean language sql stable security definer set search_path = '' as $$
  select civitas_private.is_vip(civitas_private.uid(), civitas_private.session_key())
$$;

-- Set by the server when a free account has had its own documents checked. Outside the simulation, so deleting the
-- documents stays free of side effects and does not hand out a second try.
alter table civitas.profiles add column free_check_used_at timestamptz;

-- The AI's work -------------------------------------------------------------------------------------------------
-- A practice set is an ordinary package of the category REMEDIAL. It holds nothing about the person who asked for it, so
-- it is offered to the next one who needs that topic. The answer key trigger checks its questions like any other.
alter table civitas.exam_packages
  add column drill_subtest civitas.subtest,
  add column drill_topic   text check (length(drill_topic) between 2 and 60),
  add check ((category = 'REMEDIAL') = (num_nonnulls(drill_subtest, drill_topic) = 2));
create index on civitas.exam_packages (drill_subtest, drill_topic, created_at) where category = 'REMEDIAL';

-- Answers the AI gave about the prepared demo exams, so that not every visitor costs a request. Keyed by a hash of what
-- was asked. Never used for real people: their diagnosis is kept with their own exam.
create table civitas_private.demo_diagnoses (
  key        text primary key,
  diagnosis  jsonb not null,
  created_at timestamptz not null default now()
);

-- The mistake bank ----------------------------------------------------------------------------------------------
-- The last answer someone gave to a question outside an exam. One row per question: how often, and how it went last.
create table civitas.mistake_retries (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null references civitas.profiles (id) on delete cascade,
  question_id uuid not null references civitas.questions (id) on delete cascade,
  option_id   uuid not null,
  session_key text check (length(session_key) between 1 and 100),
  tries       integer not null default 1 check (tries > 0),
  answered_at timestamptz not null default now(),
  foreign key (question_id, option_id) references civitas.question_options (question_id, id) on delete cascade
);
create unique index one_retry_row on civitas.mistake_retries (user_id, coalesce(session_key, ''), question_id);
create index on civitas.mistake_retries (question_id, option_id);

-- Every question the caller has lost points on in a finished exam, with its key. "Lost" is 0 points, or fewer than 4 in
-- TKP, where 4 is a good answer. `fixed` when the latest answer, in an exam or in the bank, was right.
-- Questions of a package that is being taken right now stay closed, as in attempt_review().
create function civitas.mistakes()
returns table (question_id uuid, package_id uuid, package_title text, by_ai boolean, subtest civitas.subtest, topic_tag text, difficulty civitas.difficulty, question_text text, figure jsonb,
               explanation text, options jsonb, selected_option_id uuid, score integer, times_wrong integer, tries integer, fixed boolean, answered_at timestamptz)
language sql stable security definer set search_path = '' as $$
  with exams as (
    select e.* from civitas.exam_attempts e
    where e.user_id = civitas_private.uid() and e.status <> 'IN_PROGRESS' and (e.session_key is null or e.session_key = civitas_private.session_key())
      and not exists (select from civitas.exam_attempts r where r.user_id = e.user_id and r.package_id = e.package_id and r.status = 'IN_PROGRESS' and r.session_key is not distinct from civitas_private.session_key())
  ), results as (
    select q.id as question_id, a.selected_option_id, coalesce(o.score_value, 0) as score, e.submitted_at as answered_at, coalesce(o.score_value, 0) < case when q.subtest = 'TKP' then 4 else 5 end as wrong
    from exams e
    join civitas.questions q on q.package_id = e.package_id
    left join civitas.attempt_answers a on a.attempt_id = e.id and a.question_id = q.id
    left join civitas.question_options o on o.id = a.selected_option_id
  ), lost as (
    select question_id, count(*)::integer as times from results where wrong group by question_id
  ), retried as (
    select m.question_id, m.option_id, o.score_value as score, m.answered_at, m.tries, o.score_value < case when q.subtest = 'TKP' then 4 else 5 end as wrong
    from civitas.mistake_retries m join civitas.question_options o on o.id = m.option_id join civitas.questions q on q.id = m.question_id
    where m.user_id = civitas_private.uid() and m.session_key is not distinct from civitas_private.session_key()
  ), latest as (
    select distinct on (question_id) * from (
      select question_id, selected_option_id, score, answered_at, wrong from results
      union all select question_id, option_id, score, answered_at, wrong from retried
    ) everything order by question_id, answered_at desc
  )
  select q.id, p.id, p.title, p.category = 'REMEDIAL', q.subtest, q.topic_tag, q.difficulty, q.question_text, q.figure, q.explanation,
         (select jsonb_agg(jsonb_build_object('id', o.id, 'label', o.option_label, 'text', o.option_text, 'figure', o.figure, 'score', o.score_value) order by o.option_label)
            from civitas.question_options o where o.question_id = q.id),
         l.selected_option_id, l.score, lost.times, coalesce(r.tries, 0), not l.wrong, l.answered_at
  from lost
  join latest l on l.question_id = lost.question_id
  join civitas.questions q on q.id = lost.question_id
  join civitas.exam_packages p on p.id = q.package_id
  left join retried r on r.question_id = q.id
  order by q.subtest, q.topic_tag, l.answered_at desc, q.id
$$;

-- Rights -------------------------------------------------------------------------------------------------------
do $$ declare t text; begin
  foreach t in array array['civitas.mistake_retries', 'civitas_private.webhook_events', 'civitas_private.demo_diagnoses'] loop
    execute format('alter table %s enable row level security', t);
    execute format('grant select, insert, update, delete on %s to civitas_app', t);
    execute format('create policy server_all on %s for all to civitas_app using (true) with check (true)', t);
  end loop;
end $$;
grant select on civitas.mistake_retries to civitas_member;
create policy own_read on civitas.mistake_retries for select to civitas_member
  using (user_id = (select civitas_private.uid()) and session_key is not distinct from (select civitas_private.session_key()));

revoke execute on function civitas_private.is_vip(uuid, text), civitas.am_vip(), civitas.mistakes() from public;
grant execute on function civitas_private.is_vip(uuid, text) to civitas_app;
grant execute on function civitas.am_vip(), civitas.mistakes() to civitas_app, civitas_member;

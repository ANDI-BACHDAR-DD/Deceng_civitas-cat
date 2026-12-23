-- Phase 3: the exam room.

-- Everyone who presses the demo button shares one account, but not one exam. What a demo visitor does carries the id of
-- their login session, and only that session sees it. Null for real people, and for the demo's own prepared history.
alter table civitas.exam_attempts      add column session_key text check (length(session_key) between 1 and 100);
alter table civitas.sscasn_simulations add column session_key text check (length(session_key) between 1 and 100);

drop index civitas.one_running_exam;
create unique index one_running_exam on civitas.exam_attempts (user_id, coalesce(session_key, '')) where status = 'IN_PROGRESS';
-- For closing the exams of people who never came back.
create index on civitas.exam_attempts (expires_at) where status = 'IN_PROGRESS';

create function civitas_private.session_key() returns text language sql stable set search_path = '' as $$
  select nullif(current_setting('app.session_key', true), '')
$$;

-- attempt_answers looks attempts up as the member, so it follows this policy without a change of its own.
drop policy own_read on civitas.exam_attempts;
create policy own_read on civitas.exam_attempts for select to civitas_member
  using (user_id = (select civitas_private.uid()) and (session_key is null or session_key = (select civitas_private.session_key())));
drop policy own_read on civitas.sscasn_simulations;
drop policy own_change on civitas.sscasn_simulations;
drop policy own_remove on civitas.sscasn_simulations;
create policy own_read on civitas.sscasn_simulations for select to civitas_member
  using (user_id = (select civitas_private.uid()) and (session_key is null or session_key = (select civitas_private.session_key())));
create policy own_change on civitas.sscasn_simulations for update to civitas_member
  using (user_id = (select civitas_private.uid()) and (session_key is null or session_key = (select civitas_private.session_key())))
  with check (user_id = (select civitas_private.uid()));
create policy own_remove on civitas.sscasn_simulations for delete to civitas_member
  using (user_id = (select civitas_private.uid()) and (session_key is null or session_key = (select civitas_private.session_key())));

-- Every exam has its own order inside each subtest, and always the same one: number 12 in the room is number 12 in the
-- review. Derived from the two ids, so there is nothing to store.
create function civitas.question_place(p_attempt uuid, p_question uuid) returns text language sql immutable set search_path = '' as $$
  select md5(p_attempt::text || p_question::text)
$$;

create or replace function civitas.attempt_review(p_attempt uuid)
returns table (question_id uuid, order_number integer, subtest civitas.subtest, topic_tag text, difficulty civitas.difficulty, question_text text, figure jsonb,
               explanation text, options jsonb, selected_option_id uuid, score integer, max_score integer, time_spent_seconds integer)
language sql stable security definer set search_path = '' as $$
  select q.id, (row_number() over (order by q.subtest, civitas.question_place(e.id, q.id)))::integer, q.subtest, q.topic_tag, q.difficulty, q.question_text, q.figure, q.explanation,
         (select jsonb_agg(jsonb_build_object('id', o.id, 'label', o.option_label, 'text', o.option_text, 'figure', o.figure, 'score', o.score_value) order by o.option_label)
            from civitas.question_options o where o.question_id = q.id),
         a.selected_option_id, coalesce(chosen.score_value, 0), 5, coalesce(a.time_spent_seconds, 0)
  from civitas.exam_attempts e
  join civitas.questions q on q.package_id = e.package_id
  left join civitas.attempt_answers a on a.attempt_id = e.id and a.question_id = q.id
  left join civitas.question_options chosen on chosen.id = a.selected_option_id
  where e.id = p_attempt and e.user_id = civitas_private.uid() and e.status <> 'IN_PROGRESS'
    and (e.session_key is null or e.session_key = civitas_private.session_key())
    and not exists (select from civitas.exam_attempts r where r.user_id = e.user_id and r.package_id = e.package_id and r.status = 'IN_PROGRESS' and r.session_key is not distinct from civitas_private.session_key())
  order by 2
$$;

create or replace function civitas.topic_scores()
returns table (subtest civitas.subtest, topic_tag text, questions integer, points integer, max_points integer, average_seconds integer)
language sql stable security definer set search_path = '' as $$
  select q.subtest, q.topic_tag, count(*)::integer, coalesce(sum(o.score_value), 0)::integer, (count(*) * 5)::integer,
         round(avg(coalesce(a.time_spent_seconds, 0)))::integer
  from civitas.exam_attempts e
  join civitas.questions q on q.package_id = e.package_id
  left join civitas.attempt_answers a on a.attempt_id = e.id and a.question_id = q.id
  left join civitas.question_options o on o.id = a.selected_option_id
  where e.user_id = civitas_private.uid() and e.status <> 'IN_PROGRESS' and (e.session_key is null or e.session_key = civitas_private.session_key())
  group by q.subtest, q.topic_tag
$$;

-- The same ranking as before, without the exams of demo visitors: anyone can open the demo any number of times.
create or replace view civitas_private.standings as
  select 'sim:' || s.id as member, s.formation_id, s.score_twk, s.score_tiu, s.score_tkp,
         s.score_twk >= f.passing_grade_twk and s.score_tiu >= f.passing_grade_tiu and s.score_tkp >= f.passing_grade_tkp as passed
  from civitas_private.simulated_participants s join civitas.formations f on f.id = s.formation_id
  union all
  (select distinct on (e.user_id) 'user:' || e.user_id, e.formation_id, e.score_twk, e.score_tiu, e.score_tkp, coalesce(e.is_passed_pg, false)
   from civitas.exam_attempts e join civitas.exam_packages p on p.id = e.package_id and p.is_ranked
   where e.status <> 'IN_PROGRESS' and e.session_key is null
   order by e.user_id, e.total_score desc, e.score_tkp desc, e.score_tiu desc, e.submitted_at);

revoke execute on function civitas_private.session_key(), civitas.question_place(uuid, uuid) from public;
grant execute on function civitas_private.session_key(), civitas.question_place(uuid, uuid) to civitas_app, civitas_member;

-- Access model:
--   civitas_app     the server's login role: the question bank, scoring, the demo and sign-in.
--   civitas_member  no login. The server switches to it (SET LOCAL ROLE) for every query made for a signed-in user,
--                   and row-level security limits it to that person's own rows. It has no right to read
--                   question_options.score_value or questions.explanation, so no query made for a candidate can
--                   return the answer key by mistake.
--   anon, authenticated  Supabase's browser roles get nothing here. They only reach their own files in storage.
do $$ begin
  if not exists (select from pg_roles where rolname = 'civitas_member') then create role civitas_member nologin; end if;
  if not exists (select from pg_roles where rolname = 'civitas_app') then create role civitas_app login noinherit; end if;
end $$;
grant civitas_member to civitas_app;

revoke all on schema civitas, civitas_private from public;
grant usage on schema civitas, civitas_private to civitas_app, civitas_member;

create function civitas_private.uid() returns uuid language sql stable set search_path = '' as $$
  select nullif(current_setting('app.user_id', true), '')::uuid
$$;

-- Packages the caller has opened an exam for. SECURITY DEFINER, so the policies on questions do not run the attempts
-- policy again, and in a scalar subquery, so PostgreSQL runs it once per statement instead of once per row.
create function civitas_private.my_packages() returns uuid[]
language sql stable security definer set search_path = '' as $$
  select coalesce(array_agg(distinct package_id), '{}') from civitas.exam_attempts where user_id = civitas_private.uid()
$$;

do $$ declare t text; begin
  foreach t in array array['formations', 'profiles', 'exam_packages', 'questions', 'question_options', 'exam_attempts', 'attempt_answers', 'sscasn_simulations', 'payments'] loop
    execute format('alter table civitas.%I enable row level security', t);
    execute format('grant select, insert, update, delete on civitas.%I to civitas_app', t);
    execute format('create policy server_all on civitas.%I for all to civitas_app using (true) with check (true)', t);
  end loop;
  foreach t in array array['simulated_participants', 'settings'] loop
    execute format('alter table civitas_private.%I enable row level security', t);
    execute format('grant select, insert, update, delete on civitas_private.%I to civitas_app', t);
    execute format('create policy server_all on civitas_private.%I for all to civitas_app using (true) with check (true)', t);
  end loop;
end $$;
alter table civitas_private.rate_limits enable row level security;

-- Open to every signed-in user.
grant select on civitas.formations, civitas.exam_packages to civitas_member;
create policy member_read on civitas.formations for select to civitas_member using (true);
create policy member_read on civitas.exam_packages for select to civitas_member using (true);

-- Own rows only. Scores, exam clocks, payments and VIP status are written by the server, never by the member role.
grant select on civitas.profiles, civitas.exam_attempts, civitas.attempt_answers, civitas.sscasn_simulations, civitas.payments to civitas_member;
grant update (full_name, education_level, major_name, target_province, target_formation_id) on civitas.profiles to civitas_member;
create policy own_read on civitas.profiles for select to civitas_member using (id = (select civitas_private.uid()));
create policy own_update on civitas.profiles for update to civitas_member
  using (id = (select civitas_private.uid())) with check (id = (select civitas_private.uid()));
create policy own_read on civitas.exam_attempts for select to civitas_member using (user_id = (select civitas_private.uid()));
create policy own_read on civitas.attempt_answers for select to civitas_member
  using (attempt_id in (select id from civitas.exam_attempts where user_id = (select civitas_private.uid())));
create policy own_read on civitas.sscasn_simulations for select to civitas_member using (user_id = (select civitas_private.uid()));
create policy own_read on civitas.payments for select to civitas_member using (user_id = (select civitas_private.uid()));

-- Questions open once an exam on their package has started, and never with the answer key.
grant select (id, package_id, subtest, topic_tag, question_text, figure, order_number) on civitas.questions to civitas_member;
grant select (id, question_id, option_label, option_text, figure) on civitas.question_options to civitas_member;
create policy opened_read on civitas.questions for select to civitas_member
  using (package_id = any ((select civitas_private.my_packages())::uuid[]));
create policy opened_read on civitas.question_options for select to civitas_member
  using (question_id in (select id from civitas.questions where package_id = any ((select civitas_private.my_packages())::uuid[])));

-- The answer key of a finished exam, and the only way for a member to see one. Closed again while the same package is
-- being taken, so a second try cannot be answered from the first one's key.
create function civitas.attempt_review(p_attempt uuid)
returns table (question_id uuid, order_number integer, subtest civitas.subtest, topic_tag text, difficulty civitas.difficulty, question_text text, figure jsonb,
               explanation text, options jsonb, selected_option_id uuid, score integer, max_score integer, time_spent_seconds integer)
language sql stable security definer set search_path = '' as $$
  select q.id, q.order_number, q.subtest, q.topic_tag, q.difficulty, q.question_text, q.figure, q.explanation,
         (select jsonb_agg(jsonb_build_object('id', o.id, 'label', o.option_label, 'text', o.option_text, 'figure', o.figure, 'score', o.score_value) order by o.option_label)
            from civitas.question_options o where o.question_id = q.id),
         a.selected_option_id, coalesce(chosen.score_value, 0), 5, coalesce(a.time_spent_seconds, 0)
  from civitas.exam_attempts e
  join civitas.questions q on q.package_id = e.package_id
  left join civitas.attempt_answers a on a.attempt_id = e.id and a.question_id = q.id
  left join civitas.question_options chosen on chosen.id = a.selected_option_id
  where e.id = p_attempt and e.user_id = civitas_private.uid() and e.status <> 'IN_PROGRESS'
    and not exists (select from civitas.exam_attempts r where r.user_id = e.user_id and r.package_id = e.package_id and r.status = 'IN_PROGRESS')
  order by q.order_number
$$;

-- Points per topic over the caller's finished exams. A question left empty counts as zero, as it does in the exam.
create function civitas.topic_scores()
returns table (subtest civitas.subtest, topic_tag text, questions integer, points integer, max_points integer, average_seconds integer)
language sql stable security definer set search_path = '' as $$
  select q.subtest, q.topic_tag, count(*)::integer, coalesce(sum(o.score_value), 0)::integer, (count(*) * 5)::integer,
         round(avg(coalesce(a.time_spent_seconds, 0)))::integer
  from civitas.exam_attempts e
  join civitas.questions q on q.package_id = e.package_id
  left join civitas.attempt_answers a on a.attempt_id = e.id and a.question_id = q.id
  left join civitas.question_options o on o.id = a.selected_option_id
  where e.user_id = civitas_private.uid() and e.status <> 'IN_PROGRESS'
  group by q.subtest, q.topic_tag
$$;

-- Everyone in the ranking: the invented competitors, and the best ranked exam of every real person. Redis holds a copy
-- for speed; this is what it is rebuilt from, and what the app counts when Redis is away.
create view civitas_private.standings as
  select 'sim:' || s.id as member, s.formation_id, s.score_twk, s.score_tiu, s.score_tkp,
         s.score_twk >= f.passing_grade_twk and s.score_tiu >= f.passing_grade_tiu and s.score_tkp >= f.passing_grade_tkp as passed
  from civitas_private.simulated_participants s join civitas.formations f on f.id = s.formation_id
  union all
  (select distinct on (e.user_id) 'user:' || e.user_id, e.formation_id, e.score_twk, e.score_tiu, e.score_tkp, coalesce(e.is_passed_pg, false)
   from civitas.exam_attempts e join civitas.exam_packages p on p.id = e.package_id and p.is_ranked
   where e.status <> 'IN_PROGRESS'
   -- Ties are broken as BKN does: TKP, then TIU, then TWK.
   order by e.user_id, e.total_score desc, e.score_tkp desc, e.score_tiu desc, e.submitted_at);
grant select on civitas_private.standings to civitas_app;

-- Counts one hit and says whether the caller is still within the limit.
create function civitas_private.hit_rate_limit(p_key text, p_limit integer, p_window_seconds integer)
returns boolean language sql security definer set search_path = '' as $$
  delete from civitas_private.rate_limits where window_start < now() - interval '1 day';
  insert into civitas_private.rate_limits as r (key, window_start)
  values (p_key, to_timestamp(floor(extract(epoch from now()) / p_window_seconds) * p_window_seconds))
  on conflict (key, window_start) do update set hits = r.hits + 1
  returning r.hits <= p_limit;
$$;

-- Accounts ----------------------------------------------------------------------------------------------------
-- Supabase Auth may be shared with other apps, so there is no sign-up trigger. The profile is made on the first visit
-- to the dashboard, by this function.
create function civitas_private.ensure_profile(p_user uuid, p_email text, p_name text) returns void
language sql security definer set search_path = '' as $$
  insert into civitas.profiles (id, email, full_name)
  values (p_user, lower(p_email), left(coalesce(nullif(trim(p_name), ''), split_part(p_email, '@', 1)), 80))
  on conflict (id) do nothing;
$$;

-- Everyone who presses the demo button shares one account. Without this, a visitor could change its password or
-- email and lock out the next one.
create function civitas_private.protect_demo_user() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if coalesce(old.raw_app_meta_data ->> 'app', '') = 'civitas' and coalesce(old.raw_app_meta_data ->> 'demo', '') = 'true' and (
       new.encrypted_password is distinct from old.encrypted_password
    or new.email              is distinct from old.email
    or coalesce(new.email_change, '') <> ''
    or coalesce(new.phone_change, '') <> '') then
    raise exception 'The demo account cannot be changed';
  end if;
  return new;
end $$;
create trigger civitas_protect_demo_user before update on auth.users
  for each row execute function civitas_private.protect_demo_user();

-- Documents ---------------------------------------------------------------------------------------------------
-- An ID card or a diploma. The bucket is private, and everyone reaches only the folder named after their own user id.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('sscasn-docs', 'sscasn-docs', false, 2097152, array['application/pdf', 'image/jpeg', 'image/png']);

-- The demo account is shared, so a document uploaded there would be visible to the next visitor. It cannot store any.
create function civitas_private.may_store_documents() returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select from civitas.profiles p join auth.users u on u.id = p.id
    where p.id = auth.uid() and coalesce(u.raw_app_meta_data ->> 'demo', '') <> 'true')
$$;

create policy civitas_docs_read on storage.objects for select to authenticated
  using (bucket_id = 'sscasn-docs' and (storage.foldername(name))[1] = (select auth.uid())::text);
create policy civitas_docs_add on storage.objects for insert to authenticated
  with check (bucket_id = 'sscasn-docs' and (storage.foldername(name))[1] = (select auth.uid())::text and (select civitas_private.may_store_documents()));
create policy civitas_docs_remove on storage.objects for delete to authenticated
  using (bucket_id = 'sscasn-docs' and (storage.foldername(name))[1] = (select auth.uid())::text);

-- Functions are executable by everyone unless told otherwise.
revoke execute on all functions in schema civitas, civitas_private from public;
grant execute on all functions in schema civitas to civitas_app, civitas_member;
grant execute on function civitas_private.uid(), civitas_private.my_packages() to civitas_app, civitas_member;
grant execute on function civitas_private.hit_rate_limit(text, integer, integer), civitas_private.ensure_profile(uuid, text, text) to civitas_app;
grant usage on schema civitas_private to supabase_auth_admin, authenticated;
grant execute on function civitas_private.protect_demo_user() to supabase_auth_admin;
grant execute on function civitas_private.may_store_documents() to authenticated;

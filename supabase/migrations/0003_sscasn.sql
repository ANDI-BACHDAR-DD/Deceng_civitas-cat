-- Phase 2: the registration simulator. One row is one simulation: what the person filled in, and what the check found.
alter table civitas.sscasn_simulations
  -- Names, a birth date and a degree. Never an identity number: the simulator does not ask for one.
  add column biodata    jsonb not null default '{}' check (jsonb_typeof(biodata) = 'object' and pg_column_size(biodata) < 4000),
  -- Where the person put the duty stamp in the practice letter, or null.
  add column placement  jsonb check (pg_column_size(placement) < 1000),
  -- Who read the documents: 'AI', or 'SELF' when the person went through the list themselves.
  add column checked_by text check (checked_by in ('AI', 'SELF')),
  add column checked_at timestamptz,
  add column updated_at timestamptz not null default now(),
  add check (checked_at is not null or (verdict is null and checked_by is null));

-- A verdict belongs to exactly what was checked. Change anything, and it is gone.
create function civitas_private.reset_verdict() returns trigger language plpgsql set search_path = '' as $$
begin
  new.updated_at := now();
  if (new.formation_id, new.biodata, new.documents, new.placement) is distinct from (old.formation_id, old.biodata, old.documents, old.placement) then
    new.verdict := null; new.audit_notes := '[]'; new.checked_by := null; new.checked_at := null;
  end if;
  return new;
end $$;
create trigger reset_verdict before update on civitas.sscasn_simulations for each row execute function civitas_private.reset_verdict();

-- People write their own form. Documents, verdicts and notes are written by the server, which has looked at the files.
grant insert (user_id, formation_id, biodata), update (formation_id, biodata, placement), delete on civitas.sscasn_simulations to civitas_member;
create policy own_add on civitas.sscasn_simulations for insert to civitas_member with check (user_id = (select civitas_private.uid()));
create policy own_change on civitas.sscasn_simulations for update to civitas_member
  using (user_id = (select civitas_private.uid())) with check (user_id = (select civitas_private.uid()));
create policy own_remove on civitas.sscasn_simulations for delete to civitas_member using (user_id = (select civitas_private.uid()));

-- What the AI read on the example documents, so that every visitor who tries them does not cost another request.
-- Nothing about a real person's document is ever written here.
create table civitas_private.sample_readings (
  key        text primary key,
  reading    jsonb not null,
  created_at timestamptz not null default now()
);
alter table civitas_private.sample_readings enable row level security;
grant select, insert, update, delete on civitas_private.sample_readings to civitas_app;
create policy server_all on civitas_private.sample_readings for all to civitas_app using (true) with check (true);

-- For every formation at once: how many people above the passing grade are better than a given score, how many there
-- are, and the score of the last one who still goes on to SKB. The key sorts by total, then TKP, then TIU.
create function civitas_private.chances(p_key bigint)
returns table (formation_id uuid, above integer, participants integer, last_key bigint)
language sql stable set search_path = '' as $$
  with ranked as (
    select s.formation_id, (s.score_twk + s.score_tiu + s.score_tkp)::bigint * 1000000 + s.score_tkp * 1000 + s.score_tiu as key,
           row_number() over (partition by s.formation_id order by (s.score_twk + s.score_tiu + s.score_tkp)::bigint * 1000000 + s.score_tkp * 1000 + s.score_tiu desc) as place
    from civitas_private.standings s where s.passed and s.formation_id is not null
  )
  select f.id, (count(r.key) filter (where r.key > p_key))::integer, count(r.key)::integer, max(r.key) filter (where r.place = f.quota_count * 3)
  from civitas.formations f left join ranked r on r.formation_id = f.id group by f.id
$$;
revoke execute on function civitas_private.reset_verdict(), civitas_private.chances(bigint) from public;
grant execute on function civitas_private.chances(bigint) to civitas_app;

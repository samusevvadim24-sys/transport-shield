-- Inspection lifecycle: explicit medical measurements, immutable history,
-- annulment with corrective ledger entries, result corrections and repeat
-- inspections, optimistic locking and atomic completion with billing.

alter table public.inspections
  add column updated_at timestamptz not null default now(),
  add column version integer not null default 1,
  add column annulled_at timestamptz,
  add column annulled_reason text,
  add column annulled_by bigint references public.users(id) on delete set null,
  add column annulled_by_name text,
  add column repeat_of_inspection_id bigint references public.inspections(id) on delete set null;

-- Absence of a drug test must be distinguishable from a negative result.
alter table public.inspections
  alter column drug_intoxication drop not null,
  alter column drug_intoxication drop default;

-- New requests always start in the same status the application displays.
alter table public.inspections
  alter column overall_status set default 'Ожидание',
  alter column medical_status set default 'Ожидание',
  alter column mechanic_status set default 'Ожидание';

alter table public.customer_balance_transactions
  add column reverses_transaction_id bigint references public.customer_balance_transactions(id) on delete restrict;

create unique index customer_balance_transactions_reverses_once
  on public.customer_balance_transactions (reverses_transaction_id)
  where reverses_transaction_id is not null;

-- Only negative entries are charges; positive corrective refunds reuse the
-- same inspection/component snapshots.
drop index if exists public.inspection_component_once;
create unique index inspection_component_once
  on public.customer_balance_transactions (inspection_id, billed_component)
  where billed_component is not null and amount < 0;

-- Every change to an inspection receives a new version for optimistic locking.
create or replace function public.bump_inspection_version()
returns trigger language plpgsql set search_path = '' as $$
begin
  new.version := old.version + 1;
  new.updated_at := now();
  return new;
end;
$$;

drop trigger if exists trg_inspections_bump_version on public.inspections;
create trigger trg_inspections_bump_version
  before update on public.inspections
  for each row execute function public.bump_inspection_version();

-- Keep the audit context set by RPCs in a transaction-local setting.
create table public.inspection_events (
  id bigint generated always as identity primary key,
  inspection_id bigint not null references public.inspections(id) on delete restrict,
  action text not null,
  reason text,
  actor_id bigint references public.users(id) on delete set null,
  actor_name text,
  old_values jsonb,
  new_values jsonb,
  details jsonb,
  created_at timestamptz not null default now()
);

create index idx_inspection_events_inspection
  on public.inspection_events (inspection_id, created_at desc, id desc);

alter table public.inspection_events enable row level security;
revoke all on table public.inspection_events from anon, authenticated;

create or replace function public.log_inspection_event()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  v_old jsonb;
  v_new jsonb;
  v_action text;
  v_reason text;
  v_actor_id bigint;
  v_actor_name text;
begin
  v_old := case when tg_op = 'INSERT' then null else jsonb_build_object(
    'overall_status', old.overall_status,
    'medical_status', old.medical_status,
    'mechanic_status', old.mechanic_status,
    'medical_date', old.medical_date,
    'mechanic_date', old.mechanic_date,
    'completed_at', old.completed_at,
    'breathalyzer_value', old.breathalyzer_value,
    'blood_pressure_systolic', old.blood_pressure_systolic,
    'blood_pressure_diastolic', old.blood_pressure_diastolic,
    'drug_intoxication', old.drug_intoxication,
    'mechanic_issues', old.mechanic_issues,
    'medical_examiner_id', old.medical_examiner_id,
    'mechanic_examiner_id', old.mechanic_examiner_id,
    'medical_examiner_name', old.medical_examiner_name,
    'mechanic_examiner_name', old.mechanic_examiner_name,
    'inspection_point_id', old.inspection_point_id,
    'summon', old.summon,
    'annulled_at', old.annulled_at,
    'annulled_reason', old.annulled_reason,
    'annulled_by', old.annulled_by,
    'annulled_by_name', old.annulled_by_name,
    'repeat_of_inspection_id', old.repeat_of_inspection_id
  ) end;

  v_new := jsonb_build_object(
    'overall_status', new.overall_status,
    'medical_status', new.medical_status,
    'mechanic_status', new.mechanic_status,
    'medical_date', new.medical_date,
    'mechanic_date', new.mechanic_date,
    'completed_at', new.completed_at,
    'breathalyzer_value', new.breathalyzer_value,
    'blood_pressure_systolic', new.blood_pressure_systolic,
    'blood_pressure_diastolic', new.blood_pressure_diastolic,
    'drug_intoxication', new.drug_intoxication,
    'mechanic_issues', new.mechanic_issues,
    'medical_examiner_id', new.medical_examiner_id,
    'mechanic_examiner_id', new.mechanic_examiner_id,
    'medical_examiner_name', new.medical_examiner_name,
    'mechanic_examiner_name', new.mechanic_examiner_name,
    'inspection_point_id', new.inspection_point_id,
    'summon', new.summon,
    'annulled_at', new.annulled_at,
    'annulled_reason', new.annulled_reason,
    'annulled_by', new.annulled_by,
    'annulled_by_name', new.annulled_by_name,
    'repeat_of_inspection_id', new.repeat_of_inspection_id
  );

  if tg_op = 'INSERT' then
    v_action := coalesce(nullif(current_setting('app.audit_action', true), ''), 'created');
  else
    if v_old = v_new then
      return new;
    end if;
    v_action := nullif(current_setting('app.audit_action', true), '');
    if v_action is null then
      if old.overall_status is distinct from new.overall_status
         or old.medical_status is distinct from new.medical_status
         or old.mechanic_status is distinct from new.mechanic_status then
        v_action := 'status_changed';
      else
        v_action := 'corrected';
      end if;
    end if;
  end if;

  v_reason := nullif(btrim(current_setting('app.audit_reason', true)), '');
  v_actor_id := nullif(current_setting('app.audit_actor_id', true), '')::bigint;
  v_actor_name := nullif(current_setting('app.audit_actor_name', true), '');

  insert into public.inspection_events (
    inspection_id, action, reason, actor_id, actor_name, old_values, new_values
  ) values (
    new.id, v_action, v_reason, v_actor_id, v_actor_name, v_old, v_new
  );
  return new;
end;
$$;

drop trigger if exists trg_inspection_events on public.inspections;
create trigger trg_inspection_events
  after insert or update on public.inspections
  for each row execute function public.log_inspection_event();

-- Inspections are archived/annulled, never deleted.
create or replace function public.prevent_inspection_delete()
returns trigger language plpgsql set search_path = '' as $$
begin
  raise exception 'Удаление осмотров запрещено. Используйте аннулирование.' using errcode = 'PT403';
end;
$$;

drop trigger if exists trg_prevent_inspection_delete on public.inspections;
create trigger trg_prevent_inspection_delete
  before delete on public.inspections
  for each row execute function public.prevent_inspection_delete();

drop policy if exists "Enable delete for all users" on public.inspections;
revoke delete on table public.inspections from anon, authenticated;

-- Expired inspections can still be annulled, annulled inspections are frozen,
-- and completed inspections cannot be sent back to the waiting queue.
create or replace function public.guard_inspection_expiry()
returns trigger language plpgsql set search_path = '' as $$
begin
  if old.overall_status = 'Аннулирован' and new.overall_status is distinct from 'Аннулирован' then
    raise exception 'Осмотр аннулирован' using errcode = 'PT409';
  end if;
  if old.overall_status = 'Просрочен' and new.overall_status not in ('Просрочен', 'Аннулирован') then
    raise exception 'Срок действия заявки истёк' using errcode = 'PT409';
  end if;
  if old.overall_status = 'Ожидание' and old.completed_at is null
     and coalesce(old.requested_at, old.created_at) <= statement_timestamp() - interval '12 hours'
     and new.overall_status not in ('Просрочен', 'Аннулирован') then
    raise exception 'Срок действия заявки истёк' using errcode = 'PT409';
  end if;
  if old.overall_status in ('Допущен', 'Не допущен') and old.completed_at is not null
     and new.overall_status in ('Ожидание', 'Явиться') then
    raise exception 'Нельзя вернуть завершённый осмотр в ожидание' using errcode = 'PT409';
  end if;
  return new;
end;
$$;

-- Resolve a specialist name or numeric user id from an inspection point.
create or replace function public.inspection_examiner(p_value text)
returns jsonb language plpgsql stable set search_path = '' as $$
declare
  v_value text := btrim(coalesce(p_value, ''));
  v_login text;
begin
  if v_value = '' then
    return jsonb_build_object('id', null, 'name', null);
  end if;
  if v_value ~ '^[0-9]+$' then
    select login into v_login from public.users where id = v_value::bigint;
    if found then
      return jsonb_build_object('id', v_value::bigint, 'name', v_login);
    end if;
    return jsonb_build_object('id', null, 'name', null);
  end if;
  return jsonb_build_object('id', null, 'name', v_value);
end;
$$;

create or replace function public.validate_inspection_medical(p_medical jsonb)
returns jsonb language plpgsql immutable set search_path = '' as $$
declare
  v_sys numeric;
  v_dia numeric;
  v_alc numeric;
  v_drug boolean;
begin
  if p_medical is null or jsonb_typeof(p_medical) <> 'object'
     or jsonb_typeof(p_medical->'systolic') is distinct from 'number'
     or jsonb_typeof(p_medical->'diastolic') is distinct from 'number'
     or jsonb_typeof(p_medical->'alcohol') is distinct from 'number'
     or jsonb_typeof(p_medical->'drug') is distinct from 'boolean' then
    raise exception 'Укажите давление, показания алкотестера и отметку о наркотическом опьянении' using errcode = 'PT422';
  end if;
  v_sys := (p_medical->>'systolic')::numeric;
  v_dia := (p_medical->>'diastolic')::numeric;
  v_alc := (p_medical->>'alcohol')::numeric;
  v_drug := (p_medical->>'drug')::boolean;
  if v_sys <> trunc(v_sys) or v_sys < 50 or v_sys > 300 then
    raise exception 'Укажите верхнее давление от 50 до 300 мм рт. ст.' using errcode = 'PT422';
  end if;
  if v_dia <> trunc(v_dia) or v_dia < 30 or v_dia > 200 then
    raise exception 'Укажите нижнее давление от 30 до 200 мм рт. ст.' using errcode = 'PT422';
  end if;
  if v_sys <= v_dia then
    raise exception 'Верхнее давление должно быть выше нижнего' using errcode = 'PT422';
  end if;
  if v_alc < 0 or v_alc > 9.99 or v_alc <> round(v_alc, 2) then
    raise exception 'Некорректные показания алкотестера' using errcode = 'PT422';
  end if;
  return jsonb_build_object(
    'systolic', v_sys::integer,
    'diastolic', v_dia::integer,
    'alcohol', v_alc,
    'drug', v_drug,
    'ok', (v_sys between 90 and 140 and v_dia between 60 and 90 and v_alc = 0 and not v_drug)
  );
end;
$$;

create or replace function public.validate_inspection_mechanic(p_mechanic jsonb)
returns jsonb language plpgsql immutable set search_path = '' as $$
declare
  v_issues text[];
  v_item jsonb;
begin
  if p_mechanic is null or jsonb_typeof(p_mechanic) <> 'object'
     or jsonb_typeof(p_mechanic->'issues') is distinct from 'array' then
    raise exception 'Укажите замечания технического осмотра' using errcode = 'PT422';
  end if;
  if jsonb_array_length(p_mechanic->'issues') > 50 then
    raise exception 'Слишком много замечаний технического осмотра' using errcode = 'PT422';
  end if;
  for v_item in select value from jsonb_array_elements(p_mechanic->'issues') loop
    if jsonb_typeof(v_item) <> 'string' or length(btrim(v_item #>> '{}')) = 0
       or length(btrim(v_item #>> '{}')) > 300 then
      raise exception 'Некорректное замечание технического осмотра' using errcode = 'PT422';
    end if;
  end loop;
  v_issues := array(select btrim(value) from jsonb_array_elements_text(p_mechanic->'issues') as t(value) where btrim(value) <> '');
  return jsonb_build_object('issues', to_jsonb(v_issues), 'ok', cardinality(v_issues) = 0);
end;
$$;

-- Complete an inspection atomically: validate explicit measurements, update
-- statuses, charge components and write the audit event in one transaction.
create or replace function public.complete_inspection(
  p_inspection_id bigint,
  p_expected_version integer,
  p_actor_id bigint,
  p_medical jsonb default null,
  p_mechanic jsonb default null
) returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_actor public.users%rowtype;
  v_item public.inspections%rowtype;
  v_point public.inspection_points%rowtype;
  v_med jsonb;
  v_mech jsonb;
  v_issues text[];
  v_med_ex jsonb;
  v_mech_ex jsonb;
  v_needs_med boolean;
  v_needs_mech boolean;
  v_med_status text;
  v_mech_status text;
  v_overall text;
  v_point_id bigint;
  v_now timestamptz := now();
  v_result public.inspections%rowtype;
begin
  select * into v_actor from public.users where id = p_actor_id and role = 'admin';
  if not found then raise exception 'Недостаточно прав' using errcode = 'PT403'; end if;

  select * into v_item from public.inspections where id = p_inspection_id for update;
  if not found then raise exception 'Осмотр не найден' using errcode = 'PT404'; end if;

  if v_item.version <> coalesce(p_expected_version, -1) then
    raise exception 'Осмотр уже обработан другим сотрудником' using errcode = 'PT409';
  end if;
  if v_item.overall_status = 'Аннулирован' then
    raise exception 'Осмотр аннулирован' using errcode = 'PT409';
  end if;
  if v_item.overall_status = 'Просрочен'
     or (v_item.overall_status = 'Ожидание' and coalesce(v_item.requested_at, v_item.created_at) <= v_now - interval '12 hours') then
    raise exception 'Срок действия заявки истёк' using errcode = 'PT409';
  end if;
  if v_item.overall_status not in ('Ожидание', 'Явиться') or v_item.completed_at is not null then
    raise exception 'Осмотр уже завершён. Используйте «Исправить результат»' using errcode = 'PT409';
  end if;

  v_point_id := v_item.inspection_point_id;
  if v_point_id is null then
    select coalesce(d.inspection_point_id, v_actor.inspection_point_id) into v_point_id
      from public.drivers d where d.id = v_item.driver_id;
  end if;
  if v_point_id is null then
    raise exception 'Не назначен пункт осмотра' using errcode = 'PT422';
  end if;
  select * into v_point from public.inspection_points where id = v_point_id;
  if not found then
    raise exception 'Пункт осмотра не найден' using errcode = 'PT422';
  end if;

  v_needs_med := v_item.inspection_scope in ('medical', 'both');
  v_needs_mech := v_item.inspection_scope in ('mechanic', 'both');

  if v_needs_med then
    v_med := public.validate_inspection_medical(p_medical);
    v_med_status := case when (v_med->>'ok')::boolean then 'Допущен' else 'Не допущен' end;
    v_med_ex := public.inspection_examiner(v_point.medic_surname);
  else
    v_med_status := 'Не требуется';
  end if;

  if v_needs_mech then
    v_mech := public.validate_inspection_mechanic(p_mechanic);
    v_mech_status := case when (v_mech->>'ok')::boolean then 'Допущен' else 'Не допущен' end;
    v_issues := array(select jsonb_array_elements_text(v_mech->'issues'));
    v_mech_ex := public.inspection_examiner(v_point.mechanic_surname);
  else
    v_mech_status := 'Не требуется';
  end if;

  v_overall := case
    when v_med_status in ('Допущен', 'Не требуется') and v_mech_status in ('Допущен', 'Не требуется') then 'Допущен'
    else 'Не допущен'
  end;

  perform set_config('app.audit_actor_id', p_actor_id::text, true);
  perform set_config('app.audit_actor_name', v_actor.login, true);
  perform set_config('app.audit_reason', '', true);
  perform set_config('app.audit_action', '', true);

  update public.inspections set
    inspection_point_id = v_point_id,
    overall_status = v_overall,
    medical_status = v_med_status,
    mechanic_status = v_mech_status,
    medical_date = case when v_needs_med then v_now else null end,
    mechanic_date = case when v_needs_mech then v_now else null end,
    breathalyzer_value = case when v_needs_med then (v_med->>'alcohol')::numeric else null end,
    blood_pressure_systolic = case when v_needs_med then (v_med->>'systolic')::integer else null end,
    blood_pressure_diastolic = case when v_needs_med then (v_med->>'diastolic')::integer else null end,
    drug_intoxication = case when v_needs_med then (v_med->>'drug')::boolean else null end,
    mechanic_issues = case when v_needs_mech then v_issues else null end,
    medical_examiner_id = case when v_needs_med then (v_med_ex->>'id')::bigint else null end,
    medical_examiner_name = case when v_needs_med then v_med_ex->>'name' else null end,
    mechanic_examiner_id = case when v_needs_mech then (v_mech_ex->>'id')::bigint else null end,
    mechanic_examiner_name = case when v_needs_mech then v_mech_ex->>'name' else null end,
    completed_at = v_now,
    summon = false,
    summon_acknowledged = false
  where id = v_item.id
  returning * into v_result;

  return jsonb_build_object(
    'id', v_result.id,
    'version', v_result.version,
    'overall_status', v_result.overall_status,
    'medical_status', v_result.medical_status,
    'mechanic_status', v_result.mechanic_status,
    'completed_at', v_result.completed_at
  );
end;
$$;

-- Correct the result of a completed inspection without any new charge.
create or replace function public.correct_inspection(
  p_inspection_id bigint,
  p_expected_version integer,
  p_actor_id bigint,
  p_reason text,
  p_medical jsonb default null,
  p_mechanic jsonb default null
) returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_actor public.users%rowtype;
  v_item public.inspections%rowtype;
  v_med jsonb;
  v_mech jsonb;
  v_issues text[];
  v_reason text := btrim(coalesce(p_reason, ''));
  v_needs_med boolean;
  v_needs_mech boolean;
  v_med_status text;
  v_mech_status text;
  v_overall text;
  v_changed boolean := false;
  v_result public.inspections%rowtype;
begin
  select * into v_actor from public.users where id = p_actor_id and role = 'admin';
  if not found then raise exception 'Недостаточно прав' using errcode = 'PT403'; end if;

  select * into v_item from public.inspections where id = p_inspection_id for update;
  if not found then raise exception 'Осмотр не найден' using errcode = 'PT404'; end if;

  if v_item.version <> coalesce(p_expected_version, -1) then
    raise exception 'Осмотр уже обработан другим сотрудником' using errcode = 'PT409';
  end if;
  if v_item.overall_status = 'Аннулирован' then
    raise exception 'Осмотр аннулирован' using errcode = 'PT409';
  end if;
  if v_item.overall_status not in ('Допущен', 'Не допущен') or v_item.completed_at is null then
    raise exception 'Исправить можно только завершённый осмотр' using errcode = 'PT409';
  end if;
  if length(v_reason) < 3 then
    raise exception 'Укажите причину исправления' using errcode = 'PT422';
  end if;

  v_needs_med := v_item.inspection_scope in ('medical', 'both');
  v_needs_mech := v_item.inspection_scope in ('mechanic', 'both');

  v_med_status := v_item.medical_status;
  v_mech_status := v_item.mechanic_status;

  if v_needs_med then
    v_med := public.validate_inspection_medical(p_medical);
    v_med_status := case when (v_med->>'ok')::boolean then 'Допущен' else 'Не допущен' end;
    if v_item.breathalyzer_value is distinct from (v_med->>'alcohol')::numeric
       or v_item.blood_pressure_systolic is distinct from (v_med->>'systolic')::integer
       or v_item.blood_pressure_diastolic is distinct from (v_med->>'diastolic')::integer
       or v_item.drug_intoxication is distinct from (v_med->>'drug')::boolean
       or v_item.medical_status is distinct from v_med_status then
      v_changed := true;
    end if;
  end if;

  if v_needs_mech then
    v_mech := public.validate_inspection_mechanic(p_mechanic);
    v_issues := array(select jsonb_array_elements_text(v_mech->'issues'));
    v_mech_status := case when (v_mech->>'ok')::boolean then 'Допущен' else 'Не допущен' end;
    if v_item.mechanic_issues is distinct from v_issues
       or v_item.mechanic_status is distinct from v_mech_status then
      v_changed := true;
    end if;
  end if;

  if not v_changed then
    raise exception 'Результат осмотра не изменился' using errcode = 'PT422';
  end if;

  v_overall := case
    when v_med_status in ('Допущен', 'Не требуется') and v_mech_status in ('Допущен', 'Не требуется') then 'Допущен'
    else 'Не допущен'
  end;

  perform set_config('app.audit_actor_id', p_actor_id::text, true);
  perform set_config('app.audit_actor_name', v_actor.login, true);
  perform set_config('app.audit_reason', v_reason, true);
  perform set_config('app.audit_action', 'corrected', true);

  update public.inspections set
    overall_status = v_overall,
    medical_status = v_med_status,
    mechanic_status = v_mech_status,
    breathalyzer_value = case when v_needs_med then (v_med->>'alcohol')::numeric else breathalyzer_value end,
    blood_pressure_systolic = case when v_needs_med then (v_med->>'systolic')::integer else blood_pressure_systolic end,
    blood_pressure_diastolic = case when v_needs_med then (v_med->>'diastolic')::integer else blood_pressure_diastolic end,
    drug_intoxication = case when v_needs_med then (v_med->>'drug')::boolean else drug_intoxication end,
    mechanic_issues = case when v_needs_mech then v_issues else mechanic_issues end
  where id = v_item.id
  returning * into v_result;

  return jsonb_build_object(
    'id', v_result.id,
    'version', v_result.version,
    'overall_status', v_result.overall_status,
    'medical_status', v_result.medical_status,
    'mechanic_status', v_result.mechanic_status
  );
end;
$$;

-- Annul an inspection and refund every related charge with separate
-- corrective transactions. Original charges stay untouched.
create or replace function public.annul_inspection(
  p_inspection_id bigint,
  p_expected_version integer,
  p_actor_id bigint,
  p_reason text
) returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_actor public.users%rowtype;
  v_item public.inspections%rowtype;
  v_result public.inspections%rowtype;
  v_reason text := btrim(coalesce(p_reason, ''));
  v_charge public.customer_balance_transactions%rowtype;
  v_refund numeric;
  v_refund_count integer := 0;
  v_refund_total numeric := 0;
  v_balance numeric;
  v_desc text;
  v_now timestamptz := now();
begin
  select * into v_actor from public.users where id = p_actor_id and role = 'admin';
  if not found then raise exception 'Недостаточно прав' using errcode = 'PT403'; end if;

  select * into v_item from public.inspections where id = p_inspection_id for update;
  if not found then raise exception 'Осмотр не найден' using errcode = 'PT404'; end if;

  if v_item.version <> coalesce(p_expected_version, -1) then
    raise exception 'Осмотр уже обработан другим сотрудником' using errcode = 'PT409';
  end if;
  if v_item.overall_status = 'Аннулирован' then
    raise exception 'Осмотр уже аннулирован' using errcode = 'PT409';
  end if;
  if length(v_reason) < 3 then
    raise exception 'Укажите причину аннулирования' using errcode = 'PT422';
  end if;

  perform set_config('app.audit_actor_id', p_actor_id::text, true);
  perform set_config('app.audit_actor_name', v_actor.login, true);
  perform set_config('app.audit_reason', v_reason, true);
  perform set_config('app.audit_action', 'annulled', true);

  update public.inspections set
    overall_status = 'Аннулирован',
    annulled_at = v_now,
    annulled_reason = v_reason,
    annulled_by = p_actor_id,
    annulled_by_name = v_actor.login,
    completed_at = coalesce(completed_at, v_now),
    summon = false,
    summon_acknowledged = false,
    medical_status = case when medical_status in ('Ожидание', 'Явиться') then 'Аннулирован' else medical_status end,
    mechanic_status = case when mechanic_status in ('Ожидание', 'Явиться') then 'Аннулирован' else mechanic_status end
  where id = v_item.id
  returning * into v_result;

  for v_charge in
    select t.* from public.customer_balance_transactions t
     where t.inspection_id = v_item.id
       and t.type = 'inspection'
       and t.amount < 0
       and not exists (
         select 1 from public.customer_balance_transactions r
          where r.reverses_transaction_id = t.id
       )
     order by t.id
       for update
  loop
    v_refund := -v_charge.amount;
    update public.customers set balance = balance + v_refund
     where id = v_charge.customer_id
     returning balance into v_balance;
    if not found then raise exception 'Заказчик не найден'; end if;

    v_desc := 'Возврат: ' || coalesce(v_charge.description, 'списание за осмотр')
              || ' — аннулирование осмотра №' || v_item.id;
    insert into public.customer_balance_transactions (
      customer_id, amount, type, description, inspection_id, balance_after,
      driver_id, driver_name, driver_car_brand, driver_car_number,
      billed_point_id, billed_point_name, billed_component, reverses_transaction_id
    ) values (
      v_charge.customer_id, v_refund, 'inspection', v_desc, v_item.id, v_balance,
      v_charge.driver_id, v_charge.driver_name, v_charge.driver_car_brand, v_charge.driver_car_number,
      v_charge.billed_point_id, v_charge.billed_point_name, v_charge.billed_component, v_charge.id
    );
    v_refund_count := v_refund_count + 1;
    v_refund_total := v_refund_total + v_refund;
  end loop;

  if v_refund_count > 0 then
    insert into public.inspection_events (
      inspection_id, action, reason, actor_id, actor_name, details
    ) values (
      v_item.id, 'refund_created', v_reason, p_actor_id, v_actor.login,
      jsonb_build_object('refund_count', v_refund_count, 'refund_total', v_refund_total)
    );
  end if;

  return jsonb_build_object(
    'id', v_result.id,
    'version', v_result.version,
    'overall_status', v_result.overall_status,
    'annulled_at', v_result.annulled_at,
    'refund_count', v_refund_count,
    'refund_total', v_refund_total
  );
end;
$$;

-- Create a fresh request for a repeat inspection.
create or replace function public.repeat_inspection(
  p_inspection_id bigint,
  p_actor_id bigint
) returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_actor public.users%rowtype;
  v_item public.inspections%rowtype;
  v_driver public.drivers%rowtype;
  v_active_id bigint;
  v_new public.inspections%rowtype;
  v_scope text;
  v_point_id bigint;
begin
  select * into v_actor from public.users where id = p_actor_id and role = 'admin';
  if not found then raise exception 'Недостаточно прав' using errcode = 'PT403'; end if;

  select * into v_item from public.inspections where id = p_inspection_id for update;
  if not found then raise exception 'Осмотр не найден' using errcode = 'PT404'; end if;

  if v_item.driver_id is null then
    raise exception 'Водитель осмотра не найден' using errcode = 'PT404';
  end if;
  select * into v_driver from public.drivers where id = v_item.driver_id;
  if not found then raise exception 'Водитель осмотра не найден' using errcode = 'PT404'; end if;

  if v_item.completed_at is null and v_item.overall_status in ('Ожидание', 'Явиться') then
    raise exception 'Осмотр ещё не завершён' using errcode = 'PT409';
  end if;

  select id into v_active_id from public.inspections
   where driver_id = v_driver.id and completed_at is null
   limit 1;
  if v_active_id is not null then
    raise exception 'У водителя уже есть активная заявка №%', v_active_id using errcode = 'PT409';
  end if;

  v_scope := coalesce(v_driver.inspection_scope, 'both');
  v_point_id := coalesce(v_item.inspection_point_id, v_driver.inspection_point_id);

  perform set_config('app.audit_actor_id', p_actor_id::text, true);
  perform set_config('app.audit_actor_name', v_actor.login, true);
  perform set_config('app.audit_reason', 'Повторный осмотр', true);
  perform set_config('app.audit_action', '', true);

  begin
    insert into public.inspections (
      driver_id, inspection_point_id, inspection_scope, requested_at,
      overall_status, medical_status, mechanic_status, repeat_of_inspection_id
    ) values (
      v_driver.id, v_point_id, v_scope, now(),
      'Ожидание',
      case when v_scope in ('medical', 'both') then 'Ожидание' else 'Не требуется' end,
      case when v_scope in ('mechanic', 'both') then 'Ожидание' else 'Не требуется' end,
      v_item.id
    ) returning * into v_new;
  exception when unique_violation then
    raise exception 'У водителя уже есть активная заявка' using errcode = 'PT409';
  end;

  insert into public.inspection_events (
    inspection_id, action, reason, actor_id, actor_name, details
  ) values (
    v_item.id, 'repeat_created', 'Повторный осмотр', p_actor_id, v_actor.login,
    jsonb_build_object('new_inspection_id', v_new.id)
  );

  return jsonb_build_object(
    'id', v_new.id,
    'version', v_new.version,
    'overall_status', v_new.overall_status,
    'repeat_of_inspection_id', v_item.id
  );
end;
$$;

-- Summon a driver to the inspection point with version checking.
create or replace function public.summon_inspection(
  p_inspection_id bigint,
  p_expected_version integer,
  p_actor_id bigint
) returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_actor public.users%rowtype;
  v_item public.inspections%rowtype;
  v_result public.inspections%rowtype;
  v_point_id bigint;
begin
  select * into v_actor from public.users where id = p_actor_id and role = 'admin';
  if not found then raise exception 'Недостаточно прав' using errcode = 'PT403'; end if;

  select * into v_item from public.inspections where id = p_inspection_id for update;
  if not found then raise exception 'Осмотр не найден' using errcode = 'PT404'; end if;
  if v_item.version <> coalesce(p_expected_version, -1) then
    raise exception 'Осмотр уже обработан другим сотрудником' using errcode = 'PT409';
  end if;
  if v_item.overall_status in ('Аннулирован', 'Просрочен') or v_item.completed_at is not null then
    raise exception 'Осмотр уже завершён или недоступен' using errcode = 'PT409';
  end if;
  if v_item.overall_status <> 'Ожидание' then
    raise exception 'Вызов доступен только для заявки в ожидании' using errcode = 'PT409';
  end if;
  if coalesce(v_item.requested_at, v_item.created_at) <= now() - interval '12 hours' then
    raise exception 'Срок действия заявки истёк' using errcode = 'PT409';
  end if;

  v_point_id := v_actor.inspection_point_id;
  if v_point_id is null then
    raise exception 'У администратора не назначен пункт осмотра' using errcode = 'PT422';
  end if;
  if not exists (select 1 from public.inspection_points where id = v_point_id) then
    raise exception 'Пункт осмотра не найден' using errcode = 'PT404';
  end if;

  perform set_config('app.audit_actor_id', p_actor_id::text, true);
  perform set_config('app.audit_actor_name', v_actor.login, true);
  perform set_config('app.audit_reason', 'Вызов на пункт', true);
  perform set_config('app.audit_action', 'status_changed', true);

  update public.inspections set
    inspection_point_id = v_point_id,
    overall_status = 'Явиться',
    medical_status = case when inspection_scope = 'mechanic' then 'Не требуется' else 'Явиться' end,
    mechanic_status = case when inspection_scope = 'medical' then 'Не требуется' else 'Явиться' end,
    summon = true,
    summon_acknowledged = false
  where id = v_item.id
  returning * into v_result;

  return jsonb_build_object(
    'id', v_result.id,
    'version', v_result.version,
    'overall_status', v_result.overall_status
  );
end;
$$;

revoke all on function public.inspection_examiner(text) from public, anon, authenticated;
revoke all on function public.validate_inspection_medical(jsonb) from public, anon, authenticated;
revoke all on function public.validate_inspection_mechanic(jsonb) from public, anon, authenticated;
revoke all on function public.complete_inspection(bigint, integer, bigint, jsonb, jsonb) from public, anon, authenticated;
revoke all on function public.correct_inspection(bigint, integer, bigint, text, jsonb, jsonb) from public, anon, authenticated;
revoke all on function public.annul_inspection(bigint, integer, bigint, text) from public, anon, authenticated;
revoke all on function public.repeat_inspection(bigint, bigint) from public, anon, authenticated;
revoke all on function public.summon_inspection(bigint, integer, bigint) from public, anon, authenticated;

grant execute on function public.complete_inspection(bigint, integer, bigint, jsonb, jsonb) to service_role;
grant execute on function public.correct_inspection(bigint, integer, bigint, text, jsonb, jsonb) to service_role;
grant execute on function public.annul_inspection(bigint, integer, bigint, text) to service_role;
grant execute on function public.repeat_inspection(bigint, bigint) to service_role;
grant execute on function public.summon_inspection(bigint, integer, bigint) to service_role;

-- Hardening for the inspection lifecycle:
-- * mark atomic completion as its own audit action,
-- * do not bump the optimistic-lock version on a driver's delivery
--   acknowledgement (no business data changed),
-- * block TRUNCATE as well as DELETE,
-- * close direct client writes on inspections so every change goes through
--   the versioned RPCs.

create or replace function public.bump_inspection_version()
returns trigger language plpgsql set search_path = '' as $$
begin
  if (to_jsonb(new) - 'version' - 'updated_at' - 'summon_acknowledged')
     is not distinct from
     (to_jsonb(old) - 'version' - 'updated_at' - 'summon_acknowledged') then
    new.version := old.version;
    new.updated_at := old.updated_at;
    return new;
  end if;
  new.version := old.version + 1;
  new.updated_at := now();
  return new;
end;
$$;

drop trigger if exists trg_prevent_inspection_truncate on public.inspections;
create trigger trg_prevent_inspection_truncate
  before truncate on public.inspections
  for each statement execute function public.prevent_inspection_delete();

drop policy if exists "Разрешить создание осмотров" on public.inspections;
drop policy if exists "Allow all updates" on public.inspections;
drop policy if exists "Разрешить обновление осмотров" on public.inspections;
revoke insert, update, delete, truncate on table public.inspections from anon, authenticated;
grant select on table public.inspections to anon, authenticated;
grant select on table public.inspection_events to service_role;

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
  perform set_config('app.audit_action', 'completed', true);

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

revoke all on function public.complete_inspection(bigint, integer, bigint, jsonb, jsonb) from public, anon, authenticated;
grant execute on function public.complete_inspection(bigint, integer, bigint, jsonb, jsonb) to service_role;

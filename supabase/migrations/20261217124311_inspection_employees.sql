-- Employee accounts (medics and mechanics) attached to an inspection point.
-- Each employee performs only their own stage of an inspection; both stages
-- of an inspection must be performed by employees of the same inspection point.

create or replace function public.create_employee(
  p_actor_id bigint,
  p_login text,
  p_password_hash text,
  p_role text,
  p_point_id bigint
)
returns jsonb
language plpgsql
security definer
set search_path to ''
as $function$
declare
  v_actor public.users%rowtype;
  v_employee public.users%rowtype;
  v_login text := btrim(coalesce(p_login, ''));
  v_role text := btrim(coalesce(p_role, ''));
begin
  select * into v_actor
  from public.users
  where id = p_actor_id and role = 'admin';

  if not found then
    raise exception 'Недостаточно прав' using errcode = 'PT403';
  end if;

  if v_role not in ('medic', 'mechanic') then
    raise exception 'Укажите роль сотрудника: медик или механик' using errcode = 'PT422';
  end if;

  if length(v_login) < 3 or length(v_login) > 50 or v_login ~ '\s' then
    raise exception 'Логин должен содержать от 3 до 50 символов без пробелов' using errcode = 'PT422';
  end if;

  if p_password_hash is null or left(p_password_hash, 4) not in ('$2a$', '$2b$', '$2y$') then
    raise exception 'Ожидался bcrypt password_hash' using errcode = 'PT422';
  end if;

  if p_point_id is null or not exists (
    select 1 from public.inspection_points
    where id = p_point_id and deleted_at is null
  ) then
    raise exception 'Пункт осмотра не найден' using errcode = 'PT422';
  end if;

  if exists (select 1 from public.users where lower(login) = lower(v_login)) then
    raise exception 'Пользователь с логином % уже существует', v_login using errcode = 'PT409';
  end if;

  insert into public.users (login, password_hash, role, inspection_point_id)
  values (v_login, p_password_hash, v_role, p_point_id)
  returning * into v_employee;

  return jsonb_build_object(
    'id', v_employee.id,
    'login', v_employee.login,
    'role', v_employee.role,
    'inspection_point_id', v_employee.inspection_point_id
  );
exception when unique_violation then
  raise exception 'Пользователь с логином % уже существует', v_login using errcode = 'PT409';
end;
$function$;

create or replace function public.update_employee(
  p_actor_id bigint,
  p_employee_id bigint,
  p_login text,
  p_role text,
  p_point_id bigint,
  p_password_hash text default null
)
returns jsonb
language plpgsql
security definer
set search_path to ''
as $function$
declare
  v_actor public.users%rowtype;
  v_employee public.users%rowtype;
  v_login text := btrim(coalesce(p_login, ''));
  v_role text := btrim(coalesce(p_role, ''));
begin
  select * into v_actor
  from public.users
  where id = p_actor_id and role = 'admin';

  if not found then
    raise exception 'Недостаточно прав' using errcode = 'PT403';
  end if;

  select * into v_employee
  from public.users
  where id = p_employee_id and role in ('medic', 'mechanic')
  for update;

  if not found then
    raise exception 'Сотрудник не найден' using errcode = 'PT404';
  end if;

  if v_role not in ('medic', 'mechanic') then
    raise exception 'Укажите роль сотрудника: медик или механик' using errcode = 'PT422';
  end if;

  if length(v_login) < 3 or length(v_login) > 50 or v_login ~ '\s' then
    raise exception 'Логин должен содержать от 3 до 50 символов без пробелов' using errcode = 'PT422';
  end if;

  if p_password_hash is not null
     and left(p_password_hash, 4) not in ('$2a$', '$2b$', '$2y$') then
    raise exception 'Ожидался bcrypt password_hash' using errcode = 'PT422';
  end if;

  if p_point_id is null or not exists (
    select 1 from public.inspection_points
    where id = p_point_id and deleted_at is null
  ) then
    raise exception 'Пункт осмотра не найден' using errcode = 'PT422';
  end if;

  if exists (
    select 1 from public.users
    where lower(login) = lower(v_login) and id <> p_employee_id
  ) then
    raise exception 'Пользователь с логином % уже существует', v_login using errcode = 'PT409';
  end if;

  update public.users
  set login = v_login,
      role = v_role,
      inspection_point_id = p_point_id,
      password_hash = coalesce(p_password_hash, password_hash)
  where id = p_employee_id
  returning * into v_employee;

  -- A password reset must invalidate every existing session of the employee.
  if p_password_hash is not null then
    update public.auth_sessions
    set revoked_at = now()
    where user_id = p_employee_id and revoked_at is null;
  end if;

  return jsonb_build_object(
    'id', v_employee.id,
    'login', v_employee.login,
    'role', v_employee.role,
    'inspection_point_id', v_employee.inspection_point_id
  );
exception when unique_violation then
  raise exception 'Пользователь с логином % уже существует', v_login using errcode = 'PT409';
end;
$function$;

create or replace function public.delete_employee(
  p_actor_id bigint,
  p_employee_id bigint
)
returns jsonb
language plpgsql
security definer
set search_path to ''
as $function$
declare
  v_actor public.users%rowtype;
  v_employee public.users%rowtype;
begin
  select * into v_actor
  from public.users
  where id = p_actor_id and role = 'admin';

  if not found then
    raise exception 'Недостаточно прав' using errcode = 'PT403';
  end if;

  select * into v_employee
  from public.users
  where id = p_employee_id and role in ('medic', 'mechanic')
  for update;

  if not found then
    raise exception 'Сотрудник не найден' using errcode = 'PT404';
  end if;

  -- ON DELETE SET NULL unlinks the employee from historical inspections and
  -- fires the inspection audit trigger. Attribute those events to the
  -- administrator, not to the deleted account or a stale audit context.
  perform set_config('app.audit_actor_id', p_actor_id::text, true);
  perform set_config('app.audit_actor_name', v_actor.login, true);
  perform set_config('app.audit_reason', 'Сотрудник удалён', true);
  perform set_config('app.audit_action', 'employee_deleted', true);

  delete from public.users where id = p_employee_id;

  return jsonb_build_object('ok', true, 'id', p_employee_id);
end;
$function$;

-- Completes a single stage of an inspection. Medics may complete only the
-- medical stage and mechanics only the technical stage of inspections that
-- belong to their inspection point. Administrators may complete either stage.
create or replace function public.complete_inspection_stage(
  p_inspection_id bigint,
  p_expected_version integer,
  p_actor_id bigint,
  p_component text,
  p_payload jsonb
)
returns jsonb
language plpgsql
security definer
set search_path to ''
as $function$
declare
  v_actor public.users%rowtype;
  v_item public.inspections%rowtype;
  v_point public.inspection_points%rowtype;
  v_component text := btrim(coalesce(p_component, ''));
  v_driver_point_id bigint;
  v_point_id bigint;
  v_needs_med boolean;
  v_needs_mech boolean;
  v_actor_is_staff boolean := false;
  v_med jsonb;
  v_mech jsonb;
  v_issues text[];
  v_examiner jsonb;
  v_new_med_status text;
  v_new_mech_status text;
  v_overall text;
  v_completed_at timestamptz;
  v_summon boolean;
  v_summon_acknowledged boolean;
  v_now timestamptz := now();
  v_result public.inspections%rowtype;
begin
  select * into v_actor from public.users where id = p_actor_id;
  if not found then
    raise exception 'Недостаточно прав' using errcode = 'PT403';
  end if;

  if v_component not in ('medical', 'mechanic') then
    raise exception 'Неизвестный этап осмотра' using errcode = 'PT422';
  end if;

  if v_actor.role = 'medic' then
    if v_component <> 'medical' then
      raise exception 'Медик может проводить только медицинский осмотр' using errcode = 'PT403';
    end if;
    v_actor_is_staff := true;
  elsif v_actor.role = 'mechanic' then
    if v_component <> 'mechanic' then
      raise exception 'Механик может проводить только технический осмотр' using errcode = 'PT403';
    end if;
    v_actor_is_staff := true;
  elsif v_actor.role <> 'admin' then
    raise exception 'Недостаточно прав' using errcode = 'PT403';
  end if;

  if v_actor_is_staff then
    if v_actor.inspection_point_id is null then
      raise exception 'Учётная запись не привязана к пункту осмотра' using errcode = 'PT403';
    end if;
    select * into v_point
    from public.inspection_points
    where id = v_actor.inspection_point_id and deleted_at is null;
    if not found then
      raise exception 'Пункт осмотра недоступен' using errcode = 'PT403';
    end if;
  end if;

  select * into v_item from public.inspections where id = p_inspection_id for update;
  if not found then
    raise exception 'Осмотр не найден' using errcode = 'PT404';
  end if;

  if v_item.version <> coalesce(p_expected_version, -1) then
    raise exception 'Осмотр уже обработан другим сотрудником' using errcode = 'PT409';
  end if;
  if v_item.overall_status = 'Аннулирован' then
    raise exception 'Осмотр аннулирован' using errcode = 'PT409';
  end if;
  if v_item.overall_status = 'Просрочен'
     or (v_item.overall_status = 'Ожидание'
         and coalesce(v_item.requested_at, v_item.created_at) <= v_now - interval '12 hours') then
    raise exception 'Срок действия заявки истёк' using errcode = 'PT409';
  end if;
  if v_item.overall_status not in ('Ожидание', 'Явиться') or v_item.completed_at is not null then
    raise exception 'Осмотр уже завершён' using errcode = 'PT409';
  end if;

  select d.inspection_point_id into v_driver_point_id
  from public.drivers d where d.id = v_item.driver_id;

  v_point_id := coalesce(v_item.inspection_point_id, v_driver_point_id);
  if v_point_id is null then
    raise exception 'Не назначен пункт осмотра' using errcode = 'PT422';
  end if;
  select * into v_point from public.inspection_points where id = v_point_id;
  if not found then
    raise exception 'Пункт осмотра не найден' using errcode = 'PT422';
  end if;

  if v_actor_is_staff and v_point_id <> v_actor.inspection_point_id then
    raise exception 'Осмотр назначен на другой пункт осмотра' using errcode = 'PT403';
  end if;

  v_needs_med := v_item.inspection_scope in ('medical', 'both');
  v_needs_mech := v_item.inspection_scope in ('mechanic', 'both');

  if v_component = 'medical' and not v_needs_med then
    raise exception 'Медицинский осмотр для этой заявки не требуется' using errcode = 'PT422';
  end if;
  if v_component = 'mechanic' and not v_needs_mech then
    raise exception 'Технический осмотр для этой заявки не требуется' using errcode = 'PT422';
  end if;

  v_new_med_status := v_item.medical_status;
  v_new_mech_status := v_item.mechanic_status;

  if v_component = 'medical' then
    if v_new_med_status in ('Допущен', 'Не допущен') then
      raise exception 'Медицинский осмотр уже выполнен' using errcode = 'PT409';
    end if;
    if v_new_med_status not in ('Ожидание', 'Явиться') then
      raise exception 'Медицинский осмотр недоступен для выполнения' using errcode = 'PT409';
    end if;
    v_med := public.validate_inspection_medical(p_payload);
    v_new_med_status := case when (v_med->>'ok')::boolean then 'Допущен' else 'Не допущен' end;
    v_examiner := case
      when v_actor_is_staff then jsonb_build_object('id', v_actor.id, 'name', v_actor.login)
      else public.inspection_examiner(v_point.medic_surname)
    end;
  else
    if v_new_mech_status in ('Допущен', 'Не допущен') then
      raise exception 'Технический осмотр уже выполнен' using errcode = 'PT409';
    end if;
    if v_new_mech_status not in ('Ожидание', 'Явиться') then
      raise exception 'Технический осмотр недоступен для выполнения' using errcode = 'PT409';
    end if;
    v_mech := public.validate_inspection_mechanic(p_payload);
    v_issues := array(select jsonb_array_elements_text(v_mech->'issues'));
    v_new_mech_status := case when (v_mech->>'ok')::boolean then 'Допущен' else 'Не допущен' end;
    v_examiner := case
      when v_actor_is_staff then jsonb_build_object('id', v_actor.id, 'name', v_actor.login)
      else public.inspection_examiner(v_point.mechanic_surname)
    end;
  end if;

  if (not v_needs_med or v_new_med_status in ('Допущен', 'Не допущен'))
     and (not v_needs_mech or v_new_mech_status in ('Допущен', 'Не допущен')) then
    v_overall := case
      when v_new_med_status in ('Допущен', 'Не требуется')
       and v_new_mech_status in ('Допущен', 'Не требуется') then 'Допущен'
      else 'Не допущен'
    end;
    v_completed_at := v_now;
    v_summon := false;
    v_summon_acknowledged := false;
  else
    v_overall := v_item.overall_status;
    v_completed_at := null;
    v_summon := v_item.summon;
    v_summon_acknowledged := v_item.summon_acknowledged;
  end if;

  perform set_config('app.audit_actor_id', p_actor_id::text, true);
  perform set_config('app.audit_actor_name', v_actor.login, true);
  perform set_config('app.audit_reason', '', true);
  perform set_config(
    'app.audit_action',
    case when v_component = 'medical' then 'medical_completed' else 'mechanic_completed' end,
    true
  );

  if v_component = 'medical' then
    update public.inspections set
      inspection_point_id = v_point_id,
      overall_status = v_overall,
      medical_status = v_new_med_status,
      mechanic_status = v_new_mech_status,
      medical_date = v_now,
      breathalyzer_value = (v_med->>'alcohol')::numeric,
      blood_pressure_systolic = (v_med->>'systolic')::integer,
      blood_pressure_diastolic = (v_med->>'diastolic')::integer,
      drug_intoxication = (v_med->>'drug')::boolean,
      medical_examiner_id = (v_examiner->>'id')::bigint,
      medical_examiner_name = v_examiner->>'name',
      completed_at = v_completed_at,
      summon = v_summon,
      summon_acknowledged = v_summon_acknowledged
    where id = v_item.id
    returning * into v_result;
  else
    update public.inspections set
      inspection_point_id = v_point_id,
      overall_status = v_overall,
      medical_status = v_new_med_status,
      mechanic_status = v_new_mech_status,
      mechanic_date = v_now,
      mechanic_issues = v_issues,
      mechanic_examiner_id = (v_examiner->>'id')::bigint,
      mechanic_examiner_name = v_examiner->>'name',
      completed_at = v_completed_at,
      summon = v_summon,
      summon_acknowledged = v_summon_acknowledged
    where id = v_item.id
    returning * into v_result;
  end if;

  return jsonb_build_object(
    'id', v_result.id,
    'version', v_result.version,
    'overall_status', v_result.overall_status,
    'medical_status', v_result.medical_status,
    'mechanic_status', v_result.mechanic_status,
    'completed_at', v_result.completed_at,
    'component', v_component
  );
end;
$function$;

-- Administrator completion keeps stages that were already performed by
-- employees intact and fills only the remaining stages.
create or replace function public.complete_inspection(
  p_inspection_id bigint,
  p_expected_version integer,
  p_actor_id bigint,
  p_medical jsonb default null,
  p_mechanic jsonb default null
)
returns jsonb
language plpgsql
security definer
set search_path to ''
as $function$
declare
  v_actor public.users%rowtype;
  v_item public.inspections%rowtype;
  v_point public.inspection_points%rowtype;
  v_med jsonb;
  v_mech jsonb;
  v_issues text[];
  v_examiner jsonb;
  v_needs_med boolean;
  v_needs_mech boolean;
  v_new_med_status text;
  v_new_mech_status text;
  v_med_date timestamptz;
  v_mech_date timestamptz;
  v_alc numeric;
  v_sys integer;
  v_dia integer;
  v_drug boolean;
  v_med_examiner_id bigint;
  v_med_examiner_name text;
  v_mech_examiner_id bigint;
  v_mech_examiner_name text;
  v_overall text;
  v_point_id bigint;
  v_now timestamptz := now();
  v_result public.inspections%rowtype;
begin
  select * into v_actor from public.users where id = p_actor_id and role = 'admin';
  if not found then
    raise exception 'Недостаточно прав' using errcode = 'PT403';
  end if;

  select * into v_item from public.inspections where id = p_inspection_id for update;
  if not found then
    raise exception 'Осмотр не найден' using errcode = 'PT404';
  end if;

  if v_item.version <> coalesce(p_expected_version, -1) then
    raise exception 'Осмотр уже обработан другим сотрудником' using errcode = 'PT409';
  end if;
  if v_item.overall_status = 'Аннулирован' then
    raise exception 'Осмотр аннулирован' using errcode = 'PT409';
  end if;
  if v_item.overall_status = 'Просрочен'
     or (v_item.overall_status = 'Ожидание'
         and coalesce(v_item.requested_at, v_item.created_at) <= v_now - interval '12 hours') then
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
    if v_item.medical_status in ('Допущен', 'Не допущен') then
      v_new_med_status := v_item.medical_status;
      v_med_date := v_item.medical_date;
      v_alc := v_item.breathalyzer_value;
      v_sys := v_item.blood_pressure_systolic;
      v_dia := v_item.blood_pressure_diastolic;
      v_drug := v_item.drug_intoxication;
      v_med_examiner_id := v_item.medical_examiner_id;
      v_med_examiner_name := v_item.medical_examiner_name;
    elsif v_item.medical_status in ('Ожидание', 'Явиться') then
      v_med := public.validate_inspection_medical(p_medical);
      v_new_med_status := case when (v_med->>'ok')::boolean then 'Допущен' else 'Не допущен' end;
      v_med_date := v_now;
      v_alc := (v_med->>'alcohol')::numeric;
      v_sys := (v_med->>'systolic')::integer;
      v_dia := (v_med->>'diastolic')::integer;
      v_drug := (v_med->>'drug')::boolean;
      v_examiner := public.inspection_examiner(v_point.medic_surname);
      v_med_examiner_id := (v_examiner->>'id')::bigint;
      v_med_examiner_name := v_examiner->>'name';
    else
      raise exception 'Медицинский осмотр недоступен для выполнения' using errcode = 'PT409';
    end if;
  else
    v_new_med_status := 'Не требуется';
  end if;

  if v_needs_mech then
    if v_item.mechanic_status in ('Допущен', 'Не допущен') then
      v_new_mech_status := v_item.mechanic_status;
      v_mech_date := v_item.mechanic_date;
      v_issues := v_item.mechanic_issues;
      v_mech_examiner_id := v_item.mechanic_examiner_id;
      v_mech_examiner_name := v_item.mechanic_examiner_name;
    elsif v_item.mechanic_status in ('Ожидание', 'Явиться') then
      v_mech := public.validate_inspection_mechanic(p_mechanic);
      v_new_mech_status := case when (v_mech->>'ok')::boolean then 'Допущен' else 'Не допущен' end;
      v_mech_date := v_now;
      v_issues := array(select jsonb_array_elements_text(v_mech->'issues'));
      v_examiner := public.inspection_examiner(v_point.mechanic_surname);
      v_mech_examiner_id := (v_examiner->>'id')::bigint;
      v_mech_examiner_name := v_examiner->>'name';
    else
      raise exception 'Технический осмотр недоступен для выполнения' using errcode = 'PT409';
    end if;
  else
    v_new_mech_status := 'Не требуется';
  end if;

  v_overall := case
    when v_new_med_status in ('Допущен', 'Не требуется')
     and v_new_mech_status in ('Допущен', 'Не требуется') then 'Допущен'
    else 'Не допущен'
  end;

  perform set_config('app.audit_actor_id', p_actor_id::text, true);
  perform set_config('app.audit_actor_name', v_actor.login, true);
  perform set_config('app.audit_reason', '', true);
  perform set_config('app.audit_action', 'completed', true);

  update public.inspections set
    inspection_point_id = v_point_id,
    overall_status = v_overall,
    medical_status = v_new_med_status,
    mechanic_status = v_new_mech_status,
    medical_date = v_med_date,
    mechanic_date = v_mech_date,
    breathalyzer_value = v_alc,
    blood_pressure_systolic = v_sys,
    blood_pressure_diastolic = v_dia,
    drug_intoxication = v_drug,
    mechanic_issues = v_issues,
    medical_examiner_id = v_med_examiner_id,
    medical_examiner_name = v_med_examiner_name,
    mechanic_examiner_id = v_mech_examiner_id,
    mechanic_examiner_name = v_mech_examiner_name,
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
$function$;

-- Summoning must not overwrite a stage that has already been completed and
-- must not move a partially completed inspection to another inspection point.
create or replace function public.summon_inspection(
  p_inspection_id bigint,
  p_expected_version integer,
  p_actor_id bigint
)
returns jsonb
language plpgsql
security definer
set search_path to ''
as $function$
declare
  v_actor public.users%rowtype;
  v_item public.inspections%rowtype;
  v_result public.inspections%rowtype;
  v_point_id bigint;
  v_current_point_id bigint;
  v_has_final_stage boolean;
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
  if not exists (
    select 1 from public.inspection_points
    where id = v_point_id and deleted_at is null
  ) then
    raise exception 'Пункт осмотра не найден' using errcode = 'PT404';
  end if;

  v_has_final_stage := v_item.medical_status in ('Допущен', 'Не допущен')
    or v_item.mechanic_status in ('Допущен', 'Не допущен');

  if v_has_final_stage then
    select coalesce(v_item.inspection_point_id, d.inspection_point_id) into v_current_point_id
    from public.drivers d where d.id = v_item.driver_id;
    if v_current_point_id is distinct from v_point_id then
      raise exception 'Осмотр уже начат на другом пункте осмотра' using errcode = 'PT409';
    end if;
  end if;

  perform set_config('app.audit_actor_id', p_actor_id::text, true);
  perform set_config('app.audit_actor_name', v_actor.login, true);
  perform set_config('app.audit_reason', 'Вызов на пункт', true);
  perform set_config('app.audit_action', 'status_changed', true);

  update public.inspections set
    inspection_point_id = case when v_has_final_stage then inspection_point_id else v_point_id end,
    overall_status = 'Явиться',
    medical_status = case
      when inspection_scope = 'mechanic' then 'Не требуется'
      when medical_status in ('Допущен', 'Не допущен') then medical_status
      else 'Явиться'
    end,
    mechanic_status = case
      when inspection_scope = 'medical' then 'Не требуется'
      when mechanic_status in ('Допущен', 'Не допущен') then mechanic_status
      else 'Явиться'
    end,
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
$function$;

revoke all on function public.create_employee(bigint, text, text, text, bigint)
  from public, anon, authenticated;
revoke all on function public.update_employee(bigint, bigint, text, text, bigint, text)
  from public, anon, authenticated;
revoke all on function public.delete_employee(bigint, bigint)
  from public, anon, authenticated;
revoke all on function public.complete_inspection_stage(bigint, integer, bigint, text, jsonb)
  from public, anon, authenticated;

grant execute on function public.create_employee(bigint, text, text, text, bigint)
  to service_role;
grant execute on function public.update_employee(bigint, bigint, text, text, bigint, text)
  to service_role;
grant execute on function public.delete_employee(bigint, bigint)
  to service_role;
grant execute on function public.complete_inspection_stage(bigint, integer, bigint, text, jsonb)
  to service_role;

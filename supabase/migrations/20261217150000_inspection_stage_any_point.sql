-- While a summoned inspection ("Явиться") has no completed stages yet, any
-- active medic/mechanic may perform their own stage regardless of the point
-- the request was originally bound to. The inspection is then bound to the
-- employee's point, and the remaining stage must be performed at that same
-- point. Waiting requests ("Ожидание") still belong to their point.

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
  v_expected_point_id bigint;
  v_has_final_stage boolean;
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

  v_expected_point_id := coalesce(v_item.inspection_point_id, v_driver_point_id);
  v_has_final_stage := v_item.medical_status in ('Допущен', 'Не допущен')
    or v_item.mechanic_status in ('Допущен', 'Не допущен');

  if v_actor_is_staff then
    -- Waiting requests and inspections with an already completed stage are
    -- tied to a single inspection point. A summoned inspection without any
    -- completed stage may be accepted by an employee of any active point.
    if v_has_final_stage or v_item.overall_status <> 'Явиться' then
      if v_expected_point_id is not null
         and v_expected_point_id <> v_actor.inspection_point_id then
        raise exception 'Осмотр назначен на другой пункт осмотра' using errcode = 'PT403';
      end if;
    end if;
    v_point_id := v_actor.inspection_point_id;
  else
    v_point_id := v_expected_point_id;
    if v_point_id is null then
      raise exception 'Не назначен пункт осмотра' using errcode = 'PT422';
    end if;
    select * into v_point from public.inspection_points where id = v_point_id;
    if not found then
      raise exception 'Пункт осмотра не найден' using errcode = 'PT422';
    end if;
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

revoke all on function public.complete_inspection_stage(bigint, integer, bigint, text, jsonb)
  from public, anon, authenticated;
grant execute on function public.complete_inspection_stage(bigint, integer, bigint, text, jsonb)
  to service_role;

-- Inspection point management: soft deletion keeps historical inspections and
-- billing snapshots attached to the point that was actually used.

alter table public.inspection_points
  add column if not exists deleted_at timestamptz;

create or replace function public.create_inspection_point(
  p_actor_id bigint,
  p_name text,
  p_address text default '',
  p_medic_surname text default '',
  p_mechanic_surname text default '',
  p_medical_exam_price numeric default 0.90,
  p_mechanic_exam_price numeric default 0.90
)
returns jsonb
language plpgsql
security definer
set search_path to ''
as $function$
declare
  v_actor public.users%rowtype;
  v_point public.inspection_points%rowtype;
  v_name text := btrim(coalesce(p_name, ''));
  v_first_point_id bigint;
begin
  select * into v_actor
  from public.users
  where id = p_actor_id and role = 'admin';

  if not found then
    raise exception 'Недостаточно прав' using errcode = 'PT403';
  end if;

  if v_name = '' then
    raise exception 'Укажите название пункта осмотра' using errcode = 'PT422';
  end if;

  if p_medical_exam_price is null
     or p_mechanic_exam_price is null
     or p_medical_exam_price <= 0
     or p_mechanic_exam_price <= 0
     or p_medical_exam_price >= 100000000
     or p_mechanic_exam_price >= 100000000
     or p_medical_exam_price <> round(p_medical_exam_price, 2)
     or p_mechanic_exam_price <> round(p_mechanic_exam_price, 2) then
    raise exception 'Укажите оба тарифа от 0,01 до 99 999 999,99 BYN с точностью до копейки'
      using errcode = 'PT422';
  end if;

  insert into public.inspection_points (
    name, address, medic_surname, mechanic_surname,
    medical_exam_price, mechanic_exam_price
  ) values (
    v_name,
    btrim(coalesce(p_address, '')),
    btrim(coalesce(p_medic_surname, '')),
    btrim(coalesce(p_mechanic_surname, '')),
    p_medical_exam_price,
    p_mechanic_exam_price
  )
  returning * into v_point;

  -- An administrator without a usable point always defaults to the first
  -- active point. Creating the first point therefore assigns it immediately.
  if v_actor.inspection_point_id is null
     or not exists (
       select 1 from public.inspection_points
       where id = v_actor.inspection_point_id and deleted_at is null
     ) then
    select min(id) into v_first_point_id
    from public.inspection_points
    where deleted_at is null;

    update public.users
    set inspection_point_id = v_first_point_id
    where id = p_actor_id;
  end if;

  return to_jsonb(v_point);
end;
$function$;

create or replace function public.delete_inspection_point(
  p_point_id bigint,
  p_actor_id bigint
)
returns jsonb
language plpgsql
security definer
set search_path to ''
as $function$
declare
  v_actor public.users%rowtype;
  v_point public.inspection_points%rowtype;
  v_fallback_point_id bigint;
  v_drivers integer := 0;
  v_users integer := 0;
  v_inspections integer := 0;
begin
  select * into v_actor
  from public.users
  where id = p_actor_id and role = 'admin';

  if not found then
    raise exception 'Недостаточно прав' using errcode = 'PT403';
  end if;

  -- Serialize deletions so two administrators cannot remove the last points
  -- at the same time.
  perform pg_advisory_xact_lock(hashtext('inspection_point_management'));

  select * into v_point
  from public.inspection_points
  where id = p_point_id and deleted_at is null
  for update;

  if not found then
    raise exception 'Пункт осмотра не найден' using errcode = 'PT404';
  end if;

  select id into v_fallback_point_id
  from public.inspection_points
  where deleted_at is null and id <> p_point_id
  order by id
  limit 1;

  if v_fallback_point_id is null then
    raise exception 'Нельзя удалить единственный пункт осмотра' using errcode = 'PT409';
  end if;

  update public.drivers
  set inspection_point_id = v_fallback_point_id
  where inspection_point_id = p_point_id;
  get diagnostics v_drivers = row_count;

  update public.users
  set inspection_point_id = v_fallback_point_id
  where inspection_point_id = p_point_id;
  get diagnostics v_users = row_count;

  perform set_config('app.audit_actor_id', p_actor_id::text, true);
  perform set_config('app.audit_actor_name', v_actor.login, true);
  perform set_config('app.audit_reason', 'Пункт осмотра удалён', true);
  perform set_config('app.audit_action', '', true);

  -- Completed and annulled inspections keep their original point for history.
  update public.inspections
  set inspection_point_id = v_fallback_point_id
  where inspection_point_id = p_point_id
    and completed_at is null
    and annulled_at is null;
  get diagnostics v_inspections = row_count;

  update public.inspection_points
  set deleted_at = now(), updated_at = now()
  where id = p_point_id;

  return jsonb_build_object(
    'ok', true,
    'deleted_point_id', p_point_id,
    'fallback_point_id', v_fallback_point_id,
    'reassigned_drivers', v_drivers,
    'reassigned_users', v_users,
    'reassigned_inspections', v_inspections
  );
end;
$function$;

revoke all on function public.create_inspection_point(bigint, text, text, text, text, numeric, numeric)
  from public, anon, authenticated;
revoke all on function public.delete_inspection_point(bigint, bigint)
  from public, anon, authenticated;

grant execute on function public.create_inspection_point(bigint, text, text, text, text, numeric, numeric)
  to service_role;
grant execute on function public.delete_inspection_point(bigint, bigint)
  to service_role;

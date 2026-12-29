-- The inspection scope is fixed when requested. The payer and vehicle are fixed
-- when the first result is recorded, before either component is billed.
set local lock_timeout = '5s';

create or replace function public.sync_inspection_scope() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  select d.inspection_scope into new.inspection_scope from public.drivers d
  where d.id = new.driver_id for share;
  new.inspection_scope := coalesce(new.inspection_scope, 'both');
  if new.completed_at is null and new.overall_status in ('Ожидание', 'Явиться') then
    new.medical_status := case when new.inspection_scope = 'mechanic' then 'Не требуется'
      when new.medical_status in ('Допущен', 'Не допущен') then new.medical_status else new.overall_status end;
    new.mechanic_status := case when new.inspection_scope = 'medical' then 'Не требуется'
      when new.mechanic_status in ('Допущен', 'Не допущен') then new.mechanic_status else new.overall_status end;
  end if;
  return new;
end;
$$;

create or replace function public.guard_inspection_expiry() returns trigger
language plpgsql set search_path = '' as $$
begin
  if old.overall_status = 'Аннулирован' and new.overall_status is distinct from 'Аннулирован' then
    raise exception 'Осмотр аннулирован' using errcode = 'PT409';
  end if;
  if (old.overall_status = 'Просрочен' or (
        old.overall_status in ('Ожидание', 'Явиться') and old.completed_at is null
        and old.requested_at <= statement_timestamp() - interval '12 hours'))
     and coalesce(new.overall_status, '') not in ('Просрочен', 'Аннулирован') then
    raise exception 'Срок действия заявки истёк' using errcode = 'PT409';
  end if;
  if old.overall_status in ('Допущен', 'Не допущен') and old.completed_at is not null
     and new.overall_status in ('Ожидание', 'Явиться') then
    raise exception 'Нельзя вернуть завершённый осмотр в ожидание' using errcode = 'PT409';
  end if;
  if new.summon_acknowledged and not old.summon_acknowledged
     and (new.overall_status is distinct from 'Явиться' or not new.summon or new.completed_at is not null) then
    raise exception 'Вызов уже недоступен' using errcode = 'PT409';
  end if;
  return new;
end;
$$;

drop trigger guard_inspection_expiry on public.inspections;
create trigger guard_inspection_expiry before update of overall_status, medical_status, mechanic_status,
  summon, summon_acknowledged on public.inspections for each row execute function public.guard_inspection_expiry();

create index inspections_active_request_idx on public.inspections(requested_at) where completed_at is null;
create index inspections_driver_history_idx on public.inspections (driver_id, requested_at desc, id desc);

-- Hosted Supabase migrations run without superuser privileges. Custom settings
-- cannot be attached to function headers there; save and restore them at runtime.
create function inspection_history.set_audit_context(p_values text[]) returns text[]
language plpgsql security invoker set search_path = '' as $$
declare
  previous text[] := array[current_setting('app.audit_actor_id', true), current_setting('app.audit_actor_name', true),
                          current_setting('app.audit_reason', true), current_setting('app.audit_action', true)];
begin
  perform set_config('app.audit_actor_id', coalesce(p_values[1], ''), true);
  perform set_config('app.audit_actor_name', coalesce(p_values[2], ''), true);
  perform set_config('app.audit_reason', coalesce(p_values[3], ''), true);
  perform set_config('app.audit_action', coalesce(p_values[4], ''), true);
  return previous;
end;
$$;
revoke all on function inspection_history.set_audit_context(text[]) from public, anon, authenticated;
grant execute on function inspection_history.set_audit_context(text[]) to service_role;

-- NULL is used only by the scheduled sweep. A driver submitting a new request
-- or an administrator repeating one only needs to release that driver's slot.
create function public.expire_driver_inspections(p_driver_id bigint) returns void
language plpgsql security invoker set search_path = '' as $$
declare
  previous_audit text[] := inspection_history.set_audit_context(array['', '', 'Истёк срок заявки', 'status_changed']);
begin
  update public.inspections set
    overall_status = 'Просрочен', completed_at = requested_at + interval '12 hours',
    summon = false, summon_acknowledged = false,
    medical_status = case when inspection_scope = 'mechanic' then 'Не требуется'
      when medical_status in ('Ожидание', 'Явиться') then 'Просрочен' else medical_status end,
    mechanic_status = case when inspection_scope = 'medical' then 'Не требуется'
      when mechanic_status in ('Ожидание', 'Явиться') then 'Просрочен' else mechanic_status end
  where (p_driver_id is null or driver_id = p_driver_id) and completed_at is null
    and overall_status in ('Ожидание', 'Явиться') and requested_at <= statement_timestamp() - interval '12 hours';
  perform inspection_history.set_audit_context(previous_audit);
end;
$$;
revoke all on function public.expire_driver_inspections(bigint) from public, anon, authenticated;
grant execute on function public.expire_driver_inspections(bigint) to service_role;

create or replace function public.expire_waiting_inspections() returns void
language sql security invoker set search_path = '' as $$
  select public.expire_driver_inspections(null);
$$;

-- Release stale requests before normalizing the remaining open rows. Leave
-- completed historical decisions intact for an explicit, audited correction.
select public.expire_waiting_inspections();
update public.inspections set
  medical_status = case when inspection_scope = 'mechanic' then 'Не требуется' else medical_status end,
  mechanic_status = case when inspection_scope = 'medical' then 'Не требуется' else mechanic_status end
where completed_at is null and overall_status in ('Ожидание', 'Явиться')
  and requested_at > statement_timestamp() - interval '12 hours' and (
  (inspection_scope = 'mechanic' and medical_status is distinct from 'Не требуется') or
  (inspection_scope = 'medical' and mechanic_status is distinct from 'Не требуется'));

-- Repeating a historical inspection may pass the ID of a now archived point.
-- Prefer the driver's current point in that case, or leave the request open
-- for assignment. Never change the point of the historical inspection itself.
create or replace function public.set_inspection_point_from_driver() returns trigger
language plpgsql set search_path = '' as $$
begin
  if new.inspection_point_id is not null then
    perform 1 from public.inspection_points where id = new.inspection_point_id and deleted_at is null for share;
    if found then return new; end if;
    if new.repeat_of_inspection_id is null then
      raise exception 'Пункт осмотра недоступен' using errcode = 'PT422';
    end if;
  end if;
  select p.id into new.inspection_point_id from public.drivers d
  join public.inspection_points p on p.id = d.inspection_point_id and p.deleted_at is null
  where d.id = new.driver_id for share of p;
  return new;
end;
$$;

-- Recover open repeats made before this migration. If no current point exists,
-- the administrator or the first specialist can still assign an active one.
update public.inspections i set inspection_point_id = (
  select p.id from public.drivers d join public.inspection_points p on p.id = d.inspection_point_id
  where d.id = i.driver_id and p.deleted_at is null
)
where i.completed_at is null and i.medical_date is null and i.mechanic_date is null
  and i.overall_status in ('Ожидание', 'Явиться')
  and exists (select 1 from public.inspection_points p where p.id = i.inspection_point_id and p.deleted_at is not null);

-- Deleting a point moves its unstarted requests to a fallback. A request
-- already billed at this point must first be completed, annulled or expired.
create function inspection_history.keep_started_point() returns trigger
language plpgsql set search_path = '' as $$
begin
  raise exception 'Нельзя перенести начатый осмотр №%. Завершите или аннулируйте его перед удалением пункта', old.id
    using errcode = 'PT409';
end;
$$;
revoke all on function inspection_history.keep_started_point() from public, anon, authenticated;
create trigger keep_started_inspection_point before update of inspection_point_id on public.inspections
for each row when (old.completed_at is null and old.inspection_point_id is distinct from new.inspection_point_id
  and (old.medical_date is not null or old.mechanic_date is not null
       or old.medical_status in ('Допущен','Не допущен') or old.mechanic_status in ('Допущен','Не допущен')))
execute function inspection_history.keep_started_point();

-- Resolve the account, release an overdue slot and create a request in one
-- transaction. Nothing supplied by the browser determines the required stages.
create function public.driver_inspection_action(
  p_actor_id bigint, p_driver_id bigint, p_action text, p_inspection_id bigint default null
) returns jsonb language plpgsql security invoker set search_path = '' as $$
declare
  previous_audit text[] := inspection_history.set_audit_context(array['', '', '', '']);
  actor_login text;
  driver public.drivers%rowtype;
  item public.inspections%rowtype;
begin
  select login into actor_login from public.users where id = p_actor_id and role = 'driver';
  if not found then raise exception 'Недостаточно прав' using errcode = 'PT403'; end if;
  select * into driver from public.drivers where id = p_driver_id for share;
  if not found then raise exception 'Водитель не найден' using errcode = 'PT404'; end if;
  if (driver.user_id is not null and driver.user_id <> p_actor_id) or
     (driver.user_id is null and (driver.driver_id is distinct from actor_login or
       exists (select from public.drivers where user_id = p_actor_id))) then
    raise exception 'Недостаточно прав' using errcode = 'PT403';
  end if;

  if p_action = 'acknowledge' then
    update public.inspections set summon_acknowledged = true
    where id = p_inspection_id and driver_id = driver.id and overall_status = 'Явиться' and summon and completed_at is null;
    if not found then raise exception 'Вызов уже закрыт или не найден' using errcode = 'PT404'; end if;
    perform inspection_history.set_audit_context(previous_audit);
    return jsonb_build_object('ok', true);
  elsif p_action is distinct from 'create' then
    raise exception 'Неизвестное действие' using errcode = 'PT422';
  end if;

  perform public.expire_driver_inspections(driver.id);
  select * into item from public.inspections where driver_id = driver.id and completed_at is null;
  if found then
    perform inspection_history.set_audit_context(previous_audit);
    return jsonb_build_object('ok', false, 'error', 'У водителя уже есть активный осмотр',
                              'inspectionId', item.id, 'overall_status', item.overall_status);
  end if;
  -- Apply the same self-service rules as the dashboard, with the database clock.
  -- An administrator may still order a repeat using repeat_inspection.
  if least(driver.license_expiry, driver.medical_expiry, driver.tech_inspection_expiry, driver.insurance_expiry)
       < (statement_timestamp() at time zone 'Europe/Minsk')::date then
    raise exception 'Запрос недоступен: имеются просроченные документы' using errcode = 'PT422';
  end if;
  select * into item from public.inspections where driver_id = driver.id order by requested_at desc, id desc limit 1;
  if item.overall_status in ('Допущен','Не допущен') and item.completed_at > statement_timestamp() - interval '12 hours' then
    perform inspection_history.set_audit_context(previous_audit);
    return jsonb_build_object('ok', false, 'error', 'С последнего осмотра ещё не прошло 12 часов',
                              'inspectionId', item.id, 'overall_status', item.overall_status);
  end if;
  perform set_config('app.audit_actor_id', p_actor_id::text, true);
  perform set_config('app.audit_actor_name', actor_login, true);
  begin
    insert into public.inspections(driver_id) values (driver.id) returning * into item;
  exception when unique_violation then
    raise exception 'У водителя уже есть активный осмотр' using errcode = 'PT409';
  end;
  perform inspection_history.set_audit_context(previous_audit);
  return jsonb_build_object('ok', true, 'inspection', jsonb_build_object(
    'id', item.id, 'requested_at', item.requested_at, 'created_at', item.created_at,
    'inspection_scope', item.inspection_scope, 'overall_status', item.overall_status,
    'medical_status', item.medical_status, 'mechanic_status', item.mechanic_status));
end;
$$;
revoke all on function public.driver_inspection_action(bigint,bigint,text,bigint) from public, anon, authenticated;
grant execute on function public.driver_inspection_action(bigint,bigint,text,bigint) to service_role;

create or replace function public.repeat_inspection(p_inspection_id bigint, p_actor_id bigint) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  previous_audit text[] := inspection_history.set_audit_context(array['', '', '', '']);
  actor public.users%rowtype;
  source public.inspections%rowtype;
  active_id bigint;
  result public.inspections%rowtype;
begin
  select * into actor from public.users where id = p_actor_id and role = 'admin';
  if not found then raise exception 'Недостаточно прав' using errcode = 'PT403'; end if;
  select * into source from public.inspections where id = p_inspection_id for update;
  if not found then raise exception 'Осмотр не найден' using errcode = 'PT404'; end if;
  if source.driver_id is null then raise exception 'Водитель осмотра не найден' using errcode = 'PT404'; end if;
  perform public.expire_driver_inspections(source.driver_id);
  select id into active_id from public.inspections where driver_id = source.driver_id and completed_at is null;
  if active_id = source.id then
    raise exception 'Осмотр ещё не завершён' using errcode = 'PT409';
  elsif active_id is not null then
    raise exception 'У водителя уже есть активная заявка №%', active_id using errcode = 'PT409';
  end if;
  perform set_config('app.audit_actor_id', actor.id::text, true);
  perform set_config('app.audit_actor_name', actor.login, true);
  perform set_config('app.audit_reason', 'Повторный осмотр', true);
  perform set_config('app.audit_action', '', true);
  begin
    insert into public.inspections(driver_id, inspection_point_id, repeat_of_inspection_id)
    values (source.driver_id, source.inspection_point_id, source.id) returning * into result;
  exception when unique_violation then
    raise exception 'У водителя уже есть активная заявка' using errcode = 'PT409';
  end;
  insert into public.inspection_events(inspection_id, action, reason, actor_id, actor_name, details)
  values (source.id, 'repeat_created', 'Повторный осмотр', actor.id, actor.login,
          jsonb_build_object('new_inspection_id', result.id));
  perform inspection_history.set_audit_context(previous_audit);
  return jsonb_build_object('id', result.id, 'version', result.version, 'overall_status', result.overall_status,
                            'repeat_of_inspection_id', source.id);
end;
$$;

-- PostgreSQL runs AFTER triggers of the same kind in name order. Capture the
-- first result before charging, so even a simultaneous two-stage completion
-- uses one participant snapshot. Completed records are never recaptured.
alter trigger trg_capture_inspection_participants on public.inspections rename to trg_before_billing_participants;

-- The older partial indexes cover individual formats only. Both the payer
-- check and reversals need all transactions of the inspection.
create index balance_transactions_inspection_idx on public.customer_balance_transactions(inspection_id)
  where inspection_id is not null;

create or replace function public.charge_inspection_component(
  p_inspection_id bigint, p_component text, p_amount numeric default null
) returns numeric language plpgsql security definer set search_path = '' as $$
declare
  item public.inspections%rowtype;
  payer inspection_history.participants%rowtype;
  point public.inspection_points%rowtype;
  price numeric;
  label text;
  new_balance numeric;
begin
  select * into item from public.inspections where id = p_inspection_id for update;
  if not found then raise exception 'Осмотр не найден' using errcode = 'PT404'; end if;
  if item.overall_status in ('Аннулирован', 'Просрочен') then
    raise exception 'Осмотр закрыт для списаний' using errcode = 'PT409';
  end if;
  if p_component = 'medical' and item.inspection_scope in ('medical','both')
     and item.medical_status in ('Допущен','Не допущен','approved','rejected') then
    label := 'Списание за мед. осмотр';
  elsif p_component = 'mechanic' and item.inspection_scope in ('mechanic','both')
     and item.mechanic_status in ('Допущен','Не допущен','approved','rejected') then
    label := 'Списание за тех. осмотр';
  else
    raise exception 'Нет результата по услуге %', p_component using errcode = 'PT422';
  end if;
  select * into payer from inspection_history.participants where inspection_id = item.id;
  if payer.customer_id is null or payer.driver_record_id is null or item.driver_id is null then
    raise exception 'Не удалось определить водителя и плательщика осмотра' using errcode = 'PT409';
  end if;
  if exists (select from public.customer_balance_transactions t where t.inspection_id = item.id
      and t.amount < 0 and t.customer_id <> payer.customer_id) then
    raise exception 'Заказчик не совпадает с первым списанием. Проверьте историю осмотра' using errcode = 'PT409';
  end if;
  if exists (select from public.customer_balance_transactions t where t.inspection_id = item.id and t.type = 'charge') then
    raise exception 'За осмотр уже списана общая сумма. Проверьте историю осмотра' using errcode = 'PT409';
  end if;
  if exists (select from public.customer_balance_transactions t where t.inspection_id = item.id
      and t.type = 'inspection' and t.amount < 0
      and (t.billed_component = p_component or (t.billed_component is null and t.description = label))) then
    return (select balance from public.customers where id = payer.customer_id);
  end if;
  select * into point from public.inspection_points where id = item.inspection_point_id and deleted_at is null for share;
  if not found then raise exception 'Пункт осмотра недоступен' using errcode = 'PT422'; end if;
  price := case p_component when 'medical' then point.medical_exam_price else point.mechanic_exam_price end;
  if price is null or price <= 0 or price = 'NaN'::numeric then
    raise exception 'Для осмотра не задан действующий тариф' using errcode = 'PT422';
  end if;
  update public.customers set balance = balance - price where id = payer.customer_id returning balance into new_balance;
  if not found then raise exception 'Заказчик осмотра не найден' using errcode = 'PT409'; end if;
  insert into public.customer_balance_transactions (
    customer_id, amount, type, description, inspection_id, balance_after,
    driver_id, driver_name, driver_car_brand, driver_car_number, billed_point_id, billed_point_name, billed_component
  ) values (
    payer.customer_id, -price, 'inspection', label, item.id, new_balance,
    payer.driver_record_id, payer.driver_name, payer.car_brand, payer.car_number, point.id, point.name, p_component
  );
  return new_balance;
end;
$$;

-- The old server API accepts a customer parameter. Verify it against the same
-- snapshot as the trigger, even after reassignment to a different customer.
create or replace function public.charge_customer_balance_component(
  p_customer_id bigint, p_inspection_id bigint, p_component text, p_amount numeric default 0.90
) returns numeric language plpgsql security definer set search_path = '' as $$
begin
  perform from public.inspections where id = p_inspection_id for update;
  if not found then raise exception 'Осмотр не найден' using errcode = 'PT404'; end if;
  if not exists (select from inspection_history.participants
                 where inspection_id = p_inspection_id and customer_id = p_customer_id) then
    raise exception 'Заказчик не совпадает с плательщиком осмотра' using errcode = 'PT409';
  end if;
  return public.charge_inspection_component(p_inspection_id, p_component, p_amount);
end;
$$;

-- Retain explicit whole-inspection charges for unbilled legacy records, but
-- never allow the two billing formats to charge the same inspection twice.
create or replace function public.charge_customer_balance(
  p_customer_id bigint, p_amount numeric, p_inspection_id bigint, p_description text default null
) returns numeric language plpgsql security definer set search_path = '' as $$
declare
  item public.inspections%rowtype;
  payer inspection_history.participants%rowtype;
  point_name text;
  new_balance numeric;
begin
  if p_amount is null or p_amount not between 0.01 and 9999999999.99 or scale(p_amount) > 2 then
    raise exception 'Укажите сумму списания с точностью до копейки' using errcode = 'PT422';
  end if;
  select * into item from public.inspections where id = p_inspection_id for update;
  if not found then raise exception 'Осмотр не найден' using errcode = 'PT404'; end if;
  if item.completed_at is null or coalesce(item.overall_status, '') not in ('Допущен','Не допущен','approved','rejected') then
    raise exception 'Для списания требуется завершённый осмотр' using errcode = 'PT409';
  end if;
  select * into payer from inspection_history.participants where inspection_id = item.id and customer_id = p_customer_id;
  if not found then raise exception 'Заказчик не совпадает с плательщиком осмотра' using errcode = 'PT409'; end if;
  if exists (select from public.customer_balance_transactions t where t.inspection_id = item.id
             and t.type in ('inspection', 'charge')) then
    raise exception 'Операция по этому осмотру уже существует' using errcode = 'PT409';
  end if;
  select name into point_name from public.inspection_points where id = item.inspection_point_id and deleted_at is null for share;
  if not found then raise exception 'Пункт осмотра недоступен' using errcode = 'PT422'; end if;
  update public.customers set balance = balance - p_amount where id = payer.customer_id returning balance into new_balance;
  if not found then raise exception 'Заказчик осмотра не найден' using errcode = 'PT409'; end if;
  insert into public.customer_balance_transactions (
    customer_id, amount, type, description, inspection_id, balance_after,
    driver_id, driver_name, driver_car_brand, driver_car_number, billed_point_id, billed_point_name
  ) values (
    payer.customer_id, -p_amount, 'charge', coalesce(nullif(btrim(p_description), ''), 'Списание за прохождение осмотра'),
    item.id, new_balance, payer.driver_record_id, payer.driver_name, payer.car_brand, payer.car_number,
    item.inspection_point_id, point_name
  );
  return new_balance;
end;
$$;

-- All three public RPCs use the same scope, validation and decision logic.
-- A single update preserves one version increment and one audit event, also
-- when an administrator finishes both stages together.
create function inspection_history.record_result(
  p_inspection_id bigint, p_expected_version integer, p_actor_id bigint,
  p_operation text, p_medical jsonb, p_mechanic jsonb, p_reason text
) returns jsonb language plpgsql security invoker set search_path = '' as $$
declare
  previous_audit text[] := inspection_history.set_audit_context(array['', '', '', '']);
  actor public.users%rowtype;
  item public.inspections%rowtype;
  result public.inspections%rowtype;
  correction boolean := p_operation = 'correct';
  med_done boolean;
  mech_done boolean;
  needs_med boolean;
  needs_mech boolean;
  driver_point bigint;
  examiner text;
  examiner_id bigint;
  medical jsonb;
  mechanic jsonb;
  stamp timestamptz := statement_timestamp();
begin
  if p_operation is null or p_operation not in ('medical', 'mechanic', 'complete', 'correct') then
    raise exception 'Неизвестный этап осмотра' using errcode = 'PT422';
  end if;
  select * into actor from public.users where id = p_actor_id for share;
  if not found or not coalesce(actor.role = 'admin' or (actor.role = 'medic' and p_operation = 'medical')
       or (actor.role = 'mechanic' and p_operation = 'mechanic'), false) then
    raise exception 'Недостаточно прав' using errcode = 'PT403';
  end if;
  select * into item from public.inspections where id = p_inspection_id for update;
  if not found then raise exception 'Осмотр не найден' using errcode = 'PT404'; end if;
  if item.version is distinct from p_expected_version then
    raise exception 'Осмотр уже обработан другим сотрудником' using errcode = 'PT409';
  end if;
  if item.overall_status = 'Аннулирован' then raise exception 'Осмотр аннулирован' using errcode = 'PT409'; end if;
  result := item;
  med_done := coalesce(item.medical_status in ('Допущен', 'Не допущен'), false);
  mech_done := coalesce(item.mechanic_status in ('Допущен', 'Не допущен'), false);
  needs_med := item.inspection_scope in ('medical', 'both');
  needs_mech := item.inspection_scope in ('mechanic', 'both');

  if correction then
    if item.completed_at is null or coalesce(item.overall_status, '') not in ('Допущен', 'Не допущен') then
      raise exception 'Исправить можно только завершённый осмотр' using errcode = 'PT409';
    end if;
    if length(btrim(coalesce(p_reason, ''))) < 3 then
      raise exception 'Укажите причину исправления' using errcode = 'PT422';
    end if;
  else
    if item.overall_status = 'Просрочен' or (item.overall_status in ('Ожидание', 'Явиться')
       and item.requested_at <= stamp - interval '12 hours') then
      raise exception 'Срок действия заявки истёк' using errcode = 'PT409';
    end if;
    if item.completed_at is not null or coalesce(item.overall_status, '') not in ('Ожидание', 'Явиться') then
      raise exception 'Осмотр уже завершён. Используйте «Исправить результат»' using errcode = 'PT409';
    end if;
    if (p_operation = 'medical' and not needs_med) or (p_operation = 'mechanic' and not needs_mech) then
      raise exception 'Этот этап для заявки не требуется' using errcode = 'PT422';
    end if;
    if (p_operation = 'medical' and med_done) or (p_operation = 'mechanic' and mech_done) then
      raise exception 'Этап осмотра уже выполнен' using errcode = 'PT409';
    end if;
    -- Serialize the first snapshot with a transfer of this driver.
    select d.inspection_point_id into driver_point from public.drivers d where d.id = item.driver_id for share;
    if not found then raise exception 'Водитель осмотра не найден' using errcode = 'PT404'; end if;
    if actor.role = 'admin' then
      result.inspection_point_id := coalesce(item.inspection_point_id, driver_point, actor.inspection_point_id);
    else
      if actor.inspection_point_id is null then
        raise exception 'Учётная запись не привязана к пункту осмотра' using errcode = 'PT403';
      end if;
      if (med_done or mech_done or item.medical_date is not null or item.mechanic_date is not null)
         and item.inspection_point_id is distinct from actor.inspection_point_id then
        raise exception 'Осмотр назначен на другой пункт осмотра' using errcode = 'PT403';
      end if;
      result.inspection_point_id := actor.inspection_point_id;
      examiner := coalesce(nullif(btrim(actor.surname), ''), actor.login);
      examiner_id := actor.id;
    end if;
    perform 1 from public.inspection_points where id = result.inspection_point_id and deleted_at is null for share;
    if not found then
      raise exception 'Не назначен действующий пункт осмотра' using errcode = case when actor.role = 'admin' then 'PT422' else 'PT403' end;
    end if;
  end if;

  if not needs_med then
    result.medical_status := 'Не требуется';
  elsif correction or (not med_done and p_operation in ('medical', 'complete')) then
    if not correction and coalesce(item.medical_status, '') not in ('Ожидание', 'Явиться') then
      raise exception 'Медицинский осмотр недоступен для выполнения' using errcode = 'PT409';
    end if;
    medical := public.validate_inspection_medical(p_medical);
    result.medical_status := case when (medical->>'ok')::boolean then 'Допущен' else 'Не допущен' end;
    result.breathalyzer_value := (medical->>'alcohol')::numeric;
    result.blood_pressure_systolic := (medical->>'systolic')::integer;
    result.blood_pressure_diastolic := (medical->>'diastolic')::integer;
    result.drug_intoxication := (medical->>'drug')::boolean;
    if not correction then
      result.medical_date := stamp;
      result.medical_examiner_id := examiner_id;
      result.medical_examiner_name := examiner;
    end if;
    med_done := true;
  end if;
  if not needs_mech then
    result.mechanic_status := 'Не требуется';
  elsif correction or (not mech_done and p_operation in ('mechanic', 'complete')) then
    if not correction and coalesce(item.mechanic_status, '') not in ('Ожидание', 'Явиться') then
      raise exception 'Технический осмотр недоступен для выполнения' using errcode = 'PT409';
    end if;
    mechanic := public.validate_inspection_mechanic(p_mechanic);
    result.mechanic_status := case when (mechanic->>'ok')::boolean then 'Допущен' else 'Не допущен' end;
    result.mechanic_issues := array(select jsonb_array_elements_text(mechanic->'issues'));
    if not correction then
      result.mechanic_date := stamp;
      result.mechanic_examiner_id := examiner_id;
      result.mechanic_examiner_name := examiner;
    end if;
    mech_done := true;
  end if;

  if (not needs_med or med_done) and (not needs_mech or mech_done) then
    result.overall_status := case when (not needs_med or result.medical_status = 'Допущен')
       and (not needs_mech or result.mechanic_status = 'Допущен') then 'Допущен' else 'Не допущен' end;
    result.completed_at := coalesce(item.completed_at, stamp);
    result.summon := false;
    result.summon_acknowledged := false;
  end if;
  if correction and result is not distinct from item then
    raise exception 'Результат осмотра не изменился' using errcode = 'PT422';
  end if;
  perform set_config('app.audit_actor_id', actor.id::text, true);
  perform set_config('app.audit_actor_name', actor.login, true);
  perform set_config('app.audit_reason', coalesce(btrim(p_reason), ''), true);
  perform set_config('app.audit_action', case p_operation when 'correct' then 'corrected'
    when 'complete' then 'completed' else p_operation || '_completed' end, true);
  update public.inspections set
    inspection_point_id = result.inspection_point_id, overall_status = result.overall_status,
    medical_status = result.medical_status, mechanic_status = result.mechanic_status,
    medical_date = result.medical_date, mechanic_date = result.mechanic_date,
    breathalyzer_value = result.breathalyzer_value, blood_pressure_systolic = result.blood_pressure_systolic,
    blood_pressure_diastolic = result.blood_pressure_diastolic, drug_intoxication = result.drug_intoxication,
    mechanic_issues = result.mechanic_issues, medical_examiner_id = result.medical_examiner_id,
    medical_examiner_name = result.medical_examiner_name, mechanic_examiner_id = result.mechanic_examiner_id,
    mechanic_examiner_name = result.mechanic_examiner_name, completed_at = result.completed_at,
    summon = result.summon, summon_acknowledged = result.summon_acknowledged
  where id = item.id returning * into result;
  perform inspection_history.set_audit_context(previous_audit);
  return jsonb_build_object('id', result.id, 'version', result.version, 'overall_status', result.overall_status,
    'medical_status', result.medical_status, 'mechanic_status', result.mechanic_status, 'completed_at', result.completed_at);
end;
$$;
revoke all on function inspection_history.record_result(bigint, integer, bigint, text, jsonb, jsonb, text)
  from public, anon, authenticated, service_role;

create or replace function public.complete_inspection_stage(
  p_inspection_id bigint, p_expected_version integer, p_actor_id bigint, p_component text, p_payload jsonb
) returns jsonb language plpgsql security definer set search_path = '' as $$
begin
  if coalesce(btrim(p_component), '') not in ('medical', 'mechanic') then
    raise exception 'Неизвестный этап осмотра' using errcode = 'PT422';
  end if;
  return inspection_history.record_result(p_inspection_id, p_expected_version, p_actor_id,
    btrim(p_component), p_payload, p_payload, null) || jsonb_build_object('component', btrim(p_component));
end;
$$;

create or replace function public.complete_inspection(
  p_inspection_id bigint, p_expected_version integer, p_actor_id bigint,
  p_medical jsonb default null, p_mechanic jsonb default null
) returns jsonb language sql security definer set search_path = '' as $$
  select inspection_history.record_result(p_inspection_id, p_expected_version, p_actor_id,
    'complete', p_medical, p_mechanic, null);
$$;

create or replace function public.correct_inspection(
  p_inspection_id bigint, p_expected_version integer, p_actor_id bigint, p_reason text,
  p_medical jsonb default null, p_mechanic jsonb default null
) returns jsonb language sql security definer set search_path = '' as $$
  select inspection_history.record_result(p_inspection_id, p_expected_version, p_actor_id,
    'correct', p_medical, p_mechanic, p_reason);
$$;

-- No correction of a closed record may initiate a fresh charge, even for
-- legacy data with missing stage statuses.
drop trigger trg_bill_inspection_components on public.inspections;
create trigger trg_bill_inspection_components after update of medical_status, mechanic_status on public.inspections
for each row when (old.completed_at is null) execute function public.bill_inspection_components();

-- These pre-journal shortcuts accept neither measurements nor a row version.
-- Keep the objects for old dependencies, but only the validated completion
-- RPCs may approve a stage through the application API.
revoke execute on function public.approve_medical_inspection(bigint, bigint),
  public.approve_mechanical_inspection(bigint, bigint) from public, anon, authenticated, service_role;

notify pgrst, 'reload schema';

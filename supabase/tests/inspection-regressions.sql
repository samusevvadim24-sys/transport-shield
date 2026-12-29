-- Synthetic data only. Run after all migrations, in an isolated database.
begin;
do $$
declare
  a bigint; med bigint; mech bigint; other_mech bigint; p bigint; p2 bigint;
  first_company bigint; second_company bigint; d bigint; i bigint; original bigint; v integer;
  s text; call_first boolean; r jsonb;
  good jsonb := '{"systolic":120,"diastolic":80,"alcohol":0,"drug":false}';
  bad jsonb := '{"systolic":120,"diastolic":80,"alcohol":0.05,"drug":false}';
  intact jsonb := '{"issues":[]}';
begin
  assert not has_function_privilege('service_role', 'public.approve_medical_inspection(bigint,bigint)', 'execute');
  assert not has_function_privilege('service_role', 'public.approve_mechanical_inspection(bigint,bigint)', 'execute');
  assert has_function_privilege('service_role', 'public.complete_inspection_stage(bigint,integer,bigint,text,jsonb)', 'execute');
  insert into public.inspection_points(name, medical_exam_price, mechanic_exam_price)
    values ('Пункт A', 1.23, 4.56) returning id into p;
  insert into public.inspection_points(name, medical_exam_price, mechanic_exam_price)
    values ('Пункт Б', 7.89, 9.87) returning id into p2;
  insert into public.users(login, role, inspection_point_id) values ('test-admin','admin',p) returning id into a;
  insert into public.users(login, role, surname, inspection_point_id) values ('test-med','medic','Медиков',p) returning id into med;
  insert into public.users(login, role, surname, inspection_point_id) values ('test-mech','mechanic','Механиков',p) returning id into mech;
  insert into public.users(login, role, surname, inspection_point_id) values ('test-other','mechanic','Другой',p2) returning id into other_mech;
  insert into public.customers(name, balance) values ('Первая', 100) returning id into first_company;
  insert into public.customers(name, balance) values ('Вторая', 100) returning id into second_company;
  insert into public.drivers(customer_id, name, car_brand, inspection_point_id)
    values (first_company, 'Водитель', 'Грузовик', p) returning id into d;

  foreach s in array array['medical','mechanic'] loop
    update public.drivers set inspection_scope = s where id = d;
    foreach call_first in array array[true, false] loop
      insert into public.inspections(driver_id) values (d) returning id, version into i, v;
      assert (select case s when 'medical' then mechanic_status else medical_status end = 'Не требуется'
              from public.inspections where id = i), 'Unused stage was left pending';
      if call_first then
        r := public.summon_inspection(i, v, a);
        v := (r->>'version')::int;
      end if;
      r := public.complete_inspection_stage(i, v, case s when 'medical' then med else mech end, s,
             case s when 'medical' then good else intact end);
      assert r->>'overall_status' = 'Допущен' and (r->>'version')::int = v + 1, 'Single-stage inspection rejected';
      assert (select not summon and completed_at is not null from public.inspections where id = i);
      assert (select count(*) = 1 and min(billed_component) = s from public.customer_balance_transactions where inspection_id = i);
      r := public.correct_inspection(i, (r->>'version')::int, a, 'Проверка исправления', bad, '{"issues":["Поломка"]}');
      assert r->>'overall_status' = 'Не допущен';
      r := public.correct_inspection(i, (r->>'version')::int, a, 'Повторная сверка', good, intact);
      assert r->>'overall_status' = 'Допущен';
      assert (select count(*) = 1 from public.customer_balance_transactions where inspection_id = i);
    end loop;
  end loop;

  -- Legacy false rejection: unchanged measurements must allow an audited correction.
  insert into public.inspections(driver_id, medical_status, mechanic_status, mechanic_issues, overall_status, completed_at)
    values (d, 'Ожидание', 'Допущен', '{}', 'Не допущен', now()) returning id, version into i, v;
  r := public.correct_inspection(i, v, a, 'Проверено по журналу', null, intact);
  assert r->>'overall_status' = 'Допущен' and r->>'medical_status' = 'Не требуется';
  assert not exists(select 1 from public.customer_balance_transactions where inspection_id = i);

  update public.drivers set inspection_scope = 'both' where id = d;
  insert into public.inspections(driver_id) values (d) returning id, version into i, v;
  update public.drivers set customer_id = second_company, name = 'При осмотре', car_number = 'ТЕСТ-1' where id = d;
  begin
    perform public.complete_inspection_stage(i, v, med, 'mechanic', intact);
    raise exception 'Wrong specialist accepted';
  exception when sqlstate 'PT403' then null; end;
  begin
    perform public.complete_inspection_stage(i, v, med, 'medical', good - 'drug');
    raise exception 'Medical stage accepted without drug test';
  exception when sqlstate 'PT422' then null; end;
  r := public.complete_inspection_stage(i, v, med, 'medical', bad);
  assert r->>'overall_status' = 'Ожидание' and r->>'medical_status' = 'Не допущен';
  v := (r->>'version')::int;
  begin
    perform public.delete_inspection_point(p, a);
    raise exception 'An active inspection moved to a different point after billing';
  exception when sqlstate 'PT409' then null; end;
  assert (select inspection_point_id=p and version=v from public.inspections where id=i);
  assert (select deleted_at is null from public.inspection_points where id=p);
  assert (select inspection_point_id=p from public.users where id=mech);
  update public.drivers set customer_id = first_company, name = 'После осмотра', car_number = 'ТЕСТ-2' where id = d;
  begin
    perform public.complete_inspection_stage(i, v, other_mech, 'mechanic', intact);
    raise exception 'Second stage at a different point accepted';
  exception when sqlstate 'PT403' then null; end;
  r := public.complete_inspection_stage(i, v, mech, 'mechanic', intact);
  assert r->>'overall_status' = 'Не допущен';
  assert (select count(*) = 2 and sum(amount) = -5.79 and bool_and(customer_id = second_company
          and driver_name = 'При осмотре' and driver_car_number = 'ТЕСТ-1')
          from public.customer_balance_transactions where inspection_id = i), 'Different payer or car after transfer';
  assert (select customer_id = second_company and medical_examiner_name = 'Медиков' and mechanic_examiner_name = 'Механиков'
          from public.inspection_journal where id = i);
  perform public.annul_inspection(i, (r->>'version')::int, a, 'Тест возврата');
  assert (select balance = 100 from public.customers where id = second_company);
  assert (select count(*) = 4 and sum(amount) = 0 and count(reverses_transaction_id) = 2
    and bool_and(driver_name = 'При осмотре' and car_number = 'ТЕСТ-1' and billed_point_id = p)
    from public.get_customer_point_charges(second_company) where inspection_id = i), 'Incomplete refund history';
  assert (select count(*) = 4 and sum(amount) = 0 from public.get_customer_inspection_charges(second_company));
  assert not exists (select from public.get_customer_point_charges(first_company) where inspection_id = i);
  original := i;

  -- Exactly 12 hours from the request, regardless of acknowledgement or a partial result.
  insert into public.inspections(driver_id, requested_at) values (d, statement_timestamp() - interval '11 hours')
    returning id, version into i, v;
  r := public.complete_inspection_stage(i, v, med, 'medical', good);
  r := public.summon_inspection(i, (r->>'version')::int, a);
  update public.inspections set summon_acknowledged = true where id = i;
  perform public.expire_waiting_inspections();
  assert (select overall_status = 'Явиться' and summon_acknowledged from public.inspections where id = i);
  update public.inspections set requested_at = statement_timestamp() - interval '12 hours' where id = i returning version into v;
  begin
    perform public.complete_inspection_stage(i, v, mech, 'mechanic', intact);
    raise exception 'Expired summons completed by employee';
  exception when sqlstate 'PT409' then null; end;
  begin
    perform public.complete_inspection(i, v, a, null, intact);
    raise exception 'Expired summons completed by admin';
  exception when sqlstate 'PT409' then null; end;
  begin
    update public.inspections set overall_status = 'Допущен' where id = i;
    raise exception 'Expired summons bypassed the update guard';
  exception when sqlstate 'PT409' then null; end;
  perform public.expire_waiting_inspections();
  perform public.expire_waiting_inspections();
  assert (select overall_status = 'Просрочен' and completed_at = requested_at + interval '12 hours'
    and medical_status = 'Допущен' and mechanic_status = 'Просрочен' and not summon and not summon_acknowledged
    and version = v + 1 from public.inspections where id = i);
  assert (select count(*) = 1 from public.customer_balance_transactions where inspection_id = i);
  insert into public.inspections(driver_id, requested_at) values (d, now() - interval '13 hours') returning id into i;
  perform public.delete_inspection_point(p, a);
  r := public.repeat_inspection(original, a);
  assert (select overall_status = 'Просрочен' from public.inspections where id = i);
  i := (r->>'id')::bigint;
  assert (select inspection_point_id = p2 from public.inspections where id = i);
  assert (select inspection_point_id = p from public.inspections where id = original);
  r := public.complete_inspection(i, (r->>'version')::int, a, good, intact);
  assert (select count(*) = 2 and bool_and(billed_point_id = p2) and sum(amount) = -17.76
          from public.customer_balance_transactions where inspection_id = i);
  insert into public.inspections(driver_id) values (d) returning id into i;
  update public.inspections set inspection_point_id = p where id = i returning version into v;
  begin
    perform public.complete_inspection(i, v, a, good, intact);
    raise exception 'Archived point was billed';
  exception when sqlstate 'PT422' then null; end;
  assert not exists(select 1 from public.customer_balance_transactions where inspection_id = i);
end;
$$;
rollback;

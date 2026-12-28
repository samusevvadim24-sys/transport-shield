-- Synthetic cases only, for an isolated database after all migrations.
begin;
do $$
declare
  a bigint; c bigint; d bigint; p bigint; i bigint; r bigint; old_check bigint; stage_check bigint;
  v integer;
  result jsonb;
  ledger_before integer;
begin
  insert into public.users(login, role) values ('__history_admin__', 'admin') returning id into a;
  insert into public.inspection_points(name) values ('__history_point__') returning id into p;
  insert into public.customers(name, number) values ('Архивный парк', '__history_customer__') returning id into c;
  insert into public.drivers(customer_id, driver_id, name, car_brand, car_number, license_number,
                             license_expiry, medical_expiry, tech_inspection_expiry, inspection_point_id)
  values (c, '100.1', 'Первое имя', 'Марка', 'Тест-01', 'ВУ1', '2030-01-02', '2030-01-03', '2030-01-04', p)
  returning id into d;

  -- No financial records exist for this completed legacy inspection.
  insert into public.inspections(driver_id, overall_status, completed_at)
  values (d, 'Просрочен', now()) returning id into old_check;
  perform public.delete_driver_record(a, d);
  perform public.delete_customer_with_user(c);
  assert exists (select 1 from public.inspection_journal j where j.id = old_check and j.driver_id is null
    and j.driver_record_id = d and j.driver_code = '100.1' and j.driver_name = 'Первое имя'
    and j.customer_deleted and j.customer_name = 'Архивный парк' and j.customer_id = c
    and j.car_brand = 'Марка' and j.car_number = 'Тест-01' and j.license_number = 'ВУ1'
    and j.license_expiry = '2030-01-02' and j.medical_expiry = '2030-01-03' and j.tech_inspection_expiry = '2030-01-04'),
    'An unbilled inspection lost its participants';

  -- Reuse directory numbers with a new identity. A repeat inspection takes its own snapshot.
  insert into public.customers(name, number, balance) values ('Парк 2', '__history_customer__', 10) returning id into c;
  insert into public.drivers(customer_id, driver_id, name, car_brand, car_number, inspection_point_id)
  values (c, '100.1', 'Новое имя', 'Авто', 'Тест-02', p) returning id into d;
  insert into public.inspections(driver_id) values (d) returning id, version into i, v;
  update public.drivers set name = 'Имя при осмотре' where id = d;
  result := public.complete_inspection(i, v, a, '{"systolic":120,"diastolic":80,"alcohol":0,"drug":false}', '{"issues":[]}');
  update public.drivers set name = 'Сменил имя', car_number = 'Тест-03' where id = d;
  update public.customers set name = 'Парк 3' where id = c;
  result := public.repeat_inspection(i, a);
  r := (result->>'id')::bigint;
  assert (select driver_name = 'Сменил имя' and customer_name = 'Парк 3' from public.inspection_journal where id = r);
  assert (select driver_name = 'Первое имя' and customer_name = 'Архивный парк' and customer_id <> c
          from public.inspection_journal where id = old_check), 'Reused code changed the old journal';
  select count(*) into ledger_before from public.customer_balance_transactions where inspection_id = i;
  assert ledger_before = 2;
  perform public.delete_driver_record(a, d);
  assert exists(select 1 from public.inspection_journal j where j.id = i and j.driver_id is null
    and j.driver_record_id = d and j.customer_id = c and j.driver_name = 'Имя при осмотре'
    and j.car_number = 'Тест-02' and j.customer_name = 'Парк 2' and j.search_text like '%Тест-02%'
    and j.search_text like '%Парк 2%' and j.search_text like '%Имя при осмотре%' and j.overall_status = 'Допущен'),
    'Removal or edits rewrote a completed inspection';
  assert exists(select 1 from public.inspection_journal j where j.id = r and j.driver_name = 'Сменил имя'
    and j.car_number = 'Тест-03' and j.customer_name = 'Парк 3' and j.driver_id is null);
  assert (select count(*) from public.customer_balance_transactions where inspection_id = i) = ledger_before;
  assert (select count(*) from public.inspection_journal where id in (i, r, old_check)) = 3;
  assert (select count(*) from public.inspection_events where inspection_id = i and action = 'completed') = 1;
  select version into v from public.inspections where id = i;
  perform public.annul_inspection(i, v, a, 'Тестовый возврат');
  assert (select balance = 10 from public.customers where id = c);
  assert (select driver_name = 'Имя при осмотре' and overall_status = 'Аннулирован'
          from public.inspection_journal where id = i);
  begin
    perform public.delete_customer_with_user(c);
    raise exception 'Customer with financial records must remain protected';
  exception when sqlstate 'PT409' then null; end;

  -- A second specialist may finish later, after the directory was edited.
  insert into public.drivers(customer_id, driver_id, name, car_brand, inspection_point_id)
  values (c, '100.2', 'До осмотра', 'Авто', p) returning id into d;
  insert into public.inspections(driver_id) values (d) returning id, version into stage_check, v;
  update public.drivers set name = 'Первый этап' where id = d;
  result := public.complete_inspection_stage(stage_check, v, a, 'medical',
    '{"systolic":120,"diastolic":80,"alcohol":0,"drug":false}');
  update public.drivers set name = 'Второй этап' where id = d;
  perform public.complete_inspection_stage(stage_check, (result->>'version')::integer, a, 'mechanic', '{"issues":[]}');
  assert (select driver_name = 'Первый этап' from public.inspection_journal where id = stage_check);

  -- Simulate a cascading removal on a separate, synthetic company.
  insert into public.customers(name) values ('Каскад') returning id into c;
  insert into public.drivers(customer_id, name, car_brand) values (c, 'Тест каскада', 'Авто') returning id into d;
  insert into public.inspections(driver_id, completed_at, overall_status) values (d, now(), 'Допущен') returning id into i;
  delete from public.customers where id = c;
  assert (select driver_id is null and driver_name = 'Тест каскада' and customer_name = 'Каскад'
          from public.inspection_journal where id = i), 'Cascade erased history';

  assert not has_table_privilege('anon', 'public.inspection_journal', 'SELECT');
  assert not has_table_privilege('authenticated', 'public.inspection_journal', 'SELECT');
  assert has_table_privilege('service_role', 'public.inspection_journal', 'SELECT');
end;
$$;
rollback;

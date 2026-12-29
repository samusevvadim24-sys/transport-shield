begin;
set local role service_role;
do $$
declare
  a bigint; med bigint; mech bigint; outsider bigint; pa bigint; pb bigint; c bigint;
  da bigint; db bigint; ds bigint; dp bigint; dw bigint; open_id bigint; late_id bigint;
  t1 timestamptz := statement_timestamp();
  t0 timestamptz := t1 - interval '24 hours';
  cutoff timestamptz := t1 - interval '12 hours';
  page jsonb; other jsonb; s text; first_id bigint;
  fn regprocedure := 'public.get_inspection_journal_page(bigint,bigint,text,text,timestamptz,timestamptz,bigint,integer)';
begin
  assert not has_function_privilege('anon', fn, 'execute') and not has_function_privilege('authenticated', fn, 'execute');
  insert into public.inspection_points(name) values ('A') returning id into pa;
  insert into public.inspection_points(name) values ('Б') returning id into pb;
  insert into public.users(login, role) values ('adm-j','admin') returning id into a;
  insert into public.users(login, role, inspection_point_id) values ('med-j','medic',pa) returning id into med;
  insert into public.users(login, role, inspection_point_id) values ('mech-j','mechanic',pb) returning id into mech;
  insert into public.users(login, role) values ('other-j','customer') returning id into outsider;
  insert into public.customers(name) values ('Тестовый парк') returning id into c;
  insert into public.drivers(customer_id, name, car_brand, inspection_point_id)
    values (c, 'Архивный', 'А', pa) returning id into da;
  insert into public.drivers(customer_id, name, car_brand, inspection_point_id)
    values (c, 'Второй', 'Б', pb) returning id into db;
  insert into public.drivers(customer_id, name, car_brand, inspection_point_id, inspection_scope)
    values (c, 'Вызов', 'Б', pb, 'mechanic') returning id into ds;
  insert into public.drivers(customer_id, name, car_brand, inspection_point_id)
    values (c, 'Только первый этап', 'Б', pb) returning id into dp;
  insert into public.drivers(customer_id, name, car_brand, inspection_point_id)
    values (c, 'Открыта', 'А', pa) returning id into dw;

  insert into public.inspections(driver_id, overall_status, requested_at, completed_at, annulled_at) values
    (da, 'Допущен', t0 - interval '1 hour', t0, null),
    (da, 'Просрочен', t0 - interval '1 hour', t0 + interval '11 hours', null),
    (db, 'Не допущен', t0, t1 - interval '1 microsecond', null),
    (db, 'Аннулирован', t0 - interval '2 days', t0 - interval '1 day', t0),
    (da, 'Допущен', t0 - interval '2 hours', t0 - interval '1 microsecond', null),
    (da, 'Просрочен', t0 + interval '12 hours', t1, null),
    (db, 'Аннулирован', t0, t0 + interval '1 hour', t1);
  insert into public.inspections(driver_id, overall_status, requested_at, created_at, summon, summon_acknowledged)
    values (ds, 'Явиться', cutoff + interval '1 microsecond', t1 - interval '1 microsecond', true, true) returning id into open_id;
  insert into public.inspections(driver_id, requested_at, created_at, medical_date, medical_status)
    values (dp, cutoff + interval '1 second', cutoff + interval '1 second', cutoff + interval '2 seconds', 'Допущен');
  insert into public.inspections(driver_id, requested_at, created_at)
    values (dw, t1 - interval '1 microsecond', t1 - interval '1 microsecond') returning id into late_id;
  delete from public.drivers where id = da;

  page := public.get_inspection_journal_page(a,null,'Все',null,t0,t1,0,30);
  assert page->'counts' = '{"Все":7,"Допущен":1,"Не допущен":1,"Ожидание":2,"Явиться":1,"Аннулирован":1,"Просрочен":1}'::jsonb, page;
  assert page->>'totalCount' = '7' and jsonb_array_length(page->'inspections') = 7;
  assert page->>'refreshAfterMs' = '1';
  assert (page#>>'{inspections,0,id}')::bigint = late_id and (page#>>'{inspections,1,id}')::bigint = open_id;
  assert page#>>'{inspections,3,overall_status}' = 'Не допущен';
  foreach s in array array['Допущен','Не допущен','Ожидание','Явиться','Аннулирован','Просрочен'] loop
    other := public.get_inspection_journal_page(a,null,s,null,t0,t1,0,30);
    assert other->'counts' = page->'counts';
    assert (other->>'totalCount')::int = case when s = 'Ожидание' then 2 else 1 end;
    assert other#>>'{inspections,0,overall_status}' = s;
  end loop;
  assert public.get_inspection_journal_page(a,null,'Все',null,null,t1,0,30)->>'totalCount' = '8';
  assert public.get_inspection_journal_page(a,null,'Все',null,t0,null,0,30)->>'totalCount' = '9';
  assert public.get_inspection_journal_page(a,null,'Все',null,null,null,0,30)->>'totalCount' = '10';
  other := public.get_inspection_journal_page(a,null,'Все',null,t0,t1,2,2);
  assert other->'inspections' = jsonb_build_array(page#>'{inspections,2}', page#>'{inspections,3}');
  other := public.get_inspection_journal_page(a,null,'Все',null,t0,t1,9,2);
  assert other->'inspections' = '[]'::jsonb and other->'counts' = page->'counts' and other->>'totalCount' = '7';

  page := public.get_inspection_journal_page(med,pa,'Все',null,t0,t1,0,30);
  assert page->'counts' = '{"Все":4,"Допущен":1,"Не допущен":0,"Ожидание":1,"Явиться":1,"Аннулирован":0,"Просрочен":1}'::jsonb, page;
  assert public.get_inspection_journal_page(mech,pb,'Все',null,t0,t1,0,30)->>'totalCount' = '5';
  other := public.get_inspection_journal_page(med,pa,'Все','Архив',t0,t1,0,30);
  assert other->>'totalCount' = '2' and other#>>'{inspections,0,driver_name}' = 'Архивный';
  assert other#>'{inspections,0,driver_id}' = 'null'::jsonb and other#>>'{counts,Допущен}' = '1';
  other := public.get_inspection_journal_page(mech,pb,'Все','Архив',t0,t1,0,30);
  assert other->>'totalCount' = '0' and other#>>'{counts,Все}' = '0' and other->'inspections' = '[]'::jsonb;

  -- The next expiry can enter a period that is currently empty, even when
  -- another status or an empty page is selected. A foreign point loses access.
  page := public.get_inspection_journal_page(mech,pb,'Просрочен','Вызов',t1,t1+interval '1 second',30,30);
  assert page->>'totalCount' = '0' and page->>'refreshAfterMs' = '1';
  page := public.get_inspection_journal_page(med,pa,'Все','Вызов',t1,t1+interval '1 second',0,30);
  assert page->'refreshAfterMs' = 'null'::jsonb;
  page := public.get_inspection_journal_page(med,pa,'Все','Вызов',t0,t1,0,30);
  assert page->>'totalCount' = '1' and page->>'refreshAfterMs' = '1';

  -- An unstarted request follows the current directory until it is archived.
  -- A search for the saved name must wake up when it becomes relevant again.
  update public.drivers set name='Другое имя' where id=ds;
  other := public.get_inspection_journal_page(a,null,'Все','Вызов',null,null,0,30);
  assert other->>'totalCount' = '0' and other->>'refreshAfterMs' = '1';
  update public.inspections set requested_at = cutoff where id = open_id;
  update public.inspections set requested_at = cutoff - interval '1 microsecond' where driver_id = dp;
  page := public.get_inspection_journal_page(a,null,'Просрочен',null,null,null,0,30);
  assert page->>'totalCount' = '4' and page#>>'{counts,Ожидание}' = '1' and page#>>'{counts,Явиться}' = '0', page;
  assert page->>'refreshAfterMs' = '43200000';
  other := public.get_inspection_journal_page(a,null,'Все',null,null,null,0,2);
  assert (other#>>'{inspections,0,id}')::bigint = late_id and other#>>'{inspections,1,overall_status}' = 'Просрочен';
  other := public.get_inspection_journal_page(a,null,'Все','Вызов',t0,t1,0,30);
  assert other->>'totalCount' = '0' and other->'refreshAfterMs' = 'null'::jsonb;
  other := public.get_inspection_journal_page(med,pa,'Все','Вызов',null,null,0,30);
  assert other->>'totalCount' = '0';
  other := public.get_inspection_journal_page(mech,pb,'Просрочен','Вызов',t1,null,0,30);
  assert other->>'totalCount' = '1' and (other#>>'{inspections,0,id}')::bigint = open_id;
  assert other#>>'{inspections,0,driver_name}' = 'Вызов';
  assert public.get_inspection_journal_page(a,null,'Все','Другое имя',null,null,0,30)->>'totalCount' = '0';
  assert other#>'{inspections,0}' @> '{"medical_status":"Не требуется","mechanic_status":"Просрочен","summon":false,"summon_acknowledged":false}'::jsonb;
  assert (other#>>'{inspections,0,completed_at}')::timestamptz = t1;
  other := public.get_inspection_journal_page(mech,pb,'Просрочен','Только первый',t0,t1,0,30);
  assert other->>'totalCount' = '1' and other#>>'{inspections,0,medical_status}' = 'Допущен';
  assert other#>>'{inspections,0,mechanic_status}' = 'Просрочен';
  assert (select completed_at is null and overall_status = 'Явиться' from public.inspections where id = open_id);
  perform public.expire_waiting_inspections();
  other := public.get_inspection_journal_page(a,null,'Просрочен',null,null,null,0,30);
  assert page->'counts' = other->'counts' and page->>'totalCount' = other->>'totalCount';
  assert (select jsonb_agg(row_data - 'updated_at' - 'version') from jsonb_array_elements(page->'inspections') row_data) =
         (select jsonb_agg(row_data - 'updated_at' - 'version') from jsonb_array_elements(other->'inspections') row_data);
  for first_id in select unnest(array[med, outsider, -1::bigint]) loop
    begin
      perform public.get_inspection_journal_page(first_id,null,'Все',null,null,null,0,30);
      raise exception 'Non-admin could read all points';
    exception when sqlstate 'PT403' then null; end;
  end loop;
  begin
    perform public.get_inspection_journal_page(med,pb,'Все',null,null,null,0,30);
    raise exception 'Employee read a different point';
  exception when sqlstate 'PT403' then null; end;
  update public.inspection_points set deleted_at = now() where id = pa;
  begin
    perform public.get_inspection_journal_page(med,pa,'Все',null,null,null,0,30);
    raise exception 'Employee read an archived point';
  exception when sqlstate 'PT403' then null; end;
end;
$$;
rollback;

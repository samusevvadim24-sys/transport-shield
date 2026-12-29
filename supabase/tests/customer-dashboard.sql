begin;
do $$
declare
  a bigint; b bigint; d bigint; i bigint; rev bigint; rev2 bigint; actor bigint;
  period text := to_char(statement_timestamp() at time zone 'Europe/Minsk','YYYY-MM');
begin
  insert into public.customers(name) values ('Первая') returning id into a;
  insert into public.customers(name) values ('Вторая') returning id into b;
  insert into public.drivers(name, customer_id, car_brand) values ('Тест', a, 'Машина') returning id into d;
  assert (select revision = 1 and inspection_month is null from public.customer_dashboard_updates where customer_id = a);
  insert into public.inspections(driver_id, requested_at, overall_status, completed_at, medical_status, medical_date)
    values (d,'2026-12-31 21:00:00+00','Допущен', now(), 'Допущен', now()) returning id into i;
  assert (select revision = 2 and inspection_month = '2027-01' from public.customer_dashboard_updates where customer_id = a);
  assert not exists (select from public.customer_dashboard_updates where customer_id = b);

  update public.drivers set customer_id = b where id = d;
  assert (select revision = 3 and inspection_month is null from public.customer_dashboard_updates where customer_id = a);
  assert (select revision = 1 and inspection_month is null from public.customer_dashboard_updates where customer_id = b);
  update public.inspections set overall_status = 'Не допущен' where id = i;
  assert (select revision = 4 and inspection_month = '2027-01' from public.customer_dashboard_updates where customer_id = a);
  assert (select revision = 1 from public.customer_dashboard_updates where customer_id = b);
  insert into public.inspections(driver_id, requested_at) values (d, statement_timestamp());
  assert (select revision = 2 and inspection_month = period from public.customer_dashboard_updates where customer_id = b);
  select id into i from public.inspections where driver_id=d and completed_at is null;
  insert into public.users(login,role) values ('signal-admin','admin') returning id into actor;
  update public.drivers set customer_id = a where id = d;
  assert (select customer_id=a from public.inspection_journal where id=i);
  select revision into rev from public.customer_dashboard_updates where customer_id = a;
  select revision into rev2 from public.customer_dashboard_updates where customer_id = b;
  perform public.annul_inspection(i,1,actor,'Закрыта без осмотра');
  assert (select customer_id=b from public.inspection_journal where id=i);
  assert (select revision=rev+1 and inspection_month=period from public.customer_dashboard_updates where customer_id=a);
  assert (select revision=rev2+1 and inspection_month=period from public.customer_dashboard_updates where customer_id=b);
  insert into public.inspections(driver_id,requested_at) values (d,statement_timestamp()) returning id into i;
  update public.drivers set customer_id=b where id=d;
  assert (select customer_id=b from public.inspection_journal where id=i);
  update public.inspections set requested_at=statement_timestamp()-interval '12 hours' where id=i;
  assert (select customer_id=a from public.inspection_journal where id=i);
  perform public.expire_waiting_inspections();
  assert (select customer_id=a and overall_status='Просрочен' from public.inspection_journal where id=i);
  update public.drivers set customer_id=a where id=d;
  update public.drivers set customer_id = b where id = d;
  select revision into rev from public.customer_dashboard_updates where customer_id = a;
  delete from public.drivers where id = d;
  assert (select revision > rev from public.customer_dashboard_updates where customer_id = a);
  delete from public.customers where id = b;
  assert not exists (select from public.customer_dashboard_updates where customer_id = b);
  assert has_table_privilege('anon', 'public.customer_dashboard_updates','select');
  assert not has_table_privilege('anon', 'public.customer_dashboard_updates','update');
  assert exists (select from pg_publication_tables where pubname = 'supabase_realtime' and tablename = 'customer_dashboard_updates');
end;
$$;
rollback;

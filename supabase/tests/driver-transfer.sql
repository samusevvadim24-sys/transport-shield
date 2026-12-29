begin;
do $$
declare
  admin_id bigint; a bigint; b bigint; d bigint; u bigint; result jsonb; candidate text;
  test_hash text := '$2a$12$abcdefghijklmnopqrstuvABCDEFGHIJKLMNOPQRSTUV1234567890a';
begin
  insert into public.users(login, role) values ('fleet-admin','admin') returning id into admin_id;
  insert into public.customers(number,name) values ('101','А') returning id into a;
  insert into public.customers(number,name) values ('202','Б') returning id into b;
  insert into public.users(login, role) values ('202.1','medic'), ('101.2','driver');
  insert into public.drivers(customer_id, driver_id, car_brand) values (a,'202.2','Устаревшая запись');
  assert public.next_driver_number(a) = '101.1';
  assert public.next_driver_number(b) = '202.3';
  begin
    perform public.admin_create_driver(admin_id,'101.1',test_hash,'ФИО',' ',null,a,'101.1',null,null,null,null,null,'both');
    raise exception 'Empty make accepted';
  exception when sqlstate 'PT422' then null; end;
  assert not exists (select from public.users where login = '101.1');
  result := public.admin_create_driver(admin_id,'101.1',test_hash,'ФИО',' Авто ',null,a,'101.1',null,null,null,null,null,'both');
  d := (result->>'id')::bigint;
  u := (result->>'user_id')::bigint;
  assert public.next_driver_number(a) = '101.3';
  assert public.next_driver_number(a,d) = '101.1';
  begin
    perform public.admin_update_driver(admin_id,d,'',null,'ФИО','Авто',null,b,null,null,null,null,null,null,'both');
    raise exception 'Code lost on transfer';
  exception when sqlstate 'PT422' then null; end;
  begin
    perform public.admin_update_driver(admin_id,d,'101.1',null,'ФИО','Авто',null,b,'101.1',null,null,null,null,null,'both');
    raise exception 'Transferred with old code';
  exception when sqlstate 'PT422' then null; end;
  begin
    perform public.admin_update_driver(admin_id,d,'101.1',null,'ФИО','Авто',null,b,'202.3',null,null,null,null,null,'both');
    raise exception 'Transferred with old login';
  exception when sqlstate 'PT422' then null; end;
  begin
    perform public.admin_update_driver(admin_id,d,'202.3',null,'ФИО',E'\t',null,b,'202.3',null,null,null,null,null,'both');
    raise exception 'Blank car brand accepted';
  exception when sqlstate 'PT422' then null; end;
  candidate := public.next_driver_number(b,d);
  insert into public.users(login,role) values (candidate,'mechanic');
  begin
    perform public.admin_update_driver(admin_id,d,candidate,null,'ФИО','Авто',null,b,candidate,null,null,null,null,null,'both');
    raise exception 'Stale preview accepted';
  exception when sqlstate 'PT409' then null; end;
  assert (select customer_id = a and driver_id = '101.1' and car_brand = 'Авто' from public.drivers where id = d);
  assert (select login = '101.1' from public.users where id = u);
  candidate := public.next_driver_number(b,d);
  result := public.admin_update_driver(admin_id,d,candidate,null,'ФИО','Авто',null,b,candidate,null,null,null,null,null,'both');
  assert result->>'login' = '202.4' and result->>'driver_id' = '202.4';
  assert (select customer_id = b and user_id = u from public.drivers where id = d);
  assert (select login = '202.4' and password_hash = test_hash from public.users where id = u);
  assert public.next_driver_number(a) = '101.1';
  assert public.next_driver_number(b) = '202.5';
  insert into public.users(login,role) select '202.' || n, 'driver' from generate_series(5,999) n;
  begin
    perform public.next_driver_number(b);
    raise exception 'Suggested a duplicate after number exhaustion';
  exception when sqlstate 'PT409' then null; end;
end;
$$;
rollback;

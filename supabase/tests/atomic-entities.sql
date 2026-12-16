-- Atomic driver/customer RPC checks and access hardening (3.8).
--
-- Run against the working database: the whole scenario runs inside a DO block
-- that always raises ROLLBACK_OK, so no test rows, users or balance changes
-- survive. Expect an error message:
--   ROLLBACK_OK :: PASS ... (all checks passed)

DO $do$
declare
  r text := '';
  v_admin bigint; v_nonadmin bigint; v_c bigint; v_c2 bigint; v_d bigint; v_ins bigint; v_tx bigint; v_uid bigint; v_res jsonb; v_login text;
  h1 text := '$2a$12$abcdefghijklmnopqrstuvABCDEFGHIJKLMNOPQRSTUV1234567890a';
  h2 text := '$2a$12$zzzzzzzzzzzzzzzzzzzzzzABCDEFGHIJKLMNOPQRSTUV1234567890z';
  v_ok boolean;
begin
  insert into public.users(login, password_hash, role) values ('__do_entity_admin__', h1, 'admin') returning id into v_admin;
  insert into public.users(login, password_hash, role) values ('__do_entity_nonadmin__', h1, 'customer') returning id into v_nonadmin;

  -- Customer creation through create_customer_with_user.
  begin
    v_res := to_jsonb(public.create_customer_with_user('__DO-C1__', '__DO Cust One__', h1, 'ООО', '123', 'Addr', '+375', 'e@x.by', 'Person', 'Bank', 'ACC', 'CN-1', '2026-01-02', 'REG-1', '2026-01-03', 'Dir', 'BIC'));
    v_c := (v_res->>'id')::bigint;
    select user_id into v_uid from public.customers where id = v_c;
    if v_c > 0 and v_uid is not null and exists(select 1 from public.users where id = v_uid and login = '__DO-C1__' and role = 'customer') then
      r := r || 'PASS customer create | ';
    else r := r || 'FAIL customer create ' || v_res::text || ' | '; end if;
  exception when others then r := r || 'FAIL customer create raised ' || sqlerrm || ' | '; end;
  begin
    perform public.create_customer_with_user('__DO-C2__', '__DO Cust Two__', h1);
    select id into v_c2 from public.customers where number = '__DO-C2__';
    r := r || 'PASS customer2 create | ';
  exception when others then r := r || 'FAIL customer2 create raised ' || sqlerrm || ' | '; end;
  begin
    perform public.create_customer_with_user('__DO-C1__', 'Dup', h1);
    r := r || 'FAIL customer dup accepted | ';
  exception when sqlstate 'PT409' then r := r || 'PASS customer dup PT409 | ';
  when others then r := r || 'FAIL customer dup code=' || sqlstate || ' ' || sqlerrm || ' | '; end;
  begin
    perform public.create_customer_with_user('__DO-CBAD__', 'Bad', 'notbcrypt');
    r := r || 'FAIL customer bad hash accepted | ';
  exception when sqlstate 'PT422' then
    if not exists(select 1 from public.users where login='__DO-CBAD__') then r := r || 'PASS customer bad hash PT422 no user | ';
    else r := r || 'FAIL customer bad hash left user | '; end if;
  when others then r := r || 'FAIL customer bad hash code=' || sqlstate || ' | '; end;

  -- Customer update: number syncs to login, balance/id/user_id are not writable.
  update public.customers set balance = 12.34 where id = v_c;
  v_res := public.admin_update_customer(v_admin, v_c, '__DO-C1N__', 'New Name', 'ЗАО', '456', 'New Addr', '+3751', 'n@x.by', 'P2', 'Bank2', 'ACC2', 'BIC2', 'CN2', '2026-02-02', 'REG2', '2026-02-03', 'Dir2');
  if v_res->>'name' = 'New Name' and v_res->>'number' = '__DO-C1N__' and (v_res->>'balance')::numeric = 12.34
     and exists(select 1 from public.users where id = v_uid and login = '__DO-C1N__') then
    r := r || 'PASS customer update/login/balance | ';
  else r := r || 'FAIL customer update ' || v_res::text || ' | '; end if;
  begin
    perform public.admin_update_customer(v_admin, v_c, '__DO-C2__', 'Clash', null,null,null,null,null,null,null,null,null,null,null,null,null,null);
    r := r || 'FAIL customer number clash accepted | ';
  exception when sqlstate 'PT409' then r := r || 'PASS customer number clash PT409 | ';
  when others then r := r || 'FAIL customer clash code=' || sqlstate || ' ' || sqlerrm || ' | '; end;
  begin
    perform public.admin_update_customer(v_nonadmin, v_c, '__DO-C1N__', 'X', null,null,null,null,null,null,null,null,null,null,null,null,null,null);
    r := r || 'FAIL customer update nonadmin accepted | ';
  exception when sqlstate 'PT403' then r := r || 'PASS customer update nonadmin PT403 | ';
  when others then r := r || 'FAIL customer nonadmin code=' || sqlstate || ' | '; end;

  -- Customer deletion is refused while anything is linked, allowed when clean.
  begin
    perform public.delete_customer_with_user(v_c);
    r := r || 'FAIL customer delete with balance accepted | ';
  exception when sqlstate 'PT409' then r := r || 'PASS customer delete balance PT409 | ';
  when others then r := r || 'FAIL customer delete balance code=' || sqlstate || ' ' || sqlerrm || ' | '; end;
  update public.customers set balance = 0 where id = v_c2;
  begin
    perform public.delete_customer_with_user(v_c2);
    if not exists(select 1 from public.customers where id = v_c2) and not exists(select 1 from public.users where login = '__DO-C2__') then
      r := r || 'PASS clean customer+user deleted | ';
    else r := r || 'FAIL clean customer delete leftovers | '; end if;
  exception when others then r := r || 'FAIL clean customer delete raised ' || sqlerrm || ' | '; end;
  begin
    perform public.delete_customer_with_user(-999);
    r := r || 'FAIL missing customer delete accepted | ';
  exception when sqlstate 'PT404' then r := r || 'PASS missing customer PT404 | ';
  when others then r := r || 'FAIL missing customer code=' || sqlstate || ' | '; end;

  -- Driver create (one RPC creates user + driver).
  update public.customers set balance = 0 where id = v_c;
  v_res := public.admin_create_driver(v_admin, '__DO-DRV1__', h1, '__DO Driver One__', 'Volvo', '1234AB-7', v_c, '__DO.C1.1__', '2027-01-01'::date, '2027-02-01'::date, 'LIC1', '2027-03-01'::date, '2027-04-01'::date, 'mechanic', true);
  v_d := (v_res->>'id')::bigint;
  if v_d > 0 and v_res->>'login' = '__DO-DRV1__' and v_res->>'inspection_scope' = 'mechanic' and (v_res->>'is_blacklisted')::boolean = true
     and exists(select 1 from public.users where id = (v_res->>'user_id')::bigint and role='driver' and login='__DO-DRV1__') then
    r := r || 'PASS driver create | ';
  else r := r || 'FAIL driver create ' || coalesce(v_res::text,'null') || ' | '; end if;
  begin
    perform public.admin_create_driver(v_admin, '__DO-DRV1__', h1, 'Dup', '', '', v_c, '__DO.C1.2__', null,null,null,null,null,'both',false);
    r := r || 'FAIL driver dup login accepted | ';
  exception when sqlstate 'PT409' then r := r || 'PASS driver dup login PT409 | ';
  when others then r := r || 'FAIL driver dup login code=' || sqlstate || ' ' || sqlerrm || ' | '; end;
  begin
    perform public.admin_create_driver(v_admin, '__DO-DRVX__', h1, 'Dup', '', '', v_c, '__DO.C1.1__', null,null,null,null,null,'both',false);
    r := r || 'FAIL driver dup code accepted | ';
  exception when sqlstate 'PT409' then r := r || 'PASS driver dup code PT409 | ';
  when others then r := r || 'FAIL driver dup code code=' || sqlstate || ' ' || sqlerrm || ' | '; end;
  begin
    perform public.admin_create_driver(v_admin, '__DO-DRVX2__', 'bad', 'Name', '', '', v_c, '__DO.C1.3__', null,null,null,null,null,'both',false);
    r := r || 'FAIL driver bad hash accepted | ';
  exception when sqlstate 'PT422' then r := r || 'PASS driver bad hash PT422 | ';
  when others then r := r || 'FAIL driver bad hash code=' || sqlstate || ' | '; end;
  begin
    perform public.admin_create_driver(v_admin, '__DO-DRVX3__', h1, 'Name', '', '', v_c, '__DO.C1.4__', null,null,null,null,null,'wrong',false);
    r := r || 'FAIL driver bad scope accepted | ';
  exception when sqlstate 'PT422' then r := r || 'PASS driver bad scope PT422 | ';
  when others then r := r || 'FAIL driver bad scope code=' || sqlstate || ' | '; end;

  -- Driver update (login/password/blacklist/scope) and login clash.
  v_res := public.admin_update_driver(v_admin, v_d, '__DO-DRV1N__', h2, '__DO Driver Renamed__', 'MAN', '7777AA-7', v_c, '__DO.C1.1N__', '2028-01-01'::date, '2028-02-01'::date, 'LIC2', '2028-03-01'::date, '2028-04-01'::date, 'medical', false);
  v_uid := (v_res->>'user_id')::bigint;
  if v_res->>'name' = '__DO Driver Renamed__' and v_res->>'driver_id' = '__DO.C1.1N__' and v_res->>'inspection_scope' = 'medical'
     and (v_res->>'is_blacklisted')::boolean = false and v_res->>'login' = '__DO-DRV1N__'
     and exists(select 1 from public.users where id = v_uid and login = '__DO-DRV1N__' and password_hash = h2) then
    r := r || 'PASS driver update (login/password/blacklist) | ';
  else r := r || 'FAIL driver update ' || coalesce(v_res::text,'null') || ' | '; end if;
  begin
    perform public.admin_update_driver(v_admin, v_d, '__DO-C1N__', null, 'X', '', '', v_c, '__DO.C1.1N__', null,null,null,null,null,'both',null);
    r := r || 'FAIL driver login clash accepted | ';
  exception when sqlstate 'PT409' then r := r || 'PASS driver login clash PT409 | ';
  when others then r := r || 'FAIL driver login clash code=' || sqlstate || ' ' || sqlerrm || ' | '; end;
  begin
    perform public.admin_update_driver(v_nonadmin, v_d, '__DO-DRV1N__', null, 'X', '', '', v_c, '__DO.C1.1N__', null,null,null,null,null,'both',null);
    r := r || 'FAIL driver update nonadmin accepted | ';
  exception when sqlstate 'PT403' then r := r || 'PASS driver update nonadmin PT403 | ';
  when others then r := r || 'FAIL driver update nonadmin code=' || sqlstate || ' | '; end;

  -- Legacy wrapper update_driver_record (p_password is a bcrypt hash).
  v_res := public.update_driver_record(v_admin, 'MAN2', '8888BB-7', v_c, '__DO.C1.1N__', v_d, 'both', '2029-01-01'::date, '2029-02-01'::date, 'LIC3', '__DO-DRV1W__', '2029-03-01'::date, '__DO Driver Wrapper__', h1, '2029-04-01'::date)::jsonb;
  if v_res->>'name' = '__DO Driver Wrapper__' and v_res->>'login' = '__DO-DRV1W__'
     and exists(select 1 from public.users where id = v_uid and login='__DO-DRV1W__' and password_hash=h1) then
    r := r || 'PASS update_driver_record wrapper | ';
  else r := r || 'FAIL update_driver_record ' || coalesce(v_res::text,'null') || ' | '; end if;

  -- Driver delete snapshots the driver identity in the ledger and removes the user.
  insert into public.customer_balance_transactions(customer_id, amount, type, description, driver_id)
  values (v_c, -0.90, 'inspection', '__do tx snapshot__', v_d) returning id into v_tx;
  v_ok := public.delete_driver_record(v_admin, v_d);
  if v_ok and not exists(select 1 from public.drivers where id = v_d) and not exists(select 1 from public.users where id = v_uid)
     and exists(select 1 from public.customer_balance_transactions where id = v_tx and driver_name = '__DO Driver Wrapper__' and driver_car_brand = 'MAN2' and driver_car_number = '8888BB-7') then
    r := r || 'PASS delete driver tx snapshot+user | ';
  else r := r || 'FAIL delete driver | '; end if;
  begin
    perform public.delete_driver_record(v_admin, v_d);
    r := r || 'FAIL delete missing driver accepted | ';
  exception when sqlstate 'PT404' then r := r || 'PASS delete missing driver PT404 | ';
  when others then r := r || 'FAIL delete missing driver code=' || sqlstate || ' | '; end;
  begin
    perform public.delete_driver_and_user(v_nonadmin, -1);
    r := r || 'FAIL delete nonadmin accepted | ';
  exception when sqlstate 'PT403' then r := r || 'PASS delete driver nonadmin PT403 | ';
  when others then r := r || 'FAIL delete nonadmin code=' || sqlstate || ' | '; end;

  -- Customer deletion is blocked by linked drivers/transactions, allowed after cleanup.
  insert into public.drivers(name, car_brand, car_number, customer_id) values ('__DO link driver__', 'X', 'Y', v_c) returning id into v_d;
  begin
    perform public.delete_customer_with_user(v_c);
    r := r || 'FAIL customer delete with drivers accepted | ';
  exception when sqlstate 'PT409' then
    if sqlerrm like '%водители: 1%' and sqlerrm like '%финансовые операции: 1%' then r := r || 'PASS customer delete linked PT409 msg | ';
    else r := r || 'FAIL customer delete linked msg=' || sqlerrm || ' | '; end if;
  when others then r := r || 'FAIL customer delete linked code=' || sqlstate || ' ' || sqlerrm || ' | '; end;
  delete from public.drivers where id = v_d;
  delete from public.customer_balance_transactions where id = v_tx;
  update public.customers set balance = 0 where id = v_c;
  perform public.delete_customer_with_user(v_c);
  if not exists(select 1 from public.customers where id = v_c) and not exists(select 1 from public.users where id = v_uid) then
    r := r || 'PASS customer delete clean | ';
  else r := r || 'FAIL customer delete clean leftovers | '; end if;

  -- Privileges: no browser writes, no browser RPC execution, users columns limited.
  if has_function_privilege('anon','public.admin_create_driver(bigint,text,text,text,text,text,bigint,text,date,date,text,date,date,text,boolean)','EXECUTE') then r := r || 'FAIL anon execute admin_create_driver | '; else r := r || 'PASS anon no function execute | '; end if;
  if has_function_privilege('authenticated','public.delete_driver_record(bigint,bigint)','EXECUTE') then r := r || 'FAIL auth execute delete_driver_record | '; else r := r || 'PASS auth no function execute | '; end if;
  if has_function_privilege('service_role','public.admin_create_driver(bigint,text,text,text,text,text,bigint,text,date,date,text,date,date,text,boolean)','EXECUTE') and has_function_privilege('service_role','public.delete_customer_with_user(bigint)','EXECUTE') and has_function_privilege('service_role','public.get_auth_session(text)','EXECUTE') then r := r || 'PASS service_role execute | '; else r := r || 'FAIL service_role execute | '; end if;
  if has_table_privilege('anon','public.customers','INSERT') or has_table_privilege('anon','public.customers','UPDATE') or has_table_privilege('anon','public.customers','DELETE') then r := r || 'FAIL anon customer writes | '; else r := r || 'PASS anon no customer writes | '; end if;
  if has_table_privilege('anon','public.drivers','UPDATE') or has_table_privilege('anon','public.users','UPDATE') then r := r || 'FAIL anon driver/user writes | '; else r := r || 'PASS anon no driver/user writes | '; end if;
  if has_table_privilege('anon','public.inspection_points','UPDATE') or has_table_privilege('anon','public.system_settings','UPDATE') or has_table_privilege('anon','public.system_settings','INSERT') then r := r || 'FAIL anon settings writes | '; else r := r || 'PASS anon no settings writes | '; end if;
  if has_table_privilege('anon','public.customer_balance_transactions','SELECT') or has_table_privilege('anon','public.auth_sessions','SELECT') then r := r || 'FAIL anon sensitive read | '; else r := r || 'PASS anon no sensitive table read | '; end if;
  if has_table_privilege('anon','public.customers','SELECT') and has_table_privilege('anon','public.drivers','SELECT') and has_table_privilege('anon','public.inspections','SELECT') and has_table_privilege('anon','public.inspection_points','SELECT') and has_table_privilege('anon','public.system_settings','SELECT') then r := r || 'PASS anon public reads | '; else r := r || 'FAIL anon public reads | '; end if;
  if has_column_privilege('anon','public.users','id','SELECT') and has_column_privilege('anon','public.users','login','SELECT') and has_column_privilege('anon','public.users','role','SELECT') and not has_column_privilege('anon','public.users','password_hash','SELECT') then r := r || 'PASS users column grants hide password_hash | '; else r := r || 'FAIL users column grants | '; end if;
  if not exists(select 1 from pg_policies where schemaname='public' and tablename='customers' and policyname='Full access to customers')
     and not exists(select 1 from pg_policies where schemaname='public' and tablename='users' and cmd in ('INSERT','UPDATE','DELETE'))
     and not exists(select 1 from pg_policies where schemaname='public' and tablename='inspection_points' and cmd in ('INSERT','UPDATE','DELETE'))
     and not exists(select 1 from pg_policies where schemaname='public' and tablename='system_settings' and cmd in ('INSERT','UPDATE','DELETE')) then r := r || 'PASS write policies removed | '; else r := r || 'FAIL write policies remain | '; end if;

  raise exception 'ROLLBACK_OK' using errcode = 'ZZ999';
exception when others then
  if sqlerrm = 'ROLLBACK_OK' then raise exception 'ROLLBACK_OK :: %', r;
  else raise exception 'TESTFAIL :: % :: %', sqlerrm, r; end if;
end;
$do$;

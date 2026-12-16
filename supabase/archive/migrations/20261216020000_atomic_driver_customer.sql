-- Atomic driver/customer operations and access hardening.
--
-- * driver create/update/delete run in one database function (one transaction);
-- * customers create/update/delete run in one database function, deletion is
--   refused while drivers, inspections, financial operations or a non-zero
--   balance are linked to the customer;
-- * every write from the browser is disabled: the browser client only reads,
--   all mutations go through the server API using service_role;
-- * SECURITY DEFINER functions are no longer executable by anon/authenticated.

-- ---------------------------------------------------------------------------
-- Drivers
-- ---------------------------------------------------------------------------

create or replace function public.admin_create_driver(
  p_admin_id bigint,
  p_login text,
  p_password_hash text,
  p_name text,
  p_car_brand text,
  p_car_number text,
  p_customer_id bigint,
  p_driver_code text,
  p_insurance_expiry date,
  p_license_expiry date,
  p_license_number text,
  p_medical_expiry date,
  p_tech_inspection_expiry date,
  p_inspection_scope text,
  p_is_blacklisted boolean default false
) returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_login text := btrim(coalesce(p_login, ''));
  v_name text := btrim(coalesce(p_name, ''));
  v_code text := nullif(btrim(coalesce(p_driver_code, '')), '');
  v_scope text := coalesce(nullif(btrim(coalesce(p_inspection_scope, '')), ''), 'both');
  v_user public.users%rowtype;
  v_driver public.drivers%rowtype;
begin
  if not exists (select 1 from public.users where id = p_admin_id and role = 'admin') then
    raise exception 'Недостаточно прав' using errcode = 'PT403';
  end if;
  if v_login = '' then
    raise exception 'Логин обязателен' using errcode = 'PT422';
  end if;
  if v_code is null then
    raise exception 'Номер водителя обязателен' using errcode = 'PT422';
  end if;
  if v_name = '' then
    raise exception 'ФИО водителя обязательно' using errcode = 'PT422';
  end if;
  if p_password_hash is null or left(p_password_hash, 4) not in ('$2a$', '$2b$', '$2y$') then
    raise exception 'Ожидался bcrypt password_hash' using errcode = 'PT422';
  end if;
  if v_scope not in ('medical', 'mechanic', 'both') then
    raise exception 'Некорректный тип осмотра водителя' using errcode = 'PT422';
  end if;
  if p_customer_id is null or not exists (select 1 from public.customers where id = p_customer_id) then
    raise exception 'Заказчик не найден' using errcode = 'PT422';
  end if;
  if exists (select 1 from public.users where login = v_login) then
    raise exception 'Пользователь с логином % уже существует', v_login using errcode = 'PT409';
  end if;
  if exists (select 1 from public.drivers where driver_id = v_code) then
    raise exception 'Водитель с номером % уже существует', v_code using errcode = 'PT409';
  end if;

  insert into public.users (login, password_hash, role)
  values (v_login, p_password_hash, 'driver')
  returning * into v_user;

  insert into public.drivers (
    name, car_brand, car_number, customer_id, user_id, driver_id,
    insurance_expiry, license_expiry, license_number, medical_expiry,
    tech_inspection_expiry, inspection_scope, is_blacklisted
  ) values (
    v_name,
    nullif(btrim(coalesce(p_car_brand, '')), ''),
    nullif(btrim(coalesce(p_car_number, '')), ''),
    p_customer_id,
    v_user.id,
    v_code,
    p_insurance_expiry,
    p_license_expiry,
    nullif(btrim(coalesce(p_license_number, '')), ''),
    p_medical_expiry,
    p_tech_inspection_expiry,
    v_scope,
    coalesce(p_is_blacklisted, false)
  )
  returning * into v_driver;

  return jsonb_build_object(
    'id', v_driver.id,
    'user_id', v_driver.user_id,
    'login', v_user.login,
    'name', v_driver.name,
    'driver_id', v_driver.driver_id,
    'customer_id', v_driver.customer_id,
    'inspection_scope', v_driver.inspection_scope,
    'is_blacklisted', v_driver.is_blacklisted
  );
exception when unique_violation then
  raise exception 'Логин или номер водителя уже заняты' using errcode = 'PT409';
end;
$$;

create or replace function public.admin_update_driver(
  p_admin_id bigint,
  p_driver_id bigint,
  p_login text,
  p_password_hash text,
  p_name text,
  p_car_brand text,
  p_car_number text,
  p_customer_id bigint,
  p_driver_code text,
  p_insurance_expiry date,
  p_license_expiry date,
  p_license_number text,
  p_medical_expiry date,
  p_tech_inspection_expiry date,
  p_inspection_scope text,
  p_is_blacklisted boolean default null
) returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_driver public.drivers%rowtype;
  v_result public.drivers%rowtype;
  v_login text := btrim(coalesce(p_login, ''));
  v_name text := btrim(coalesce(p_name, ''));
  v_code text := nullif(btrim(coalesce(p_driver_code, '')), '');
  v_scope text := coalesce(nullif(btrim(coalesce(p_inspection_scope, '')), ''), 'both');
  v_hash text := nullif(btrim(coalesce(p_password_hash, '')), '');
  v_login_result text;
begin
  if not exists (select 1 from public.users where id = p_admin_id and role = 'admin') then
    raise exception 'Недостаточно прав' using errcode = 'PT403';
  end if;

  select * into v_driver from public.drivers where id = p_driver_id for update;
  if not found then
    raise exception 'Водитель не найден' using errcode = 'PT404';
  end if;

  if v_name = '' then
    raise exception 'ФИО водителя обязательно' using errcode = 'PT422';
  end if;
  if v_scope not in ('medical', 'mechanic', 'both') then
    raise exception 'Некорректный тип осмотра водителя' using errcode = 'PT422';
  end if;
  if p_customer_id is null or not exists (select 1 from public.customers where id = p_customer_id) then
    raise exception 'Заказчик не найден' using errcode = 'PT422';
  end if;
  if v_code is not null and exists (
    select 1 from public.drivers where driver_id = v_code and id <> p_driver_id
  ) then
    raise exception 'Водитель с номером % уже существует', v_code using errcode = 'PT409';
  end if;
  if v_login <> '' and v_driver.user_id is not null and exists (
    select 1 from public.users where login = v_login and id <> v_driver.user_id
  ) then
    raise exception 'Пользователь с логином % уже существует', v_login using errcode = 'PT409';
  end if;
  if (v_login <> '' or v_hash is not null) and v_driver.user_id is null then
    raise exception 'У водителя нет учётной записи' using errcode = 'PT422';
  end if;
  if v_hash is not null and left(v_hash, 4) not in ('$2a$', '$2b$', '$2y$') then
    raise exception 'Ожидался bcrypt password_hash' using errcode = 'PT422';
  end if;

  if v_login <> '' then
    update public.users set login = v_login where id = v_driver.user_id;
  end if;
  if v_hash is not null then
    update public.users set password_hash = v_hash where id = v_driver.user_id;
  end if;

  update public.drivers set
    name = v_name,
    car_brand = nullif(btrim(coalesce(p_car_brand, '')), ''),
    car_number = nullif(btrim(coalesce(p_car_number, '')), ''),
    customer_id = p_customer_id,
    driver_id = v_code,
    insurance_expiry = p_insurance_expiry,
    license_expiry = p_license_expiry,
    license_number = nullif(btrim(coalesce(p_license_number, '')), ''),
    medical_expiry = p_medical_expiry,
    tech_inspection_expiry = p_tech_inspection_expiry,
    inspection_scope = v_scope,
    is_blacklisted = coalesce(p_is_blacklisted, is_blacklisted)
  where id = p_driver_id
  returning * into v_result;

  select login into v_login_result from public.users where id = v_result.user_id;
  return to_jsonb(v_result) || jsonb_build_object('login', v_login_result);
exception when unique_violation then
  raise exception 'Логин или номер водителя уже заняты' using errcode = 'PT409';
end;
$$;

-- Legacy signature kept for compatibility, now transactional and with the
-- correct p_password (bcrypt hash) argument.
create or replace function public.update_driver_record(
  p_admin_id bigint,
  p_car_brand text,
  p_car_number text,
  p_customer_id bigint,
  p_driver_code text,
  p_driver_id bigint,
  p_inspection_scope text,
  p_insurance_expiry date,
  p_license_expiry date,
  p_license_number text,
  p_login text,
  p_medical_expiry date,
  p_name text,
  p_password text,
  p_tech_inspection_expiry date
) returns json language plpgsql security definer set search_path = '' as $$
declare
  v_result jsonb;
begin
  v_result := public.admin_update_driver(
    p_admin_id, p_driver_id, p_login, p_password, p_name,
    p_car_brand, p_car_number, p_customer_id, p_driver_code,
    p_insurance_expiry, p_license_expiry, p_license_number,
    p_medical_expiry, p_tech_inspection_expiry, p_inspection_scope, null
  );
  return v_result::json;
end;
$$;

create or replace function public.delete_driver_record(
  p_admin_id bigint,
  p_driver_id bigint
) returns boolean language plpgsql security definer set search_path = '' as $$
declare
  v_user_id bigint;
  v_name text;
  v_car_brand text;
  v_car_number text;
begin
  if not exists (
    select 1 from public.users u where u.id = p_admin_id and u.role = 'admin'
  ) then
    raise exception 'Недостаточно прав' using errcode = 'PT403';
  end if;

  select d.user_id, d.name, d.car_brand, d.car_number
    into v_user_id, v_name, v_car_brand, v_car_number
    from public.drivers d
   where d.id = p_driver_id
     for update;

  if not found then
    raise exception 'Водитель не найден' using errcode = 'PT404';
  end if;

  -- Freeze the driver's identity in every financial transaction before deletion.
  update public.customer_balance_transactions t
     set driver_name = coalesce(t.driver_name, v_name),
         driver_car_brand = coalesce(t.driver_car_brand, v_car_brand),
         driver_car_number = coalesce(t.driver_car_number, v_car_number)
   where t.driver_id = p_driver_id;

  delete from public.drivers where id = p_driver_id;

  if v_user_id is not null then
    delete from public.users
     where id = v_user_id
       and role = 'driver'
       and not exists (select 1 from public.drivers where user_id = v_user_id);
  end if;

  return true;
end;
$$;

create or replace function public.delete_driver_and_user(
  p_admin_id bigint,
  p_driver_id bigint
) returns void language plpgsql security definer set search_path = '' as $$
begin
  perform public.delete_driver_record(p_admin_id, p_driver_id);
end;
$$;

-- ---------------------------------------------------------------------------
-- Customers
-- ---------------------------------------------------------------------------

create or replace function public.create_customer_with_user(
  p_number text,
  p_name text,
  p_password_hash text,
  p_type text default null,
  p_unp text default null,
  p_address text default null,
  p_phone text default null,
  p_email text default null,
  p_contact_person text default null,
  p_bank_name text default null,
  p_bank_account text default null,
  p_contract_number text default null,
  p_contract_date date default null,
  p_registration_number text default null,
  p_registration_date date default null,
  p_director_name text default null,
  p_bank_bic text default null
) returns public.customers language plpgsql security definer set search_path = '' as $$
declare
  v_number text := btrim(coalesce(p_number, ''));
  v_name text := btrim(coalesce(p_name, ''));
  v_user_id bigint;
  v_customer public.customers;
begin
  if v_number = '' then
    raise exception 'Номер заказчика обязателен' using errcode = 'PT422';
  end if;
  if v_name = '' then
    raise exception 'Название заказчика обязательно' using errcode = 'PT422';
  end if;
  if p_password_hash is null or left(p_password_hash, 4) not in ('$2a$', '$2b$', '$2y$') then
    raise exception 'Ожидался bcrypt password_hash' using errcode = 'PT422';
  end if;
  if exists (select 1 from public.customers where number = v_number) then
    raise exception 'Заказчик с номером % уже существует', v_number using errcode = 'PT409';
  end if;
  if exists (select 1 from public.users where login = v_number) then
    raise exception 'Пользователь с логином % уже существует', v_number using errcode = 'PT409';
  end if;

  insert into public.users (login, password_hash, role)
  values (v_number, p_password_hash, 'customer')
  returning id into v_user_id;

  insert into public.customers (
    created_at, user_id, number, name, type, unp, address, phone, email,
    contact_person, bank_name, bank_account, contract_number, contract_date,
    registration_number, registration_date, director_name, bank_bic
  ) values (
    now(), v_user_id, v_number, v_name, p_type, p_unp, p_address, p_phone, p_email,
    p_contact_person, p_bank_name, p_bank_account, p_contract_number, p_contract_date,
    p_registration_number, p_registration_date, p_director_name, p_bank_bic
  )
  returning * into v_customer;

  return v_customer;
exception when unique_violation then
  raise exception 'Заказчик с номером % уже существует', v_number using errcode = 'PT409';
end;
$$;

create or replace function public.admin_update_customer(
  p_admin_id bigint,
  p_customer_id bigint,
  p_number text,
  p_name text,
  p_type text,
  p_unp text,
  p_address text,
  p_phone text,
  p_email text,
  p_contact_person text,
  p_bank_name text,
  p_bank_account text,
  p_bank_bic text,
  p_contract_number text,
  p_contract_date date,
  p_registration_number text,
  p_registration_date date,
  p_director_name text
) returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_customer public.customers%rowtype;
  v_result public.customers%rowtype;
  v_number text := btrim(coalesce(p_number, ''));
  v_name text := btrim(coalesce(p_name, ''));
begin
  if not exists (select 1 from public.users where id = p_admin_id and role = 'admin') then
    raise exception 'Недостаточно прав' using errcode = 'PT403';
  end if;

  select * into v_customer from public.customers where id = p_customer_id for update;
  if not found then
    raise exception 'Заказчик не найден' using errcode = 'PT404';
  end if;

  if v_number = '' then
    raise exception 'Номер заказчика обязателен' using errcode = 'PT422';
  end if;
  if v_name = '' then
    raise exception 'Название заказчика обязательно' using errcode = 'PT422';
  end if;
  if exists (select 1 from public.customers where number = v_number and id <> p_customer_id) then
    raise exception 'Заказчик с номером % уже существует', v_number using errcode = 'PT409';
  end if;
  if v_customer.user_id is not null and v_number is distinct from v_customer.number and exists (
    select 1 from public.users where login = v_number and id <> v_customer.user_id
  ) then
    raise exception 'Пользователь с логином % уже существует', v_number using errcode = 'PT409';
  end if;

  if v_customer.user_id is not null and v_number is distinct from v_customer.number then
    update public.users set login = v_number where id = v_customer.user_id;
  end if;

  update public.customers set
    number = v_number,
    name = v_name,
    type = nullif(btrim(coalesce(p_type, '')), ''),
    unp = nullif(btrim(coalesce(p_unp, '')), ''),
    address = nullif(btrim(coalesce(p_address, '')), ''),
    phone = nullif(btrim(coalesce(p_phone, '')), ''),
    email = nullif(btrim(coalesce(p_email, '')), ''),
    contact_person = nullif(btrim(coalesce(p_contact_person, '')), ''),
    bank_name = nullif(btrim(coalesce(p_bank_name, '')), ''),
    bank_account = nullif(btrim(coalesce(p_bank_account, '')), ''),
    bank_bic = nullif(btrim(coalesce(p_bank_bic, '')), ''),
    contract_number = nullif(btrim(coalesce(p_contract_number, '')), ''),
    contract_date = p_contract_date,
    registration_number = nullif(btrim(coalesce(p_registration_number, '')), ''),
    registration_date = p_registration_date,
    director_name = nullif(btrim(coalesce(p_director_name, '')), '')
  where id = p_customer_id
  returning * into v_result;

  return to_jsonb(v_result);
exception when unique_violation then
  raise exception 'Заказчик с номером % уже существует', v_number using errcode = 'PT409';
end;
$$;

create or replace function public.delete_customer_with_user(
  p_customer_id bigint
) returns void language plpgsql security definer set search_path = '' as $$
declare
  v_user_id bigint;
  v_balance numeric;
  v_drivers bigint;
  v_inspections bigint;
  v_transactions bigint;
begin
  select user_id, balance
    into v_user_id, v_balance
    from public.customers
   where id = p_customer_id
     for update;

  if not found then
    raise exception 'Заказчик не найден' using errcode = 'PT404';
  end if;

  select count(*) into v_drivers from public.drivers where customer_id = p_customer_id;
  select count(*) into v_inspections
    from public.inspections i
    join public.drivers d on d.id = i.driver_id
   where d.customer_id = p_customer_id;
  select count(*) into v_transactions
    from public.customer_balance_transactions
   where customer_id = p_customer_id;

  if v_drivers > 0 or v_inspections > 0 or v_transactions > 0 or coalesce(v_balance, 0) <> 0 then
    raise exception 'Нельзя удалить заказчика: есть связанные записи (водители: %, осмотры: %, финансовые операции: %, баланс: %)',
      v_drivers, v_inspections, v_transactions, coalesce(v_balance, 0)
      using errcode = 'PT409';
  end if;

  delete from public.customers where id = p_customer_id;

  if v_user_id is not null then
    delete from public.users
     where id = v_user_id
       and role = 'customer'
       and not exists (select 1 from public.customers where user_id = v_user_id);
  end if;
end;
$$;

-- ---------------------------------------------------------------------------
-- Access hardening: browser roles may only read what the UI needs
-- ---------------------------------------------------------------------------

revoke insert, update, delete, truncate, references, trigger on table
  public.auth_sessions,
  public.customer_balance_transactions,
  public.customers,
  public.drivers,
  public.inspection_events,
  public.inspection_points,
  public.inspections,
  public.system_settings,
  public.users
from anon, authenticated;

revoke all on table public.auth_sessions, public.customer_balance_transactions, public.inspection_events
  from anon, authenticated;

grant select on table
  public.customers,
  public.drivers,
  public.inspections,
  public.inspection_points,
  public.system_settings
to anon, authenticated;

-- The users table must never expose password_hash to the browser.
revoke select on table public.users from anon, authenticated;
grant select (id, login, role, inspection_point_id) on table public.users to anon, authenticated;

drop policy if exists "Full access to customers" on public.customers;
drop policy if exists "inspection_points_update" on public.inspection_points;
drop policy if exists "inspection_points_update_authenticated" on public.inspection_points;
drop policy if exists "Custom auth can insert system settings" on public.system_settings;
drop policy if exists "Admins can update system settings" on public.system_settings;
drop policy if exists "Custom auth can update system settings" on public.system_settings;
drop policy if exists "Enable insert for authenticated users" on public.users;
drop policy if exists "Allow password update" on public.users;

-- No browser-callable RPCs: all functions are executed by the server only.
do $hardening$
declare
  r record;
begin
  for r in
    select p.proname, pg_get_function_identity_arguments(p.oid) as args
      from pg_proc p
     where p.pronamespace = 'public'::regnamespace
       and p.prokind in ('f', 'p')
  loop
    execute format(
      'revoke all on function public.%I(%s) from public, anon, authenticated',
      r.proname, r.args
    );
    execute format(
      'grant execute on function public.%I(%s) to service_role',
      r.proname, r.args
    );
  end loop;
end;
$hardening$;

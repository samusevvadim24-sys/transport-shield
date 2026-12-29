set local lock_timeout = '5s';

-- Login names share one namespace across all user roles. Check old codes in
-- other fleets as well, including records with no linked user.
create index drivers_code_idx on public.drivers(driver_id);
create function public.next_driver_number(p_customer_id bigint, p_driver_id bigint default null)
returns text language plpgsql stable security invoker set search_path = '' as $$
declare
  prefix text;
  result text;
  own_user bigint;
begin
  select nullif(btrim(number), '') into prefix from public.customers where id = p_customer_id;
  if not found then raise exception 'Заказчик не найден' using errcode = 'PT404'; end if;
  if prefix is null then raise exception 'У выбранного заказчика не указан номер' using errcode = 'PT422'; end if;
  if p_driver_id is not null then
    select user_id into own_user from public.drivers where id = p_driver_id;
    if not found then raise exception 'Водитель не найден' using errcode = 'PT404'; end if;
  end if;
  select prefix || '.' || n into result from generate_series(1, 999) n
   where not exists (select from public.users u where u.login = prefix || '.' || n and u.id is distinct from own_user)
     and not exists (select from public.drivers d where d.driver_id = prefix || '.' || n and d.id is distinct from p_driver_id)
   order by n limit 1;
  if result is null then raise exception 'У заказчика заняты все номера от 1 до 999' using errcode = 'PT409'; end if;
  return result;
end;
$$;
revoke all on function public.next_driver_number(bigint, bigint) from public, anon, authenticated;
grant execute on function public.next_driver_number(bigint, bigint) to service_role;

-- Both admin RPCs write the account and driver within the same transaction.
-- Validate the actual account here, after the login change. A stale preview
-- or invalid transfer rolls back both writes. Keep legacy custom identifiers
-- on unrelated edits; never rewrite existing accounts as part of migration.
create function inspection_history.validate_driver_details() returns trigger
language plpgsql security invoker set search_path = '' as $$
declare
  prefix text;
  account_login text;
  transferred boolean := tg_op = 'UPDATE' and new.customer_id is distinct from old.customer_id;
  rekeyed boolean := tg_op = 'INSERT' or new.driver_id is distinct from old.driver_id;
begin
  new.car_brand := btrim(new.car_brand);
  if new.car_brand is null or new.car_brand !~ '[^[:space:]]' then
    raise exception 'Укажите марку автомобиля' using errcode = 'PT422';
  end if;
  if new.driver_id is not null and rekeyed then
    -- Also serialize assignments to legacy records without a unique user login.
    perform pg_advisory_xact_lock(31427, hashtext(new.driver_id));
    if exists(select from public.drivers d where d.driver_id = new.driver_id and d.id <> new.id)
       or exists(select from public.users u where u.login = new.driver_id and u.id is distinct from new.user_id) then
      raise exception 'Номер уже занят. Выберите заказчика ещё раз' using errcode = 'PT409';
    end if;
  end if;
  if new.user_id is null then return new; end if;
  if nullif(btrim(new.driver_id), '') is null then
    raise exception 'Номер водителя обязателен' using errcode = 'PT422';
  end if;
  select login into account_login from public.users where id = new.user_id and role = 'driver';
  if not found then raise exception 'Учётная запись водителя не найдена' using errcode = 'PT422'; end if;
  if transferred or (rekeyed and new.driver_id ~ '\.[0-9]+$') then
    select nullif(btrim(number), '') || '.' into prefix from public.customers where id = new.customer_id for share;
    if prefix is null or not starts_with(new.driver_id, prefix)
       or substr(new.driver_id, length(prefix) + 1) !~ '^[1-9][0-9]{0,2}$' then
      raise exception 'Номер водителя не соответствует заказчику. Выберите заказчика ещё раз' using errcode = 'PT422';
    end if;
  end if;
  if (transferred or new.driver_id ~ '\.[0-9]+$') and account_login <> new.driver_id then
    raise exception 'Логин должен совпадать с номером водителя' using errcode = 'PT422';
  end if;
  return new;
end;
$$;
revoke all on function inspection_history.validate_driver_details() from public, anon, authenticated;
grant execute on function inspection_history.validate_driver_details() to service_role;
create trigger validate_driver_details before insert or update of customer_id, driver_id, user_id, car_brand
on public.drivers for each row execute function inspection_history.validate_driver_details();
notify pgrst, 'reload schema';

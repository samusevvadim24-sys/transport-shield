-- The negative amount is the price paid for one service. Keep its origin on
-- the ledger even after a point is renamed or an inspection is removed.
-- Legacy entries deliberately retain NULL snapshots.
alter table public.customer_balance_transactions
  add column billed_point_id bigint,
  add column billed_point_name text,
  add column billed_component text check (billed_component in ('medical', 'mechanic'));

create unique index inspection_component_once
  on public.customer_balance_transactions (inspection_id, billed_component)
  where billed_component is not null;

-- Keep the old signature for existing callers. The amount argument is ignored.
create or replace function public.charge_inspection_component(
  p_inspection_id bigint, p_component text, p_amount numeric default null
) returns numeric language plpgsql security definer set search_path = '' as $$
declare
  item_row public.inspections%rowtype;
  driver public.drivers%rowtype;
  point public.inspection_points%rowtype;
  price numeric;
  label text;
  balance_after_charge numeric;
begin
  select * into item_row from public.inspections where id = p_inspection_id for update;
  if not found then raise exception 'Осмотр не найден'; end if;
  if p_component = 'medical' and item_row.inspection_scope in ('medical','both')
     and item_row.medical_status in ('Допущен','Не допущен','approved','rejected') then
    label := 'Списание за мед. осмотр';
  elsif p_component = 'mechanic' and item_row.inspection_scope in ('mechanic','both')
     and item_row.mechanic_status in ('Допущен','Не допущен','approved','rejected') then
    label := 'Списание за тех. осмотр';
  else
    raise exception 'Нет результата по услуге %', p_component using errcode = 'PT422';
  end if;

  if item_row.driver_id is null then raise exception 'У осмотра не указан водитель'; end if;
  select * into driver from public.drivers where id = item_row.driver_id for share;
  if not found then raise exception 'Водитель осмотра не найден'; end if;
  if driver.customer_id is null then raise exception 'У водителя не указан заказчик'; end if;

  if exists (select from public.customer_balance_transactions t
      where t.inspection_id = item_row.id and t.type = 'inspection'
        and (t.billed_component = p_component or (t.billed_component is null and t.description = label))) then
    return (select balance from public.customers where id = driver.customer_id);
  end if;

  if item_row.inspection_point_id is null then
    raise exception 'Для осмотра не задан пункт' using errcode = 'PT422';
  end if;
  select * into point from public.inspection_points where id = item_row.inspection_point_id for share;
  if not found then
    raise exception 'Пункт осмотра не найден' using errcode = 'PT422';
  end if;
  price := case p_component when 'medical' then point.medical_exam_price else point.mechanic_exam_price end;
  if price is null or price <= 0 or price = 'NaN'::numeric then
    raise exception 'Для осмотра не задан действующий тариф' using errcode = 'PT422';
  end if;

  update public.customers set balance = balance - price where id = driver.customer_id
    returning balance into balance_after_charge;
  if not found then raise exception 'Не задан баланс заказчика'; end if;

  insert into public.customer_balance_transactions (
    customer_id, amount, type, description, inspection_id, balance_after,
    driver_id, driver_name, driver_car_brand, driver_car_number,
    billed_point_id, billed_point_name, billed_component
  ) values (
    driver.customer_id, -price, 'inspection', label, item_row.id, balance_after_charge,
    driver.id, driver.name, driver.car_brand, driver.car_number,
    point.id, point.name, p_component
  );
  return balance_after_charge;
end;
$$;

revoke execute on function public.charge_inspection_component(bigint, text, numeric) from public, anon, authenticated;

create or replace function public.bill_inspection_components()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  final_states constant text[] := array['Допущен','Не допущен','approved','rejected'];
begin
  if new.inspection_scope in ('medical','both') and new.medical_status = any(final_states)
     and not coalesce(old.medical_status = any(final_states), false) then
    perform public.charge_inspection_component(new.id, 'medical', null);
  end if;
  if new.inspection_scope in ('mechanic','both') and new.mechanic_status = any(final_states)
     and not coalesce(old.mechanic_status = any(final_states), false) then
    perform public.charge_inspection_component(new.id, 'mechanic', null);
  end if;
  return new;
end;
$$;

-- Keep the original history RPC available to previously deployed clients.
create function public.get_customer_point_charges(p_customer_id bigint)
returns table (
  id bigint, customer_id bigint, amount numeric, type text, description text,
  inspection_id bigint, balance_after numeric, created_at timestamptz, driver_id bigint,
  driver_name text, car_brand text, car_number text, billed_point_id bigint,
  billed_point_name text, billed_component text
) language sql stable security invoker set search_path = '' as $$
  select t.id, t.customer_id, t.amount, t.type, t.description, t.inspection_id,
         t.balance_after, t.created_at, t.driver_id, coalesce(t.driver_name,d.name),
         coalesce(t.driver_car_brand,d.car_brand), coalesce(t.driver_car_number,d.car_number),
         t.billed_point_id, t.billed_point_name, t.billed_component
    from public.customer_balance_transactions t left join public.drivers d on d.id=t.driver_id
   where t.customer_id=p_customer_id and t.type='inspection' and t.amount<0
   order by t.created_at desc, t.id desc;
$$;
revoke execute on function public.get_customer_point_charges(bigint) from public, anon, authenticated;
grant execute on function public.get_customer_point_charges(bigint) to service_role;

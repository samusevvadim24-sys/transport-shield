set local lock_timeout = '5s';

-- A contract can be printed again after a transfer, a tariff change, or the
-- closure of a point. Never resolve historical point IDs against the live list.
create table inspection_history.contract_tariffs (
  customer_id bigint references public.customers(id) on delete cascade,
  contract_number text check (btrim(contract_number) <> ''),
  contract_date date,
  points jsonb not null check (jsonb_typeof(points) = 'array' and jsonb_array_length(points) > 0),
  source text not null check (source in ('assigned', 'single', 'review', 'confirmed', 'archive')),
  recorded_at timestamptz not null default now(),
  confirmed_by bigint,
  primary key (customer_id, contract_number, contract_date)
);
alter table inspection_history.contract_tariffs enable row level security;
revoke all on inspection_history.contract_tariffs from public, anon, authenticated, service_role;

create function inspection_history.capture_contract_tariffs() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  v_number text := nullif(btrim(new.contract_number), '');
  v_points jsonb;
  v_source text;
begin
  -- No estimates for pre-existing, backdated or future contracts. Editing the
  -- customer or returning to an earlier contract must never replace its terms.
  if v_number is null or new.contract_date is distinct from (now() at time zone 'Europe/Minsk')::date
    or (tg_op = 'UPDATE' and v_number is not distinct from btrim(old.contract_number)
        and new.contract_date is not distinct from old.contract_date) then
    return null;
  end if;

  with active as (
    select p.id, btrim(p.name) as name, btrim(coalesce(p.address, '')) as address,
           p.medical_exam_price, p.mechanic_exam_price,
           exists (select from public.drivers d where d.customer_id = new.id and d.inspection_point_id = p.id) as assigned
    from public.inspection_points p where p.deleted_at is null
  )
  select jsonb_agg(to_jsonb(a) - 'assigned' order by id),
    case when bool_or(name = '' or address = '' or medical_exam_price <= 0 or mechanic_exam_price <= 0
                            or medical_exam_price >= 100000000 or mechanic_exam_price >= 100000000) then 'review'
         when bool_or(assigned) then 'assigned'
         when count(*) = 1 then 'single'
         else 'review' end
    into v_points, v_source
  from active a where a.assigned or not exists (select from active where assigned);

  if v_points is not null then
    insert into inspection_history.contract_tariffs (customer_id, contract_number, contract_date, points, source)
      values (new.id, v_number, new.contract_date, v_points, v_source)
      on conflict (customer_id, contract_number, contract_date) do nothing;
  end if;
  return null;
end;
$$;
revoke all on function inspection_history.capture_contract_tariffs() from public, anon, authenticated;
create trigger trg_capture_contract_tariffs after insert or update of contract_number, contract_date on public.customers
  for each row execute function inspection_history.capture_contract_tariffs();

create function public.get_customer_contract(p_admin_id bigint, p_customer_id bigint) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  v_data jsonb;
begin
  if not exists (select from public.users where id = p_admin_id and role = 'admin') then
    raise exception 'Недостаточно прав' using errcode = 'PT403';
  end if;
  select jsonb_build_object(
    'customer', jsonb_build_object('id', c.id, 'name', c.name, 'type', c.type, 'address', c.address,
      'unp', c.unp, 'bank_account', c.bank_account, 'bank_name', c.bank_name, 'phone', c.phone,
      'director_name', c.director_name, 'contract_number', btrim(c.contract_number), 'contract_date', c.contract_date),
    'organization', jsonb_build_object('name', s.organization_name, 'address', s.organization_address,
      'bankAccount', s.organization_bank_account, 'unp', s.organization_unp, 'phone', s.organization_phone,
      'email', s.organization_email, 'director', s.director_name),
    'tariffs', case when t.source <> 'review' then t.points else '[]'::jsonb end,
    'options', case when t.source = 'review' then t.points else '[]'::jsonb end
  ) into v_data
  from public.customers c left join public.system_settings s on s.id = 1
  left join inspection_history.contract_tariffs t on t.customer_id = c.id
    and t.contract_number = btrim(c.contract_number) and t.contract_date = c.contract_date
  where c.id = p_customer_id;
  if not found then raise exception 'Заказчик не найден' using errcode = 'PT404'; end if;
  return v_data;
end;
$$;

-- Only an explicit confirmation by an administrator can supply missing terms.
-- Lock the current contract identity and refuse a stale or duplicate save.
create function public.confirm_contract_tariffs(
  p_admin_id bigint, p_customer_id bigint, p_number text, p_date date, p_points jsonb
) returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_points jsonb;
  v_valid boolean;
begin
  if not exists (select from public.users where id = p_admin_id and role = 'admin') then
    raise exception 'Недостаточно прав' using errcode = 'PT403';
  end if;
  perform from public.customers where id = p_customer_id and btrim(contract_number) = p_number
    and contract_date = p_date and btrim(p_number) <> '' for update;
  if not found then
    raise exception 'Договор изменился. Обновите страницу.' using errcode = 'PT409';
  end if;
  if jsonb_typeof(p_points) is distinct from 'array' then
    raise exception 'Укажите пункты договора' using errcode = 'PT422';
  end if;
  select jsonb_agg(jsonb_build_object('id', id, 'name', btrim(name), 'address', btrim(address),
           'medical_exam_price', medical_exam_price, 'mechanic_exam_price', mechanic_exam_price) order by id),
         count(*) > 0 and count(*) = count(distinct id) and bool_and(coalesce(
           id between 1 and 9007199254740991 and btrim(name) <> '' and btrim(address) <> ''
           and medical_exam_price between 0.01 and 99999999.99 and medical_exam_price = round(medical_exam_price, 2)
           and mechanic_exam_price between 0.01 and 99999999.99 and mechanic_exam_price = round(mechanic_exam_price, 2), false))
    into v_points, v_valid
  from jsonb_to_recordset(p_points) as p(id bigint, name text, address text, medical_exam_price numeric, mechanic_exam_price numeric);
  if not v_valid then
    raise exception 'Проверьте номера, названия, адреса и оба тарифа пунктов' using errcode = 'PT422';
  end if;
  insert into inspection_history.contract_tariffs as t
    (customer_id, contract_number, contract_date, points, source, confirmed_by)
  values (p_customer_id, p_number, p_date, v_points, 'archive', p_admin_id)
  on conflict (customer_id, contract_number, contract_date) do update
    set points = excluded.points, source = 'confirmed', recorded_at = now(), confirmed_by = p_admin_id
    where t.source = 'review';
  if not found then
    raise exception 'Тарифы уже зафиксированы. Обновите страницу.' using errcode = 'PT409';
  end if;
  return public.get_customer_contract(p_admin_id, p_customer_id);
exception when invalid_text_representation or invalid_parameter_value or numeric_value_out_of_range then
  raise exception 'Некорректные данные пунктов' using errcode = 'PT422';
end;
$$;
revoke all on function public.get_customer_contract(bigint, bigint),
  public.confirm_contract_tariffs(bigint, bigint, text, date, jsonb) from public, anon, authenticated;
grant execute on function public.get_customer_contract(bigint, bigint),
  public.confirm_contract_tariffs(bigint, bigint, text, date, jsonb) to service_role;
notify pgrst, 'reload schema';

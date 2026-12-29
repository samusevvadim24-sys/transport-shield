set local lock_timeout = '5s';

create index customer_operations_by_date on public.customer_balance_transactions
  (customer_id, created_at desc, id desc);

-- Reimburse each actual debit, including the old single-charge format and
-- payments made by two different customers before payer snapshots were used.
create or replace function public.annul_inspection(
  p_inspection_id bigint, p_expected_version integer, p_actor_id bigint, p_reason text
) returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  previous_audit text[] := inspection_history.set_audit_context(array['', '', '', '']);
  actor public.users%rowtype;
  item public.inspections%rowtype;
  debit public.customer_balance_transactions%rowtype;
  reason text := btrim(coalesce(p_reason, ''));
  stamp timestamptz := statement_timestamp();
  refund_count integer := 0;
  refund_total numeric := 0;
  new_balance numeric;
begin
  select * into actor from public.users where id = p_actor_id and role = 'admin' for share;
  if not found then raise exception 'Недостаточно прав' using errcode = 'PT403'; end if;
  select * into item from public.inspections where id = p_inspection_id for update;
  if not found then raise exception 'Осмотр не найден' using errcode = 'PT404'; end if;
  if item.version is distinct from p_expected_version then
    raise exception 'Осмотр уже обработан другим сотрудником' using errcode = 'PT409';
  end if;
  if item.overall_status = 'Аннулирован' then raise exception 'Осмотр уже аннулирован' using errcode = 'PT409'; end if;
  if length(reason) < 3 then raise exception 'Укажите причину аннулирования' using errcode = 'PT422'; end if;
  if exists (select from public.customer_balance_transactions t where t.inspection_id = item.id
       and t.type in ('charge','inspection') and t.amount > 0 and t.reverses_transaction_id is null) then
    raise exception 'Есть возврат без ссылки на списание. Сначала сверьте операции осмотра' using errcode = 'PT409';
  end if;
  -- A legacy link alone does not prove that this payer received the full debit.
  -- Check both directions, including a reversal posted against another inspection.
  if exists (
    select from public.customer_balance_transactions d
    join public.customer_balance_transactions r on r.reverses_transaction_id = d.id
    where d.inspection_id = item.id and (r.inspection_id is distinct from item.id
      or d.customer_id <> r.customer_id or d.amount >= 0 or r.amount <> -d.amount
      or d.type not in ('inspection','charge') or r.type not in ('inspection','charge'))
  ) or exists (
    select from public.customer_balance_transactions r
    join public.customer_balance_transactions d on r.reverses_transaction_id = d.id
    where r.inspection_id = item.id and d.inspection_id is distinct from item.id
  ) then
    raise exception 'Возврат не соответствует списанию. Сначала сверьте операции осмотра' using errcode = 'PT409';
  end if;

  perform set_config('app.audit_actor_id', actor.id::text, true);
  perform set_config('app.audit_actor_name', actor.login, true);
  perform set_config('app.audit_reason', reason, true);
  perform set_config('app.audit_action', 'annulled', true);
  update public.inspections set
    overall_status = 'Аннулирован', annulled_at = stamp, annulled_reason = reason,
    annulled_by = actor.id, annulled_by_name = actor.login, completed_at = coalesce(completed_at, stamp),
    summon = false, summon_acknowledged = false,
    medical_status = case when medical_status in ('Ожидание', 'Явиться') then 'Аннулирован' else medical_status end,
    mechanic_status = case when mechanic_status in ('Ожидание', 'Явиться') then 'Аннулирован' else mechanic_status end
  where id = item.id returning * into item;

  for debit in
    select t.* from public.customer_balance_transactions t
    where t.inspection_id = item.id and t.type in ('inspection','charge') and t.amount < 0
      and not exists (select from public.customer_balance_transactions r where r.reverses_transaction_id = t.id)
    order by t.customer_id, t.id for update
  loop
    update public.customers set balance = balance - debit.amount where id = debit.customer_id returning balance into new_balance;
    if not found then raise exception 'Заказчик списания не найден' using errcode = 'PT409'; end if;
    insert into public.customer_balance_transactions (
      customer_id, amount, type, description, inspection_id, balance_after,
      driver_id, driver_name, driver_car_brand, driver_car_number,
      billed_point_id, billed_point_name, billed_component, reverses_transaction_id
    ) values (
      debit.customer_id, -debit.amount, 'inspection',
      'Возврат: ' || coalesce(debit.description, 'списание за осмотр') || ' (операция №' || debit.id ||
        ') — аннулирование осмотра №' || item.id,
      item.id, new_balance, debit.driver_id, debit.driver_name, debit.driver_car_brand, debit.driver_car_number,
      debit.billed_point_id, debit.billed_point_name, debit.billed_component, debit.id
    );
    refund_count := refund_count + 1;
    refund_total := refund_total - debit.amount;
  end loop;

  if refund_count > 0 then
    insert into public.inspection_events (inspection_id, action, reason, actor_id, actor_name, details)
      values (item.id, 'refund_created', reason, actor.id, actor.login,
              jsonb_build_object('refund_count', refund_count, 'refund_total', refund_total));
  end if;
  perform inspection_history.set_audit_context(previous_audit);
  return jsonb_build_object('id', item.id, 'version', item.version, 'overall_status', item.overall_status,
    'annulled_at', item.annulled_at, 'refund_count', refund_count, 'refund_total', refund_total);
exception when numeric_value_out_of_range then
  raise exception 'После возврата баланс превысит 9 999 999 999,99 BYN' using errcode = 'PT422';
end;
$$;

-- Preserve the sign, the link to the original debit, and the historical
-- vehicle/point. A reversal is an inspection operation, never a deposit.
drop function public.get_customer_point_charges(bigint);
create function public.get_customer_point_charges(
  p_customer_id bigint, p_start timestamptz default null, p_end timestamptz default null
)
returns table (
  id bigint, customer_id bigint, amount numeric, type text, description text, inspection_id bigint,
  balance_after numeric, created_at timestamptz, driver_id bigint, driver_name text, car_brand text,
  car_number text, billed_point_id bigint, billed_point_name text, billed_component text,
  reverses_transaction_id bigint
) language sql stable security invoker set search_path = '' as $$
  select t.id, t.customer_id, t.amount, t.type, t.description, t.inspection_id, t.balance_after,
         t.created_at, coalesce(t.driver_id, original.driver_id, p.driver_record_id),
         coalesce(t.driver_name, original.driver_name, p.driver_name, d.name),
         coalesce(t.driver_car_brand, original.driver_car_brand, p.car_brand, d.car_brand),
         coalesce(t.driver_car_number, original.driver_car_number, p.car_number, d.car_number),
         coalesce(t.billed_point_id, original.billed_point_id),
         coalesce(t.billed_point_name, original.billed_point_name),
         coalesce(t.billed_component, original.billed_component), t.reverses_transaction_id
    from public.customer_balance_transactions t
    left join public.customer_balance_transactions original on original.id = t.reverses_transaction_id
      and original.customer_id = t.customer_id
    left join inspection_history.participants p on p.inspection_id = t.inspection_id and p.customer_id = t.customer_id
    left join public.drivers d on d.id = t.driver_id and d.customer_id = t.customer_id and p.inspection_id is null
   where t.customer_id = p_customer_id and t.amount <> 0
     and (p_start is null or t.created_at >= p_start) and (p_end is null or t.created_at < p_end)
     and (t.type = 'inspection' or (t.type = 'charge' and t.inspection_id is not null))
   order by t.created_at desc, t.id desc;
$$;
revoke all on function public.get_customer_point_charges(bigint, timestamptz, timestamptz) from public, anon, authenticated;
grant execute on function public.get_customer_point_charges(bigint, timestamptz, timestamptz) to service_role;

create or replace function public.get_customer_inspection_charges(p_customer_id bigint)
returns table (
  id bigint, customer_id bigint, amount numeric, type text, description text, inspection_id bigint,
  balance_after numeric, created_at timestamptz, driver_id bigint, driver_name text, car_brand text, car_number text
) language sql stable security invoker set search_path = '' as $$
  select t.id, t.customer_id, t.amount, t.type, t.description, t.inspection_id, t.balance_after,
         t.created_at, t.driver_id, t.driver_name, t.car_brand, t.car_number
  from public.get_customer_point_charges(p_customer_id) t order by t.created_at desc, t.id desc;
$$;

-- Validate before coercion to numeric(12,2): otherwise 0.001 becomes a zero payment.
create or replace function public.top_up_customer_balance(
  p_customer_id bigint, p_amount numeric, p_description text default 'Пополнение баланса'
) returns numeric language plpgsql security definer set search_path = '' as $$
declare
  result numeric;
begin
  if p_amount is null or p_amount < 0.01 or p_amount > 9999999999.99 or scale(p_amount) > 2 then
    raise exception 'Укажите сумму от 0,01 до 9 999 999 999,99 BYN с точностью до копейки' using errcode = 'PT422';
  end if;
  update public.customers set balance = balance + p_amount where id = p_customer_id returning balance into result;
  if not found then raise exception 'Заказчик не найден' using errcode = 'PT404'; end if;
  insert into public.customer_balance_transactions(customer_id, amount, type, description, balance_after)
  values (p_customer_id, p_amount, 'deposit', coalesce(nullif(btrim(p_description), ''), 'Пополнение баланса'), result);
  return result;
exception when numeric_value_out_of_range then
  raise exception 'После пополнения баланс превысит 9 999 999 999,99 BYN' using errcode = 'PT422';
end;
$$;

create or replace function public.deposit_customer_balance(
  p_customer_id bigint, p_amount numeric, p_description text default null
) returns numeric language sql security invoker set search_path = '' as $$
  select public.top_up_customer_balance(p_customer_id, p_amount, p_description);
$$;

notify pgrst, 'reload schema';

begin;
do $$
declare
  company bigint;
  amount_to_test numeric;
begin
  insert into public.customers(name) values ('Проверка баланса') returning id into company;
  foreach amount_to_test in array array[null, 0, -1, 0.001, 1.999, 10000000000, 'NaN'::numeric, 'Infinity'::numeric] loop
    begin
      perform public.top_up_customer_balance(company, amount_to_test);
      raise exception 'Top-up accepted: %', amount_to_test;
    exception when sqlstate 'PT422' then null; end;
    begin
      perform public.deposit_customer_balance(company, amount_to_test);
      raise exception 'Legacy deposit accepted: %', amount_to_test;
    exception when sqlstate 'PT422' then null; end;
  end loop;
  assert not exists (select from public.customer_balance_transactions where customer_id = company);
  assert public.deposit_customer_balance(company, 0.01) = 0.01;
  assert public.top_up_customer_balance(company, 12.34) = 12.35;
  assert (select count(*) = 2 and sum(amount) = 12.35 from public.customer_balance_transactions where customer_id = company);
  begin
    perform public.top_up_customer_balance(company, 9999999999.99);
    raise exception 'Balance overflow accepted';
  exception when sqlstate 'PT422' then null; end;
  assert (select balance = 12.35 from public.customers where id = company);
  assert not exists (select from public.get_customer_point_charges(company));

  insert into public.customer_balance_transactions(customer_id, type, amount, created_at) values
    (company, 'inspection', -0.10, '2026-12-31 20:59:59Z'), (company, 'inspection', 0.10, '2026-12-31 21:00:00Z'),
    (company, 'inspection', -0.25, '2027-01-31 21:00:00Z');
  assert (select count(*) = 1 and sum(amount) = 0.10
    from public.get_customer_point_charges(company, '2026-12-31 21:00:00Z', '2027-01-31 21:00:00Z'));
  assert not has_function_privilege('anon', 'public.get_customer_point_charges(bigint,timestamptz,timestamptz)', 'execute');
  assert has_function_privilege('service_role', 'public.get_customer_point_charges(bigint,timestamptz,timestamptz)', 'execute');
end;
$$;
rollback;

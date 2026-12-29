-- Synthetic rows from before the move to per-component billing. No live data.
begin;
set local role service_role;
do $$
declare
  admin_id bigint; a bigint; b bigint; d bigint; p bigint; i bigint; debit bigint; r jsonb;
begin
  insert into public.users(login,role) values ('billing-admin','admin') returning id into admin_id;
  insert into public.customers(name,balance) values ('Плательщик',100) returning id into a;
  insert into public.customers(name,balance) values ('Новый парк',100) returning id into b;
  insert into public.inspection_points(name,medical_exam_price,mechanic_exam_price)
    values ('Пункт',1.23,4.56) returning id into p;
  insert into public.drivers(customer_id,name,car_brand,inspection_point_id,inspection_scope)
    values (a,'До перевода','Авто',p,'medical') returning id into d;
  insert into public.inspections(driver_id,medical_status,medical_date,overall_status,completed_at)
    values (d,'Допущен',now(),'Допущен',now()) returning id into i;
  update public.drivers set customer_id=b,name='После перевода' where id=d;

  -- Old server callers cannot charge the driver's new fleet for a past result.
  begin
    perform public.charge_customer_balance(b,2.50,i);
    raise exception 'A transferred driver was charged to the new customer';
  exception when sqlstate 'PT409' then null; end;
  assert public.charge_customer_balance(a,2.50,i) = 97.50;
  select id into strict debit from public.customer_balance_transactions where inspection_id=i and type='charge';
  begin
    perform public.charge_customer_balance_component(b,i,'medical');
    raise exception 'New customer passed the component payer check';
  exception when sqlstate 'PT409' then null; end;
  begin
    perform public.charge_inspection_component(i,'medical');
    raise exception 'Whole-inspection debit followed by a component debit';
  exception when sqlstate 'PT409' then null; end;
  assert (select count(*)=1 and min(driver_name)='До перевода' from public.get_customer_point_charges(a) where inspection_id=i);
  r := public.annul_inspection(i,1,admin_id,'Отмена старого осмотра');
  assert (r->>'refund_count')::int=1 and (r->>'refund_total')::numeric=2.50;
  assert (select count(*)=2 and sum(amount)=0 and max(reverses_transaction_id)=debit
          from public.get_customer_point_charges(a) where inspection_id=i);
  assert (select balance=100 from public.customers where id=a);
  assert not exists (select from public.get_customer_point_charges(b));
  begin
    perform public.annul_inspection(i,(r->>'version')::int,admin_id,'Повторная отмена');
    raise exception 'Second refund was allowed';
  exception when sqlstate 'PT409' then null; end;

  -- Old split payments must each return to the account actually debited. A
  -- linked refund already posted on one account must not be issued twice.
  update public.drivers set inspection_scope='both' where id=d;
  insert into public.inspections(driver_id,medical_date,mechanic_date,medical_status,mechanic_status,overall_status,completed_at)
    values (d,now(),now(),'Допущен','Допущен','Допущен',now()) returning id into i;
  insert into public.customer_balance_transactions(customer_id,amount,type,inspection_id,billed_component)
    values (a,-1.23,'inspection',i,'medical'),(b,-4.56,'inspection',i,'mechanic');
  update public.customers set balance=balance-case id when a then 1.23 else 4.56 end where id in (a,b);
  r := public.annul_inspection(i,1,admin_id,'Отмена после перевода');
  assert (r->>'refund_count')::int=2 and (r->>'refund_total')::numeric=5.79;
  assert (select bool_and(balance=100) from public.customers where id in (a,b));
  assert (select count(*)=2 and sum(amount)=0 from public.get_customer_point_charges(a) where inspection_id=i);
  assert (select count(*)=2 and sum(amount)=0 from public.get_customer_point_charges(b) where inspection_id=i);
  assert (select count(*)=1 and max(details->>'refund_count')='2' from public.inspection_events
          where inspection_id=i and action='refund_created');

  insert into public.inspections(driver_id,overall_status,completed_at) values(d,'Допущен',now()) returning id into i;
  insert into public.customer_balance_transactions(customer_id,amount,type,inspection_id)
    values (b,-1.50,'charge',i) returning id into debit;
  begin
    insert into public.customer_balance_transactions(customer_id,amount,type,inspection_id,reverses_transaction_id)
      values (a,1.50,'inspection',i,debit);
    perform public.annul_inspection(i,1,admin_id,'Возврат на другой счёт');
    raise exception 'Reversal to another customer accepted';
  exception when sqlstate 'PT409' then null; end;
  begin
    insert into public.customer_balance_transactions(customer_id,amount,type,inspection_id,reverses_transaction_id)
      values (b,0.50,'inspection',i,debit);
    perform public.annul_inspection(i,1,admin_id,'Суммы не совпадают');
    raise exception 'Partial reversal treated as a full refund';
  exception when sqlstate 'PT409' then null; end;
  begin
    insert into public.customer_balance_transactions(customer_id,amount,type,inspection_id,reverses_transaction_id)
      values (b,1.50,'inspection',null,debit);
    perform public.annul_inspection(i,1,admin_id,'Неполная связь с заявкой');
    raise exception 'Reversal without inspection accepted';
  exception when sqlstate 'PT409' then null; end;
  insert into public.customer_balance_transactions(customer_id,amount,type,inspection_id,reverses_transaction_id)
    values (b,1.50,'inspection',i,debit);
  r := public.annul_inspection(i,1,admin_id,'Уже возвращено');
  assert (r->>'refund_count')::int=0;
  assert (select balance=100 from public.customers where id=b);

  insert into public.inspections(driver_id) values(d) returning id into i;
  perform public.complete_inspection(i,1,admin_id,'{"systolic":120,"diastolic":80,"alcohol":0,"drug":false}','{"issues":[]}');
  assert public.charge_customer_balance_component(b,i,'medical')=94.21;
  begin
    perform public.charge_customer_balance(b,5.79,i);
    raise exception 'Legacy charge duplicated the component charges';
  exception when sqlstate 'PT409' then null; end;
  assert (select count(*)=2 and sum(amount)=-5.79 from public.customer_balance_transactions where inspection_id=i);
  -- The first refund would fit, the second would overflow. Both must roll back.
  update public.customers set balance=9999999998.00 where id=b;
  begin
    perform public.annul_inspection(i,2,admin_id,'Проверка переполнения');
    raise exception 'Refund overflow accepted';
  exception when sqlstate 'PT422' then null; end;
  assert (select balance=9999999998.00 from public.customers where id=b);
  assert (select overall_status='Допущен' and version=2 from public.inspections where id=i);
  assert not exists (select from public.customer_balance_transactions where inspection_id=i and amount>0);
  assert not exists (select from public.inspection_events where inspection_id=i and action in ('refund_created','annulled'));
  insert into public.customer_balance_transactions(customer_id,amount,type,inspection_id) values (b,1.23,'inspection',i);
  begin
    perform public.annul_inspection(i,2,admin_id,'Возврат не связан со списанием');
    raise exception 'Unlinked refund may have been issued twice';
  exception when sqlstate 'PT409' then null; end;
  assert (select overall_status='Допущен' and version=2 from public.inspections where id=i);
end;
$$;
rollback;

begin;
set local role service_role;
do $$
declare
  a bigint; p bigint; c bigint; d bigint; other bigint; u bigint; u2 bigint; i bigint; v int; r jsonb;
  fn regprocedure := 'public.driver_inspection_action(bigint,bigint,text,bigint)';
begin
  assert not has_function_privilege('anon',fn,'execute') and not has_function_privilege('authenticated',fn,'execute');
  insert into public.inspection_points(name) values ('Пункт вызова') returning id into p;
  insert into public.users(login,role,inspection_point_id) values ('call-admin','admin',p) returning id into a;
  insert into public.customers(number,name) values ('603','Перевозчик') returning id into c;
  insert into public.users(login,role) values ('603.1','driver') returning id into u;
  insert into public.users(login,role) values ('603.2','driver') returning id into u2;
  insert into public.drivers(user_id,driver_id,customer_id,car_brand,inspection_scope)
    values (u,'603.1',c,'Марка','medical') returning id into d;
  insert into public.drivers(user_id,driver_id,customer_id,car_brand,inspection_scope)
    values (u2,'603.2',c,'Марка','mechanic') returning id into other;
  begin
    perform public.driver_inspection_action(a,d,'create');
    raise exception 'Non-driver submitted a driver request';
  exception when sqlstate 'PT403' then null; end;
  begin
    perform public.driver_inspection_action(u,other,'create');
    raise exception 'Created request for another driver';
  exception when sqlstate 'PT403' then null; end;
  r := public.driver_inspection_action(u,d,'create');
  i := (r#>>'{inspection,id}')::bigint;
  assert (r->>'ok')::boolean and r#>>'{inspection,medical_status}'='Ожидание'
    and r#>>'{inspection,mechanic_status}'='Не требуется' and r#>>'{inspection,requested_at}' is not null;
  begin
    perform public.driver_inspection_action(u,d,'acknowledge',i);
    raise exception 'Waiting request was acknowledged before summon';
  exception when sqlstate 'PT404' then null; end;
  r := public.summon_inspection(i,1,a);
  v := (r->>'version')::int;
  begin
    perform public.driver_inspection_action(u2,other,'acknowledge',i);
    raise exception 'Confirmed a different driver’s summons';
  exception when sqlstate 'PT404' then null; end;
  perform public.driver_inspection_action(u,d,'acknowledge',i);
  assert (select summon_acknowledged and version=v and overall_status='Явиться' from public.inspections where id=i);
  r := public.driver_inspection_action(u,d,'create');
  assert not (r->>'ok')::boolean and (r->>'inspectionId')::bigint=i and r->>'overall_status'='Явиться';
  update public.inspections set requested_at=statement_timestamp()-interval '12 hours' where id=i;
  begin
    perform public.driver_inspection_action(u,d,'acknowledge',i);
    raise exception 'Expired call acknowledged';
  exception when sqlstate 'PT409' then null; end;
  insert into public.inspections(driver_id,requested_at) values(other,statement_timestamp()-interval '13 hours');
  update public.drivers set inspection_scope='mechanic' where id=d;
  r := public.driver_inspection_action(u,d,'create');
  assert (r->>'ok')::boolean and r#>>'{inspection,medical_status}'='Не требуется'
         and r#>>'{inspection,mechanic_status}'='Ожидание';
  assert (select overall_status='Просрочен' and not summon and not summon_acknowledged
          and inspection_scope='medical' and completed_at=requested_at+interval '12 hours' from public.inspections where id=i);
  assert exists (select from public.inspection_events where inspection_id=i and actor_id is null
    and reason='Истёк срок заявки' and action='status_changed' and new_values->>'overall_status'='Просрочен');
  assert (select count(*)=1 from public.inspections where driver_id=d and completed_at is null);
  assert (select count(*)=1 from public.inspections where driver_id=other and completed_at is null);
  i := (r#>>'{inspection,id}')::bigint;
  assert exists (select from public.inspection_events where inspection_id=i and action='created' and actor_id=u);
  perform public.annul_inspection(i,1,a,'Отменена по просьбе водителя');
  assert (public.driver_inspection_action(u,d,'create')->>'ok')::boolean;
  assert not exists (select from public.customer_balance_transactions where customer_id=c);

  update public.drivers set license_expiry=(statement_timestamp() at time zone 'Europe/Minsk')::date - 1 where id=other;
  begin
    perform public.driver_inspection_action(u2,other,'create');
    raise exception 'New request with expired documents';
  exception when sqlstate 'PT422' then null; end;
  update public.drivers set license_expiry=(statement_timestamp() at time zone 'Europe/Minsk')::date where id=other;
  r := public.driver_inspection_action(u2,other,'create');
  assert (r->>'ok')::boolean;
  i := (r#>>'{inspection,id}')::bigint;
  perform public.complete_inspection(i,1,a,null,'{"issues":[]}');
  assert not (public.driver_inspection_action(u2,other,'create')->>'ok')::boolean;
  update public.inspections set requested_at=statement_timestamp()-interval '12 hours 10 minutes',
    completed_at=statement_timestamp()-interval '12 hours' where id=i;
  assert (public.driver_inspection_action(u2,other,'create')->>'ok')::boolean;
end;
$$;
rollback;

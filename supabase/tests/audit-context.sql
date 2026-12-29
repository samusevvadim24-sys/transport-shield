-- Synthetic data only. All entry points must restore the caller's audit context.
begin;
set local role service_role;
do $$
<<audit_context>>
declare
  admin_id bigint; medic_id bigint; user_id bigint; point_id bigint; company_id bigint; driver_id bigint; inspection_id bigint;
  result jsonb; expected text[]; actual text[];
begin
  assert not has_function_privilege('anon', 'inspection_history.set_audit_context(text[])', 'execute');
  assert not has_function_privilege('authenticated', 'inspection_history.set_audit_context(text[])', 'execute');
  insert into public.inspection_points(name) values ('Audit point') returning id into point_id;
  insert into public.users(login,role,inspection_point_id) values ('audit-admin','admin',point_id) returning id into admin_id;
  insert into public.users(login,role,inspection_point_id) values ('audit-medic','medic',point_id) returning id into medic_id;
  insert into public.users(login,role) values ('604.1','driver') returning id into user_id;
  insert into public.customers(number,name,balance) values ('604','Audit company',100) returning id into company_id;
  insert into public.drivers(user_id,driver_id,customer_id,car_brand,inspection_point_id)
    values(user_id,'604.1',company_id,'Brand',point_id) returning id into driver_id;
  expected := array[admin_id::text,'Outer actor','Outer reason','Outer action'];
  perform inspection_history.set_audit_context(expected);
  perform public.expire_driver_inspections(driver_id);
  actual := inspection_history.set_audit_context(expected);
  assert actual = expected, 'Expiry leaked its context';

  result := public.driver_inspection_action(user_id,driver_id,'create');
  inspection_id := (result#>>'{inspection,id}')::bigint;
  actual := inspection_history.set_audit_context(expected);
  assert actual = expected, 'Successful request leaked its context';
  assert exists(select from public.inspection_events e where e.inspection_id=audit_context.inspection_id and action='created' and actor_id=user_id);
  assert not (public.driver_inspection_action(user_id,driver_id,'create')->>'ok')::boolean;
  actual := inspection_history.set_audit_context(expected);
  assert actual = expected, 'Active-request conflict leaked its context';

  result := public.summon_inspection(inspection_id,1,admin_id);
  perform inspection_history.set_audit_context(expected);
  perform public.driver_inspection_action(user_id,driver_id,'acknowledge',inspection_id);
  actual := inspection_history.set_audit_context(expected);
  assert actual = expected, 'Acknowledgement leaked its context';
  begin
    perform public.driver_inspection_action(user_id,driver_id,'unknown');
    raise exception 'Unknown action was accepted';
  exception when sqlstate 'PT422' then null; end;
  actual := inspection_history.set_audit_context(expected);
  assert actual = expected, 'Rejected action leaked its context';

  result := public.complete_inspection_stage(inspection_id,(result->>'version')::integer,medic_id,'medical',
    '{"systolic":120,"diastolic":80,"alcohol":0,"drug":false}');
  actual := inspection_history.set_audit_context(expected);
  assert actual = expected, 'Stage completion leaked its context';
  result := public.complete_inspection(inspection_id,(result->>'version')::integer,admin_id,null,'{"issues":[]}');
  actual := inspection_history.set_audit_context(expected);
  assert actual = expected, 'Completion leaked its context';
  assert not (public.driver_inspection_action(user_id,driver_id,'create')->>'ok')::boolean;
  actual := inspection_history.set_audit_context(expected);
  assert actual = expected, 'Cooldown conflict leaked its context';

  result := public.correct_inspection(inspection_id,(result->>'version')::integer,admin_id,'Reviewed reading',
    '{"systolic":120,"diastolic":80,"alcohol":0.05,"drug":false}','{"issues":[]}');
  actual := inspection_history.set_audit_context(expected);
  assert actual = expected, 'Correction leaked its context';
  perform public.annul_inspection(inspection_id,(result->>'version')::integer,admin_id,'Reviewed cancellation');
  actual := inspection_history.set_audit_context(expected);
  assert actual = expected, 'Annulment leaked its context';
  perform public.repeat_inspection(inspection_id,admin_id);
  actual := inspection_history.set_audit_context(expected);
  assert actual = expected, 'Repeat or nested expiry leaked its context';
end;
$$;
rollback;

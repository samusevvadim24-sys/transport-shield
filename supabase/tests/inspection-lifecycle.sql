-- Inspection lifecycle checks (explicit medical data, version guard, atomic
-- completion with billing, corrections without re-charging, annulment with
-- corrective refund entries, repeat requests, audit events).
--
-- Run against the working database: everything happens inside a DO block that
-- always raises ROLLBACK_OK, so no test rows or balance changes survive.
-- Expect an error message: ROLLBACK_OK :: PASS ... (all checks passed).

DO $do$
declare
  r text := '';
  h text := '$2a$12$abcdefghijklmnopqrstuvABCDEFGHIJKLMNOPQRSTUV1234567890a';
  v_admin bigint; v_other bigint; v_customer_user bigint; v_customer2_user bigint; v_driver_user bigint; v_mech_user bigint;
  v_customer bigint; v_customer2 bigint; v_driver bigint; v_driver2 bigint; v_point bigint;
  v_ins bigint; v_ins2 bigint; v_ins3 bigint; v_ver integer; v_ver2 integer; v_ver3 integer;
  v_res jsonb; v_bal numeric; v_charges int; v_events int; v_cnt int; v_id bigint;
  v_med_ok jsonb := jsonb_build_object('systolic', 120, 'diastolic', 80, 'alcohol', 0, 'drug', false);
  v_med_bad jsonb := jsonb_build_object('systolic', 120, 'diastolic', 80, 'alcohol', 0.5, 'drug', false);
  v_med_high jsonb := jsonb_build_object('systolic', 150, 'diastolic', 95, 'alcohol', 0, 'drug', true);
  v_mech_ok jsonb := jsonb_build_object('issues', jsonb_build_array());
  v_mech_bad jsonb := jsonb_build_object('issues', jsonb_build_array('Течь масла'));
begin
  insert into public.users(login, password_hash, role) values ('__do_lc_admin__', h, 'admin') returning id into v_admin;
  insert into public.users(login, password_hash, role) values ('__do_lc_other__', h, 'customer') returning id into v_other;
  insert into public.users(login, password_hash, role) values ('__do_lc_cust__', h, 'customer') returning id into v_customer_user;
  insert into public.users(login, password_hash, role) values ('__do_lc_cust2__', h, 'customer') returning id into v_customer2_user;
  insert into public.users(login, password_hash, role) values ('__do_lc_drv__', h, 'driver') returning id into v_driver_user;
  insert into public.users(login, password_hash, role) values ('__do_lc_drv2__', h, 'driver') returning id into v_mech_user;

  insert into public.customers(user_id, number, name, balance) values (v_customer_user, '__DO-LC-C__', '__DO LC Customer__', 0) returning id into v_customer;
  insert into public.customers(user_id, number, name, balance) values (v_customer2_user, '__DO-LC-C2__', '__DO LC Customer 2__', 0) returning id into v_customer2;

  insert into public.inspection_points(name, medical_exam_price, mechanic_exam_price)
    values ('__DO LC Point__', 1.23, 4.56) returning id into v_point;
  update public.users set inspection_point_id = v_point where id = v_admin;

  insert into public.drivers(user_id, customer_id, driver_id, name, car_brand, car_number, inspection_scope, inspection_point_id)
    values (v_driver_user, v_customer, '__DO-LC-D.1__', '__DO LC Driver__', 'Volvo', '1234AB-7', 'both', v_point)
    returning id into v_driver;
  insert into public.drivers(user_id, customer_id, driver_id, name, car_brand, car_number, inspection_scope, inspection_point_id)
    values (v_mech_user, v_customer2, '__DO-LC-D.2__', '__DO LC Mechanic Driver__', 'MAN', '7777AA-7', 'mechanic', v_point)
    returning id into v_driver2;

  insert into public.inspections(driver_id, inspection_point_id, inspection_scope, overall_status, medical_status, mechanic_status, requested_at)
    values (v_driver, v_point, 'both', 'Ожидание', 'Ожидание', 'Ожидание', now())
    returning id into v_ins;
  select version into v_ver from public.inspections where id = v_ins;

  -- 1. Summon: permissions, version guard, success.
  begin
    perform public.summon_inspection(v_ins, v_ver, v_other);
    r := r || 'FAIL summon non-admin accepted | ';
  exception when sqlstate 'PT403' then r := r || 'PASS summon non-admin PT403 | ';
  when others then r := r || 'FAIL summon non-admin code=' || sqlstate || ' | '; end;

  begin
    perform public.summon_inspection(v_ins, v_ver + 5, v_admin);
    r := r || 'FAIL summon stale version accepted | ';
  exception when sqlstate 'PT409' then
    if sqlerrm like '%другим сотрудником%' then r := r || 'PASS summon stale PT409 message | ';
    else r := r || 'FAIL summon stale msg=' || sqlerrm || ' | '; end if;
  when others then r := r || 'FAIL summon stale code=' || sqlstate || ' | '; end;

  v_res := public.summon_inspection(v_ins, v_ver, v_admin);
  v_ver2 := (v_res->>'version')::integer;
  if v_res->>'overall_status' = 'Явиться' and v_ver2 = v_ver + 1
     and (select overall_status = 'Явиться' and summon and inspection_point_id = v_point and version = v_ver2
            from public.inspections where id = v_ins) then
    r := r || 'PASS summon version+status+point | ';
  else r := r || 'FAIL summon result=' || coalesce(v_res::text, 'null') || ' | '; end if;
  v_ver := v_ver2;

  if exists(select 1 from public.inspection_events ev where ev.inspection_id = v_ins and ev.action = 'status_changed'
            and ev.actor_id = v_admin and ev.actor_name = '__do_lc_admin__') then
    r := r || 'PASS summon audit event | ';
  else r := r || 'FAIL summon audit event | '; end if;

  -- 2. Complete: explicit medical data is required, version is checked.
  begin
    perform public.complete_inspection(v_ins, v_ver, v_admin, null, v_mech_ok);
    r := r || 'FAIL complete without medical accepted | ';
  exception when sqlstate 'PT422' then
    if (select overall_status = 'Явиться' and version = v_ver from public.inspections where id = v_ins) then
      r := r || 'PASS complete missing medical PT422 no changes | ';
    else r := r || 'FAIL complete missing medical changed row | '; end if;
  when others then r := r || 'FAIL complete missing medical code=' || sqlstate || ' ' || sqlerrm || ' | '; end;

  begin
    perform public.complete_inspection(v_ins, v_ver + 3, v_admin, v_med_ok, v_mech_ok);
    r := r || 'FAIL complete stale version accepted | ';
  exception when sqlstate 'PT409' then
    if sqlerrm like '%другим сотрудником%' then r := r || 'PASS complete stale PT409 message | ';
    else r := r || 'FAIL complete stale msg=' || sqlerrm || ' | '; end if;
  when others then r := r || 'FAIL complete stale code=' || sqlstate || ' | '; end;

  begin
    perform public.complete_inspection(v_ins, v_ver, v_admin,
      jsonb_build_object('systolic', 80, 'diastolic', 120, 'alcohol', 0, 'drug', false), v_mech_ok);
    r := r || 'FAIL complete sys<=dia accepted | ';
  exception when sqlstate 'PT422' then r := r || 'PASS complete invalid pressure PT422 | ';
  when others then r := r || 'FAIL complete invalid pressure code=' || sqlstate || ' | '; end;

  v_res := public.complete_inspection(v_ins, v_ver, v_admin, v_med_ok, v_mech_ok);
  v_ver2 := (v_res->>'version')::integer;
  if v_res->>'overall_status' = 'Допущен' and v_res->>'medical_status' = 'Допущен'
     and v_res->>'mechanic_status' = 'Допущен' and v_ver2 = v_ver + 1 then
    r := r || 'PASS complete overall Допущен version+1 | ';
  else r := r || 'FAIL complete result=' || coalesce(v_res::text, 'null') || ' | '; end if;
  v_ver := v_ver2;

  if (select breathalyzer_value = 0 and blood_pressure_systolic = 120 and blood_pressure_diastolic = 80
             and drug_intoxication = false and medical_date is not null and mechanic_date is not null
             and medical_examiner_id is null and medical_examiner_name is null
             and mechanic_examiner_id is null and mechanic_examiner_name is null
             and mechanic_issues = array[]::text[] and completed_at is not null and summon = false
        from public.inspections where id = v_ins) then
    r := r || 'PASS complete saved measurements and specialists | ';
  else r := r || 'FAIL complete measurements ' || (select row_to_json(i)::text from public.inspections i where i.id = v_ins) || ' | '; end if;

  select count(*), coalesce(sum(amount), 0) into v_charges, v_bal
    from public.customer_balance_transactions where inspection_id = v_ins and type = 'inspection' and amount < 0;
  if v_charges = 2 and v_bal = -5.79
     and exists(select 1 from public.customer_balance_transactions where inspection_id = v_ins and billed_component = 'medical'
                and amount = -1.23 and billed_point_id = v_point and billed_point_name = '__DO LC Point__')
     and exists(select 1 from public.customer_balance_transactions where inspection_id = v_ins and billed_component = 'mechanic'
                and amount = -4.56 and billed_point_id = v_point) then
    r := r || 'PASS complete billed at point tariff | ';
  else r := r || 'FAIL complete billing charges=' || v_charges || ' sum=' || v_bal || ' | '; end if;
  if (select balance from public.customers where id = v_customer) = -5.79 then
    r := r || 'PASS customer balance charged | ';
  else r := r || 'FAIL customer balance=' || (select balance::text from public.customers where id = v_customer) || ' | '; end if;
  if exists(select 1 from public.inspection_events where inspection_id = v_ins and action = 'completed' and actor_id = v_admin) then
    r := r || 'PASS complete audit event | ';
  else r := r || 'FAIL complete audit event actions=' || (select string_agg(action, ',') from public.inspection_events where inspection_id = v_ins) || ' | '; end if;

  begin
    perform public.complete_inspection(v_ins, v_ver, v_admin, v_med_ok, v_mech_ok);
    r := r || 'FAIL second complete accepted | ';
  exception when sqlstate 'PT409' then
    if sqlerrm like '%Исправить результат%' then r := r || 'PASS second complete PT409 | ';
    else r := r || 'FAIL second complete msg=' || sqlerrm || ' | '; end if;
  when others then r := r || 'FAIL second complete code=' || sqlstate || ' | '; end;

  -- 3. Correction: reason required, must change, no new charge, audit logged.
  begin
    perform public.correct_inspection(v_ins, v_ver, v_admin, 'Причина', v_med_ok, v_mech_ok);
    r := r || 'FAIL correct unchanged accepted | ';
  exception when sqlstate 'PT422' then
    if sqlerrm like '%не изменился%' then r := r || 'PASS correct unchanged PT422 | ';
    else r := r || 'FAIL correct unchanged msg=' || sqlerrm || ' | '; end if;
  when others then r := r || 'FAIL correct unchanged code=' || sqlstate || ' | '; end;

  begin
    perform public.correct_inspection(v_ins, v_ver, v_admin, '', v_med_bad, v_mech_ok);
    r := r || 'FAIL correct without reason accepted | ';
  exception when sqlstate 'PT422' then r := r || 'PASS correct reason required PT422 | ';
  when others then r := r || 'FAIL correct reason code=' || sqlstate || ' | '; end;

  begin
    perform public.correct_inspection(v_ins, v_ver + 7, v_admin, 'Причина', v_med_bad, v_mech_ok);
    r := r || 'FAIL correct stale version accepted | ';
  exception when sqlstate 'PT409' then
    if sqlerrm like '%другим сотрудником%' then r := r || 'PASS correct stale PT409 message | ';
    else r := r || 'FAIL correct stale msg=' || sqlerrm || ' | '; end if;
  when others then r := r || 'FAIL correct stale code=' || sqlstate || ' | '; end;

  v_res := public.correct_inspection(v_ins, v_ver, v_admin, 'Исправление: неверные показания', v_med_bad, v_mech_ok);
  v_ver2 := (v_res->>'version')::integer;
  if v_res->>'overall_status' = 'Не допущен' and v_res->>'medical_status' = 'Не допущен'
     and v_res->>'mechanic_status' = 'Допущен' and v_ver2 = v_ver + 1
     and (select breathalyzer_value = 0.5 and blood_pressure_systolic = 120 and drug_intoxication = false
            from public.inspections where id = v_ins) then
    r := r || 'PASS correct result updated version+1 | ';
  else r := r || 'FAIL correct result=' || coalesce(v_res::text, 'null') || ' | '; end if;
  v_ver := v_ver2;

  select count(*) into v_cnt from public.customer_balance_transactions where inspection_id = v_ins and type = 'inspection';
  if v_cnt = 2 and (select balance from public.customers where id = v_customer) = -5.79 then
    r := r || 'PASS correct did not re-charge | ';
  else r := r || 'FAIL correct tx=' || v_cnt || ' | '; end if;
  if exists(select 1 from public.inspection_events ev where ev.inspection_id = v_ins and ev.action = 'corrected'
            and ev.reason = 'Исправление: неверные показания' and ev.actor_id = v_admin) then
    r := r || 'PASS correct audit event with reason | ';
  else r := r || 'FAIL correct audit event | '; end if;

  -- 4. Repeat request: only for finished, creates a new waiting request.
  begin
    perform public.repeat_inspection(v_ins, v_other);
    r := r || 'FAIL repeat non-admin accepted | ';
  exception when sqlstate 'PT403' then r := r || 'PASS repeat non-admin PT403 | ';
  when others then r := r || 'FAIL repeat non-admin code=' || sqlstate || ' | '; end;

  v_res := public.repeat_inspection(v_ins, v_admin);
  v_ins2 := (v_res->>'id')::bigint;
  if v_ins2 is not null and v_ins2 <> v_ins and (v_res->>'overall_status') = 'Ожидание'
     and (v_res->>'repeat_of_inspection_id')::bigint = v_ins
     and (select driver_id = v_driver and inspection_scope = 'both' and medical_status = 'Ожидание'
                 and mechanic_status = 'Ожидание' and version = 1
            from public.inspections where id = v_ins2) then
    r := r || 'PASS repeat created new waiting request | ';
  else r := r || 'FAIL repeat result=' || coalesce(v_res::text, 'null') || ' | '; end if;
  if exists(select 1 from public.inspection_events where inspection_id = v_ins and action = 'repeat_created'
            and details->>'new_inspection_id' = v_ins2::text) then
    r := r || 'PASS repeat event on source | ';
  else r := r || 'FAIL repeat event | '; end if;

  begin
    perform public.repeat_inspection(v_ins, v_admin);
    r := r || 'FAIL repeat with active accepted | ';
  exception when sqlstate 'PT409' then
    if sqlerrm like '%активная заявка%' then r := r || 'PASS repeat active PT409 | ';
    else r := r || 'FAIL repeat active msg=' || sqlerrm || ' | '; end if;
  when others then r := r || 'FAIL repeat active code=' || sqlstate || ' | '; end;

  begin
    perform public.repeat_inspection(v_ins2, v_admin);
    r := r || 'FAIL repeat waiting accepted | ';
  exception when sqlstate 'PT409' then
    if sqlerrm like '%не завершён%' then r := r || 'PASS repeat waiting PT409 | ';
    else r := r || 'FAIL repeat waiting msg=' || sqlerrm || ' | '; end if;
  when others then r := r || 'FAIL repeat waiting code=' || sqlstate || ' | '; end;

  -- 5. Annulment: reason, version, corrective refund entries, originals intact.
  begin
    perform public.annul_inspection(v_ins, v_ver, v_admin, '  ');
    r := r || 'FAIL annul without reason accepted | ';
  exception when sqlstate 'PT422' then r := r || 'PASS annul reason required PT422 | ';
  when others then r := r || 'FAIL annul reason code=' || sqlstate || ' | '; end;

  begin
    perform public.annul_inspection(v_ins, v_ver + 9, v_admin, 'Ошибочная заявка');
    r := r || 'FAIL annul stale version accepted | ';
  exception when sqlstate 'PT409' then
    if sqlerrm like '%другим сотрудником%' then r := r || 'PASS annul stale PT409 message | ';
    else r := r || 'FAIL annul stale msg=' || sqlerrm || ' | '; end if;
  when others then r := r || 'FAIL annul stale code=' || sqlstate || ' | '; end;

  v_res := public.annul_inspection(v_ins, v_ver, v_admin, 'Ошибочная заявка');
  v_ver2 := (v_res->>'version')::integer;
  if v_res->>'overall_status' = 'Аннулирован' and (v_res->>'refund_count')::int = 2
     and (v_res->>'refund_total')::numeric = 5.79 and v_ver2 = v_ver + 1 then
    r := r || 'PASS annul result and refund total | ';
  else r := r || 'FAIL annul result=' || coalesce(v_res::text, 'null') || ' | '; end if;
  v_ver := v_ver2;

  if (select overall_status = 'Аннулирован' and annulled_at is not null and annulled_reason = 'Ошибочная заявка'
             and annulled_by = v_admin and annulled_by_name = '__do_lc_admin__' and completed_at is not null
             and summon = false and medical_status = 'Не допущен' and mechanic_status = 'Допущен'
        from public.inspections where id = v_ins) then
    r := r || 'PASS annul archived row frozen snapshot | ';
  else r := r || 'FAIL annul row | '; end if;

  if (select balance from public.customers where id = v_customer) = 0 then
    r := r || 'PASS annul refunded balance | ';
  else r := r || 'FAIL annul balance=' || (select balance::text from public.customers where id = v_customer) || ' | '; end if;

  select count(*) into v_cnt from public.customer_balance_transactions
   where inspection_id = v_ins and type = 'inspection' and amount > 0 and reverses_transaction_id is not null;
  if v_cnt = 2
     and exists(select 1 from public.customer_balance_transactions r
                 join public.customer_balance_transactions c on c.id = r.reverses_transaction_id
                where r.inspection_id = v_ins and r.amount = 1.23 and c.amount = -1.23
                  and r.billed_component = c.billed_component and r.billed_point_id = c.billed_point_id
                  and r.billed_point_name = c.billed_point_name and r.driver_id = c.driver_id
                  and r.description like 'Возврат:%аннулирование осмотра №' || v_ins)
     and exists(select 1 from public.customer_balance_transactions r
                 join public.customer_balance_transactions c on c.id = r.reverses_transaction_id
                where r.inspection_id = v_ins and r.amount = 4.56 and c.amount = -4.56)
     and (select count(*) from public.customer_balance_transactions
           where inspection_id = v_ins and amount < 0) = 2 then
    r := r || 'PASS annul refund rows preserve original charges | ';
  else r := r || 'FAIL annul refund rows cnt=' || v_cnt || ' | '; end if;
  if exists(select 1 from public.inspection_events where inspection_id = v_ins and action = 'refund_created'
            and (details->>'refund_count')::int = 2 and (details->>'refund_total')::numeric = 5.79) then
    r := r || 'PASS annul refund event | ';
  else r := r || 'FAIL annul refund event | '; end if;

  begin
    perform public.annul_inspection(v_ins, v_ver, v_admin, 'Повторное аннулирование');
    r := r || 'FAIL second annul accepted | ';
  exception when sqlstate 'PT409' then
    if sqlerrm like '%уже аннулирован%' then r := r || 'PASS second annul PT409 | ';
    else r := r || 'FAIL second annul msg=' || sqlerrm || ' | '; end if;
  when others then r := r || 'FAIL second annul code=' || sqlstate || ' | '; end;

  begin
    update public.inspections set overall_status = 'Допущен' where id = v_ins;
    r := r || 'FAIL annulled row reopened | ';
  exception when sqlstate 'PT409' then r := r || 'PASS annulled row frozen PT409 | ';
  when others then r := r || 'FAIL annulled reopen code=' || sqlstate || ' | '; end;

  begin
    delete from public.inspections where id = v_ins;
    r := r || 'FAIL inspection delete accepted | ';
  exception when sqlstate 'PT403' then r := r || 'PASS inspection delete forbidden PT403 | ';
  when others then r := r || 'FAIL inspection delete code=' || sqlstate || ' | '; end;

  -- 6. Waiting request (repeat) can be summoned; acknowledge keeps version and audit.
  select version into v_ver2 from public.inspections where id = v_ins2;
  v_res := public.summon_inspection(v_ins2, v_ver2, v_admin);
  v_ver3 := (v_res->>'version')::integer;
  if v_res->>'overall_status' = 'Явиться' and v_ver3 = v_ver2 + 1 then
    r := r || 'PASS summon repeat request | ';
  else r := r || 'FAIL summon repeat request ' || coalesce(v_res::text, 'null') || ' | '; end if;

  select count(*) into v_events from public.inspection_events where inspection_id = v_ins2;
  update public.inspections set summon_acknowledged = true where id = v_ins2;
  if (select version = v_ver3 and summon_acknowledged from public.inspections where id = v_ins2)
     and (select count(*) from public.inspection_events where inspection_id = v_ins2) = v_events then
    r := r || 'PASS acknowledge keeps version and event count | ';
  else r := r || 'FAIL acknowledge changed version or logged event | '; end if;

  -- 7. Mechanic-only scope stores no medical defaults.
  insert into public.inspections(driver_id, inspection_point_id, inspection_scope, overall_status, medical_status, mechanic_status, requested_at)
    values (v_driver2, v_point, 'mechanic', 'Ожидание', 'Не требуется', 'Ожидание', now())
    returning id, version into v_ins3, v_ver;
  select version into v_ver from public.inspections where id = v_ins3;
  v_res := public.complete_inspection(v_ins3, v_ver, v_admin, null, v_mech_ok);
  if v_res->>'overall_status' = 'Допущен' and v_res->>'medical_status' = 'Не требуется'
     and v_res->>'mechanic_status' = 'Допущен'
     and (select breathalyzer_value is null and blood_pressure_systolic is null and blood_pressure_diastolic is null
                 and drug_intoxication is null and medical_date is null and medical_examiner_id is null
                 and medical_examiner_name is null and mechanic_examiner_id is null
                 and mechanic_examiner_name is null
            from public.inspections where id = v_ins3) then
    r := r || 'PASS mechanic-only complete leaves medical null | ';
  else r := r || 'FAIL mechanic-only complete | '; end if;

  select count(*) into v_cnt from public.customer_balance_transactions where inspection_id = v_ins3 and type = 'inspection' and amount < 0;
  if v_cnt = 1 and exists(select 1 from public.customer_balance_transactions where inspection_id = v_ins3
                          and billed_component = 'mechanic' and amount = -4.56) then
    r := r || 'PASS mechanic-only billed once | ';
  else r := r || 'FAIL mechanic-only billing cnt=' || v_cnt || ' | '; end if;

  raise exception 'ROLLBACK_OK' using errcode = 'ZZ999';
exception when others then
  if sqlerrm = 'ROLLBACK_OK' then raise exception 'ROLLBACK_OK :: %', r;
  else raise exception 'TESTFAIL :: % :: %', sqlerrm, r; end if;
end;
$do$;

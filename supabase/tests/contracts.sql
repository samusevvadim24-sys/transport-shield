begin;
set local timezone = 'Pacific/Honolulu';
do $$
declare
  admin_id bigint; c bigint; a bigint; b bigint; d bigint;
  today date := (now() at time zone 'Europe/Minsk')::date;
  doc jsonb; points jsonb; original jsonb;
begin
  insert into public.users(login, role) values ('contract-test', 'admin') returning id into admin_id;
  insert into public.system_settings(organization_name, organization_address, director_name)
    values ('Исполнитель', 'Юридический адрес', 'Иванов');
  insert into public.inspection_points(name, address, medical_exam_price, mechanic_exam_price)
    values ('Восток', 'Заводская, 2', 1.23, 4.56) returning id into a;
  insert into public.customers(name, director_name, contact_person, contract_number, contract_date)
    values ('Парк', 'Директор', 'Контакт', ' 10/А ', today) returning id into c;
  doc := public.get_customer_contract(admin_id, c);
  assert doc->'customer'->>'director_name' = 'Директор' and not (doc->'customer' ? 'contact_person');
  assert doc->'organization'->>'address' = 'Юридический адрес';
  original := doc->'tariffs';
  assert jsonb_array_length(original) = 1 and original->0->>'address' = 'Заводская, 2';
  assert original->0->>'medical_exam_price' = '1.23';
  insert into public.inspection_points(name, address, medical_exam_price, mechanic_exam_price)
    values ('Запад', 'Победы, 5', 3.45, 6.78) returning id into b;
  update public.customers set contract_number = '11/А' where id = c;
  -- Multiple active points and no assigned drivers: select explicitly. Prices
  -- are already preserved even if the first print happens much later.
  update public.inspection_points set medical_exam_price = 9.87 where id = b;
  doc := public.get_customer_contract(admin_id, c);
  assert doc->'tariffs' = '[]'::jsonb and jsonb_array_length(doc->'options') = 2;
  assert doc->'options'->1->>'medical_exam_price' = '3.45';
  points := jsonb_build_array(doc->'options'->1);
  doc := public.confirm_contract_tariffs(admin_id, c, '11/А', today, points);
  assert doc->'tariffs' = points and doc->'options' = '[]'::jsonb;
  begin
    perform public.confirm_contract_tariffs(admin_id, c, '11/А', today, original);
    raise exception 'Overwritten terms';
  exception when sqlstate 'PT409' then null; end;

  insert into public.drivers(customer_id, car_brand, inspection_point_id) values (c,'Авто',a) returning id into d;
  update public.customers set contract_number = '12/А' where id = c;
  assert public.get_customer_contract(admin_id, c)->'tariffs' = original;
  insert into public.drivers(customer_id, car_brand, inspection_point_id) values (c,'Авто',b), (c,'Авто',b);
  update public.customers set contract_number = '13/А' where id = c;
  points := public.get_customer_contract(admin_id, c)->'tariffs';
  assert jsonb_array_length(points) = 2 and points->1->>'medical_exam_price' = '9.87';
  update public.drivers set inspection_point_id = b where id = d;
  update public.inspection_points set name = 'Новый пункт', address = 'Новый адрес', medical_exam_price = 0.99 where id = a;
  perform public.delete_inspection_point(a, admin_id);
  update public.customers set contract_number = '13/А', phone = '000' where id = c;
  assert public.get_customer_contract(admin_id, c)->'tariffs' = points;
  update public.customers set contract_number = '10/А' where id = c;
  assert public.get_customer_contract(admin_id, c)->'tariffs' = original;

  update public.customers set contract_date = today - 5 where id = c;
  doc := public.get_customer_contract(admin_id, c);
  assert doc->'tariffs' = '[]'::jsonb and doc->'options' = '[]'::jsonb;
  begin
    perform public.confirm_contract_tariffs(admin_id, c, '10/А', today, original);
    raise exception 'Stale contract';
  exception when sqlstate 'PT409' then null; end;
  foreach points in array array['[]'::jsonb, original || original, jsonb_set(original, '{0,medical_exam_price}', '0.001'),
    jsonb_set(original, '{0,mechanic_exam_price}', '0'), jsonb_set(original, '{0,address}', '" "')] loop
    begin
      perform public.confirm_contract_tariffs(admin_id, c, '10/А', today - 5, points);
      raise exception 'Invalid historical terms: %', points;
    exception when sqlstate 'PT422' then null; end;
  end loop;
  doc := public.confirm_contract_tariffs(admin_id, c, '10/А', today - 5, original);
  assert doc->'tariffs' = original;
  assert (select source = 'archive' and confirmed_by = admin_id from inspection_history.contract_tariffs
    where customer_id = c and contract_date = today - 5);
  begin
    perform public.get_customer_contract(-1, c);
    raise exception 'Expected admin';
  exception when sqlstate 'PT403' then null; end;
  assert not has_function_privilege('anon', 'public.get_customer_contract(bigint,bigint)', 'execute');
  assert not has_table_privilege('service_role', 'inspection_history.contract_tariffs', 'update');
  delete from public.customers where id = c;
  assert not exists (select from inspection_history.contract_tariffs where customer_id = c);
end;
$$;
rollback;

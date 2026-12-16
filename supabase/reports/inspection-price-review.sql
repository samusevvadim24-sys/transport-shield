-- Read-only comparison. A difference from today's tariff is not proof of an incorrect charge.
with charges as (
  select t.id, t.inspection_id, t.created_at, -t.amount as paid,
         t.driver_id is not distinct from i.driver_id as same_driver, i.id is not null as has_inspection,
         p.id as point_id, t.description,
         case t.description when 'Списание за мед. осмотр' then p.medical_exam_price
                            when 'Списание за тех. осмотр' then p.mechanic_exam_price end as current_price
    from public.customer_balance_transactions t
    left join public.inspections i on i.id=t.inspection_id
    left join public.inspection_points p on p.id=i.inspection_point_id
   where t.amount<0 and t.type='inspection'
)
select *, case when not has_inspection then 'Нет осмотра'
               when not same_driver then 'Проверить водителя'
               when current_price is null then 'Нет пункта или тарифа'
               when paid<>current_price then 'Отличается от текущей цены'
               else 'Совпадает' end as result
  from charges order by created_at desc, id desc;

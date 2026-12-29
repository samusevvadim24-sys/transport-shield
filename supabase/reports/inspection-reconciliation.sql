-- Read only, after the 20261229 migrations. One record may need several checks.
-- Review identifiers against primary records. No names or measurements are exported.
with decisions as (
  select i.id, i.driver_id, i.overall_status,
    case
      when (i.inspection_scope <> 'mechanic' and coalesce(i.medical_status, '') not in ('Допущен','Не допущен'))
        or (i.inspection_scope <> 'medical' and coalesce(i.mechanic_status, '') not in ('Допущен','Не допущен')) then null
      when (i.inspection_scope = 'mechanic' or i.medical_status = 'Допущен')
       and (i.inspection_scope = 'medical' or i.mechanic_status = 'Допущен') then 'Допущен'
      else 'Не допущен'
    end as expected
  from public.inspections i where i.overall_status in ('Допущен','Не допущен')
), debits as (
  select * from public.customer_balance_transactions
  where type in ('inspection', 'charge') and amount < 0 and inspection_id is not null
), findings (issue, inspection_id, transaction_id, customer_id, driver_id) as (
  select case when expected is null then 'missing_stage' else 'decision_mismatch' end,
         id, null::bigint, null::bigint, driver_id
  from decisions where expected is distinct from overall_status
  union all
  -- These values can be legitimate. A truncated reading cannot be reconstructed from the database.
  select 'medical_defaults_or_missing', id, null, null, driver_id
  from public.inspections where inspection_scope <> 'mechanic' and medical_status in ('Допущен','Не допущен')
    and (blood_pressure_systolic is null or blood_pressure_diastolic is null or breathalyzer_value is null
      or drug_intoxication is null or (blood_pressure_systolic = 120 and blood_pressure_diastolic = 80
        and breathalyzer_value = 0 and not drug_intoxication))
  union all
  select 'overdue_request', id, null, null, driver_id from public.inspections
    where overall_status in ('Ожидание','Явиться') and completed_at is null
      and requested_at <= statement_timestamp() - interval '12 hours'
  union all
  select 'multiple_payers', inspection_id, null, null, null from debits
    group by inspection_id having count(distinct customer_id) > 1
  union all
  select 'mixed_billing', inspection_id, null, null, null from debits
    group by inspection_id having count(distinct type) > 1
  union all
  select 'payer_mismatch', t.inspection_id, t.id, t.customer_id, t.driver_id
    from debits t left join inspection_history.participants p on p.inspection_id = t.inspection_id
    where t.customer_id is distinct from p.customer_id
  union all
  select 'billed_after_closure', t.inspection_id, t.id, t.customer_id, t.driver_id
    from debits t join public.inspections i on i.id = t.inspection_id
    join public.inspection_points p on p.id = coalesce(t.billed_point_id, i.inspection_point_id)
    where p.deleted_at <= t.created_at
  union all
  select 'missing_refund', t.inspection_id, t.id, t.customer_id, t.driver_id
    from debits t join public.inspections i on i.id = t.inspection_id
    where i.overall_status = 'Аннулирован' and not exists (
      select 1 from public.customer_balance_transactions r where r.reverses_transaction_id = t.id)
  union all
  select 'invalid_refund', r.inspection_id, r.id, r.customer_id, r.driver_id
    from public.customer_balance_transactions r left join debits t on r.reverses_transaction_id = t.id
    where (r.reverses_transaction_id is not null or (r.type in ('inspection','charge') and r.amount > 0))
      and (t.id is null or r.inspection_id is distinct from t.inspection_id or r.customer_id <> t.customer_id
        or r.amount <> -t.amount or r.type not in ('inspection','charge'))
  union all
  select 'zero_deposit', null, id, customer_id, null from public.customer_balance_transactions
    where type = 'deposit' and amount = 0
  union all
  select 'driver_details', null, null, d.customer_id, d.id
    from public.drivers d left join public.users u on u.id = d.user_id
    join public.customers c on c.id = d.customer_id
    where nullif(btrim(d.driver_id), '') is null or d.car_brand !~ '[^[:space:]]'
       or d.driver_id is distinct from u.login or u.role is distinct from 'driver'
       or (d.driver_id ~ '^[0-9]+\.[0-9]+$' and split_part(d.driver_id, '.', 1) is distinct from btrim(c.number))
  union all
  select 'contract_terms', null, null, c.id, null from public.customers c
    left join inspection_history.contract_tariffs t on t.customer_id = c.id
      and t.contract_number = btrim(c.contract_number) and t.contract_date = c.contract_date
    where nullif(btrim(c.contract_number), '') is not null and (t.source is null or t.source = 'review')
)
select * from findings order by issue, inspection_id, transaction_id, customer_id, driver_id;

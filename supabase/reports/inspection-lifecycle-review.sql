-- Read-only review of inspection lifecycle data (3.2/3.3/3.4/3.5/3.6).
-- Historical rows are never modified or recalculated by this script; findings
-- are informational and kept as-is (see README / reports notes).

with checks as (
  select 'legacy medical rows with 120/80 defaults' as check_name,
         count(*)::bigint as found
    from public.inspections i
   where i.blood_pressure_systolic = 120 and i.blood_pressure_diastolic = 80
  union all
  select 'legacy medical rows with full default set (120/80, 0, false)',
         count(*)
    from public.inspections i
   where i.blood_pressure_systolic = 120 and i.blood_pressure_diastolic = 80
     and i.breathalyzer_value = 0 and i.drug_intoxication = false
     and i.medical_status is not null and i.medical_status <> 'Ожидание'
  union all
  select 'duplicate component charges for one inspection',
         count(*)
    from (select inspection_id, billed_component
            from public.customer_balance_transactions
           where type = 'inspection' and amount < 0 and inspection_id is not null and billed_component is not null
           group by inspection_id, billed_component having count(*) > 1) x
  union all
  select 'inspection charges without inspection row (historical)',
         count(*)
    from public.customer_balance_transactions t
   where t.type = 'inspection' and t.inspection_id is not null
     and not exists (select 1 from public.inspections i where i.id = t.inspection_id)
  union all
  select 'inspection charges without point snapshot (billed before 3.1)',
         count(*)
    from public.customer_balance_transactions t
   where t.type = 'inspection' and t.amount < 0 and t.billed_point_id is null
  union all
  select 'annulled inspections',
         count(*)
    from public.inspections where annulled_at is not null
  union all
  select 'annulled status without annulled_at or reason',
         count(*)
    from public.inspections
   where (overall_status = 'Аннулирован' and (annulled_at is null or coalesce(annulled_reason, '') = ''))
      or (annulled_at is not null and overall_status <> 'Аннулирован')
  union all
  select 'corrective refund rows (reverses_transaction_id)',
         count(*)
    from public.customer_balance_transactions where reverses_transaction_id is not null
  union all
  select 'inspection events recorded',
         count(*)
    from public.inspection_events
  union all
  select 'completed inspections without completed_at',
         count(*)
    from public.inspections
   where overall_status in ('Допущен', 'Не допущен') and completed_at is null
  union all
  select 'inspection scope differs from current driver scope (historical)',
         count(*)
    from public.inspections i
    join public.drivers d on d.id = i.driver_id
   where i.inspection_scope is distinct from d.inspection_scope
)
select check_name, found from checks order by check_name;

-- Inspection 3695 (25.08.2026): both charges are intentionally preserved as-is.
select i.id, i.created_at, i.completed_at, i.overall_status, i.medical_status,
       i.mechanic_status, i.inspection_scope, i.inspection_point_id,
       i.blood_pressure_systolic, i.blood_pressure_diastolic, i.breathalyzer_value,
       i.drug_intoxication, i.medical_examiner_name, i.mechanic_examiner_name
  from public.inspections i
 where i.id = 3695;

select t.id, t.created_at, t.amount, t.type, t.description, t.inspection_id,
       t.billed_point_id, t.billed_point_name, t.billed_component,
       t.reverses_transaction_id, t.driver_id, t.driver_name
  from public.customer_balance_transactions t
 where t.inspection_id = 3695
 order by t.id;

-- Legacy medical rows with pre-filled defaults: kept untouched, listed for reference.
select i.id, i.driver_id, i.created_at, i.medical_status, i.overall_status,
       i.blood_pressure_systolic, i.blood_pressure_diastolic, i.breathalyzer_value,
       i.drug_intoxication, i.medical_date, i.medical_examiner_id, i.medical_examiner_name
  from public.inspections i
 where i.blood_pressure_systolic = 120 and i.blood_pressure_diastolic = 80
 order by i.id;

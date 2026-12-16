-- Read-only review of entity integrity after hardening (3.8).
-- Nothing is modified here; anomalies are reported for manual decision.

with checks as (
  select 'driver users without driver record' as check_name,
         count(*)::bigint as found
    from public.users u
   where u.role = 'driver'
     and not exists (select 1 from public.drivers d where d.user_id = u.id)
  union all
  select 'customer users without customer record',
         count(*)
    from public.users u
   where u.role = 'customer'
     and not exists (select 1 from public.customers c where c.user_id = u.id)
  union all
  select 'drivers without existing user',
         count(*)
    from public.drivers d
   where d.user_id is null
      or not exists (select 1 from public.users u where u.id = d.user_id)
  union all
  select 'drivers without code',
         count(*)
    from public.drivers d
   where d.driver_id is null or btrim(d.driver_id) = ''
  union all
  select 'duplicate driver codes',
         count(*)
    from (select driver_id from public.drivers where driver_id is not null
           group by driver_id having count(*) > 1) x
  union all
  select 'duplicate driver user links',
         count(*)
    from (select user_id from public.drivers where user_id is not null
           group by user_id having count(*) > 1) x
  union all
  select 'customers without existing user',
         count(*)
    from public.customers c
   where c.user_id is null
      or not exists (select 1 from public.users u where u.id = c.user_id)
  union all
  select 'customers with number/login mismatch',
         count(*)
    from public.customers c
    join public.users u on u.id = c.user_id
   where u.login is distinct from c.number
  union all
  select 'ledger rows with missing driver (snapshot retained)',
         count(*)
    from public.customer_balance_transactions t
   where t.driver_id is not null
     and not exists (select 1 from public.drivers d where d.id = t.driver_id)
  union all
  select 'ledger rows with missing driver and no snapshot',
         count(*)
    from public.customer_balance_transactions t
   where t.driver_id is not null
     and not exists (select 1 from public.drivers d where d.id = t.driver_id)
     and t.driver_name is null
  union all
  select 'customers with linked drivers',
         count(*)
    from public.customers c
   where exists (select 1 from public.drivers d where d.customer_id = c.id)
  union all
  select 'customers with linked inspections',
         count(*)
    from public.customers c
   where exists (select 1 from public.drivers d
                  join public.inspections i on i.driver_id = d.id
                 where d.customer_id = c.id)
  union all
  select 'customers with ledger transactions',
         count(*)
    from public.customers c
   where exists (select 1 from public.customer_balance_transactions t where t.customer_id = c.id)
  union all
  select 'customers with non-zero balance',
         count(*)
    from public.customers c
   where c.balance <> 0
  union all
  select 'customers deletable right now',
         count(*)
    from public.customers c
   where c.balance = 0
     and not exists (select 1 from public.drivers d where d.customer_id = c.id)
     and not exists (select 1 from public.customer_balance_transactions t where t.customer_id = c.id)
)
select check_name, found from checks order by check_name;

-- Orphan driver accounts (if any) - candidates for manual review, never auto-deleted.
select u.id, u.login, u.role
  from public.users u
 where u.role = 'driver'
   and not exists (select 1 from public.drivers d where d.user_id = u.id)
 order by u.id;

-- Ledger rows without a live driver: the stored snapshot must stay intact.
select t.id, t.customer_id, t.inspection_id, t.created_at, t.amount, t.description,
       t.driver_id, t.driver_name, t.driver_car_brand, t.driver_car_number
  from public.customer_balance_transactions t
 where t.driver_id is not null
   and not exists (select 1 from public.drivers d where d.id = t.driver_id)
 order by t.created_at desc, t.id desc;

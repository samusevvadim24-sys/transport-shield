-- Historical identifiers are values, not foreign keys to removable directory entries.
-- Keep personal data out of the browser-readable inspections table and Realtime.
set local lock_timeout = '5s';
create schema inspection_history;
revoke all on schema inspection_history from public, anon, authenticated;
grant usage on schema inspection_history to service_role;

create table inspection_history.participants (
  inspection_id bigint primary key references public.inspections(id) on delete restrict,
  driver_record_id bigint,
  driver_code text,
  driver_name text,
  car_brand text,
  car_number text,
  license_number text,
  license_expiry date,
  medical_expiry date,
  tech_inspection_expiry date,
  customer_id bigint,
  customer_name text
);
alter table inspection_history.participants enable row level security;
revoke all on inspection_history.participants from public, anon, authenticated, service_role;
grant select, insert, update on inspection_history.participants to service_role;
create index participants_customer_idx on inspection_history.participants (customer_id, inspection_id);

-- Save even requests which never reach billing. Refresh once when the first
-- result is entered; subsequent stages, corrections and deletion keep that identity.
create function inspection_history.capture_participants() returns trigger
language plpgsql security invoker set search_path = '' as $$
begin
  if new.driver_id is null then return new; end if;
  if tg_op = 'UPDATE' and (
    old.medical_date is not null or old.mechanic_date is not null or old.completed_at is not null
    or (new.medical_date is null and new.mechanic_date is null)
  ) then return new; end if;

  insert into inspection_history.participants (
    inspection_id, driver_record_id, driver_code, driver_name, car_brand, car_number,
    license_number, license_expiry, medical_expiry, tech_inspection_expiry, customer_id, customer_name
  )
  select new.id, d.id, d.driver_id, d.name, d.car_brand, d.car_number,
         d.license_number, d.license_expiry, d.medical_expiry, d.tech_inspection_expiry, c.id, c.name
  from public.drivers d join public.customers c on c.id = d.customer_id
  where d.id = new.driver_id
  on conflict (inspection_id) do update set
    driver_record_id = excluded.driver_record_id, driver_code = excluded.driver_code,
    driver_name = excluded.driver_name, car_brand = excluded.car_brand, car_number = excluded.car_number,
    license_number = excluded.license_number, license_expiry = excluded.license_expiry,
    medical_expiry = excluded.medical_expiry, tech_inspection_expiry = excluded.tech_inspection_expiry,
    customer_id = excluded.customer_id, customer_name = excluded.customer_name;
  return new;
end;
$$;
revoke all on function inspection_history.capture_participants() from public, anon, authenticated;
grant execute on function inspection_history.capture_participants() to service_role;

create trigger trg_capture_inspection_participants
after insert or update of medical_date, mechanic_date on public.inspections
for each row execute function inspection_history.capture_participants();

-- Backfill without modifying inspections, versions, events or balances. Use
-- charges of this exact inspection only. Never guess by name or reusable code.
with charges as (
  select inspection_id, max(driver_id) as driver_id, max(customer_id) as customer_id,
         max(nullif(btrim(driver_name), '')) as driver_name,
         max(nullif(btrim(driver_car_brand), '')) as car_brand,
         max(nullif(btrim(driver_car_number), '')) as car_number
  from public.customer_balance_transactions
  where inspection_id is not null and type in ('inspection', 'charge') and amount < 0
  group by inspection_id
  having count(distinct driver_id) <= 1 and count(distinct customer_id) = 1
     and count(distinct nullif(btrim(driver_name), '')) <= 1
     and count(distinct nullif(btrim(driver_car_brand), '')) <= 1
     and count(distinct nullif(btrim(driver_car_number), '')) <= 1
)
insert into inspection_history.participants (
  inspection_id, driver_record_id, driver_code, driver_name, car_brand, car_number,
  license_number, license_expiry, medical_expiry, tech_inspection_expiry, customer_id, customer_name
)
select i.id, coalesce(i.driver_id, t.driver_id), d.driver_id,
       coalesce(t.driver_name, d.name), coalesce(t.car_brand, d.car_brand), coalesce(t.car_number, d.car_number),
       d.license_number, d.license_expiry, d.medical_expiry, d.tech_inspection_expiry, c.id, c.name
from public.inspections i
left join public.drivers d on d.id = i.driver_id
left join charges t on t.inspection_id = i.id
  and (i.driver_id is null or t.driver_id is null or t.driver_id = i.driver_id)
left join public.customers c on c.id = coalesce(t.customer_id, d.customer_id)
on conflict (inspection_id) do nothing;

-- One row per inspection, including deleted drivers and deleted customers.
-- Before the first stage the current directory is authoritative, if available.
create view public.inspection_journal with (security_invoker = true) as
select j.*, concat_ws(E'\n', j.driver_name, j.driver_code, j.car_number,
                      j.car_brand, j.license_number, j.customer_name) as search_text,
       c.id is null as customer_deleted
from (
  select i.*, coalesce(p.driver_record_id, d.id) as driver_record_id,
         case when p.inspection_id is null then d.driver_id else p.driver_code end as driver_code,
         case when p.inspection_id is null then d.name else p.driver_name end as driver_name,
         case when p.inspection_id is null then d.car_brand else p.car_brand end as car_brand,
         case when p.inspection_id is null then d.car_number else p.car_number end as car_number,
         case when p.inspection_id is null then d.license_number else p.license_number end as license_number,
         case when p.inspection_id is null then d.license_expiry else p.license_expiry end as license_expiry,
         case when p.inspection_id is null then d.medical_expiry else p.medical_expiry end as medical_expiry,
         case when p.inspection_id is null then d.tech_inspection_expiry else p.tech_inspection_expiry end as tech_inspection_expiry,
         case when p.inspection_id is null then d.customer_id else p.customer_id end as customer_id,
         case when p.inspection_id is null then company.name else p.customer_name end as customer_name,
         d.is_blacklisted,
         jsonb_build_object('login', med.login, 'surname', med.surname) as medical_examiner,
         jsonb_build_object('login', mech.login, 'surname', mech.surname) as mechanic_examiner
  from public.inspections i
  left join inspection_history.participants p on p.inspection_id = i.id
    and (i.driver_id is null or i.completed_at is not null or i.medical_date is not null or i.mechanic_date is not null)
  left join public.drivers d on d.id = i.driver_id
  left join public.customers company on company.id = d.customer_id
  left join public.users med on med.id = i.medical_examiner_id
  left join public.users mech on mech.id = i.mechanic_examiner_id
) j
left join public.customers c on c.id = j.customer_id;

revoke all on public.inspection_journal from public, anon, authenticated, service_role;
grant select on public.inspection_journal to service_role;
notify pgrst, 'reload schema';

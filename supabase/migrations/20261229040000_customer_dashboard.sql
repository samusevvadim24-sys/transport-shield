set local lock_timeout = '5s';

create index drivers_customer_roster_idx on public.drivers (customer_id, id);
create index inspections_requested_idx on public.inspections (requested_at desc, id desc);

-- Realtime cannot filter a view. Publish only a refresh hint for each customer,
-- with no driver, medical, financial or inspection details in the payload.
create table public.customer_dashboard_updates (
  customer_id bigint primary key references public.customers(id) on delete cascade,
  inspection_month text,
  revision bigint not null default 1
);
alter table public.customer_dashboard_updates enable row level security;
revoke all on table public.customer_dashboard_updates from public, anon, authenticated;
grant select on table public.customer_dashboard_updates to anon, authenticated;
grant select, insert, update on table public.customer_dashboard_updates to service_role;
create policy dashboard_visible_customers on public.customer_dashboard_updates for select to anon, authenticated
  using (exists (select from public.customers c where c.id = customer_id));

create function inspection_history.signal_dashboard() returns trigger
language plpgsql security invoker set search_path = '' as $$
declare
  affected bigint[];
  period text;
begin
  if tg_table_name = 'drivers' then
    -- A transfer changes two rosters, and may also move an unstarted request.
    affected := array[old.customer_id, new.customer_id];
  else
    -- The participants trigger runs first. Even after a transfer or deletion,
    -- notify the customer who sees this entry in the journal.
    select array[j.customer_id] into affected from public.inspection_journal j where j.id = new.id;
    -- An unstarted request follows the current roster. If it closes without a
    -- result after a transfer, the journal falls back to its original snapshot.
    -- The company that just lost the open request must remove it as well.
    if tg_op = 'UPDATE' and old.completed_at is null and old.medical_date is null and old.mechanic_date is null
       and (new.completed_at is not null or old.driver_id is distinct from new.driver_id) then
      affected := array_append(affected, (select d.customer_id from public.drivers d where d.id = old.driver_id));
    end if;
    if tg_op = 'INSERT' or old.requested_at = new.requested_at then
      period := to_char(new.requested_at at time zone 'Europe/Minsk', 'YYYY-MM');
    end if;
  end if;
  insert into public.customer_dashboard_updates as u (customer_id, inspection_month)
    select id, period from public.customers where id = any(affected) order by id
    on conflict (customer_id) do update set inspection_month = excluded.inspection_month, revision = u.revision + 1;
  return null;
end;
$$;
revoke all on function inspection_history.signal_dashboard() from public, anon, authenticated;
grant execute on function inspection_history.signal_dashboard() to service_role;
create trigger trg_signal_inspection_dashboard after insert or update of driver_id, requested_at, completed_at, overall_status,
  medical_status, mechanic_status, inspection_scope on public.inspections
  for each row execute function inspection_history.signal_dashboard();
create trigger trg_signal_roster_dashboard after insert or delete or update of customer_id, driver_id, name,
  car_brand, car_number on public.drivers for each row execute function inspection_history.signal_dashboard();
alter publication supabase_realtime add table public.customer_dashboard_updates;
notify pgrst, 'reload schema';

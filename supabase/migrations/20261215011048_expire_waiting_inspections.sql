create extension if not exists pg_cron;

create or replace function public.expire_waiting_inspections()
returns void language sql set search_path = '' as $$
  update public.inspections
  set overall_status = 'Просрочен',
      completed_at = coalesce(requested_at, created_at) + interval '12 hours',
      medical_status = case when medical_status = 'Ожидание' then 'Просрочен' else medical_status end,
      mechanic_status = case when mechanic_status = 'Ожидание' then 'Просрочен' else mechanic_status end
  where overall_status = 'Ожидание' and completed_at is null
    and coalesce(requested_at, created_at) <= now() - interval '12 hours';
$$;
revoke execute on function public.expire_waiting_inspections() from public, anon, authenticated;
grant execute on function public.expire_waiting_inspections() to service_role;

create function public.guard_inspection_expiry()
returns trigger language plpgsql set search_path = '' as $$
begin
  if (old.overall_status = 'Просрочен' and new.overall_status is distinct from 'Просрочен')
    or (old.overall_status = 'Ожидание' and old.completed_at is null
        and coalesce(old.requested_at, old.created_at) <= statement_timestamp() - interval '12 hours'
        and new.overall_status is distinct from 'Просрочен') then
    raise exception 'Срок действия заявки истёк' using errcode = 'PT409';
  end if;
  return new;
end;
$$;
create trigger guard_inspection_expiry before update of overall_status on public.inspections
for each row execute function public.guard_inspection_expiry();

select public.expire_waiting_inspections();
select cron.schedule('expire-waiting-inspections', '* * * * *', 'select public.expire_waiting_inspections()');

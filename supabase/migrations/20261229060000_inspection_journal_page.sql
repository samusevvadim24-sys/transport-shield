set local lock_timeout = '5s';

-- A request that expires without a single result is archived under the
-- participants saved at submission. Use the same identity for search and
-- customer history immediately at expiry, even if cron has not run yet.
create or replace view public.inspection_journal with (security_invoker = true) as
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
    and (i.driver_id is null or i.completed_at is not null or i.medical_date is not null or i.mechanic_date is not null
      or (i.overall_status in ('Ожидание', 'Явиться') and i.requested_at <= statement_timestamp() - interval '12 hours'))
  left join public.drivers d on d.id = i.driver_id
  left join public.customers company on company.id = d.customer_id
  left join public.users med on med.id = i.medical_examiner_id
  left join public.users mech on mech.id = i.mechanic_examiner_id
) j
left join public.customers c on c.id = j.customer_id;

-- A row has one reporting date. An annulment can occur days after completion.
create index inspections_journal_date_idx on public.inspections ((case
  when overall_status in ('Ожидание', 'Явиться') then requested_at
  when overall_status = 'Аннулирован' then annulled_at
  else completed_at end));

create function public.get_inspection_journal_page(
  p_actor_id bigint, p_point_id bigint, p_status text, p_search text,
  p_start timestamptz, p_end timestamptz, p_offset bigint, p_limit integer
) returns jsonb language plpgsql stable security invoker set search_path = '' as $$
declare
  cutoff constant timestamptz := statement_timestamp() - interval '12 hours';
  pattern constant text := '%' || replace(p_search, '*', '%') || '%';
begin
  -- The server supplies both IDs from the session. Check the current assignment
  -- again in the same snapshot as the records and counts.
  if not exists (
    select 1 from public.users u where u.id = p_actor_id and (
      (p_point_id is null and u.role = 'admin') or
      (u.role in ('medic', 'mechanic') and u.inspection_point_id = p_point_id and exists (
        select 1 from public.inspection_points p where p.id = p_point_id and p.deleted_at is null
      ))
    )
  ) then raise exception 'Нет доступа к журналу осмотров' using errcode = 'PT403'; end if;
  if p_offset is null or p_offset < 0 or p_limit is null or p_limit not between 1 and 100 then
    raise exception 'Неверная страница журнала' using errcode = 'PT422';
  end if;

  return (
    -- Materialize only the narrow sort keys and status, never the full history
    -- of medical records. The participant fields are needed for search and for
    -- at most p_limit returned rows.
    with visible as not materialized (
      select j.id, j.overall_status, j.created_at, j.completed_at, j.requested_at, j.inspection_point_id,
        (pattern is null or j.search_text ilike pattern) as found_now,
        j.completed_at is null and j.overall_status in ('Ожидание', 'Явиться') and j.requested_at <= cutoff as overdue,
        case
        when j.overall_status in ('Ожидание', 'Явиться') then j.requested_at
        when j.overall_status = 'Аннулирован' then j.annulled_at
        else j.completed_at end as report_date
      from public.inspection_journal j
      where (p_point_id is null or j.inspection_point_id = p_point_id or (
        j.completed_at is null and j.overall_status in ('Ожидание', 'Явиться') and j.requested_at > cutoff
        and j.medical_status in ('Ожидание', 'Явиться', 'Не требуется')
        and j.mechanic_status in ('Ожидание', 'Явиться', 'Не требуется')
        and j.medical_date is null and j.mechanic_date is null
      ))
    ), candidates as not materialized (
      select * from visible where found_now
    ), matches as materialized (
      -- Keep the indexed reporting date for normal rows. Until the next cron
      -- sweep, look up overdue requests via the partial requested_at index.
      select id, overall_status, created_at, completed_at from candidates
      where overdue is not true and (p_start is null or report_date >= p_start) and (p_end is null or report_date < p_end)
      union all
      select id, 'Просрочен', created_at, requested_at + interval '12 hours' from candidates
      where overdue and (p_start is null or requested_at >= p_start - interval '12 hours')
        and (p_end is null or requested_at < p_end - interval '12 hours')
    ), page as (
      select * from matches where p_status = 'Все' or overall_status = p_status
      order by completed_at desc nulls first, created_at desc, id desc
      limit p_limit offset p_offset
    )
    select jsonb_build_object(
      'inspections', coalesce((select jsonb_agg((to_jsonb(j) - 'search_text') ||
          case when page.overall_status is distinct from j.overall_status then jsonb_build_object(
            'overall_status', page.overall_status, 'completed_at', page.completed_at,
            'summon', false, 'summon_acknowledged', false,
            'medical_status', case when j.inspection_scope = 'mechanic' then 'Не требуется'
              when j.medical_status in ('Ожидание', 'Явиться') then 'Просрочен' else j.medical_status end,
            'mechanic_status', case when j.inspection_scope = 'medical' then 'Не требуется'
              when j.mechanic_status in ('Ожидание', 'Явиться') then 'Просрочен' else j.mechanic_status end
          ) else '{}'::jsonb end
          order by page.completed_at desc nulls first, page.created_at desc, page.id desc)
        from page join public.inspection_journal j using (id)), '[]'::jsonb),
      -- A deadline can move a row into the selected period as well as out of
      -- it. Include other pages and statuses because the counters cover them.
      'refreshAfterMs', (select ceil(extract(epoch from (requested_at - cutoff)) * 1000)::bigint
        from visible v where completed_at is null and overall_status in ('Ожидание', 'Явиться')
          and requested_at > cutoff and (
            (found_now and (p_start is null or requested_at >= p_start) and (p_end is null or requested_at < p_end))
            or ((p_point_id is null or inspection_point_id = p_point_id)
              and (p_start is null or requested_at >= p_start - interval '12 hours')
              and (p_end is null or requested_at < p_end - interval '12 hours')
              and (found_now or exists (select from inspection_history.participants p
                where p.inspection_id = v.id and concat_ws(E'\n', p.driver_name, p.driver_code, p.car_number,
                  p.car_brand, p.license_number, p.customer_name) ilike pattern)))
          ) order by requested_at limit 1),
      'totalCount', count(*) filter (where p_status = 'Все' or overall_status = p_status),
      'counts', jsonb_build_object(
        'Все', count(*),
        'Допущен', count(*) filter (where overall_status = 'Допущен'),
        'Не допущен', count(*) filter (where overall_status = 'Не допущен'),
        'Ожидание', count(*) filter (where overall_status = 'Ожидание'),
        'Явиться', count(*) filter (where overall_status = 'Явиться'),
        'Просрочен', count(*) filter (where overall_status = 'Просрочен'),
        'Аннулирован', count(*) filter (where overall_status = 'Аннулирован')
      )
    ) from matches
  );
end;
$$;
revoke all on function public.get_inspection_journal_page(bigint, bigint, text, text, timestamptz, timestamptz, bigint, integer)
  from public, anon, authenticated;
grant execute on function public.get_inspection_journal_page(bigint, bigint, text, text, timestamptz, timestamptz, bigint, integer)
  to service_role;
notify pgrst, 'reload schema';

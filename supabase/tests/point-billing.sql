-- Run in an empty, disposable PostgreSQL database with psql -v ON_ERROR_STOP=1 -f point-billing.sql
begin;
create role anon;
create role authenticated;
create role service_role;
create table customers(id bigint primary key, balance numeric);
create table drivers(id bigint primary key, customer_id bigint, name text, car_brand text, car_number text);
create table inspection_points(id bigint primary key, name text, medical_exam_price numeric, mechanic_exam_price numeric);
create table inspections(id bigint primary key, driver_id bigint, inspection_point_id bigint, inspection_scope text, medical_status text, mechanic_status text);
create table customer_balance_transactions(
  id bigint generated always as identity, customer_id bigint, amount numeric, type text, description text,
  inspection_id bigint, balance_after numeric, created_at timestamptz default now(), driver_id bigint,
  driver_name text, driver_car_brand text, driver_car_number text
);
create function bill_inspection_components() returns trigger language plpgsql as $$ begin return new; end; $$;
create trigger trg_bill_inspection_components after update of medical_status, mechanic_status on inspections
  for each row execute function bill_inspection_components();
insert into customers values(1,10);
insert into drivers values(1,1,'Driver','Car','123');
insert into inspection_points values(1,'A',0.90,0.75),(2,'B',1,1.25),(3,'C',2,0);
insert into inspections values(1,1,1,'both',null,null),(2,1,2,'both',null,null),
  (3,1,3,'both',null,null),(4,1,null,'both',null,null),(5,1,2,'medical',null,null),
  (6,1,1,'mechanic',null,null),(7,1,1,'medical',null,null);
insert into customer_balance_transactions(customer_id,amount,type,description,inspection_id)
  values(1,-0.5,'inspection','Списание за мед. осмотр',7);
\ir ../archive/migrations/20261215020000_bill_at_inspection_point.sql

update inspections set medical_status='Допущен',mechanic_status='Не допущен' where id in (1,2);
update inspection_points set medical_exam_price=2.35, name='Renamed' where id=2;
update inspections set medical_status='Ожидание',mechanic_status='Ожидание' where id=2;
update inspections set medical_status='Допущен',mechanic_status='Допущен' where id=2;
update inspections set medical_status='Допущен' where id in (5,7);
update inspections set mechanic_status='Допущен' where id=6;
update inspections set medical_status='Просрочен' where id=4;
do $$
begin
  begin
    update inspections set medical_status='Допущен', mechanic_status='Допущен' where id=3;
    raise exception 'Invalid tariff accepted';
  exception when sqlstate 'PT422' then null; end;
  begin
    update inspections set medical_status='Допущен' where id=4;
    raise exception 'Missing point accepted';
  exception when sqlstate 'PT422' then null; end;
  assert (select balance=3 from customers where id=1), 'Balance or rollback incorrect';
  assert (select count(*)=7 from get_customer_point_charges(1)), 'Repeated or missing charge';
  assert (select sum(amount)=-2.40 from get_customer_point_charges(1) where billed_point_id=1);
  assert (select amount=-1 and billed_point_name='B' from get_customer_point_charges(1)
          where inspection_id=2 and billed_component='medical'), 'Old price or name changed';
  assert (select amount=-2.35 and billed_point_name='Renamed' from get_customer_point_charges(1) where inspection_id=5);
  assert (select amount=-0.50 and billed_point_id is null from get_customer_point_charges(1) where inspection_id=7);
  assert (select medical_status is null from inspections where id=3), 'Partial completion';
end;
$$;
rollback;

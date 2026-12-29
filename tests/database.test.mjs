import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { test } from "node:test";
import { PGlite } from "@electric-sql/pglite";

const root = new URL("../supabase/", import.meta.url);
const sql = (path) => readFileSync(new URL(path, root), "utf8");
const list = (path) => readdirSync(new URL(path, root)).filter((file) => file.endsWith(".sql")).sort();

test("PostgreSQL: миграции и проверки на изолированной базе", async (t) => {
  const db = new PGlite();
  t.after(() => db.close());
  await t.test("point-billing.sql (архивная схема)", async () => {
    const test = sql("tests/point-billing.sql").replace(/^\\ir (.+)$/m, (_, path) => sql(`tests/${path.trim()}`));
    await db.exec(test);
  });
  await db.exec(`create role anon; create role authenticated; create role service_role bypassrls;
    create role migration_owner nosuperuser bypassrls;
    grant postgres to migration_owner;
    alter schema public owner to migration_owner;
    create publication supabase_realtime;
    alter publication supabase_realtime owner to migration_owner;
    set plpgsql.check_asserts = on;`);
  for (const file of list("migrations")) {
    let migration = sql(`migrations/${file}`);
    // PGlite has no pg_cron. All expiry tests invoke the actual function directly.
    if (file.endsWith("_baseline_schema.sql")) {
      migration = migration.replace("create extension if not exists pg_cron;", "").split("-- Scheduled jobs")[0];
    }
    if (file.endsWith("_inspection_results_and_billing.sql")) {
      await t.test("Обновление существующей базы сохраняет закрытые решения", async () => {
        await db.exec(`begin;
          insert into public.customers(id,name) values (500,'Парк');
          insert into public.inspection_points(id,name,deleted_at) values (601,'Удалён',now()), (602,'Действует',null);
          insert into public.drivers(id,customer_id,car_brand,inspection_scope,inspection_point_id)
            values (501,500,'Авто','medical',602),(502,500,'Авто','mechanic',602);
          insert into public.inspections(id,driver_id,inspection_point_id) values (1,501,601);
          insert into public.inspections(id,driver_id,requested_at,overall_status,mechanic_status,summon)
            values (2,502,now() - interval '13 hours','Явиться','Явиться',true);
          insert into public.inspections(id,driver_id,overall_status,medical_status,completed_at)
            values (3,501,'Не допущен','Допущен',now());
          set local role migration_owner;
          ${migration}
          do $$ begin
            assert (select mechanic_status='Не требуется' and inspection_point_id=602 from public.inspections where id=1);
            assert (select medical_status='Не требуется' and overall_status='Просрочен' and not summon from public.inspections where id=2);
            assert (select overall_status='Не допущен' and version=1 from public.inspections where id=3);
            assert not exists (select 1 from public.customer_balance_transactions);
          end; $$;
          rollback;`);
      });
    }
    try {
      await db.exec(`begin;\nset local role migration_owner;\n${migration}\ncommit;`);
    } catch (error) {
      throw new Error(`${file}: ${error.message} ${error.where ?? ""}`, { cause: error });
    }
  }
  await t.test("Миграции выполняются без SUPERUSER и не закрепляют app.* в заголовках функций", async () => {
    // Inherit database ownership without SUPERUSER (PGlite cannot GRANT on template1).
    await assert.rejects(db.exec(`begin; set local role migration_owner;
      create function public.disallowed_audit_header() returns void language plpgsql
      set app.audit_actor_id = '' as $$ begin null; end $$; commit;`), { code: "42501" });
    await db.exec("rollback;");
    const { rows } = await db.query(`select
      (select rolsuper from pg_roles where rolname='migration_owner') as superuser,
      count(*) filter (where pg_get_userbyid(p.proowner) <> 'migration_owner')::integer as wrong_owner,
      count(*) filter (where exists(select from unnest(p.proconfig) setting where setting like 'app.%'))::integer as custom_headers
      from pg_proc p where p.pronamespace in ('public'::regnamespace, 'inspection_history'::regnamespace)`);
    assert.deepEqual(rows[0], { superuser: false, wrong_owner: 0, custom_headers: 0 });
  });
  for (const file of list("tests")) {
    if (file === "point-billing.sql") continue;
    await t.test(file, async () => {
      try {
        if (["inspection-lifecycle.sql", "atomic-entities.sql"].includes(file)) {
          await assert.rejects(db.exec(sql(`tests/${file}`)), (error) => {
            assert.match(error.message, /^ROLLBACK_OK :: PASS/);
            assert.doesNotMatch(error.message, /FAIL/);
            return true;
          });
        } else {
          await db.exec(sql(`tests/${file}`));
        }
      } catch (error) {
        await db.exec("rollback;");
        throw new Error(`${error.message} ${error.where ?? ""}`, { cause: error });
      }
    });
  }

  await t.test("Сверка истории: отчёты выполняются в режиме READ ONLY и находят известные расхождения", async () => {
    await db.exec(`begin;
      insert into public.customers(id,name) values (81001,'Старый парк');
      insert into public.customers(id,name,contract_number,contract_date) values (81002,'Новый парк','1',current_date-3);
      insert into public.inspection_points(id,name) values (81003,'Закрытый пункт');
      insert into public.drivers(id,customer_id,car_brand,inspection_scope,inspection_point_id)
        values (81004,81001,'Авто','medical',81003);
      insert into public.inspections(id,driver_id,overall_status,completed_at,medical_status,mechanic_status,
        blood_pressure_systolic,blood_pressure_diastolic,breathalyzer_value,drug_intoxication) values
        (81005,81004,'Не допущен',now(),'Допущен','Ожидание',120,80,0,false),
        (81006,81004,'Аннулирован',now(),'Не допущен','Не требуется',124,81,0.05,false),
        (81007,81004,'Допущен',now(),'Допущен','Не требуется',130,82,0,false),
        (81008,81004,'Допущен',now(),'Ожидание','Не требуется',null,null,null,null);
      insert into public.inspections(id,driver_id,requested_at,overall_status)
        values (81009,81004,now()-interval '13 hours','Явиться');
      update public.inspection_points set deleted_at=now()-interval '1 hour' where id=81003;
      insert into public.customer_balance_transactions(id,customer_id,amount,type,inspection_id) values
        (81010,81001,-1.23,'charge',81006), (81011,81002,-4.56,'inspection',81006),
        (81012,81002,0,'deposit',null), (81013,81001,1.23,'inspection',81006);
      commit; begin read only;`);
    try {
      for (const file of list("reports")) {
        const result = await db.exec(sql(`reports/${file}`));
        if (file !== "inspection-reconciliation.sql") continue;
        const rows = result[0].rows;
        const found = (issue, field, id) => assert.ok(rows.some((row) => row.issue === issue && row[field] === id), issue);
        for (const issue of ["decision_mismatch", "medical_defaults_or_missing"]) found(issue, "inspection_id", 81005);
        for (const issue of ["multiple_payers", "mixed_billing"]) found(issue, "inspection_id", 81006);
        for (const issue of ["missing_refund", "payer_mismatch", "billed_after_closure"]) found(issue, "transaction_id", 81011);
        found("missing_stage", "inspection_id", 81008);
        found("overdue_request", "inspection_id", 81009);
        found("zero_deposit", "transaction_id", 81012);
        found("invalid_refund", "transaction_id", 81013);
        found("driver_details", "driver_id", 81004);
        found("contract_terms", "customer_id", 81002);
        assert.ok(!rows.some((row) => row.inspection_id === 81007));
      }
    } finally {
      await db.exec("rollback;");
    }
  });
});

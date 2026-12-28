# База данных Transport Shield

Актуальная схема БД состоит из базовой миграции и всех последующих файлов в `migrations/`. Их нужно применять по порядку:

- `migrations/20261216030000_baseline_schema.sql` — снимок рабочей схемы Supabase от 16.12.2026 (PostgreSQL 17): таблицы, PK/UNIQUE/CHECK/FK, индексы, 43 функции, 10 триггеров, RLS и 13 политик, гранты, участие таблиц в `supabase_realtime`, job `pg_cron` для `expire_waiting_inspections`. Baseline создаёт логически ту же схему, что и live: тела 20 функций нормализованы к LF-переводам строк, а пропуск `attnum = 3` (удалённая ранее колонка) в `users` не воспроизводится — порядок и типы пяти существующих колонок совпадают.
- `archive/migrations/` — 36 исторических миграций до baseline. Они оставлены только для истории и не должны применяться: в baseline уже входят все их результаты. Дублировавшиеся timestamp-префиксы переименованы (`...000401`, `...000501`, `202608310001`, `...000101`).
- `tests/` — транзакционные DO-тесты, которые всегда откатываются.
- `reports/` — read-only SQL-отчёты/сверки.

## История водителей и заказчиков

Миграция `preserve_inspection_participants` должна быть применена до обновления приложения. В `inspection_history.participants` хранится одна запись на осмотр. При создании заявки сохраняются водитель, автомобиль, сведения о документах и заказчик. При первом осмотре данные уточняются по карточкам и затем сохраняются независимо от их изменения или удаления. Номер водителя можно использовать повторно: он не служит ключом для связи с историей.

Для старых осмотров используются данные из однозначно связанных списаний и доступных карточек. Если водитель уже удалён, его табельный номер и документы из списаний восстановить нельзя. История не привязывается к новому водителю по ФИО или госномеру. При резервном копировании и восстановлении данных включайте также схему `inspection_history`.

Представление `public.inspection_journal` доступно серверу приложения. Списки, поиск, счётчики и Excel используют одни и те же исторические данные. Заказчик видит результаты только своей организации, включая осмотры бывших водителей. Удаление заказчика с водителями, финансовыми операциями или ненулевым балансом по-прежнему запрещено.

В изолированной тестовой БД после всех миграций выполните `tests/inspection-participants.sql`. Сценарий проверяет удаление водителя и заказчика, повторное использование номера, действия с результатами и возвраты. В конце изменения откатываются.

Baseline содержит **только схему**, без production-данных (пользователей, password_hash, заказчиков, водителей, осмотров, балансов, настроек и тарифов пунктов). Данные восстанавливаются отдельно из резервной копии или вводятся вручную.

## Восстановление пустой БД

Требования: Supabase (локальный стек через CLI/Docker либо пустой проект Supabase PostgreSQL 17). На PG 17 в грантах используется привилегия `MAINTAIN`; для более старого PostgreSQL замените `grant select, maintain` на `grant select`.

### Вариант 1. Supabase CLI

```bash
supabase start                 # локальный стек (при отсутствии config.toml сначала supabase init)
supabase db reset --local      # применит все файлы из migrations/ к локальной БД
# либо для пустого связанного проекта:
supabase link --project-ref <project-ref>
supabase db push
```

CLI сам создаст запись о baseline в `supabase_migrations.schema_migrations`.

### Вариант 2. Вручную через SQL Editor / psql

Выполните `migrations/20261216030000_baseline_schema.sql` в пустой базе. Затем зафиксируйте применённую версию:

```sql
insert into supabase_migrations.schema_migrations (version, name, statements, created_by)
values (
  '20261216030000',
  'baseline_schema',
  array['-- baseline applied from supabase/migrations/20261216030000_baseline_schema.sql'],
  null
);
```

Примените оставшиеся миграции из `migrations/` по порядку. После создания схемы восстановите данные из backup (`pg_dump --data-only` / дамп таблиц) либо создайте минимальные записи для нового окружения: администратора с bcrypt-хешем в `users`, пункты в `inspection_points`, строку `system_settings` с `id = 1`. Пароли и production-данные в репозиторий не коммитятся.

## Что именно создаёт baseline

- 9 таблиц: `inspection_points`, `users`, `customers`, `drivers`, `inspections`, `customer_balance_transactions`, `inspection_events`, `system_settings`, `auth_sessions`; у всех включён RLS.
- 8 identity-последовательностей (`id`) и индексы, включая уникальные частичные индексы для списаний/возвратов и одну активную заявку на водителя.
- 43 функции (включая RPC жизненного цикла осмотра, атомарные операции водителей/заказчиков, сессии, биллинг и триггерные функции).
- 10 триггеров, 13 RLS-политик.
- Гранты: `service_role` имеет полный доступ к таблицам/последовательностям и EXECUTE на функции; `anon`/`authenticated` — только SELECT на `customers`, `drivers`, `inspection_points`, `inspections`, `system_settings` и колоночный SELECT `(id, login, role, inspection_point_id)` на `users`; доступ к `auth_sessions`, `customer_balance_transactions`, `inspection_events` у браузерных ролей отсутствует; EXECUTE на функции у `public`/`anon`/`authenticated` отозван. На схему `public` у ролей только USAGE. Права на последовательности сохранены как в рабочей БД.
- Публикация `supabase_realtime`: `customers`, `customer_balance_transactions`, `inspections`.
- Cron-задача `expire-waiting-inspections` (`* * * * *`, вызов `public.expire_waiting_inspections()`).

Схема намеренно сохранена один-в-один с live, включая legacy-объекты, которые приложение не использует: функции `approve_medical_inspection`/`approve_mechanical_inspection`, дублирующиеся FK/индексы/политики и sequence-гранты `anon`/`authenticated`. Отдельной cleanup-миграции нет; если чистка понадобится, она должна быть новой миграцией после baseline.

## Синхронизация `supabase_migrations` в рабочей БД

До наведения порядка в рабочей БД были записаны 5 версий с фактическими timestamp применения (`20261215011048` expire_waiting_inspections, `20261216155325` bill_at_inspection_point, `20261216160321` inspection_lifecycle, `20261216160724` inspection_lifecycle_hardening, `20261216162018` atomic_driver_customer), которые не совпадали с именами файлов в репозитории. В рамках 3.9 история рабочей БД сведена к одной записи baseline:

- `version = 20261216030000`
- `name = baseline_schema`

Старые 5 записей удалены как поглощённые baseline; их SQL сохранён в `archive/migrations/`. Схема и данные при этом не менялись. Если проверяете новый проект, убедитесь, что в `supabase_migrations.schema_migrations` есть только эта версия (или версии миграций, добавленных после неё).

## Проверка после восстановления

Ожидаемые ориентиры по каталогу: 9 таблиц в `public`, 43 функции, 10 пользовательских триггеров, 13 политик, RLS включён у всех 9 таблиц, 3 таблицы в `supabase_realtime`, 1 cron-job. Например:

```sql
select
  (select count(*) from pg_tables where schemaname = 'public') as tables,
  (select count(*) from pg_proc where pronamespace = 'public'::regnamespace and prokind = 'f') as functions,
  (select count(*) from pg_trigger t join pg_class c on c.oid = t.tgrelid
    join pg_namespace n on n.oid = c.relnamespace
   where n.nspname = 'public' and not t.tgisinternal) as triggers,
  (select count(*) from pg_policies where schemaname = 'public') as policies,
  (select count(*) from pg_class c join pg_namespace n on n.oid = c.relnamespace
   where n.nspname = 'public' and c.relkind = 'r' and c.relrowsecurity) as rls_tables;
```

## Тесты и отчёты

DO-тесты (`tests/inspection-lifecycle.sql`, `tests/atomic-entities.sql`) запускаются на рабочей БД через SQL Editor / psql / MCP `execute_sql`. Они выполняют сценарии внутри `DO`-блока и всегда завершаются ошибкой `ROLLBACK_OK :: PASS ...` — это признак успешного прохождения, изменения не сохраняются:

```text
ROLLBACK_OK :: PASS ...
```

`tests/point-billing.sql` — отдельный тест для пустой временной БД под `psql`; он подключает историческую миграцию из `archive/migrations/20261215020000_bill_at_inspection_point.sql`.

Отчёты из `reports/` (`inspection-lifecycle-review.sql`, `atomic-entities-review.sql`, `inspection-price-review.sql`) только читают данные и ничего не исправляют.

## Важно про данные рабочей БД

Baseline и миграции не пересчитывают исторические балансы и не исправляют аномалии данных. В рабочей БД намеренно сохранены: старые медицинские записи с давлением 120/80 (13 записей), 22 финансовые операции без водителя, осиротевший пользователь-водитель `id=1183` (`login=5000.1`), заявка/операции от 25.08.2026 (включая заявку 3695 с двумя списаниями по 0.90). Автокоррекция этих данных не выполняется.

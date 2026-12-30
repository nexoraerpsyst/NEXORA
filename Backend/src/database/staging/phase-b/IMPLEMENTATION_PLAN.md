# NEXORA Phase B Staging Security Package

> **Archived:** Historical Neon staging implementation plan. Preserve as
> project evidence; it is not current operational guidance after the local
> development and testing environment migration.

## Status and scope

This package is a review draft for the isolated Neon staging branch only.
Previously authorized diagnostic SELECT statements ran in a read-only
transaction and were rolled back. No rollout SQL, migration, or write
statement was executed. No database object, role, grant, or row was changed.
Production was not accessed.

The connection used for inspection was selected only from
`NEXORA_STAGING_DATABASE_URL`, after matching its hostname and database name to
the expected staging identity. Credentials and the full hostname are not
recorded here. The verified database was `neondb`, PostgreSQL `18.7`, connected
as `neondb_owner`; TLS certificate and hostname verification succeeded.

SQL in this directory is not a replacement migration chain and must not be
passed to the existing historical migration runner. Migrations 001-003 and
005-017 are recorded in the live staging ledger; 004 is absent. Migration 001
contains UUID-era definitions that do not match the live BIGINT schema.
Preserve the ledger and never replay migrations 001-017.

## Staging catalog findings

- The live inventory still contains 52 public tables, 37 sequences, 8
  application-owned functions, and 9 enabled non-internal triggers. Names and
  counts match the earlier inventory. All inspected table and sequence owners
  are currently `neondb_owner`; no explicit object ACLs were recorded.
- The public schema owner is `pg_database_owner`; preserve it and its ACL.
  Staging has no RLS-enabled or forced tables.
- The three proposed roles do not yet exist. The current owner inherits broad
  Neon administrative privileges; it is not suitable for application runtime.
- All inspected proposed composite-FK columns are `BIGINT`. Existing
  composite relationships (for example employee/person and role/permission
  relationships) remain in place. Existing `NOT VALID` constraints on trade
  element objects are not rewritten or validated by this package.
- Read-only staging diagnostics confirmed all 14 previously reported
  tax/category rows are valid global references: six voucher lines (IDs 7-12,
  company 4) point to global tax 1; four trade elements (IDs 11, 12, 17, 18,
  company 4) point to global categories 4, 4, 5, and 12; those same four
  elements point to global tax 1. No different-company or missing-parent rows
  were returned. Do not repair these rows.
- The raw overlap query returned 32 join pairs. Deduplicated by actual records,
  four trade elements have both global category and tax references, and six
  voucher lines (7-12) reference element 12. The join count is not a distinct
  record count.
- Two new exact `(company_id, id)` unique keys are required: company admins
  and company branches. Business vouchers and trade elements already have
  unique keys in `(company_id, id)` order; revised FKs reuse those keys rather
  than create duplicate indexes.
- The 24-row FK inventory has 21 genuinely new constraints and three
  pre-existing constraints to preserve: the validated related-voucher FK and
  two opening-balance FKs that are already `NOT VALID`. Do not add duplicates.
  The two opening-balance constraints have separate validation statements.
- All inspected FK columns are `BIGINT`. Existing `ON UPDATE` actions are
  `NO ACTION`. Nine existing scoped FKs remain `NOT VALID`; see the final FK
  inventory and verification SQL before selecting a validation order.

## Proposed role model

| Role | Login | Ownership | Intended use |
|---|---|---|---|
| `nexora_app_runtime` | Yes | None | Normal backend requests only |
| `nexora_migrator` | Yes | 49 non-audit application tables, their attached sequences, standalone `company_code_sequence`, and 8 existing application functions | Isolated migration job only |
| `nexora_audit_owner` | No | Three audit tables, their identity sequences, and the protection function | Audit object owner; migrator may `SET ROLE` to it |

Roles are drafted for SQL creation rather than Neon Console/API creation so
they do not automatically inherit `neon_superuser`. Runtime receives no role
memberships. Migrator receives only `SET` membership in the NOLOGIN audit
owner; it does not inherit that role. The current `neondb_owner` receives
temporary membership during ownership transfer, removed in the same
transaction.

The role SQL contains no passwords. Provision login credentials separately
through an approved secret manager or an interactive secure password flow
(for example `psql`'s `\\password`), then verify the role membership report.
Do not put role URLs or passwords in source, SQL, shell history, or test output.
The backend must never use the migrator credential.

Neon's documentation states that SQL-created roles do not automatically gain
`neon_superuser` membership; that is the intended creation path here. The
ownership script requires temporary `SET ROLE` membership to each new owner
and is transactional. The branch must be backed up and the transfer privileges
verified on staging before execution; if Neon rejects a role grant or ownership
change, the transaction must be rolled back and deployment stopped.

## Ownership and audit design

- `nexora_migrator` owns every non-audit public table, including `users` and
  `schema_migrations`, the attached serial/identity sequences, the standalone
  `company_code_sequence`, and the eight existing application functions.
- `nexora_audit_owner` owns `activity_logs`, `settings_audit_logs`,
  `super_admin_audit_logs`, their attached identity/serial sequences, and
  `reject_audit_mutation()`.
- Preserve extension-function owners (`cloud_admin`), the public schema owner,
  and existing triggers. Table ownership transfers also transfer attached
  sequences. No blanket ownership command is used.
- The audit protection function is invoker-context, raises SQLSTATE `55000`,
  and has no PUBLIC EXECUTE grant. Six triggers reject row UPDATE/DELETE and
  statement TRUNCATE. Runtime gets SELECT/INSERT only and no ownership,
  `TRIGGER`, schema CREATE, or role membership that could alter the protection.
- Existing audit FKs are preserved. `settings_audit_logs.company_id` has
  `ON DELETE CASCADE`; `activity_logs.user_id` and the super-admin audit
  references use `SET NULL` behavior. The protection triggers will reject
  mutation caused by a hard delete. Company-admin status changes update
  `company_admins.account_status`, and no hard-delete SQL for company/admin
  records was found. A company-deactivation API path was not found in the
  inspected backend; the prepared SQL test changes `company_status` directly
  and does not prove an application endpoint exists. Verify this before
  claiming company deactivation is supported.
- Controlled retention is not part of this package. It requires a separate
  approved, audited maintenance runbook; do not disable triggers ad hoc.

## Runtime permission matrix

The matrix is based on normal backend module SQL, excluding migration, seed,
password-reset maintenance scripts, and legacy paths. No grant is made to
`public.users`, `schema_migrations`, `password_reset_tokens`, or
`company_admin_login_history`.

| Runtime privileges | Tables |
|---|---|
| SELECT, INSERT, UPDATE, DELETE | `business_entity_categories`, `business_voucher_lines`, `business_vouchers`, `departments`, `employee_categories`, `organizations`, `persons`, `stores`, `trade_element_categories`, `trade_element_opening_balances`, `units_of_measure` |
| SELECT, INSERT, DELETE | `business_entity_category_assignments`, `department_default_roles`, `role_permissions`, `user_roles` |
| SELECT, INSERT, UPDATE | `business_entity_category_sequences`, `business_entity_code_sequences`, `business_voucher_metadata`, `business_voucher_payments`, `companies`, `company_admin_password_reset_tokens`, `company_admin_sessions`, `company_admins`, `company_licenses`, `company_preferences`, `company_settings`, `department_code_sequences`, `employee_category_sequences`, `employee_details`, `organization_business_roles`, `permissions`, `person_business_roles`, `roles`, `security_settings`, `store_code_sequences`, `super_admin_password_reset_tokens`, `super_admin_sessions`, `super_admins`, `trade_element_category_code_sequences`, `trade_element_code_sequences`, `trade_elements`, `uom_code_sequences` |
| SELECT | `company_branches`, `tax_rates` |
| SELECT, INSERT | `activity_logs`, `settings_audit_logs`, `super_admin_audit_logs` |
| SELECT, UPDATE | `user_sessions` |

Runtime gets `USAGE` on `public`, never CREATE. It gets sequence `USAGE` only
on serial sequences used by application INSERTs and on the manually consumed
`company_code_sequence`. Identity sequences do not receive direct grants.
There are no runtime SELECT/UPDATE sequence calls in backend SQL.

Current code inserts explicit department codes before inserting departments.
The active `set_department_code` trigger's blank-code fallback calls
`generate_department_code(bigint)`, whose body references a missing
`companies.code` column (live schema has `company_code`). Do not treat this
fallback as a supported runtime path. Separately, the legacy `users` trigger
calls `generate_user_code(bigint)`, which references the missing
`company_user_code_counters` table. Preserve `users`, keep it inaccessible to
runtime, and do not invoke or repair that legacy path in this phase.

The extension function `public.gen_random_bytes(integer)` remains owned by
`cloud_admin` and retains its current extension ACL. The company identifier
trigger calls it; runtime also needs `USAGE` on `company_code_sequence`.
Application-owned custom functions are proposed to lose PUBLIC EXECUTE. The
staging regression tests must verify trigger-driven company inserts and posted
voucher protection after that ACL change.

## Tenant-integrity proposal

Global tax rates and categories with `company_id IS NULL` are valid. The
14 confirmed rows listed above are preserved without repair. Global
tax/category links and category-parent links are excluded from same-company
composite constraints; actor relationships through legacy `public.users` are
also excluded.

The four original unique-key drafts were reviewed:

| Target | Current index/key | Decision |
|---|---|---|
| `company_admins` | Primary key `(id)`; no `(company_id, id)` key | Create unique index concurrently on `(company_id, id)`, then attach it as `uq_company_admins_company_id_id`. |
| `company_branches` | Primary key `(id)`; no `(company_id, id)` key | Create unique index concurrently on `(company_id, id)`, then attach it as `uq_company_branches_company_id_id`. |
| `business_vouchers` | `uq_business_vouchers_company_id_id (company_id, id)` | Reuse. Reference `(company_id, id)`; do not create another unique index. |
| `trade_elements` | `trade_elements_company_id_id_unique (company_id, id)` | Reuse. Reference `(company_id, id)`; do not create another unique index. |

### Final FK inventory

The inventory contains the original 24 tenant-local candidates. “Add” entries
are created `NOT VALID`; existing actions are preserved. All current
`ON UPDATE` actions are `NO ACTION`.

| Constraint | Child columns | Parent columns | Existing status | Proposed action |
|---|---|---|---|---|
| `fk_activity_logs_user_company` | `activity_logs(company_id, user_id)` | `company_admins(company_id, id)` | Single-column FK validated | Add composite; `ON DELETE SET NULL (user_id)` |
| `fk_business_voucher_lines_element_company` | `business_voucher_lines(company_id, trade_element_id)` | `trade_elements(company_id, id)` | Single-column FK validated | Add composite; `NO ACTION` |
| `fk_business_voucher_lines_store_company` | `business_voucher_lines(store_id, company_id)` | `stores(id, company_id)` | Single-column FK validated | Add composite; `NO ACTION` |
| `fk_business_voucher_lines_uom_company` | `business_voucher_lines(uom_id, company_id)` | `units_of_measure(id, company_id)` | Single-column FK validated | Add composite; `NO ACTION` |
| `fk_business_voucher_lines_voucher_company` | `business_voucher_lines(company_id, voucher_id)` | `business_vouchers(company_id, id)` | Single-column FK validated | Add composite; `ON DELETE CASCADE` |
| `fk_business_voucher_payments_creator_company` | `business_voucher_payments(company_id, created_by)` | `company_admins(company_id, id)` | Single-column FK validated | Add composite; `NO ACTION` |
| `fk_business_vouchers_from_store_company` | `business_vouchers(from_store_id, company_id)` | `stores(id, company_id)` | Single-column FK validated | Add composite; `NO ACTION` |
| `fk_business_vouchers_to_store_company` | `business_vouchers(to_store_id, company_id)` | `stores(id, company_id)` | Single-column FK validated | Add composite; `NO ACTION` |
| `fk_business_vouchers_store_company` | `business_vouchers(store_id, company_id)` | `stores(id, company_id)` | Single-column FK validated | Add composite; `NO ACTION` |
| `fk_business_vouchers_related_company` | `business_vouchers(company_id, related_voucher_id)` | `business_vouchers(company_id, id)` | Composite FK validated | Preserve unchanged |
| `fk_company_admin_login_history_admin_company` | `company_admin_login_history(company_id, company_admin_id)` | `company_admins(company_id, id)` | Single-column FK validated | Add composite; `ON DELETE SET NULL (company_admin_id)` |
| `fk_password_reset_tokens_user_company` | `password_reset_tokens(company_id, user_id)` | `company_admins(company_id, id)` | Single-column FK validated | Add composite; `ON DELETE CASCADE` |
| `fk_stores_branch_company` | `stores(company_id, branch_id)` | `company_branches(company_id, id)` | Single-column FK validated | Add composite; `ON DELETE RESTRICT` |
| `fk_stores_manager_company` | `stores(manager_person_id, company_id)` | `persons(id, company_id)` | Single-column FK validated | Add composite; `ON DELETE SET NULL (manager_person_id)` |
| `trade_element_opening_balances_element_company_fk` | `trade_element_opening_balances(company_id, trade_element_id)` | `trade_elements(company_id, id)` | Composite FK `NOT VALID` | Preserve; validate separately |
| `trade_element_opening_balances_store_company_fk` | `trade_element_opening_balances(store_id, company_id)` | `stores(id, company_id)` | Composite FK `NOT VALID` | Preserve; validate separately |
| `fk_trade_element_opening_balances_creator_company` | `trade_element_opening_balances(company_id, created_by)` | `company_admins(company_id, id)` | Single-column FK `NOT VALID` | Add composite; `ON DELETE SET NULL (created_by)` |
| `fk_trade_elements_creator_company` | `trade_elements(company_id, created_by)` | `company_admins(company_id, id)` | Single-column FK `NOT VALID` | Add composite; `ON DELETE SET NULL (created_by)` |
| `fk_trade_elements_uom_company` | `trade_elements(uom_id, company_id)` | `units_of_measure(id, company_id)` | Single-column FK `NOT VALID` | Add composite; `ON DELETE RESTRICT` |
| `fk_trade_elements_updater_company` | `trade_elements(company_id, updated_by)` | `company_admins(company_id, id)` | Single-column FK `NOT VALID` | Add composite; `ON DELETE SET NULL (updated_by)` |
| `fk_user_roles_role_company` | `user_roles(role_id, company_id)` | `roles(id, company_id)` | Single-column FK validated | Add composite; `ON DELETE CASCADE` |
| `fk_user_roles_user_company` | `user_roles(company_id, user_id)` | `company_admins(company_id, id)` | Single-column FK validated | Add composite; `ON DELETE CASCADE` |
| `fk_user_sessions_user_company` | `user_sessions(company_id, user_id)` | `company_admins(company_id, id)` | Single-column FK validated | Add composite; `ON DELETE CASCADE` |
| `fk_settings_audit_logs_user_company` | `settings_audit_logs(company_id, user_id)` | `company_admins(company_id, id)` | No user FK; company FK validated | Add composite; `ON DELETE SET NULL (user_id)` |

The related-voucher composite is already validated. The opening-balance element
and store composites already enforce new writes but have not validated
historical rows. `07a_validate_existing_opening_balance_fks.sql` validates only
those two existing constraints. The revised creation script adds 21
constraints, not 24.

The existing company-admin login-history `company_id` is nullable; with
PostgreSQL's default `MATCH SIMPLE`, the tenant relationship is not checked
when that key is NULL. This preserves current `ON DELETE SET NULL` behavior.
Global `tax_rates.company_id` and `trade_element_categories.company_id` are
nullable by design; no composite FK is proposed for those shared references.
All proposed column pairs are `BIGINT`.

### Supporting index plan

`11_supporting_indexes.sql` is a review-only draft. It uses
`CREATE INDEX CONCURRENTLY` outside transactions, with no `IF NOT EXISTS`;
verify index names and definitions first. Unique indexes are built before
constraint attachment. Existing referencing-side indexes are reused where
their leading columns support FK checks.

| Table | Columns | Existing index | Proposed index | Query use / write overhead |
|---|---|---|---|---|
| `company_admins` | `(company_id, id)` | PK `(id)` only | `uq_company_admins_company_id_id` unique | Required FK target; one extra entry per admin write; low volume. |
| `company_branches` | `(company_id, id)` | PK `(id)` and `(company_id, branch_code)` | `uq_company_branches_company_id_id` unique | Required FK target; one extra entry per branch write; low volume. |
| `business_voucher_payments` | `(company_id, created_by)` | `idx_bvp_company_voucher_status(company_id, voucher_id, status)` | `idx_business_voucher_payments_company_created_by` | Reads filter by company/voucher; creator is written/returned, not filtered. Supports parent-FK checks; moderate payment-write cost. |
| `business_voucher_lines` | `(uom_id, company_id)` | No UOM index; indexes exist on voucher, store, element, and company | `idx_business_voucher_lines_uom_company` | UOM is used by voucher/inventory flows; supports FK checks; adds maintenance to each line write. |
| `business_vouchers` | `(store_id, company_id)` | No store-reference index; company/date/status indexes exist | `idx_business_vouchers_store_company` | Supports store FK checks and company-scoped store use; moderate voucher-write cost. |
| `business_vouchers` | `(from_store_id, company_id)` | No from-store index | `idx_business_vouchers_from_store_company` | Supports transfer/stock flows and FK checks; moderate write cost. |
| `business_vouchers` | `(to_store_id, company_id)` | No to-store index | `idx_business_vouchers_to_store_company` | Supports transfer/stock flows and FK checks; moderate write cost. |
| `stores` | `(company_id, branch_id)` | No branch index; company/store-code and `(id, company_id)` indexes exist | `idx_stores_company_branch` | Store list/get joins branch by ID and tenant; supports FK checks; low write cost. |
| `stores` | `(manager_person_id, company_id)` | No manager index | `idx_stores_manager_person_company` | Store list/get joins manager by ID and tenant; supports FK checks; low write cost. |
| `trade_element_opening_balances` | `(company_id, created_by)` | Company/store indexes and `(trade_element_id, store_id)` unique | `idx_trade_element_opening_balances_company_creator` | Creator is written and returned; supports FK checks, not a current filter; low volume. |
| `trade_elements` | `(company_id, created_by)` | No creator index; company/category/name indexes exist | `idx_trade_elements_company_creator` | Creator metadata is inserted/read; supports FK checks; moderate element-write cost. |
| `trade_elements` | `(company_id, updated_by)` | No updater index | `idx_trade_elements_company_updater` | Updater changes on updates; supports FK checks; moderate update cost. |
| `trade_elements` | `(uom_id, company_id)` | No UOM index | `idx_trade_elements_uom_company` | Element retrieval joins UOM by ID and company; supports FK checks; moderate write cost. |
| `user_roles` | `(role_id, company_id)` | PK `(user_id, role_id, company_id)` and `(company_id, user_id)` | `idx_user_roles_role_company` | Existing indexes do not lead with role; supports role FK/cascade checks; low/moderate write cost. |
| `settings_audit_logs` | `(company_id, user_id)` | `idx_audit_company_date` and `idx_audit_module`; neither includes user | `idx_settings_audit_logs_company_user` | Audit listing joins admins by company/user; also supports FK checks. High append-write overhead; benchmark before approval. |

No separate index is proposed for `activity_logs.user_id`: the existing
`idx_activity_logs_user_created(user_id, created_at, id)` supports the FK
lookup, and the main audit query is company/date scoped. No new index is
proposed for `company_admin_login_history`: the table is not runtime-accessible
and account hard deletion is prohibited; reassess before authorizing hard
deletion. `password_reset_tokens(company_id, user_id)`,
`user_roles(company_id, user_id)`, and `user_sessions(company_id, user_id)`
already have supporting indexes. The existing opening-balance element/store
indexes and composites are preserved.

### Preflight, creation, and validation ordering

1. Re-verify staging identity and take a staging snapshot.
2. Run read-only `00_preflight.sql`, `10_blocker_diagnostics.sql`, and
   `07_tenant_integrity_preflight.sql`. Confirm the 14 global references remain
   classified as global and every tenant-local count is zero.
3. Validate the existing opening-balance element/store constraints with
   `07a_validate_existing_opening_balance_fks.sql`; stop if either fails.
4. Create the concurrent indexes from `11_supporting_indexes.sql` individually.
   If a concurrent build fails, inspect and remove only its named invalid
   index through an approved recovery step.
5. Apply `08_tenant_integrity_constraints.sql`: attach the two unique
   constraints and add only the 21 missing composite FKs as `NOT VALID`.
6. Run staging API/regression tests, including acceptance of global parents
   and rejection of different-company references.
7. Run `09_validate_tenant_integrity.sql` only after a clean preflight and
   passing regression tests. Verify all 24 inventory entries with
   `05_verification.sql`.

Do not replay historical migrations or change existing FK delete actions.
`NOT VALID` constraints enforce new/changed rows immediately; validation checks
historical rows. A failed validation leaves the constraint unvalidated and
requires investigation, not automatic data repair.

## Environment and TLS

- Continue to verify the staging host/database identity before any connection.
  Never fall back to `DATABASE_URL` for this package.
- Future staging runtime tests should use a separate
  `NEXORA_STAGING_RUNTIME_DATABASE_URL`; the migration job should use a
  separately provisioned migrator secret not exposed to the backend or
  frontend. Do not place either value in this package.
- The current `Backend/src/config/database.js` sets
  `rejectUnauthorized: false`. This is a deployment blocker until a separately
  approved code change enables certificate and hostname verification. Preserve
  pool sizing/timeouts and use Neon `sslmode=verify-full`; remove conflicting
  legacy SSL URL parameters rather than allowing `require`/`allow` semantics
  to weaken verification. No source file was edited in this phase.

## Staging sequence

1. Re-verify branch identity and take a staging backup/snapshot.
2. Run only the read-only preflight and review its output.
3. Create SQL-only roles; securely provision credentials outside SQL.
4. Verify no privileged memberships, runtime `NOBYPASSRLS`, and migrator's
   sole audit-owner `SET` membership.
5. Transfer explicit object ownership in one transaction; verify owners and
   attached sequence ownership.
6. Apply explicit runtime table/sequence/function ACLs.
7. Add audit triggers and run both runtime and audit-owner append-only tests.
8. Re-run the read-only row-level preflight before changes. Preserve the
   confirmed global references; stop if any missing-parent or
   different-company case appears.
9. Validate the two existing opening-balance FKs with `07a` after the
   corresponding preflight counts are zero.
10. Build the indexes from `11` individually and outside a transaction.
11. Attach the two new unique keys and add only the 21 missing composite FKs
    as `NOT VALID`; preserve the validated related-voucher FK.
12. Run ERP/API regression tests, then validate the 21 new FKs with `09` only
    after all retained tenant-local preflight checks pass.
13. Switch the staging backend to the runtime credential only after TLS,
    identity, permission, audit, soft-deactivation, and company-isolation tests
    pass. Keep migrator credentials in the isolated migration job only.

Do not run the existing migration runner for this package. It connects through
the ordinary `DATABASE_URL` pool and processes historical files.

## Rollback and blockers

Rollback is a coordinated deployment, not an inverse SQL script. Stop runtime
traffic, preserve audit rows and history, remove only named new objects after
review, restore ownership only through a separately approved transfer, revoke
runtime ACLs, and rotate/disable credentials out of band. Do not drop roles
that still own objects. See `06_rollback_plan.sql`.

Known blockers before production consideration:

1. The earlier 6/4/4 references are resolved as 14 valid global references;
   no different-company or missing-parent cases were returned. They are
   excluded from this tenant-local constraint rollout and require no repair.
2. Global tax/category enforcement remains an application-enforced boundary;
   a database-level design is unresolved. Do not use a strict same-company
   composite FK for these valid global rows.
3. Category-parent global hierarchy semantics remain unresolved and excluded.
4. The department-code trigger fallback is incompatible with the live company
   column name; normal app inserts provide a code, but this needs a separately
   reviewed reconciliation.
5. Legacy `users` user-code trigger references a missing table and must remain
   unused.
6. Database.js currently disables certificate verification.
7. Neon ownership transfer has not been executed or rehearsed; verify it on
   staging only and keep the operation transactional.
8. Audit FK creation and validation require a temporary `REFERENCES` grant
   from the migrator to `nexora_audit_owner`; this scoped ownership/privilege
   sequence has not been rehearsed on staging.
9. Database-level tenant row filtering is not enabled (RLS is off). Company
   isolation continues to depend on API authorization and explicit company
   predicates, reinforced by the proposed composite FKs.
10. A company soft-deactivation endpoint was not located. Any hard-delete
    attempt would be incompatible with append-only audit foreign-key actions;
    verify or separately implement an approved soft-deactivation path before
    testing company deactivation through the API.

## Prepared tests

See `tests/`. Runtime, soft-deactivation, and audit-owner mutation checks use
transactions and roll back their fixture writes. The migrator DDL check also
rolls back. The tenant-integrity check requires at least two companies with an
admin and role in different companies. API-level cross-company tests remain in
`REVIEW_CHECKLIST.md`.

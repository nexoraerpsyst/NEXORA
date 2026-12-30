# NEXORA Phase C Readiness Report

> **Archived:** Historical Neon staging readiness report. Preserve as project
> evidence; its database observations are not current verification.

## Scope and status

This is a preparation-only review of the Phase B package and current backend
source. No SQL was executed, no database was connected to, no role or
permission was changed, and no source code was modified. Production was not
accessed. The staging catalog and identity facts below refer to the prior
authorized, read-only inspection; recheck them in the isolated staging branch
before any future execution.

## 1. Neon role and ownership rehearsal

### Neon constraints and operating assumptions

- Create these least-privilege roles with SQL on the isolated staging branch,
  not through Neon Console/API or default `neon roles create`: those paths
  create administrator roles with `neon_superuser` membership unless a
  restricted CLI access mode is selected. SQL-created roles do not receive
  that membership, but still need explicit database, schema, and object ACLs.
- Neon has no customer-accessible PostgreSQL `SUPERUSER` or host OS account.
  The project role `neondb_owner` inherits Neon-managed administrative
  capabilities; do not use it as the application role, and do not try to
  alter/revoke the managed `neon_superuser` role membership.
- Roles are branch-scoped. Creating or changing these roles on staging does
  not change production. A new child branch copies roles from its parent at
  branch creation time; later role changes are not a production deployment
  mechanism.
- Role management requires a read-write compute on that branch. Neon limits a
  branch to 500 roles. Confirm compute availability and role capacity before
  the authorized rehearsal.
- PostgreSQL 18 supports role-membership `SET`, `INHERIT`, and `ADMIN` options.
  The package uses `SET TRUE, INHERIT FALSE` for the migrator-to-audit-owner
  membership. Neon permissions to grant that membership, transfer every listed
  object, and then revoke temporary memberships remain unproven until an
  isolated rehearsal succeeds.
- Never transfer the database or `public` schema owner to an application role.
  Preserve Neon/extension-owned objects, including `gen_random_bytes()` under
  its current extension owner.

References: [Neon role management](https://neon.com/docs/manage/roles),
[Neon database access](https://neon.com/docs/manage/database-access),
[PostgreSQL 18 `ALTER TABLE`](https://www.postgresql.org/docs/18/sql-altertable.html),
and [PostgreSQL 18 `GRANT`](https://www.postgresql.org/docs/18/sql-grant.html).

### Controlled rehearsal sequence

1. **Isolate and baseline.** Use only the verified staging branch and
   staging-only connection configuration. Confirm host/database identity,
   connected role, PostgreSQL version, branch, restore point, and that this is
   not production. Capture a protected baseline of roles/memberships, table
   and sequence owners/ACLs, function definitions/owners/ACLs, extensions,
   trigger definitions/enabled states, and migration history. Do not copy
   credentials into the baseline.
2. **Create roles.** Review and run the role draft only after separate
   approval. Prefer creating login roles without usable credentials first;
   provision runtime and migrator credentials via the approved secret manager,
   then enable LOGIN. Keep the audit owner NOLOGIN. Do not use Console/API
   creation paths that would add `neon_superuser`.
3. **Verify role attributes and memberships.**
   - Runtime: LOGIN only when provisioned; no superuser, CREATEDB, CREATEROLE,
     replication, BYPASSRLS, ownership, or membership in migrator/audit owner.
   - Migrator: controlled login; no database/role administration and no
     Neon-managed administrative membership; `SET` to audit owner only if
     needed for approved audit-object work.
   - Audit owner: NOLOGIN, no runtime membership, no admin option on any role.
     The migrator's membership must be `SET TRUE`, `INHERIT FALSE`, and no
     broader membership path may allow runtime to inherit or assume it.
   - Verify `CONNECT`, `public` schema privileges, and all role flags with
     catalog and `has_*_privilege` checks. A NOLOGIN flag alone is insufficient
     if another role can freely `SET ROLE`; test membership options.
4. **Transfer ownership transactionally.** Execute the explicit object list in
   `02_transfer_ownership.sql` as the current object owner, after confirming
   all destination roles and their schema CREATE capability. The draft grants
   temporary memberships to `neondb_owner`, changes 49 application tables,
   three audit tables, eight application functions, and the standalone
   `company_code_sequence`, then revokes those temporary memberships before
   commit. On any denied operation or unexpected object, stop and roll back
   the entire transaction; do not retry by transferring a larger set or
   granting administrative membership.
5. **Verify object-by-object ownership.**
   - `nexora_migrator`: the 49 reviewed non-audit tables (including preserved
     `users` and `schema_migrations`), their attached sequences, the standalone
     company code sequence, and the eight reviewed application functions.
   - `nexora_audit_owner`: three audit tables, their attached sequences, and
     `reject_audit_mutation()`.
   - Runtime: zero owned tables, sequences, functions, schemas, or other
     application objects.
   - Public schema and extension objects: unchanged owners. Verify no object
     was missed or unintentionally transferred. Existing triggers remain
     enabled and attached to the same tables/functions; trigger objects have
     no independent ownership separate from their table.
6. **Check function and trigger dependencies before changing EXECUTE ACLs.**
   Trigger invocation does not require the runtime caller to have EXECUTE on
   the trigger function, but ordinary nested function calls made from an
   invoker-context trigger execute with the invoking role's privileges.
   Preserve the extension function grant required by the company identifier
   trigger. Test a real Super Admin company insert using the runtime role and
   verify its trigger-generated identifiers and sequence use. Test posted
   voucher mutation rejection. Do not execute legacy `users` triggers.
   The department-code trigger's blank-code fallback calls a helper whose
   body references the nonexistent live `companies.code` column; the runtime
   ACL draft also revokes PUBLIC EXECUTE on the helper. Treat blank-code
   fallback as unsupported and test only the normal explicit-code path until
   separately reconciled.
7. **Verify sequence type, ownership, and exact grants.** Catalog the ownership
   dependency for all 37 sequences, including `SERIAL`/owned sequences,
   `IDENTITY` sequences, and the manually consumed `company_code_sequence`.
   The runtime draft grants USAGE on 17 reviewed serial sequences plus
   `company_code_sequence`; it grants no direct rights on identity sequences,
   audit identity sequences, or migration-only sequences. Confirm no query
   uses `currval`, `lastval`, or direct sequence reads; verify that normal
   identity INSERTs work without direct sequence grants. Existing
   `05_verification.sql` checks a selected sequence list, not the ownership
   dependency for all 37, so the rehearsal must add a complete catalog
   comparison before approval.
8. **Apply and test runtime ACLs.** Under a separately approved staging run,
   apply only the explicit grants. Verify runtime cannot CREATE in `public`,
   ALTER/DROP/TRUNCATE tables, access legacy users or migration history, use
   migration/audit-owner roles, or mutate audit rows. Verify legitimate
   application SELECT/INSERT/UPDATE/DELETE paths and trigger-driven inserts.
   Compare the runtime grants against all application SQL paths, not only the
   test file's small privilege sample.
9. **Test audit-owner controls.** Confirm a direct connection as audit owner
   is rejected; it has NOLOGIN. Through the controlled migrator connection,
   test only the authorized `SET ROLE` flow, audit INSERTs, and trigger
   rejection of UPDATE/DELETE/TRUNCATE. Confirm runtime cannot `SET ROLE` to
   audit owner. Preserve the audit owner as a controlled role; it is not a
   human or application login.
10. **Abort/rollback.** If object ownership, trigger execution, sequence
    grants, or role checks differ from the reviewed plan, stop, capture the
    error without secrets, and roll back the current transaction. Never
    continue with a partial ownership transfer or grant broad privileges as a
    workaround.

### Package gaps to close before rehearsal

- `05_verification.sql` displays many owners and ACLs but does not assert that
  runtime owns zero objects, nor does it fully prove every sequence's
  `OWNED BY`/identity dependency and every ACL against the complete reviewed
  matrix.
- The runtime privilege test does not exercise a complete Super Admin company
  insert and all trigger paths. Add isolated, rollback-only checks in the
  later approved test package; do not invoke the legacy users trigger.
- `nexora_audit_owner` is granted CREATE on `public` by role setup, and the
  migrator can SET ROLE to it. This is controlled but gives the migration
  credential authority to create/alter audit-schema objects. Explicitly decide
  whether to revoke schema CREATE after setup or retain it for future
  migrations; do not silently broaden its membership.
- Database permissions cannot distinguish a Super Admin HTTP request from a
  company-admin HTTP request when both use the same runtime database login.
  Super Admin-only company-state transitions therefore depend on correct API
  authorization unless a separately reviewed database boundary is designed.

## 2. Super Admin company soft-deactivation proposal

### Current API and lifecycle findings

- `company.routes.js` has Super Admin-protected list/create/get/update and
  verification-code endpoints, all using `authenticateSuperAdmin`. That
  middleware checks a verified token's `principalType`, then reloads the
  database Super Admin and requires role `SUPER_ADMIN` and status `ACTIVE`.
- There is no company deactivation/reactivation endpoint and no company
  DELETE route. No `DELETE FROM companies` path was found.
- `validateUpdateCompany()` accepts `companyStatus`, but
  `company.service.updateCompany()` does not update that column. The generic
  update contract is misleading; status changes should use dedicated actions,
  not a profile-update body.
- Company login checks `company_status = 'ACTIVE'`; verification-code
  validation and authenticated company-admin middleware also reject inactive
  companies. Refresh checks company status and revokes the attempted session.
- Password-reset issuance does not currently filter for active company status,
  and reset-token consumption checks admin status but not company status.
  Deactivation must invalidate existing reset tokens, and both reset paths
  must check company eligibility.

### Proposed API contract and behavior

Add dedicated Super Admin routes, each protected by
`authenticateSuperAdmin`, for example:

- `POST /api/super-admin/companies/:id/deactivate`
- `POST /api/super-admin/companies/:id/reactivate`

Validate the BIGINT company ID using the existing company ID validator.
Reject company-admin tokens, inactive/disabled Super Admin accounts, malformed
IDs, and missing companies. Do not add a company DELETE endpoint. Remove
`companyStatus` from the generic update payload contract so clients cannot
mistake an ignored field for a successful state change.

Service operation, in one transaction:

1. Lock only the target company row `FOR UPDATE`; avoid a table-wide lock.
2. For deactivation, transition `ACTIVE` (or explicitly approved
   `PENDING`) to `INACTIVE`. Define and test the allowed source states; do not
   silently turn `SUSPENDED` into `INACTIVE`.
3. Revoke every unrevoked company-admin session belonging to the company and
   invalidate every unused password-reset token for its admins.
4. Insert an append-only `super_admin_audit_logs` row containing the actor
   `req.superAdmin.id`, company ID, action (`COMPANY_DEACTIVATED` or
   `COMPANY_REACTIVATED`), module, concise description/reason, IP, and
   user-agent. Use the existing audit schema and insert inside the same
   transaction; if audit INSERT fails, roll back the status/session change.
5. Commit and return the new status. Define idempotency explicitly: a repeated
   request should either return the existing state without a second event or
   return a documented conflict; it must not create misleading duplicate
   transition events.

Reactivation should change only `company_status` from `INACTIVE` to `ACTIVE`;
it must not change subscription state/dates, admin account states, or
historical ERP records. If the subscription is expired, suspended, or not yet
started, existing subscription gates continue to prevent login. A reactivated
company starts new sessions; do not restore previously revoked sessions or
reset tokens.

Preserve all vouchers, balances, users/admins, settings, audit entries, and
other ERP history. Do not cascade/delete child records, rotate the verification
code, or change account status as a side effect. Ensure the runtime role still
has no DELETE privilege on `companies`.

### Authentication paths and race handling

- Keep the existing active-company checks in login, verification-code
  validation, session middleware, and refresh. On deactivation, bulk revoke
  active sessions so old refresh tokens do not linger.
- Add active-company and valid-subscription checks to both password-reset
  request and reset-token consumption. Preserve the generic forgot-password
  response to avoid account/company enumeration.
- Prevent a login/deactivation race: after password verification, create the
  session in a transaction that rechecks and locks the company/admin state
  before inserting the session. A deactivation that commits first must prevent
  the session; a login that commits first must be followed by deactivation's
  session revocation.
- The company-admin middleware already checks company status and subscription
  for protected API requests. Verify that an in-flight request may finish
  before the deactivation commit, while all later requests are rejected.

### Regression tests

- Super Admin active token can deactivate/reactivate; missing, company-admin,
  inactive Super Admin, and malformed IDs are rejected.
- Status transition and audit INSERT are atomic; audit failure leaves the
  company/session/token state unchanged.
- Deactivation preserves company and ERP rows, revokes sessions, invalidates
  reset tokens, blocks login/refresh/API access, and does not delete data.
- Reactivation preserves history and subscription fields, permits login only
  if subscription eligibility is still valid, and requires a fresh session.
- Reset requests for inactive companies remain generic and issue no usable
  token; old reset links fail after deactivation.
- Concurrent login/deactivation tests prove no active session is issued after
  the deactivation commit.
- No HTTP DELETE route exists for companies and runtime cannot DELETE the
  company row.

## 3. TLS correction proposal

### Current state

`src/config/database.js` reads `DATABASE_URL`, enables SSL only for
`PGSSLMODE=require`, `NODE_ENV=production`, or a URL containing
`sslmode=require`, then sets `rejectUnauthorized: false`. This encrypts
traffic in those branches but skips certificate validation and hostname
verification. `pg` is declared as `^8.23.1`; verify the installed/pinned
`pg` and `pg-connection-string` versions in the lockfile during implementation.
Pool size (`max`) and idle/connect timeouts are currently environment-driven
and should remain unchanged.

### Secure configuration

For Neon connections, fail closed with TLS and chain validation enabled:
`ssl: { rejectUnauthorized: true }`. With Node's default
`checkServerIdentity`, TLS verifies that the certificate is trusted and its
SAN matches the hostname from the connection configuration. Do not override
`checkServerIdentity`, connect by IP, or disable `rejectUnauthorized`.
Neon's current public CA chain should be validated against the deployed Node
runtime's trust store; add an explicit CA only if the approved Neon
configuration requires one.

Node-postgres documents that connection-string parameters `sslmode`,
`sslrootcert`, `sslcert`, and `sslkey` can replace the explicit `ssl` object.
Choose one tested configuration path:

1. **Explicit TLS object (preferred here):** parse the URL in memory, reject
   malformed/non-Neon staging identity as appropriate, remove conflicting
   SSL query parameters before passing the normalized URL to `Pool`, and pass
   `ssl: { rejectUnauthorized: true }` explicitly. Never log the original or
   normalized URL. Do not silently discard a configured client certificate
   or custom root; reject such unexpected parameters until their handling is
   deliberately supported.
2. **Connection-string mode:** use a tested `sslmode=verify-full` value with
   the pinned parser and do not also pass an `ssl` object. Confirm the
   resulting Node TLS options actually perform CA and hostname verification.

Do not treat `sslmode=require` alone as sufficient proof of hostname
verification. The current condition also fails to recognize
`sslmode=verify-full` as a reason to enable its own SSL object.
Keep existing pool sizing/timeouts and error reporting, but never include
connection strings or credentials in logs.

### Staging and production rollout

- Stage with the exact deployed Node and `pg` versions, the verified staging
  hostname, and a staging-only URL. Prove a valid Neon certificate connects
  through the existing pool and inspect the server-side TLS session via a
  read-only connection check.
- Negative tests: wrong hostname/SAN, untrusted CA, invalid certificate, TLS
  disabled, and malformed URL must all fail before application queries run.
  A valid certificate for a different hostname must not be accepted.
- Exercise pool reuse, timeout behavior, connection recycling, channel
  binding if enabled, and normal API traffic. Confirm pool size and timeouts
  are unchanged. Do not display URLs or passwords in test output.
- Deploy first to staging, then a small production canary with the production
  secret kept in the approved secret manager. Verify actual production hostname
  and database identity through the production deployment's authorized
  health-check process without printing secrets. Monitor TLS and pool errors
  before broad rollout.
- Do not use `rejectUnauthorized: false` as rollback. If a valid Neon
  connection fails, stop/roll back application traffic to a version that
  already verifies TLS or correct the trust/hostname configuration; remain
  fail-closed.

References: [node-postgres SSL configuration](https://node-postgres.com/features/ssl)
and [Node.js TLS certificate verification](https://nodejs.org/api/tls.html).

## 4. Global-reference authorization review

### Required authorization matrix

| Reference type | Read/select policy | Assignment/write policy | Current implementation |
|---|---|---|---|
| Global `tax_rates` (`company_id IS NULL`) | Visible only through authorized company APIs and only when active for operational selectors | May be assigned by an authorized company if active | Options, trade-element validation, voucher save validation, and voucher posting accept global rows. |
| Private `tax_rates` (`company_id = C`) | Visible only to company C through company-scoped APIs | Assignable only by company C and only while active | The write-validation queries scope to global or current company. No tax-rate CRUD API was found; runtime has SELECT only in the prepared grants. |
| Global `trade_element_categories` (`company_id IS NULL`) | Visible to authorized companies; operational selectors should return active globals | Read-only to company admins; only a separately authorized global-reference manager may mutate | List/options queries include globals, but company-admin category UPDATE/status/delete currently also match `company_id IS NULL` (see blocker below). |
| Private `trade_element_categories` (`company_id = C`) | Visible only to company C through company-scoped APIs | Assignable and mutable only by company C, with active/type checks for assignment | Lists/options and `validateReferences` scope correctly; CRUD update/status/delete owner predicates are too broad for global rows. |

### Relevant API query/write-path review

1. `GET /api/trade-elements/options` uses `listCategoriesAndTaxes()`: it
   filters both tables to active global-or-current-company rows. This matches
   operational selector visibility.
2. `GET /api/trade-elements/categories` uses
   `listTradeElementCategories()`: it filters to global-or-current-company
   categories but includes inactive rows. Decide whether this is an
   administrative list; if it is only a selection API, limit it to active
   rows. Company admins must never see another company's private category.
3. `POST/PUT /api/trade-elements` call `validateReferences()` before writing.
   It checks category ID, element type, active status, and global/current
   ownership; checks tax ID, active status, and global/current ownership; and
   takes `FOR SHARE` locks. The controller derives `companyId` from the
   authenticated company-admin session; request bodies do not accept a
   caller-supplied company ID.
4. Voucher create/update validation in `voucher.service.js` checks tax IDs
   against active global/current-company rows. The save-time tax query should
   also hold a row lock through the write transaction, as the current query
   does not use `FOR SHARE`. Voucher posting in
   `voucher.posting-references.js` fetches tax rows by IDs and then
   `assertOwnedRows()` rejects any non-global row owned by another company;
   it holds `FOR SHARE` locks. Preserve that fail-closed check.
5. `SELECT_ELEMENT` in `tradeElement.service.js` joins category and tax tables
   only by ID, without checking `company_id IS NULL OR company_id =
   element.company_id`. Validated writes reduce the risk, but any bad legacy,
   manually inserted, or future-corrupt row can expose a private category name
   or tax name/rate through trade-element list/get responses. Add tenant-scope
   predicates to both LEFT JOINs, or fail closed when a referenced row is
   neither global nor owned by the element's company.
6. **Blocker:** company-admin routes for
   `PUT /api/trade-elements/categories/:categoryId`,
   `PATCH .../:categoryId/status`, and `DELETE .../:categoryId` use service
   predicates `(company_id = $companyId OR company_id IS NULL)`. Any company
   with the relevant entity permission can rename, deactivate, or delete a
   global category. Global rows should be read-only to company admins:
   constrain these mutations to `company_id = $companyId`. If global
   maintenance is required, expose it only through a separately authorized
   Super Admin/reference-management API. Also scope the usage check to the
   relevant owner model and retain protection for all dependent trade elements.
7. No tax-rate mutation route was found. If one is introduced, it must require
   Super Admin authorization for global rows or exact company ownership for
   private rows; a company-admin must never mutate a global or other company's
   tax row.
8. Because the global-aware links intentionally have no composite FK, do not
   treat an API validation query alone as an integrity barrier against
   arbitrary SQL under the runtime role. Keep runtime away from direct
   database clients; consider a separately reviewed trigger/constraint or
   immutable-reference policy if database-level enforcement is later required.
   Do not add strict same-company FKs that reject the confirmed global rows.

The current runtime ACL draft grants table-level UPDATE and DELETE on
`trade_element_categories`, while RLS is disabled. Thus API owner predicates
protect normal requests only; they do not constrain direct SQL from a
compromised runtime connection. Likewise, table-level UPDATE on `companies`
allows that database role to change `company_status`, even though the proposed
HTTP transition is Super Admin-only. Decide explicitly whether Phase C accepts
the application as the authorization boundary or requires a separately
reviewed database boundary. A custom GUC settable by the runtime role alone is
not a trustworthy tenant identity.

### Authorization regression tests

- Company A reads active global and A-owned references; it does not read
  inactive operational references or any company B private reference.
- A can assign active global or A-owned tax/category references. B-owned,
  missing, inactive, wrong-element-type, and malformed references are rejected
  on both create and update.
- Company A cannot rename, deactivate, or delete a global category or a
  company B category. A can mutate only its own category, subject to reference
  usage checks. Verify unauthenticated and company-admin roles without the
  category permission are rejected too.
- Voucher save and post both accept global/current tax, reject other-company
  private tax, and remain protected if ownership/status changes concurrently.
- Corrupt a reference in an isolated rollback-only fixture and ensure
  trade-element list/get does not expose private reference labels/rates.
- Confirm every reference mutation preserves historical voucher tax amounts
  and posted accounting records.

## 5. Fifteen concurrent index builds

The list below reflects the latest inspected catalog and the revised
`11_supporting_indexes.sql`. Recheck names and definitions against staging
immediately before any approved build; do not use `IF NOT EXISTS` to hide a
conflict.

| # | Table / key | Index name | Existing equivalent / decision |
|---:|---|---|---|
| 1 | `company_admins(company_id, id)` UNIQUE | `uq_company_admins_company_id_id` | No equivalent composite key; primary key is `(id)`. Required parent key for scoped FKs. |
| 2 | `company_branches(company_id, id)` UNIQUE | `uq_company_branches_company_id_id` | No equivalent composite key; existing `(company_id, branch_code)` is different. Required parent key. |
| 3 | `business_voucher_payments(company_id, created_by)` | `idx_business_voucher_payments_company_created_by` | Existing company/voucher/status index has different trailing keys; no duplicate. |
| 4 | `business_vouchers(store_id, company_id)` | `idx_business_vouchers_store_company` | No store-reference index; existing company/date/status indexes do not match. |
| 5 | `business_vouchers(from_store_id, company_id)` | `idx_business_vouchers_from_store_company` | No from-store index. |
| 6 | `business_vouchers(to_store_id, company_id)` | `idx_business_vouchers_to_store_company` | No to-store index. |
| 7 | `business_voucher_lines(uom_id, company_id)` | `idx_business_voucher_lines_uom_company` | Existing voucher/store/element/company indexes; no UOM index. |
| 8 | `stores(company_id, branch_id)` | `idx_stores_company_branch` | No branch index; `(id, company_id)` pair index has a different leading key. |
| 9 | `stores(manager_person_id, company_id)` | `idx_stores_manager_person_company` | No manager index. |
| 10 | `trade_element_opening_balances(company_id, created_by)` | `idx_trade_element_opening_balances_company_creator` | Existing company/store and element/store indexes; no creator index. |
| 11 | `trade_elements(company_id, created_by)` | `idx_trade_elements_company_creator` | Existing company/category/name indexes; no creator index. |
| 12 | `trade_elements(company_id, updated_by)` | `idx_trade_elements_company_updater` | No updater index. |
| 13 | `trade_elements(uom_id, company_id)` | `idx_trade_elements_uom_company` | Existing company/category/name indexes; no UOM index. |
| 14 | `user_roles(role_id, company_id)` | `idx_user_roles_role_company` | Existing PK `(user_id, role_id, company_id)` and `(company_id, user_id)` do not lead with role. |
| 15 | `settings_audit_logs(company_id, user_id)` | `idx_settings_audit_logs_company_user` | Existing company/date and company/module indexes; no user lookup index. Highest expected append-write overhead. |

The existing unique `(company_id, id)` indexes on `business_vouchers` and
`trade_elements` are reused and are not part of these 15 builds. The existing
`activity_logs(user_id, created_at, id)`,
`password_reset_tokens(company_id, user_id)`,
`user_roles(company_id, user_id)`, and
`user_sessions(company_id, user_id)` indexes are also retained.

### Safe execution and recovery order

1. Recheck all 15 names in `pg_class` and their exact table/key definitions.
   Stop if any name already exists, even if invalid; inspect rather than
   renaming or using `IF NOT EXISTS`.
2. Run one `CREATE INDEX CONCURRENTLY` statement per autocommit session.
   PostgreSQL forbids concurrent index builds inside a transaction block;
   do not use a historical migration runner, explicit `BEGIN`, or `psql -1`.
   Run the audit index as `nexora_migrator` with a verified `SET ROLE
   nexora_audit_owner` session, then `RESET ROLE`/disconnect. The audit owner
   is NOLOGIN.
3. Check `pg_stat_progress_create_index` during builds and verify each index's
   table, exact key order, uniqueness, `indisvalid`, `indisready`, and
   `indislive` afterward. Monitor lock waits, I/O, WAL, replication lag, and
   write latency. Benchmark especially the settings audit index before
   rollout approval.
4. If a build fails, stop. A concurrent build can leave an invalid index; an
   invalid unique index may still affect uniqueness enforcement. Capture its
   definition and catalog flags, check duplicate values read-only, and confirm
   it is not backing a constraint. Only then may a separately approved
   `DROP INDEX CONCURRENTLY` remove that exact invalid standalone index.
   Rebuild it as a new individual operation after root cause is fixed.
5. Attach the two valid unique indexes to constraints in
   `08_tenant_integrity_constraints.sql`. The new unique constraints become
   dependencies for the scoped FKs. If rollback is needed, remove only the
   new FKs that depend on those keys first, after impact review, then remove
   the unique constraints (which own their indexes). Never drop the reused
   voucher/trade-element keys or the pre-existing FKs.
6. Standalone supporting indexes may be removed concurrently only after
   confirming no constraint/dependency relies on them and that the performance
   and FK-check impact is accepted. Index rollback is not an automatic
   response to an application error.

Reference: [PostgreSQL 18 `CREATE INDEX`](https://www.postgresql.org/docs/18/sql-createindex.html).

## 6. Updated rollback principles

The package's `06_rollback_plan.sql` is a plan, not executable rollback SQL.
Phase C adds these requirements:

- **Ownership/ACLs:** stop application and migration traffic; compare the
  actual owner/ACL inventory to the saved staging baseline; restore only
  explicitly listed prior owners and grants. Preserve Neon schema/database
  and extension owners. Remove temporary memberships only after confirming
  no operation depends on them. Do not drop roles that still own objects.
- **Indexes/constraints:** treat invalid concurrent indexes individually.
  Drop only verified standalone invalid indexes concurrently. Drop newly
  introduced FKs before their new parent unique constraints and only after
  an integrity review. Keep pre-existing validated and `NOT VALID` FKs unless
  an independent approved recovery plan requires otherwise.
- **Audit:** never disable append-only protection as an ad hoc response.
  Preserve audit rows and history; the audit triggers deliberately block
  parent hard deletes that would mutate history.
- **Company deactivation:** application release rollback does not implicitly
  reactivate companies. Reactivate only the specifically affected company
  through the authorized, audited transition after review. Sessions and reset
  tokens revoked during deactivation remain revoked; users establish new
  sessions after reactivation.
- **TLS:** do not roll back to `rejectUnauthorized: false`. Restore traffic
  only to a release that validates certificates/hostnames or fix the
  trust/hostname configuration while remaining fail-closed.
- **Global references:** never loosen tenant filters or change private
  `company_id` values to recover from a reference-validation error. Preserve
  global references; reverse only reviewed code/config changes and retain
  ownership scoping.
- **Data/history:** no company hard deletes, no audit truncation, no historical
  migration replay, and no broad fixture cleanup. Test fixtures must be
  isolated and transactionally rolled back.

## 7. Phase C readiness checklist

### Before staging rehearsal

- [ ] Explicit approval for the staging-only rehearsal; verify branch, host,
      database, current role, PostgreSQL version, and restore point.
- [ ] No production URL, credential, or environment configuration is used.
- [ ] Neon role creation path is SQL-only; confirm a read-write compute and
      available role capacity. No role receives `neon_superuser`.
- [ ] Review the complete ownership object list, extension exclusions,
      membership options, and expected sequence ownership dependencies.
- [ ] Stage credentials through the secret manager; backend runtime receives
      only runtime credentials, never migrator credentials.
- [ ] Resolve exact nested trigger-function EXECUTE dependencies and add
      trigger-driven company-insert and posted-voucher tests.
- [ ] Add owner/ACL assertions for every object and full ownership/sequence
      dependency verification for all 37 sequences.

### Before company soft-deactivation work

- [ ] Approve allowed status transitions, repeated-transition semantics, and
      whether a reason is required.
- [ ] Confirm route middleware is `authenticateSuperAdmin`; company-admin and
      unauthenticated calls fail.
- [ ] Design atomic status/session/reset-token/audit writes and login race
      protection; retain all ERP rows and append-only audit history.
- [ ] Remove the misleading generic `companyStatus` update field and verify
      no company DELETE API or SQL path is introduced.
- [ ] Gate password-reset issuance/consumption for inactive companies.
- [ ] Decide whether Super Admin-only status changes are an application
      boundary or require a separate database identity/function; runtime
      currently has table-level UPDATE on `companies`.

### Before global-reference enforcement changes

- [ ] Fix or separately approve the global-category mutation gap: company
      routes must not update, deactivate, or delete `company_id IS NULL`
      categories.
- [ ] Add company-scope predicates to trade-element category/tax joins so a
      corrupt cross-tenant reference cannot leak private labels or rates.
- [ ] Add lock/immutability behavior for voucher save-time tax checks and
      review reference ownership changes after use.
- [ ] Test global/current-company visibility and assignment, and reject
      other-company private IDs on every create/update/post path.
- [ ] Confirm no tax-rate write API exists; any future one must enforce owner
      scope or Super Admin-only global management.

### Before TLS/index rollout

- [ ] Confirm exact `pg`/`pg-connection-string` lockfile versions and staging
      Node runtime; test explicit strict TLS with connection-string SSL
      parameters normalized safely.
- [ ] Valid TLS, wrong hostname, wrong CA, disabled TLS, and pool-reuse tests
      pass; no insecure rollback path is permitted.
- [ ] Recheck all 15 index names/definitions against the staging catalog.
- [ ] Build indexes individually, outside transactions; review invalid-index
      recovery and audit-owner SET ROLE handling.
- [ ] Benchmark settings-audit write overhead; inspect progress/locks/WAL.
- [ ] Attach the unique indexes only after validity checks; add constraints
      only after clean preflight; run API tests before validation.

### Final go/no-go

- [ ] Audit-owner is NOLOGIN; runtime owns no objects and cannot assume
      migrator/audit-owner or bypass RLS.
- [ ] Company deactivation/reactivation is Super Admin-only, audited, atomic,
      soft-only, and blocks login/reset/session refresh when inactive.
- [ ] Company admins can read authorized global references but cannot mutate
      global or other-company private references.
- [ ] Decide whether database-level tenant/actor enforcement is required; the
      current runtime role has broad table DML on categories and companies and
      RLS is off, so API checks alone do not constrain arbitrary runtime SQL.
- [ ] TLS verifies certificate chain and hostname; no credentials appear in
      source, reports, or logs.
- [ ] All index builds and constraint statuses are verified; existing
      constraints and historical migrations are preserved.
- [ ] ERP/API regression, tenant-isolation, audit append-only, soft-
      deactivation, and rollback tests pass on staging.
- [ ] Explicit approval is recorded before any staging execution. Production
      remains out of scope until separate production approval.

## Source review references

- Super Admin company routes and controller: `src/modules/companies/`
- Company lifecycle, login, reset and refresh queries:
  `src/modules/companies/company.service.js`
- Super Admin authorization: `src/middleware/authenticate.js`
- Company-admin authorization: `src/modules/company-admins/companyAdmin.service.js`
- Global category/tax references: `src/modules/trade-elements/tradeElement.service.js`
- Voucher tax checks: `src/modules/vouchers/voucher.service.js` and
  `src/modules/vouchers/voucher.posting-references.js`
- Current pool/TLS settings: `src/config/database.js`
- Role drafts and index rollback: `01_create_roles.sql`,
  `02_transfer_ownership.sql`, `03_runtime_permissions.sql`,
  `04_audit_protection.sql`, `05_verification.sql`,
  `06_rollback_plan.sql`, and `11_supporting_indexes.sql`.

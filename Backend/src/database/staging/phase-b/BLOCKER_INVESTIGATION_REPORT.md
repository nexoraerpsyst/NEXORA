# NEXORA Phase B Blocker Investigation

> **Archived:** Historical Neon staging investigation report. Preserve as
> project evidence; its database observations are not current verification.

## Scope and result

This report includes the previously authorized read-only diagnostics against
the verified staging branch (`neondb`, `neondb_owner`, PostgreSQL 18.7). Those
queries ran in a read-only transaction and were rolled back. No SQL was
executed in the current preparation pass; no staging or production object or
row was changed, and no source code was changed.

The prior `6 / 4 / 4` counts are **not cross-company corruption**. All 14
reported references were classified as valid global references. Do not repair
them or add same-company-only constraints for these global-aware relationships.

## 1. Tenant mismatch investigation

### Findings per relationship

| Relationship | Reported rows | Staging classification | Safe treatment |
|---|---:|---|---|
| `business_voucher_lines.tax_id -> tax_rates` | 6 (voucher lines 7-12) | Each child is company 4 and references tax 1, whose `company_id` is NULL (global, “VAT 15%”). All six lines refer to trade element 12. | Preserve all six unchanged. |
| `trade_elements.category_id -> trade_element_categories` | 4 (elements 11, 12, 17, 18) | All children are company 4. Parent categories are global (`company_id IS NULL`): IDs 4 (“Spare Parts”), 4, 5 (“Electronics”), and 12 (“Installation”). | Preserve all four unchanged. |
| `trade_elements.tax_id -> tax_rates` | 4 (elements 11, 12, 17, 18) | All children are company 4 and reference global tax 1 (“VAT 15%”). | Preserve all four unchanged. |

No different-company or missing-parent cases were returned. The raw overlap
query returned 32 join pairs, not 32 distinct affected records: four trade
elements overlap the category and tax result sets, while six voucher lines
refer to trade element 12. No remediation is appropriate for these confirmed
global references.

### Remediation decision tree

1. **Global parent:** no data repair. Preserve it; the same-company-only
   composite FK is the wrong constraint.
2. **Same-company parent:** no repair.
3. **Different-company parent:** confirm ownership and business intent with
   the owning company/accounting team. For an erroneous child reference, map
   to an existing valid parent or create an approved tenant-owned equivalent.
   Never move the parent row across companies merely to satisfy the FK.
4. **Missing parent:** investigate FK validation/schema drift and restore or
   remap only after the authoritative record is established; do not invent an
   ID.
5. **Overlapping rows:** handle each relation independently; a trade element
   can have both category and tax scope issues, and a voucher line can point
   to a trade element that also needs review. Do not treat the counts as
   disjoint records.

### Global-aware enforcement blocker

A standard FK to `(id, company_id)` cannot match a legitimate parent where
`company_id IS NULL`. The backend accepts these global rows in
[`tradeElement.service.js`](../../../modules/trade-elements/tradeElement.service.js)
and [`voucher.service.js`](../../../modules/vouchers/voucher.service.js).
Therefore the revised draft excludes:

- `business_voucher_lines.tax_id -> tax_rates`
- `trade_elements.category_id -> trade_element_categories`
- `trade_elements.tax_id -> tax_rates`
- `trade_element_categories.parent_category_id -> trade_element_categories`

The last relationship is held because the category table supports global
categories and the intended global-parent hierarchy rule is not established.
Use current application checks until an approved global-aware database design
exists. A trigger/constraint design would need to distinguish tenant-owned
parents from global parents without introducing a race or allowing
cross-company references.

## 2. Composite constraint review

### Four unique-key decisions

| Proposed key | Decision |
|---|---|
| `company_admins (company_id, id)` | Missing. Build `uq_company_admins_company_id_id` concurrently and attach as a unique constraint. |
| `company_branches (company_id, id)` | Missing. Build `uq_company_branches_company_id_id` concurrently and attach as a unique constraint. |
| `business_vouchers (company_id, id)` | Existing equivalent unique index; reuse it. |
| `trade_elements (company_id, id)` | Existing equivalent unique index; reuse it. |

No duplicate indexes are proposed for business vouchers or trade elements.
The complete final constraint/action/status inventory is in
[`IMPLEMENTATION_PLAN.md`](./IMPLEMENTATION_PLAN.md).

### Final FK inventory summary

The final inventory is **24 relationships**: 21 new composite FKs, one
validated existing related-voucher composite FK, and two existing opening
balance composite FKs that remain `NOT VALID` until the separate validation
draft is approved. The 21 new constraints preserve inspected delete behavior;
all inspected update actions are `NO ACTION`. The live BIGINT column types,
ordered child/parent keys, nullability notes, existing status, and exact action
per FK are listed in [`IMPLEMENTATION_PLAN.md`](./IMPLEMENTATION_PLAN.md).

Do not create a duplicate related-voucher or opening-balance constraint.
`07a_validate_existing_opening_balance_fks.sql` validates only the two
pre-existing opening-balance constraints. `09_validate_tenant_integrity.sql`
validates only the 21 new constraints. The retained set excludes global
tax/category relations and all legacy `users` actor relationships.

The nullable `company_admin_login_history.company_id` follows PostgreSQL
`MATCH SIMPLE`: the composite check is skipped when it is NULL. The revised
read-only preflight now excludes those unscoped rows so its count matches the
constraint's semantics. Optional child references likewise remain nullable.

### Supporting index review

The 15 proposed indexes are enumerated in
[`IMPLEMENTATION_PLAN.md`](./IMPLEMENTATION_PLAN.md) and drafted in
`11_supporting_indexes.sql`. Existing business-voucher/trade-element parent
keys are reused; existing voucher-line, password-reset, user-role, user-session,
and activity-log indexes are preserved. The draft adds creator, store, UOM,
branch/manager, role, and settings-audit lookup indexes where the current
leading index columns do not support the proposed FK lookups. The
settings-audit index has the highest write amplification and requires staging
benchmarking. `CREATE INDEX CONCURRENTLY` statements must run separately,
outside a transaction; inspect invalid indexes after any failed build.

## 3. Role and ownership review

- `nexora_app_runtime`: `LOGIN`, no object ownership, no schema `CREATE`, no
  privileged memberships, no `BYPASSRLS`, explicit table/sequence/function
  ACLs only.
- `nexora_migrator`: isolated job login; owns reviewed non-audit application
  objects; no `CREATEDB`, `CREATEROLE`, or Neon administrative membership.
- `nexora_audit_owner`: `NOLOGIN`; owns the three audit tables, their attached
  sequences, and append-only trigger function. Runtime receives no membership
  or ownership.
- Preserve `public` schema and extension ownership. Do not use blanket
  ownership or future-object grants.

The SQL drafts transfer table/function ownership explicitly. The exact Neon
ability to grant temporary `SET ROLE` membership, alter every object owner,
and then revoke that membership remains an untested staging prerequisite.
`08_tenant_integrity_constraints.sql` now grants `REFERENCES` on
`company_admins` to the audit owner only around creation of its two audit FKs,
then revokes it in the same transaction. The migrator must own `company_admins`
at that point. The validation draft similarly grants and revokes `REFERENCES`
around validation. Test both exact sequences in an isolated staging rehearsal.

## 4. TLS correction proposal

[`database.js`](../../../config/database.js) currently sets
`rejectUnauthorized: false`, so certificate verification and normal hostname
verification are disabled. The proposed separate code change should:

1. Keep the existing pool size and timeout options unchanged.
2. Require the staging/runtime-specific connection setting appropriate to the
   deployment; do not add fallback to a different environment's URL.
3. Validate the configured host/database identity before connecting.
4. Configure TLS with `ssl: { rejectUnauthorized: true }` and leave Node's
   default hostname verification intact; do not add a permissive
   `checkServerIdentity`.
5. Normalize the connection string: node-postgres documents that SSL query
   parameters such as `sslmode`, `sslrootcert`, `sslcert`, or `sslkey` can
   replace the supplied `ssl` object. Remove conflicting SSL parameters before
   passing the URL to `Pool`, then set the verified `ssl` object explicitly,
   or use only a tested `sslmode=verify-full` configuration supported by the
   pinned driver/parser version. Never log the normalized URL.

No source change was made.

## 5. Audit protection and deletion behavior

The proposed audit protection is compatible with ordinary audit INSERT and
SELECT: runtime gets those two table privileges and no UPDATE, DELETE,
TRUNCATE, ownership, or `TRIGGER`. Six triggers reject row UPDATE/DELETE and
statement TRUNCATE. Identity defaults need not grant runtime direct sequence
access when normal INSERT uses the identity default; verify each actual
sequence path with the prepared tests.

Existing audit FK actions can cause mutation during hard deletion. The
append-only triggers intentionally abort those operations:

- A company hard delete may cascade to `settings_audit_logs` and affect other
  audit references.
- A company-admin hard delete may set audit `user_id` to NULL, cascade through
  sessions/roles, or alter login history.
- Super-admin deletion may set audit references to NULL.

Runtime has no DELETE grant on the parent company/admin tables. Soft
deactivation preserves rows and avoids these actions. Backend company-admin
status updates write `account_status`; no hard-delete SQL for company/admin
rows was found. However, a company-status deactivation endpoint was not found
in the inspected source. The existing SQL soft-deactivation test directly
updates `companies.company_status`; it is not proof of API support. This is a
readiness blocker.

The backend contains audit INSERT paths for activity/settings/super-admin
events. Runtime SELECT/INSERT compatibility still needs staging tests under
the new runtime role. The FK design `ON DELETE SET NULL (user_id)` preserves
`company_id`, but append-only triggers deliberately make hard deletion fail
when it would mutate an audit row.

## 6. Legacy `public.users`

The table, `set_user_code()` trigger, its foreign keys, and the missing
`company_user_code_counters` dependency remain untouched. Static search found
no application `INSERT`, `SELECT`, `UPDATE`, or `DELETE` against `public.users`.
Voucher inserts set `prepared_by` to NULL, and approval writes
`approved_by = NULL`; those fields are not an active actor path. Tax-rate
actor fields also have no active application SQL path in the inspected code.

Therefore the four proposed composite FKs through `users` are deferred, as is
the `(id, company_id)` unique key. Existing legacy FKs remain intact. Runtime
must continue to receive no `users` permission, and no test should execute
`set_user_code()`.

## 7. Credential handling

Prior staging inspection parsed the backend `.env` in memory to select the
three named staging settings. The visible helper output contained staging
identity/catalog information, not the URL or password; the prepared SQL and
Markdown files contain no connection strings or password literals. Future
inspection helpers must load only `NEXORA_STAGING_DATABASE_URL`,
`NEXORA_EXPECTED_STAGING_HOST`, and
`NEXORA_EXPECTED_STAGING_DATABASE`, never fall back to `DATABASE_URL`, and
never echo environment objects, URLs, or parsed secrets.

The workspace is not a Git repository, so committed history could not be
audited. No credential was intentionally written to generated files or
displayed in this review. Production was not accessed.

## 8. Updated Phase B readiness checklist

- [x] Staging identity was verified before the authorized read-only
      diagnostics. The diagnostic transaction was rolled back.
- [x] Review exact child/parent rows, global classification, overlaps,
      relationship types/nullability, FK actions, and supporting indexes.
- [x] No row repair is proposed: the 14 results are valid global references,
      with no missing-parent or different-company rows returned.
- [ ] Keep global tax/category and legacy-user actor relationships excluded
      unless a separately reviewed enforcement design is approved.
- [ ] Review the 24-entry FK inventory (21 new, 3 existing) and four unique
      key decisions (2 new pair keys, 2 reused existing keys); preserve legacy
      `users` relationships.
- [ ] Rehearse ownership transfer and temporary audit-owner `REFERENCES`
      grant/revoke on isolated staging; confirm rollback behavior with Neon.
- [ ] Confirm company soft-deactivation API behavior exists or separately
      approve its implementation; the SQL fixture is not sufficient.
- [ ] Implement and test TLS verification in a separate approved source change.
- [ ] Complete role, audit INSERT/SELECT, append-only rejection, tenant API,
      ERP regression, and rollback tests before switching runtime credentials.

No further execution is authorized by this report. Wait for explicit approval
before any database query, role/ownership/grant change, migration, or code
change.

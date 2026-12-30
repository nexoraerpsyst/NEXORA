# NEXORA Phase B Review Checklist

> **Archived:** Historical Neon staging checklist. Preserve as project
> evidence; revalidate any security or schema finding before reuse.

## Before any staging execution

- [ ] Confirm the branch, host, and database using the staging-only URL and
      expected identity variables; never use `DATABASE_URL` as a fallback.
- [ ] Confirm a current staging snapshot/restore point exists.
- [ ] Review all rollout SQL in order; only previously authorized read-only
      diagnostics have been executed.
- [ ] Confirm the role-creation path uses SQL and does not add
      `neon_superuser`, `pg_write_all_data`, `pg_read_all_data`, or other
      administrative membership.
- [ ] Verify `nexora_app_runtime` has no object ownership, schema CREATE, or
      privileged memberships; verify `nexora_migrator` is reserved for the
      isolated migration job.
- [ ] Review the temporary ownership-transfer membership and verify the
      transaction will roll back on any Neon permission error.
- [ ] Confirm attached sequence ownership follows table ownership and that
      only `company_code_sequence` is transferred separately.
- [ ] Confirm no runtime grants to `users`, `schema_migrations`,
      `password_reset_tokens`, or `company_admin_login_history`.
- [x] Read-only staging diagnostics classified the reported tax/category
      references. All 14 flagged rows are valid global references; preserve
      them unchanged. No missing-parent or different-company rows were
      returned.
- [ ] Preserve global tax-rate/category references accepted by the backend;
      do not add same-company-only composite FKs for voucher-line tax,
      trade-element tax/category, or category-parent links without an approved
      global-aware design.
- [ ] Review the final 24-entry FK inventory (21 new constraints, one
      validated existing constraint, and two existing `NOT VALID`
      constraints). The two existing opening-balance constraints are validated
      separately; do not recreate them.
- [ ] Review the four unique-key proposals: add only
      `(company_id, id)` keys for `company_admins` and `company_branches`;
      reuse existing equivalent keys for `business_vouchers` and
      `trade_elements`.
- [ ] Review all 15 indexes in `11_supporting_indexes.sql`, including exact
      column order, concurrent-build recovery, ownership of the audit index,
      and expected write/storage cost.
- [ ] Keep new composite constraints on `business_vouchers.prepared_by` /
      `approved_by` and `tax_rates.created_by` / `updated_by` deferred: the
      backend does not use these `public.users` actor paths, and runtime must
      remain unable to access legacy `users`.
- [ ] Confirm the audit-owner REFERENCES grant is temporary and limited to
      adding and validating the two audit-to-company-admin FKs.
- [ ] Review audit ownership, six protection triggers, FK behavior, and the
      NOLOGIN audit-owner membership chain.
- [ ] Approve the separate `database.js` TLS change; current TLS verification
      is disabled in that file.

## Required staging tests

- [ ] Runtime cannot CREATE in `public`, ALTER/DROP owned tables, or TRUNCATE.
- [ ] Runtime has only the documented table-level rights and exact sequence
      USAGE; identity sequences work without direct grants.
- [ ] Runtime can insert and read legitimate activity, settings, and
      super-admin audit records.
- [ ] Runtime UPDATE/DELETE/TRUNCATE of every audit table fails.
- [ ] As audit owner, UPDATE/DELETE/TRUNCATE fail with the append-only trigger
      SQLSTATE; runtime cannot SET ROLE to audit owner.
- [ ] Migrator can perform the approved transactional DDL test and its changes
      roll back.
- [ ] Audit owner has NOLOGIN and runtime has no membership in migrator or
      audit owner.
- [ ] `users`, its trigger, its FKs, and its missing counter dependency remain
      intact; no test invokes its trigger.
- [ ] Company and account deactivation use the application soft-deactivation
      endpoints, retain parent rows, and preserve audit records. Confirm a
      company-deactivation endpoint exists; the current SQL fixture alone is
      not endpoint evidence.
- [ ] Cross-company API reads/updates/deletes for another tenant's IDs return
      the established 403/404 response and make no changes.
- [ ] The database rejects deliberately mismatched company-scoped FK fixtures
      after the composite constraints are added.
- [ ] Existing ERP API flows pass: login/session refresh, role/permission
      updates, company settings/audits, entities, departments, stores, UOM,
      trade elements, opening balances, and vouchers.
- [ ] Verify API flows accept global tax/category references and reject a
      different tenant's tax/category reference.
- [ ] In a separately approved rollout, run
      `07_tenant_integrity_preflight.sql`; validate the two existing opening
      balance FKs using `07a_validate_existing_opening_balance_fks.sql`; build
      indexes individually; add constraints; pass application regression
      tests; then validate the 21 new FKs with
      `09_validate_tenant_integrity.sql`.
- [ ] Confirm preflight honors `MATCH SIMPLE` for nullable
      `company_admin_login_history.company_id`; no global tax/category
      relationship is included in the tenant-local preflight.
- [ ] Run backend operations with Neon certificate and hostname verification
      enabled before replacing the staging runtime credential.

## Explicit non-actions in this package

- No SQL was executed in the current preparation pass. The previously
  authorized read-only diagnostics ran in a read-only transaction and were
  rolled back; no migration was applied.
- No production connection, environment change, source-code edit, role change,
  ownership change, permission change, or data change has occurred.
- Historical migrations are not replayed and the live migration ledger is not
  rewritten.

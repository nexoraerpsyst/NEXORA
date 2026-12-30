-- REVIEW ONLY. Build each index concurrently and separately, outside an
-- explicit transaction. Do not execute this file as part of the historical
-- migration runner. Verify every index definition first; do not use
-- IF NOT EXISTS because it can conceal a conflicting or invalid index.
--
-- The two UNIQUE indexes are attached to constraints by
-- 08_tenant_integrity_constraints.sql. All remaining indexes support FK
-- lookups and company-scoped joins; their write/storage costs are documented
-- in IMPLEMENTATION_PLAN.md.

CREATE UNIQUE INDEX CONCURRENTLY uq_company_admins_company_id_id
  ON public.company_admins (company_id, id);

CREATE UNIQUE INDEX CONCURRENTLY uq_company_branches_company_id_id
  ON public.company_branches (company_id, id);

CREATE INDEX CONCURRENTLY idx_business_voucher_payments_company_created_by
  ON public.business_voucher_payments (company_id, created_by);

CREATE INDEX CONCURRENTLY idx_business_vouchers_store_company
  ON public.business_vouchers (store_id, company_id);

CREATE INDEX CONCURRENTLY idx_business_vouchers_from_store_company
  ON public.business_vouchers (from_store_id, company_id);

CREATE INDEX CONCURRENTLY idx_business_vouchers_to_store_company
  ON public.business_vouchers (to_store_id, company_id);

CREATE INDEX CONCURRENTLY idx_business_voucher_lines_uom_company
  ON public.business_voucher_lines (uom_id, company_id);

CREATE INDEX CONCURRENTLY idx_stores_company_branch
  ON public.stores (company_id, branch_id);

CREATE INDEX CONCURRENTLY idx_stores_manager_person_company
  ON public.stores (manager_person_id, company_id);

CREATE INDEX CONCURRENTLY idx_trade_element_opening_balances_company_creator
  ON public.trade_element_opening_balances (company_id, created_by);

CREATE INDEX CONCURRENTLY idx_trade_elements_company_creator
  ON public.trade_elements (company_id, created_by);

CREATE INDEX CONCURRENTLY idx_trade_elements_company_updater
  ON public.trade_elements (company_id, updated_by);

CREATE INDEX CONCURRENTLY idx_trade_elements_uom_company
  ON public.trade_elements (uom_id, company_id);

CREATE INDEX CONCURRENTLY idx_user_roles_role_company
  ON public.user_roles (role_id, company_id);

SET ROLE nexora_audit_owner;
CREATE INDEX CONCURRENTLY idx_settings_audit_logs_company_user
  ON public.settings_audit_logs (company_id, user_id);
RESET ROLE;

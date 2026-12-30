-- REVIEW ONLY. Validates only the new NOT VALID constraints created by
-- 08_tenant_integrity_constraints.sql. First run the separate
-- 07a_validate_existing_opening_balance_fks.sql after the matching preflight.
-- Do not replay historical migrations.

BEGIN;

ALTER TABLE public.business_voucher_lines
  VALIDATE CONSTRAINT fk_business_voucher_lines_element_company;
ALTER TABLE public.business_voucher_lines
  VALIDATE CONSTRAINT fk_business_voucher_lines_store_company;
ALTER TABLE public.business_voucher_lines
  VALIDATE CONSTRAINT fk_business_voucher_lines_uom_company;
ALTER TABLE public.business_voucher_lines
  VALIDATE CONSTRAINT fk_business_voucher_lines_voucher_company;
ALTER TABLE public.business_voucher_payments
  VALIDATE CONSTRAINT fk_business_voucher_payments_creator_company;
ALTER TABLE public.business_vouchers
  VALIDATE CONSTRAINT fk_business_vouchers_from_store_company;
ALTER TABLE public.business_vouchers
  VALIDATE CONSTRAINT fk_business_vouchers_to_store_company;
ALTER TABLE public.business_vouchers
  VALIDATE CONSTRAINT fk_business_vouchers_store_company;
ALTER TABLE public.company_admin_login_history
  VALIDATE CONSTRAINT fk_company_admin_login_history_admin_company;
ALTER TABLE public.password_reset_tokens
  VALIDATE CONSTRAINT fk_password_reset_tokens_user_company;
ALTER TABLE public.stores
  VALIDATE CONSTRAINT fk_stores_branch_company;
ALTER TABLE public.stores
  VALIDATE CONSTRAINT fk_stores_manager_company;
ALTER TABLE public.trade_element_opening_balances
  VALIDATE CONSTRAINT fk_trade_element_opening_balances_creator_company;
ALTER TABLE public.trade_elements
  VALIDATE CONSTRAINT fk_trade_elements_creator_company;
ALTER TABLE public.trade_elements
  VALIDATE CONSTRAINT fk_trade_elements_uom_company;
ALTER TABLE public.trade_elements
  VALIDATE CONSTRAINT fk_trade_elements_updater_company;
ALTER TABLE public.user_roles
  VALIDATE CONSTRAINT fk_user_roles_role_company;
ALTER TABLE public.user_roles
  VALIDATE CONSTRAINT fk_user_roles_user_company;
ALTER TABLE public.user_sessions
  VALIDATE CONSTRAINT fk_user_sessions_user_company;

GRANT REFERENCES ON TABLE public.company_admins TO nexora_audit_owner;
SET LOCAL ROLE nexora_audit_owner;
ALTER TABLE public.activity_logs
  VALIDATE CONSTRAINT fk_activity_logs_user_company;
ALTER TABLE public.settings_audit_logs
  VALIDATE CONSTRAINT fk_settings_audit_logs_user_company;
RESET ROLE;
REVOKE REFERENCES ON TABLE public.company_admins FROM nexora_audit_owner;

COMMIT;

-- REVIEW ONLY. Explicit object list; no blanket ownership transfer.
-- Attached serial/identity sequences follow their table owner. The standalone
-- company_code_sequence is transferred separately.

BEGIN;

DO $$
BEGIN
  IF current_database() <> 'neondb' OR current_user <> 'neondb_owner' THEN
    RAISE EXCEPTION 'Unexpected staging database or ownership-transfer role';
  END IF;

  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'nexora_migrator')
     OR NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'nexora_audit_owner')
     OR NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'nexora_app_runtime') THEN
    RAISE EXCEPTION 'Create and verify all three roles before ownership transfer';
  END IF;
END;
$$;

-- Temporary SET ROLE membership is granted only to the current object owner
-- and removed before commit. PostgreSQL requires this capability to transfer
-- ownership to another role.
GRANT nexora_migrator TO neondb_owner
  WITH INHERIT FALSE, SET TRUE;
GRANT nexora_audit_owner TO neondb_owner
  WITH INHERIT FALSE, SET TRUE;

ALTER TABLE public.business_entity_categories OWNER TO nexora_migrator;
ALTER TABLE public.business_entity_category_assignments OWNER TO nexora_migrator;
ALTER TABLE public.business_entity_category_sequences OWNER TO nexora_migrator;
ALTER TABLE public.business_entity_code_sequences OWNER TO nexora_migrator;
ALTER TABLE public.business_voucher_lines OWNER TO nexora_migrator;
ALTER TABLE public.business_voucher_metadata OWNER TO nexora_migrator;
ALTER TABLE public.business_voucher_payments OWNER TO nexora_migrator;
ALTER TABLE public.business_vouchers OWNER TO nexora_migrator;
ALTER TABLE public.companies OWNER TO nexora_migrator;
ALTER TABLE public.company_admin_login_history OWNER TO nexora_migrator;
ALTER TABLE public.company_admin_password_reset_tokens OWNER TO nexora_migrator;
ALTER TABLE public.company_admin_sessions OWNER TO nexora_migrator;
ALTER TABLE public.company_admins OWNER TO nexora_migrator;
ALTER TABLE public.company_branches OWNER TO nexora_migrator;
ALTER TABLE public.company_licenses OWNER TO nexora_migrator;
ALTER TABLE public.company_preferences OWNER TO nexora_migrator;
ALTER TABLE public.company_settings OWNER TO nexora_migrator;
ALTER TABLE public.department_code_sequences OWNER TO nexora_migrator;
ALTER TABLE public.department_default_roles OWNER TO nexora_migrator;
ALTER TABLE public.departments OWNER TO nexora_migrator;
ALTER TABLE public.employee_categories OWNER TO nexora_migrator;
ALTER TABLE public.employee_category_sequences OWNER TO nexora_migrator;
ALTER TABLE public.employee_details OWNER TO nexora_migrator;
ALTER TABLE public.organization_business_roles OWNER TO nexora_migrator;
ALTER TABLE public.organizations OWNER TO nexora_migrator;
ALTER TABLE public.password_reset_tokens OWNER TO nexora_migrator;
ALTER TABLE public.permissions OWNER TO nexora_migrator;
ALTER TABLE public.person_business_roles OWNER TO nexora_migrator;
ALTER TABLE public.persons OWNER TO nexora_migrator;
ALTER TABLE public.role_permissions OWNER TO nexora_migrator;
ALTER TABLE public.roles OWNER TO nexora_migrator;
ALTER TABLE public.schema_migrations OWNER TO nexora_migrator;
ALTER TABLE public.security_settings OWNER TO nexora_migrator;
ALTER TABLE public.store_code_sequences OWNER TO nexora_migrator;
ALTER TABLE public.stores OWNER TO nexora_migrator;
ALTER TABLE public.super_admin_password_reset_tokens OWNER TO nexora_migrator;
ALTER TABLE public.super_admin_sessions OWNER TO nexora_migrator;
ALTER TABLE public.super_admins OWNER TO nexora_migrator;
ALTER TABLE public.tax_rates OWNER TO nexora_migrator;
ALTER TABLE public.trade_element_categories OWNER TO nexora_migrator;
ALTER TABLE public.trade_element_category_code_sequences OWNER TO nexora_migrator;
ALTER TABLE public.trade_element_code_sequences OWNER TO nexora_migrator;
ALTER TABLE public.trade_element_opening_balances OWNER TO nexora_migrator;
ALTER TABLE public.trade_elements OWNER TO nexora_migrator;
ALTER TABLE public.units_of_measure OWNER TO nexora_migrator;
ALTER TABLE public.uom_code_sequences OWNER TO nexora_migrator;
ALTER TABLE public.user_roles OWNER TO nexora_migrator;
ALTER TABLE public.user_sessions OWNER TO nexora_migrator;
ALTER TABLE public.users OWNER TO nexora_migrator;

ALTER TABLE public.activity_logs OWNER TO nexora_audit_owner;
ALTER TABLE public.settings_audit_logs OWNER TO nexora_audit_owner;
ALTER TABLE public.super_admin_audit_logs OWNER TO nexora_audit_owner;

ALTER SEQUENCE public.company_code_sequence OWNER TO nexora_migrator;

ALTER FUNCTION public.generate_company_identifiers() OWNER TO nexora_migrator;
ALTER FUNCTION public.generate_department_code(bigint) OWNER TO nexora_migrator;
ALTER FUNCTION public.generate_user_code(bigint) OWNER TO nexora_migrator;
ALTER FUNCTION public.protect_posted_voucher_mutations() OWNER TO nexora_migrator;
ALTER FUNCTION public.set_department_code() OWNER TO nexora_migrator;
ALTER FUNCTION public.set_user_code() OWNER TO nexora_migrator;
ALTER FUNCTION public.update_persons_updated_at() OWNER TO nexora_migrator;
ALTER FUNCTION public.update_updated_at() OWNER TO nexora_migrator;

REVOKE nexora_migrator FROM neondb_owner;
REVOKE nexora_audit_owner FROM neondb_owner;

COMMIT;

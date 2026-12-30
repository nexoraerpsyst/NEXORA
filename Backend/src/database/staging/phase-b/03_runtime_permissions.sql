-- REVIEW ONLY. Explicit runtime ACLs based on inspected backend SQL.
-- No default privileges are granted for future objects.

BEGIN;

GRANT USAGE ON SCHEMA public TO nexora_app_runtime;

-- SELECT, INSERT, UPDATE, DELETE
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE
  public.business_entity_categories,
  public.business_voucher_lines,
  public.business_vouchers,
  public.departments,
  public.employee_categories,
  public.organizations,
  public.persons,
  public.stores,
  public.trade_element_categories,
  public.trade_element_opening_balances,
  public.units_of_measure
TO nexora_app_runtime;

-- SELECT, INSERT, DELETE
GRANT SELECT, INSERT, DELETE ON TABLE
  public.business_entity_category_assignments,
  public.department_default_roles,
  public.role_permissions,
  public.user_roles
TO nexora_app_runtime;

-- SELECT, INSERT, UPDATE
GRANT SELECT, INSERT, UPDATE ON TABLE
  public.business_entity_category_sequences,
  public.business_entity_code_sequences,
  public.business_voucher_metadata,
  public.business_voucher_payments,
  public.companies,
  public.company_admin_password_reset_tokens,
  public.company_admin_sessions,
  public.company_admins,
  public.company_licenses,
  public.company_preferences,
  public.company_settings,
  public.department_code_sequences,
  public.employee_category_sequences,
  public.employee_details,
  public.organization_business_roles,
  public.permissions,
  public.person_business_roles,
  public.roles,
  public.security_settings,
  public.store_code_sequences,
  public.super_admin_password_reset_tokens,
  public.super_admin_sessions,
  public.super_admins,
  public.trade_element_category_code_sequences,
  public.trade_element_code_sequences,
  public.trade_elements,
  public.uom_code_sequences
TO nexora_app_runtime;

-- SELECT only
GRANT SELECT ON TABLE
  public.company_branches,
  public.tax_rates
TO nexora_app_runtime;

-- Audit tables are granted by their dedicated owner.
SET LOCAL ROLE nexora_audit_owner;
GRANT SELECT, INSERT ON TABLE
  public.activity_logs,
  public.settings_audit_logs,
  public.super_admin_audit_logs
TO nexora_app_runtime;
REVOKE UPDATE, DELETE, TRUNCATE ON TABLE
  public.activity_logs,
  public.settings_audit_logs,
  public.super_admin_audit_logs
FROM nexora_app_runtime;
RESET ROLE;

GRANT SELECT, UPDATE ON TABLE public.user_sessions TO nexora_app_runtime;

-- USAGE is required only for serial sequences used by application INSERTs,
-- plus the manually consumed company_code_sequence. Identity sequences do not
-- receive direct runtime grants.
GRANT USAGE ON SEQUENCE
  public.activity_logs_id_seq,
  public.business_entity_categories_id_seq,
  public.business_entity_category_assignments_id_seq,
  public.business_voucher_payments_id_seq,
  public.company_settings_id_seq,
  public.department_default_roles_id_seq,
  public.departments_id_seq,
  public.employee_categories_id_seq,
  public.employee_details_id_seq,
  public.organization_business_roles_id_seq,
  public.organizations_id_seq,
  public.permissions_id_seq,
  public.person_business_roles_id_seq,
  public.persons_id_seq,
  public.roles_id_seq,
  public.stores_id_seq,
  public.units_of_measure_id_seq,
  public.company_code_sequence
TO nexora_app_runtime;

-- Restrict direct execution of application-owned helper/trigger functions.
-- Trigger invocation itself does not require runtime EXECUTE; the staging
-- regression tests verify the legitimate insert paths after grants are set.
REVOKE EXECUTE ON FUNCTION public.generate_company_identifiers() FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION public.generate_department_code(bigint) FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION public.generate_user_code(bigint) FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION public.protect_posted_voucher_mutations() FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION public.set_department_code() FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION public.set_user_code() FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION public.update_persons_updated_at() FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION public.update_updated_at() FROM PUBLIC;

COMMIT;

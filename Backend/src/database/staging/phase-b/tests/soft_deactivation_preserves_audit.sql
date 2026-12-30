-- REVIEW ONLY. Connect directly using the staging runtime role after external
-- host verification. This transaction is rolled back and uses existing rows.
\set ON_ERROR_STOP on

BEGIN;

DO $$
DECLARE
  v_company_id bigint;
  v_admin_id bigint;
  v_activity_before bigint;
  v_settings_before bigint;
  v_super_admin_before bigint;
BEGIN
  IF current_database() <> 'neondb'
     OR current_user <> 'nexora_app_runtime' THEN
    RAISE EXCEPTION 'Connect to staging as nexora_app_runtime';
  END IF;

  SELECT c.id, a.id
  INTO v_company_id, v_admin_id
  FROM public.companies c
  JOIN public.company_admins a ON a.company_id = c.id
  ORDER BY c.id, a.id
  LIMIT 1;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'A company and company-admin staging fixture is required';
  END IF;

  SELECT count(*) INTO v_activity_before FROM public.activity_logs;
  SELECT count(*) INTO v_settings_before FROM public.settings_audit_logs;
  SELECT count(*) INTO v_super_admin_before FROM public.super_admin_audit_logs;

  UPDATE public.companies
  SET company_status = 'INACTIVE'
  WHERE id = v_company_id;
  UPDATE public.company_admins
  SET account_status = 'INACTIVE'
  WHERE id = v_admin_id AND company_id = v_company_id;

  IF NOT EXISTS (
    SELECT 1 FROM public.companies
    WHERE id = v_company_id AND company_status = 'INACTIVE'
  ) OR NOT EXISTS (
    SELECT 1 FROM public.company_admins
    WHERE id = v_admin_id
      AND company_id = v_company_id
      AND account_status = 'INACTIVE'
  ) THEN
    RAISE EXCEPTION 'Soft-deactivation did not preserve the parent records';
  END IF;

  IF (SELECT count(*) FROM public.activity_logs) < v_activity_before
     OR (SELECT count(*) FROM public.settings_audit_logs) < v_settings_before
     OR (SELECT count(*) FROM public.super_admin_audit_logs) < v_super_admin_before THEN
    RAISE EXCEPTION 'Audit history was removed during soft-deactivation';
  END IF;
END;
$$;

ROLLBACK;

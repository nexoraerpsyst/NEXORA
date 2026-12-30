-- REVIEW ONLY. Connect as nexora_migrator after external staging-host
-- verification. All test rows are rolled back.
\set ON_ERROR_STOP on

SELECT id AS phase_b_company_id
FROM public.companies
ORDER BY id
LIMIT 1
\gset

BEGIN;
SET LOCAL ROLE nexora_audit_owner;
SELECT set_config(
  'nexora.phase_b.company_id',
  :'phase_b_company_id',
  true
);

DO $$
DECLARE
  v_company_id bigint := current_setting('nexora.phase_b.company_id')::bigint;
  v_activity_id bigint;
  v_settings_id bigint;
  v_super_admin_id bigint;
BEGIN
  INSERT INTO public.activity_logs (company_id, action, module, description)
  VALUES (v_company_id, 'PHASE_B_TEST', 'AUDIT_TRIGGER_TEST', 'rollback fixture')
  RETURNING id INTO v_activity_id;
  INSERT INTO public.settings_audit_logs (company_id, setting_module, action)
  VALUES (v_company_id, 'PHASE_B_TEST', 'ROLLBACK_FIXTURE')
  RETURNING id INTO v_settings_id;
  INSERT INTO public.super_admin_audit_logs (action, module, description)
  VALUES ('PHASE_B_TEST', 'AUDIT_TRIGGER_TEST', 'rollback fixture')
  RETURNING id INTO v_super_admin_id;

  BEGIN
    UPDATE public.activity_logs
    SET action = 'MUTATION_ATTEMPT'
    WHERE id = v_activity_id;
    RAISE EXCEPTION 'activity_logs UPDATE was not rejected';
  EXCEPTION WHEN SQLSTATE '55000' THEN
    NULL;
  END;

  BEGIN
    DELETE FROM public.activity_logs WHERE id = v_activity_id;
    RAISE EXCEPTION 'activity_logs DELETE was not rejected';
  EXCEPTION WHEN SQLSTATE '55000' THEN
    NULL;
  END;

  BEGIN
    UPDATE public.settings_audit_logs
    SET action = 'MUTATION_ATTEMPT'
    WHERE id = v_settings_id;
    RAISE EXCEPTION 'settings_audit_logs UPDATE was not rejected';
  EXCEPTION WHEN SQLSTATE '55000' THEN
    NULL;
  END;

  BEGIN
    DELETE FROM public.settings_audit_logs WHERE id = v_settings_id;
    RAISE EXCEPTION 'settings_audit_logs DELETE was not rejected';
  EXCEPTION WHEN SQLSTATE '55000' THEN
    NULL;
  END;

  BEGIN
    UPDATE public.super_admin_audit_logs
    SET action = 'MUTATION_ATTEMPT'
    WHERE id = v_super_admin_id;
    RAISE EXCEPTION 'super_admin_audit_logs UPDATE was not rejected';
  EXCEPTION WHEN SQLSTATE '55000' THEN
    NULL;
  END;

  BEGIN
    DELETE FROM public.super_admin_audit_logs WHERE id = v_super_admin_id;
    RAISE EXCEPTION 'super_admin_audit_logs DELETE was not rejected';
  EXCEPTION WHEN SQLSTATE '55000' THEN
    NULL;
  END;

  BEGIN
    EXECUTE 'TRUNCATE TABLE public.activity_logs';
    RAISE EXCEPTION 'activity_logs TRUNCATE was not rejected';
  EXCEPTION WHEN SQLSTATE '55000' THEN
    NULL;
  END;

  BEGIN
    EXECUTE 'TRUNCATE TABLE public.settings_audit_logs';
    RAISE EXCEPTION 'settings_audit_logs TRUNCATE was not rejected';
  EXCEPTION WHEN SQLSTATE '55000' THEN
    NULL;
  END;

  BEGIN
    EXECUTE 'TRUNCATE TABLE public.super_admin_audit_logs';
    RAISE EXCEPTION 'super_admin_audit_logs TRUNCATE was not rejected';
  EXCEPTION WHEN SQLSTATE '55000' THEN
    NULL;
  END;
END;
$$;

ROLLBACK;
RESET ROLE;

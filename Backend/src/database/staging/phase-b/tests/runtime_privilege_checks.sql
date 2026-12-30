-- REVIEW ONLY. Connect directly using the separately provisioned staging
-- runtime role after external host verification. This test writes only inside
-- a transaction and rolls back all audit fixtures.
\set ON_ERROR_STOP on

BEGIN;

DO $$
DECLARE
  v_company_id bigint;
  v_activity_id bigint;
  v_settings_id bigint;
  v_super_admin_id bigint;
BEGIN
  IF current_database() <> 'neondb'
     OR current_user <> 'nexora_app_runtime' THEN
    RAISE EXCEPTION 'Connect to staging as nexora_app_runtime';
  END IF;

  IF has_schema_privilege(current_user, 'public', 'CREATE') THEN
    RAISE EXCEPTION 'Runtime unexpectedly has public schema CREATE';
  END IF;
  IF (SELECT rolbypassrls FROM pg_roles WHERE rolname = current_user) THEN
    RAISE EXCEPTION 'Runtime unexpectedly has BYPASSRLS';
  END IF;
  IF pg_has_role(current_user, 'nexora_migrator', 'MEMBER')
     OR pg_has_role(current_user, 'nexora_audit_owner', 'MEMBER')
     OR pg_has_role(current_user, 'neon_superuser', 'MEMBER') THEN
    RAISE EXCEPTION 'Runtime unexpectedly inherits a privileged role';
  END IF;

  IF (SELECT rolcanlogin FROM pg_roles WHERE rolname = 'nexora_audit_owner') THEN
    RAISE EXCEPTION 'Audit owner unexpectedly has LOGIN';
  END IF;

  IF has_table_privilege(current_user, 'public.users', 'SELECT')
     OR has_table_privilege(current_user, 'public.schema_migrations', 'SELECT')
     OR has_table_privilege(current_user, 'public.password_reset_tokens', 'SELECT')
     OR has_table_privilege(current_user, 'public.company_admin_login_history', 'SELECT') THEN
    RAISE EXCEPTION 'Runtime unexpectedly has access to a restricted table';
  END IF;

  IF NOT EXISTS (
    SELECT 1
    FROM pg_class c
    JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname = 'public'
      AND c.relname = 'users'
      AND c.relkind = 'r'
  ) OR NOT EXISTS (
    SELECT 1
    FROM pg_trigger tr
    JOIN pg_class c ON c.oid = tr.tgrelid
    JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname = 'public'
      AND c.relname = 'users'
      AND tr.tgname = 'trigger_set_user_code'
      AND tr.tgenabled <> 'D'
      AND NOT tr.tgisinternal
  ) OR to_regclass('public.company_user_code_counters') IS NOT NULL THEN
    RAISE EXCEPTION 'Legacy users objects changed or missing dependency was altered';
  END IF;

  IF has_table_privilege(current_user, 'public.activity_logs', 'UPDATE')
     OR has_table_privilege(current_user, 'public.activity_logs', 'DELETE')
     OR has_table_privilege(current_user, 'public.activity_logs', 'TRUNCATE')
     OR has_table_privilege(current_user, 'public.settings_audit_logs', 'UPDATE')
     OR has_table_privilege(current_user, 'public.settings_audit_logs', 'DELETE')
     OR has_table_privilege(current_user, 'public.settings_audit_logs', 'TRUNCATE')
     OR has_table_privilege(current_user, 'public.super_admin_audit_logs', 'UPDATE')
     OR has_table_privilege(current_user, 'public.super_admin_audit_logs', 'DELETE')
     OR has_table_privilege(current_user, 'public.super_admin_audit_logs', 'TRUNCATE') THEN
    RAISE EXCEPTION 'Runtime has a forbidden audit-table privilege';
  END IF;

  IF NOT has_sequence_privilege(current_user, 'public.activity_logs_id_seq', 'USAGE')
     OR NOT has_sequence_privilege(current_user, 'public.company_code_sequence', 'USAGE')
     OR has_sequence_privilege(current_user, 'public.settings_audit_logs_id_seq', 'USAGE') THEN
    RAISE EXCEPTION 'Runtime sequence privileges do not match the reviewed matrix';
  END IF;

  IF has_function_privilege(
       current_user, 'public.generate_company_identifiers()', 'EXECUTE'
     )
     OR has_function_privilege(
       current_user, 'public.generate_user_code(bigint)', 'EXECUTE'
     )
     OR NOT has_function_privilege(
       current_user, 'public.gen_random_bytes(integer)', 'EXECUTE'
     ) THEN
    RAISE EXCEPTION 'Runtime function privileges do not match trigger dependencies';
  END IF;

  SELECT id INTO v_company_id FROM public.companies ORDER BY id LIMIT 1;
  IF v_company_id IS NULL THEN
    RAISE EXCEPTION 'A staging company fixture is required';
  END IF;

  INSERT INTO public.activity_logs (company_id, action, module, description)
  VALUES (v_company_id, 'PHASE_B_TEST', 'SECURITY_TEST', 'transactional test')
  RETURNING id INTO v_activity_id;

  INSERT INTO public.settings_audit_logs (company_id, setting_module, action)
  VALUES (v_company_id, 'PHASE_B_TEST', 'TEST_INSERT')
  RETURNING id INTO v_settings_id;

  INSERT INTO public.super_admin_audit_logs (action, module, description)
  VALUES ('PHASE_B_TEST', 'SECURITY_TEST', 'transactional test')
  RETURNING id INTO v_super_admin_id;

  IF NOT EXISTS (SELECT 1 FROM public.activity_logs WHERE id = v_activity_id)
     OR NOT EXISTS (SELECT 1 FROM public.settings_audit_logs WHERE id = v_settings_id)
     OR NOT EXISTS (SELECT 1 FROM public.super_admin_audit_logs WHERE id = v_super_admin_id) THEN
    RAISE EXCEPTION 'Runtime audit INSERT/SELECT compatibility failed';
  END IF;

  BEGIN
    UPDATE public.activity_logs SET action = action WHERE id = v_activity_id;
    RAISE EXCEPTION 'Runtime UPDATE unexpectedly succeeded';
  EXCEPTION WHEN insufficient_privilege THEN
    NULL;
  END;

  BEGIN
    DELETE FROM public.activity_logs WHERE id = v_activity_id;
    RAISE EXCEPTION 'Runtime DELETE unexpectedly succeeded';
  EXCEPTION WHEN insufficient_privilege THEN
    NULL;
  END;

  BEGIN
    UPDATE public.settings_audit_logs
    SET action = action
    WHERE id = v_settings_id;
    RAISE EXCEPTION 'Runtime settings audit UPDATE unexpectedly succeeded';
  EXCEPTION WHEN insufficient_privilege THEN
    NULL;
  END;

  BEGIN
    DELETE FROM public.settings_audit_logs WHERE id = v_settings_id;
    RAISE EXCEPTION 'Runtime DELETE unexpectedly succeeded';
  EXCEPTION WHEN insufficient_privilege THEN
    NULL;
  END;

  BEGIN
    UPDATE public.super_admin_audit_logs
    SET action = action
    WHERE id = v_super_admin_id;
    RAISE EXCEPTION 'Runtime super-admin audit UPDATE unexpectedly succeeded';
  EXCEPTION WHEN insufficient_privilege THEN
    NULL;
  END;

  BEGIN
    DELETE FROM public.super_admin_audit_logs
    WHERE id = v_super_admin_id;
    RAISE EXCEPTION 'Runtime super-admin audit DELETE unexpectedly succeeded';
  EXCEPTION WHEN insufficient_privilege THEN
    NULL;
  END;

  BEGIN
    EXECUTE 'TRUNCATE TABLE public.activity_logs';
    RAISE EXCEPTION 'Runtime activity log TRUNCATE unexpectedly succeeded';
  EXCEPTION WHEN insufficient_privilege THEN
    NULL;
  END;

  BEGIN
    EXECUTE 'TRUNCATE TABLE public.settings_audit_logs';
    RAISE EXCEPTION 'Runtime settings audit TRUNCATE unexpectedly succeeded';
  EXCEPTION WHEN insufficient_privilege THEN
    NULL;
  END;

  BEGIN
    EXECUTE 'TRUNCATE TABLE public.super_admin_audit_logs';
    RAISE EXCEPTION 'Runtime TRUNCATE unexpectedly succeeded';
  EXCEPTION WHEN insufficient_privilege THEN
    NULL;
  END;

  BEGIN
    EXECUTE format(
      'CREATE TABLE public.nexora_runtime_forbidden_%s (id bigint)',
      txid_current()
    );
    RAISE EXCEPTION 'Runtime CREATE unexpectedly succeeded';
  EXCEPTION WHEN insufficient_privilege THEN
    NULL;
  END;

  BEGIN
    EXECUTE 'ALTER TABLE public.companies SET (autovacuum_enabled = true)';
    RAISE EXCEPTION 'Runtime ALTER unexpectedly succeeded';
  EXCEPTION WHEN insufficient_privilege THEN
    NULL;
  END;

  BEGIN
    EXECUTE 'DROP TABLE public.companies';
    RAISE EXCEPTION 'Runtime DROP unexpectedly succeeded';
  EXCEPTION WHEN insufficient_privilege THEN
    NULL;
  END;

  BEGIN
    EXECUTE 'TRUNCATE TABLE public.companies';
    RAISE EXCEPTION 'Runtime TRUNCATE of company data unexpectedly succeeded';
  EXCEPTION WHEN insufficient_privilege THEN
    NULL;
  END;
END;
$$;

ROLLBACK;

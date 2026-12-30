-- REVIEW ONLY. Append-only protection for the three staging audit tables.
-- The runtime role receives no ownership, TRIGGER, ALTER, UPDATE, DELETE, or
-- TRUNCATE privilege. Controlled retention is a separate approved operation.

BEGIN;

DO $$
BEGIN
  IF current_database() <> 'neondb' THEN
    RAISE EXCEPTION 'Unexpected database';
  END IF;

  IF to_regprocedure('public.reject_audit_mutation()') IS NOT NULL
     OR EXISTS (
       SELECT 1
       FROM pg_trigger tr
       JOIN pg_class t ON t.oid = tr.tgrelid
       JOIN pg_namespace n ON n.oid = t.relnamespace
       WHERE n.nspname = 'public'
         AND t.relname IN (
           'activity_logs',
           'settings_audit_logs',
           'super_admin_audit_logs'
         )
         AND NOT tr.tgisinternal
     ) THEN
    RAISE EXCEPTION 'Unexpected existing audit protection object; inspect before continuing';
  END IF;
END;
$$;

SET LOCAL ROLE nexora_audit_owner;

CREATE FUNCTION public.reject_audit_mutation()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog
AS $function$
BEGIN
  RAISE EXCEPTION 'Audit records are append-only'
    USING ERRCODE = '55000';
END;
$function$;

REVOKE ALL ON FUNCTION public.reject_audit_mutation() FROM PUBLIC;

CREATE TRIGGER activity_logs_reject_update_delete
BEFORE UPDATE OR DELETE ON public.activity_logs
FOR EACH ROW EXECUTE FUNCTION public.reject_audit_mutation();

CREATE TRIGGER activity_logs_reject_truncate
BEFORE TRUNCATE ON public.activity_logs
FOR EACH STATEMENT EXECUTE FUNCTION public.reject_audit_mutation();

CREATE TRIGGER settings_audit_logs_reject_update_delete
BEFORE UPDATE OR DELETE ON public.settings_audit_logs
FOR EACH ROW EXECUTE FUNCTION public.reject_audit_mutation();

CREATE TRIGGER settings_audit_logs_reject_truncate
BEFORE TRUNCATE ON public.settings_audit_logs
FOR EACH STATEMENT EXECUTE FUNCTION public.reject_audit_mutation();

CREATE TRIGGER super_admin_audit_logs_reject_update_delete
BEFORE UPDATE OR DELETE ON public.super_admin_audit_logs
FOR EACH ROW EXECUTE FUNCTION public.reject_audit_mutation();

CREATE TRIGGER super_admin_audit_logs_reject_truncate
BEFORE TRUNCATE ON public.super_admin_audit_logs
FOR EACH STATEMENT EXECUTE FUNCTION public.reject_audit_mutation();

RESET ROLE;

COMMIT;

-- REVIEW ONLY. Requires the composite constraints to have been added.
-- The intentionally cross-company assignment is rejected and no fixture is
-- retained. Run against staging only after external identity verification.
\set ON_ERROR_STOP on

BEGIN;

DO $$
DECLARE
  v_admin_id bigint;
  v_admin_company_id bigint;
  v_foreign_role_id bigint;
BEGIN
  SELECT a.id, a.company_id, r.id
  INTO v_admin_id, v_admin_company_id, v_foreign_role_id
  FROM public.company_admins a
  JOIN public.roles r ON r.company_id <> a.company_id
  WHERE NOT EXISTS (
    SELECT 1
    FROM public.user_roles ur
    WHERE ur.user_id = a.id
      AND ur.role_id = r.id
      AND ur.company_id = a.company_id
  )
  LIMIT 1;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Test requires an admin and role from different companies';
  END IF;

  BEGIN
    INSERT INTO public.user_roles (user_id, role_id, company_id)
    VALUES (v_admin_id, v_foreign_role_id, v_admin_company_id);
    RAISE EXCEPTION 'Cross-company role assignment unexpectedly succeeded';
  EXCEPTION WHEN foreign_key_violation THEN
    NULL;
  END;
END;
$$;

ROLLBACK;

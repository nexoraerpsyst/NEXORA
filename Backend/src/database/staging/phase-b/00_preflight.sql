-- REVIEW ONLY. Read-only preflight for the isolated staging branch.
-- The operator must verify NEXORA_STAGING_DATABASE_URL's host against
-- NEXORA_EXPECTED_STAGING_HOST before connecting; SQL cannot verify the
-- client-side Neon hostname.

BEGIN READ ONLY;

DO $$
BEGIN
  IF current_database() <> 'neondb' OR current_user <> 'neondb_owner' THEN
    RAISE EXCEPTION 'Unexpected staging database or preflight role';
  END IF;
END;
$$;

SELECT current_database() AS database_name,
       current_user AS connected_role,
       inet_server_addr() AS server_address,
       current_setting('server_version') AS server_version;

SELECT n.nspname AS schema_name,
       c.relname AS object_name,
       CASE c.relkind
         WHEN 'r' THEN 'table'
         WHEN 'S' THEN 'sequence'
         WHEN 'v' THEN 'view'
         WHEN 'm' THEN 'materialized view'
         ELSE c.relkind::text
       END AS object_type,
       pg_get_userbyid(c.relowner) AS owner,
       c.relacl AS acl
FROM pg_class c
JOIN pg_namespace n ON n.oid = c.relnamespace
WHERE n.nspname = 'public'
  AND c.relkind IN ('r', 'S', 'v', 'm')
ORDER BY c.relkind, c.relname;

SELECT p.proname AS function_name,
       pg_get_function_identity_arguments(p.oid) AS arguments,
       pg_get_userbyid(p.proowner) AS owner,
       p.prosecdef AS security_definer,
       p.proacl AS acl
FROM pg_proc p
JOIN pg_namespace n ON n.oid = p.pronamespace
WHERE n.nspname = 'public'
  AND p.proname IN (
    'generate_company_identifiers',
    'generate_department_code',
    'generate_user_code',
    'protect_posted_voucher_mutations',
    'set_department_code',
    'set_user_code',
    'update_persons_updated_at',
    'update_updated_at'
  )
ORDER BY p.proname;

SELECT t.relname AS table_name,
       tr.tgname AS trigger_name,
       pg_get_triggerdef(tr.oid, true) AS trigger_definition,
       tr.tgenabled AS enabled_state,
       p.proname AS trigger_function
FROM pg_trigger tr
JOIN pg_class t ON t.oid = tr.tgrelid
JOIN pg_namespace n ON n.oid = t.relnamespace
JOIN pg_proc p ON p.oid = tr.tgfoid
WHERE n.nspname = 'public'
  AND NOT tr.tgisinternal
ORDER BY t.relname, tr.tgname;

SELECT conrelid::regclass AS source_table,
       conname AS constraint_name,
       confrelid::regclass AS target_table,
       pg_get_constraintdef(oid, true) AS definition,
       convalidated AS validated
FROM pg_constraint
WHERE contype = 'f'
  AND connamespace = 'public'::regnamespace
ORDER BY conrelid::regclass::text, conname;

SELECT name, applied_at
FROM public.schema_migrations
ORDER BY name;

SELECT r.rolname,
       r.rolcanlogin,
       r.rolsuper,
       r.rolcreatedb,
       r.rolcreaterole,
       r.rolinherit,
       r.rolbypassrls,
       m.roleid::regrole AS granted_role,
       m.admin_option,
       m.inherit_option,
       m.set_option
FROM pg_roles r
LEFT JOIN pg_auth_members m ON m.member = r.oid
WHERE r.rolname IN ('neondb_owner', 'nexora_app_runtime',
                    'nexora_migrator', 'nexora_audit_owner',
                    'neon_superuser', 'pg_write_all_data',
                    'pg_read_all_data')
ORDER BY r.rolname, granted_role;

-- Earlier aggregate scope counts included valid global tax/category parents.
-- Use 10_blocker_diagnostics.sql to classify each row before proposing any
-- correction. Do not validate retained composite FKs before the reviewed
-- tenant-local preflight is clean.

COMMIT;

-- REVIEW ONLY. Read-only post-deployment verification.

BEGIN READ ONLY;

SELECT current_database() AS database_name,
       current_user AS connected_role,
       current_setting('server_version') AS server_version;

SELECT rolname, rolcanlogin, rolsuper, rolcreatedb, rolcreaterole,
       rolinherit, rolbypassrls
FROM pg_roles
WHERE rolname IN (
  'nexora_app_runtime',
  'nexora_migrator',
  'nexora_audit_owner'
)
ORDER BY rolname;

SELECT role_name,
       has_schema_privilege(role_name, 'public', 'USAGE') AS can_use_public,
       has_schema_privilege(role_name, 'public', 'CREATE') AS can_create_public
FROM (VALUES
  ('nexora_app_runtime'),
  ('nexora_migrator'),
  ('nexora_audit_owner')
) AS proposed_roles(role_name)
ORDER BY role_name;

SELECT member.rolname AS member_role,
       granted.rolname AS granted_role,
       m.admin_option, m.inherit_option, m.set_option
FROM pg_auth_members m
JOIN pg_roles member ON member.oid = m.member
JOIN pg_roles granted ON granted.oid = m.roleid
WHERE member.rolname IN (
  'nexora_app_runtime',
  'nexora_migrator',
  'nexora_audit_owner'
)
   OR granted.rolname IN (
     'nexora_app_runtime',
     'nexora_migrator',
     'nexora_audit_owner'
   )
ORDER BY member_role, granted_role;

SELECT c.relname AS object_name,
       CASE c.relkind WHEN 'r' THEN 'table' WHEN 'S' THEN 'sequence' END AS object_type,
       pg_get_userbyid(c.relowner) AS owner,
       c.relacl AS acl
FROM pg_class c
JOIN pg_namespace n ON n.oid = c.relnamespace
WHERE n.nspname = 'public'
  AND c.relkind IN ('r', 'S')
ORDER BY object_type, object_name;

SELECT p.proname AS function_name,
       pg_get_function_identity_arguments(p.oid) AS arguments,
       pg_get_userbyid(p.proowner) AS owner,
       p.proacl AS acl,
       has_function_privilege(
         'nexora_app_runtime', p.oid, 'EXECUTE'
       ) AS runtime_can_execute
FROM pg_proc p
JOIN pg_namespace n ON n.oid = p.pronamespace
WHERE n.nspname = 'public'
  AND p.proname IN (
    'generate_company_identifiers',
    'generate_department_code',
    'generate_user_code',
    'protect_posted_voucher_mutations',
    'reject_audit_mutation',
    'set_department_code',
    'set_user_code',
    'update_persons_updated_at',
    'update_updated_at',
    'gen_random_bytes'
  )
ORDER BY p.proname;

SELECT t.relname AS table_name,
       tr.tgname AS trigger_name,
       tr.tgenabled AS enabled_state,
       p.proname AS trigger_function
FROM pg_trigger tr
JOIN pg_class t ON t.oid = tr.tgrelid
JOIN pg_namespace n ON n.oid = t.relnamespace
JOIN pg_proc p ON p.oid = tr.tgfoid
WHERE n.nspname = 'public'
  AND t.relname IN (
    'activity_logs',
    'settings_audit_logs',
    'super_admin_audit_logs'
  )
  AND NOT tr.tgisinternal
ORDER BY t.relname, tr.tgname;

SELECT sequence_name,
       has_sequence_privilege(
         'nexora_app_runtime', sequence_name, 'USAGE'
       ) AS runtime_usage,
       has_sequence_privilege(
         'nexora_app_runtime', sequence_name, 'SELECT'
       ) AS runtime_select,
       has_sequence_privilege(
         'nexora_app_runtime', sequence_name, 'UPDATE'
       ) AS runtime_update
FROM (VALUES
  ('public.activity_logs_id_seq'),
  ('public.business_entity_categories_id_seq'),
  ('public.business_entity_category_assignments_id_seq'),
  ('public.business_voucher_payments_id_seq'),
  ('public.company_settings_id_seq'),
  ('public.department_default_roles_id_seq'),
  ('public.departments_id_seq'),
  ('public.employee_categories_id_seq'),
  ('public.employee_details_id_seq'),
  ('public.organization_business_roles_id_seq'),
  ('public.organizations_id_seq'),
  ('public.permissions_id_seq'),
  ('public.person_business_roles_id_seq'),
  ('public.persons_id_seq'),
  ('public.roles_id_seq'),
  ('public.stores_id_seq'),
  ('public.units_of_measure_id_seq'),
  ('public.company_code_sequence'),
  ('public.settings_audit_logs_id_seq')
) AS expected(sequence_name)
ORDER BY sequence_name;

SELECT table_name,
       has_table_privilege('nexora_app_runtime', table_name, 'SELECT') AS can_select,
       has_table_privilege('nexora_app_runtime', table_name, 'INSERT') AS can_insert,
       has_table_privilege('nexora_app_runtime', table_name, 'UPDATE') AS can_update,
       has_table_privilege('nexora_app_runtime', table_name, 'DELETE') AS can_delete,
       has_table_privilege('nexora_app_runtime', table_name, 'TRUNCATE') AS can_truncate
FROM (VALUES
  ('public.activity_logs'),
  ('public.settings_audit_logs'),
  ('public.super_admin_audit_logs'),
  ('public.users'),
  ('public.schema_migrations'),
  ('public.password_reset_tokens'),
  ('public.company_admin_login_history'),
  ('public.companies'),
  ('public.company_admins')
) AS expected(table_name)
ORDER BY table_name;

SELECT conrelid::regclass AS source_table,
       conname AS constraint_name,
       confrelid::regclass AS target_table,
       pg_get_constraintdef(oid, true) AS definition,
       convalidated AS validated
FROM pg_constraint
WHERE contype = 'f'
  AND conname LIKE 'fk_%_company'
ORDER BY conrelid::regclass::text, conname;

SELECT t.relname AS table_name,
       count(*) FILTER (WHERE NOT tr.tgenabled = 'D') AS enabled_noninternal_triggers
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
GROUP BY t.relname
ORDER BY t.relname;

WITH expected(constraint_name, child_table) AS (
  VALUES
    ('fk_activity_logs_user_company', 'activity_logs'),
    ('fk_business_voucher_lines_element_company', 'business_voucher_lines'),
    ('fk_business_voucher_lines_store_company', 'business_voucher_lines'),
    ('fk_business_voucher_lines_uom_company', 'business_voucher_lines'),
    ('fk_business_voucher_lines_voucher_company', 'business_voucher_lines'),
    ('fk_business_voucher_payments_creator_company', 'business_voucher_payments'),
    ('fk_business_vouchers_from_store_company', 'business_vouchers'),
    ('fk_business_vouchers_to_store_company', 'business_vouchers'),
    ('fk_business_vouchers_store_company', 'business_vouchers'),
    ('fk_business_vouchers_related_company', 'business_vouchers'),
    ('fk_company_admin_login_history_admin_company', 'company_admin_login_history'),
    ('fk_password_reset_tokens_user_company', 'password_reset_tokens'),
    ('fk_stores_branch_company', 'stores'),
    ('fk_stores_manager_company', 'stores'),
    ('trade_element_opening_balances_element_company_fk', 'trade_element_opening_balances'),
    ('trade_element_opening_balances_store_company_fk', 'trade_element_opening_balances'),
    ('fk_trade_element_opening_balances_creator_company', 'trade_element_opening_balances'),
    ('fk_trade_elements_creator_company', 'trade_elements'),
    ('fk_trade_elements_uom_company', 'trade_elements'),
    ('fk_trade_elements_updater_company', 'trade_elements'),
    ('fk_user_roles_role_company', 'user_roles'),
    ('fk_user_roles_user_company', 'user_roles'),
    ('fk_user_sessions_user_company', 'user_sessions'),
    ('fk_settings_audit_logs_user_company', 'settings_audit_logs')
)
SELECT e.constraint_name,
       e.child_table,
       c.confrelid::regclass AS parent_table,
       pg_get_constraintdef(c.oid, true) AS definition,
       c.convalidated AS validated
FROM expected e
LEFT JOIN pg_constraint c
  ON c.conname = e.constraint_name
 AND c.conrelid = to_regclass('public.' || e.child_table)
 AND c.contype = 'f'
ORDER BY e.child_table, e.constraint_name;

SELECT index_table.relname AS table_name,
       index_object.relname AS index_name,
       pg_get_indexdef(index_object.oid) AS definition,
       index_data.indisunique AS is_unique,
       index_data.indisvalid AS is_valid,
       index_data.indisready AS is_ready
FROM pg_class index_object
JOIN pg_namespace index_schema ON index_schema.oid = index_object.relnamespace
JOIN pg_index index_data ON index_data.indexrelid = index_object.oid
JOIN pg_class index_table ON index_table.oid = index_data.indrelid
JOIN pg_namespace table_schema ON table_schema.oid = index_table.relnamespace
WHERE index_schema.nspname = 'public'
  AND table_schema.nspname = 'public'
  AND index_object.relname IN (
    'uq_company_admins_company_id_id',
    'uq_company_branches_company_id_id',
    'idx_business_voucher_payments_company_created_by',
    'idx_business_vouchers_store_company',
    'idx_business_vouchers_from_store_company',
    'idx_business_vouchers_to_store_company',
    'idx_business_voucher_lines_uom_company',
    'idx_stores_company_branch',
    'idx_stores_manager_person_company',
    'idx_trade_element_opening_balances_company_creator',
    'idx_trade_elements_company_creator',
    'idx_trade_elements_company_updater',
    'idx_trade_elements_uom_company',
    'idx_user_roles_role_company',
    'idx_settings_audit_logs_company_user'
  )
ORDER BY index_table.relname, index_object.relname;

COMMIT;

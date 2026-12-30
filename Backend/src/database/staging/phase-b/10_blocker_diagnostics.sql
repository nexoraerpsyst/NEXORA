-- REVIEW ONLY. Read-only diagnostics; do not run without explicit staging
-- query authorization and independent staging identity verification.
-- Global tax/category parents are reported separately from tenant mismatches.

BEGIN READ ONLY;

DO $$
BEGIN
  IF current_database() <> 'neondb' OR current_user <> 'neondb_owner' THEN
    RAISE EXCEPTION 'Unexpected staging database or diagnostic role';
  END IF;
END;
$$;

WITH cases AS (
  SELECT
    'business_voucher_lines.tax_id -> tax_rates'::text AS relationship,
    line.id::bigint AS child_id,
    line.company_id::bigint AS child_company_id,
    'tax_id'::text AS child_reference,
    line.tax_id::bigint AS parent_id,
    tax.company_id::bigint AS parent_company_id,
    tax.tax_name::text AS parent_label,
    line.trade_element_id::bigint AS related_trade_element_id,
    CASE
      WHEN tax.id IS NULL THEN 'missing_parent'
      WHEN line.company_id IS NULL AND tax.company_id IS NULL THEN 'both_global'
      WHEN line.company_id IS NULL THEN 'unscoped_child'
      WHEN tax.company_id IS NULL THEN 'global_parent'
      WHEN tax.company_id = line.company_id THEN 'same_company'
      ELSE 'different_company'
    END AS scope_status
  FROM public.business_voucher_lines AS line
  LEFT JOIN public.tax_rates AS tax ON tax.id = line.tax_id
  WHERE line.tax_id IS NOT NULL

  UNION ALL

  SELECT
    'trade_elements.category_id -> trade_element_categories',
    element.id::bigint,
    element.company_id::bigint,
    'category_id',
    element.category_id::bigint,
    category.company_id::bigint,
    category.category_name::text,
    element.id::bigint,
    CASE
      WHEN category.id IS NULL THEN 'missing_parent'
      WHEN element.company_id IS NULL AND category.company_id IS NULL THEN 'both_global'
      WHEN element.company_id IS NULL THEN 'unscoped_child'
      WHEN category.company_id IS NULL THEN 'global_parent'
      WHEN category.company_id = element.company_id THEN 'same_company'
      ELSE 'different_company'
    END
  FROM public.trade_elements AS element
  LEFT JOIN public.trade_element_categories AS category
    ON category.id = element.category_id
  WHERE element.category_id IS NOT NULL

  UNION ALL

  SELECT
    'trade_elements.tax_id -> tax_rates',
    element.id::bigint,
    element.company_id::bigint,
    'tax_id',
    element.tax_id::bigint,
    tax.company_id::bigint,
    tax.tax_name::text,
    element.id::bigint,
    CASE
      WHEN tax.id IS NULL THEN 'missing_parent'
      WHEN element.company_id IS NULL AND tax.company_id IS NULL THEN 'both_global'
      WHEN element.company_id IS NULL THEN 'unscoped_child'
      WHEN tax.company_id IS NULL THEN 'global_parent'
      WHEN tax.company_id = element.company_id THEN 'same_company'
      ELSE 'different_company'
    END
  FROM public.trade_elements AS element
  LEFT JOIN public.tax_rates AS tax ON tax.id = element.tax_id
  WHERE element.tax_id IS NOT NULL

  UNION ALL

  SELECT
    'trade_element_categories.parent_category_id -> same table',
    child.id::bigint,
    child.company_id::bigint,
    'parent_category_id',
    child.parent_category_id::bigint,
    parent.company_id::bigint,
    parent.category_name::text,
    NULL::bigint,
    CASE
      WHEN parent.id IS NULL THEN 'missing_parent'
      WHEN child.company_id IS NULL AND parent.company_id IS NULL THEN 'both_global'
      WHEN child.company_id IS NULL THEN 'unscoped_child'
      WHEN parent.company_id IS NULL THEN 'global_parent'
      WHEN parent.company_id = child.company_id THEN 'same_company'
      ELSE 'different_company'
    END
  FROM public.trade_element_categories AS child
  LEFT JOIN public.trade_element_categories AS parent
    ON parent.id = child.parent_category_id
  WHERE child.parent_category_id IS NOT NULL
)
SELECT relationship,
       child_id,
       child_company_id,
       child_reference,
       parent_id,
       parent_company_id,
       parent_label,
       related_trade_element_id,
       count(*) OVER (
         PARTITION BY relationship, scope_status
       ) AS rows_in_review_class,
       scope_status
FROM cases
WHERE scope_status NOT IN ('same_company', 'both_global')
ORDER BY relationship, child_id, parent_id;

WITH cases AS (
  SELECT
    'business_voucher_lines.tax_id'::text AS relationship,
    line.id::bigint AS child_id,
    line.company_id::bigint AS child_company_id,
    line.trade_element_id::bigint AS related_trade_element_id,
    line.tax_id::bigint AS parent_id,
    tax.company_id::bigint AS parent_company_id,
    CASE
      WHEN tax.id IS NULL THEN 'missing_parent'
      WHEN line.company_id IS NULL AND tax.company_id IS NULL THEN 'both_global'
      WHEN line.company_id IS NULL THEN 'unscoped_child'
      WHEN tax.company_id IS NULL THEN 'global_parent'
      WHEN tax.company_id = line.company_id THEN 'same_company'
      ELSE 'different_company'
    END AS scope_status
  FROM public.business_voucher_lines AS line
  LEFT JOIN public.tax_rates AS tax ON tax.id = line.tax_id
  WHERE line.tax_id IS NOT NULL

  UNION ALL

  SELECT
    'trade_elements.category_id',
    element.id::bigint,
    element.company_id::bigint,
    element.id::bigint,
    element.category_id::bigint,
    category.company_id::bigint,
    CASE
      WHEN category.id IS NULL THEN 'missing_parent'
      WHEN element.company_id IS NULL AND category.company_id IS NULL THEN 'both_global'
      WHEN element.company_id IS NULL THEN 'unscoped_child'
      WHEN category.company_id IS NULL THEN 'global_parent'
      WHEN category.company_id = element.company_id THEN 'same_company'
      ELSE 'different_company'
    END
  FROM public.trade_elements AS element
  LEFT JOIN public.trade_element_categories AS category
    ON category.id = element.category_id
  WHERE element.category_id IS NOT NULL

  UNION ALL

  SELECT
    'trade_elements.tax_id',
    element.id::bigint,
    element.company_id::bigint,
    element.id::bigint,
    element.tax_id::bigint,
    tax.company_id::bigint,
    CASE
      WHEN tax.id IS NULL THEN 'missing_parent'
      WHEN element.company_id IS NULL AND tax.company_id IS NULL THEN 'both_global'
      WHEN element.company_id IS NULL THEN 'unscoped_child'
      WHEN tax.company_id IS NULL THEN 'global_parent'
      WHEN tax.company_id = element.company_id THEN 'same_company'
      ELSE 'different_company'
    END
  FROM public.trade_elements AS element
  LEFT JOIN public.tax_rates AS tax ON tax.id = element.tax_id
  WHERE element.tax_id IS NOT NULL
)
SELECT
  CASE
    WHEN line.relationship = 'business_voucher_lines.tax_id'
      THEN 'voucher_line_tax_reference_to_trade_element_scope_case'
    ELSE 'trade_element_category_and_tax_review_overlap'
  END AS overlap_type,
  line.child_id AS first_child_id,
  line.child_company_id AS first_child_company_id,
  line.related_trade_element_id,
  line.parent_id AS first_parent_id,
  line.parent_company_id AS first_parent_company_id,
  element_case.relationship AS related_relationship,
  element_case.parent_id AS related_parent_id,
  element_case.parent_company_id AS related_parent_company_id,
  count(*) OVER (
    PARTITION BY CASE
      WHEN line.relationship = 'business_voucher_lines.tax_id'
        THEN 'voucher_line_tax_reference_to_trade_element_scope_case'
      ELSE 'trade_element_category_and_tax_review_overlap'
    END
  ) AS rows_in_overlap_class
FROM cases AS line
JOIN cases AS element_case
  ON element_case.related_trade_element_id = line.related_trade_element_id
WHERE line.scope_status NOT IN ('same_company', 'both_global')
  AND element_case.scope_status NOT IN ('same_company', 'both_global')
  AND line.relationship <> element_case.relationship
ORDER BY overlap_type, first_child_id, related_relationship;

SELECT table_name,
       column_name,
       data_type,
       udt_name,
       is_nullable
FROM information_schema.columns
WHERE table_schema = 'public'
  AND table_name IN (
    'activity_logs',
    'business_voucher_lines',
    'business_voucher_payments',
    'business_vouchers',
    'company_admin_login_history',
    'company_admins',
    'company_branches',
    'password_reset_tokens',
    'persons',
    'roles',
    'settings_audit_logs',
    'stores',
    'tax_rates',
    'trade_element_categories',
    'trade_element_opening_balances',
    'trade_elements',
    'units_of_measure',
    'user_roles',
    'user_sessions',
    'users'
  )
  AND column_name IN (
    'id',
    'company_id',
    'user_id',
    'role_id',
    'company_admin_id',
    'trade_element_id',
    'store_id',
    'tax_id',
    'uom_id',
    'voucher_id',
    'created_by',
    'prepared_by',
    'approved_by',
    'from_store_id',
    'to_store_id',
    'related_voucher_id',
    'branch_id',
    'manager_person_id',
    'parent_category_id',
    'category_id',
    'updated_by'
  )
ORDER BY table_name, column_name;

SELECT source.relname AS source_table,
       constraint_row.conname AS constraint_name,
       target.relname AS target_table,
       pg_get_constraintdef(constraint_row.oid, true) AS definition,
       CASE constraint_row.confdeltype
         WHEN 'a' THEN 'NO ACTION'
         WHEN 'r' THEN 'RESTRICT'
         WHEN 'c' THEN 'CASCADE'
         WHEN 'n' THEN 'SET NULL'
         WHEN 'd' THEN 'SET DEFAULT'
       END AS on_delete,
       CASE constraint_row.confupdtype
         WHEN 'a' THEN 'NO ACTION'
         WHEN 'r' THEN 'RESTRICT'
         WHEN 'c' THEN 'CASCADE'
         WHEN 'n' THEN 'SET NULL'
         WHEN 'd' THEN 'SET DEFAULT'
       END AS on_update,
       constraint_row.convalidated AS validated
FROM pg_constraint AS constraint_row
JOIN pg_class AS source ON source.oid = constraint_row.conrelid
JOIN pg_class AS target ON target.oid = constraint_row.confrelid
JOIN pg_namespace AS source_schema ON source_schema.oid = source.relnamespace
WHERE constraint_row.contype = 'f'
  AND source_schema.nspname = 'public'
  AND source.relname IN (
    'activity_logs',
    'business_voucher_lines',
    'business_voucher_payments',
    'business_vouchers',
    'company_admin_login_history',
    'password_reset_tokens',
    'settings_audit_logs',
    'stores',
    'tax_rates',
    'trade_element_categories',
    'trade_element_opening_balances',
    'trade_elements',
    'user_roles',
    'user_sessions'
  )
ORDER BY source.relname, constraint_row.conname;

SELECT tablename,
       indexname,
       indexdef
FROM pg_indexes
WHERE schemaname = 'public'
  AND tablename IN (
    'activity_logs',
    'business_voucher_lines',
    'business_voucher_payments',
    'business_vouchers',
    'company_admin_login_history',
    'company_admins',
    'company_branches',
    'password_reset_tokens',
    'persons',
    'roles',
    'settings_audit_logs',
    'stores',
    'tax_rates',
    'trade_element_categories',
    'trade_element_opening_balances',
    'trade_elements',
    'units_of_measure',
    'user_roles',
    'user_sessions',
    'users'
  )
ORDER BY tablename, indexname;

COMMIT;

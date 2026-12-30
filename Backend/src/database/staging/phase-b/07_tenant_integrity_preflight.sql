-- REVIEW ONLY. Read-only diagnostics for retained tenant-local composite FKs.
-- Global tax/category references are classified separately by
-- 10_blocker_diagnostics.sql and are not same-company-only FK candidates.
-- Run as the verified staging owner role so legacy-user and audit joins remain
-- inspectable without adding those SELECT grants to the runtime role.

BEGIN READ ONLY;

WITH checks AS (
  SELECT 'activity_logs.user_id -> company_admins' AS relationship,
         count(*) AS mismatches
  FROM public.activity_logs s
  LEFT JOIN public.company_admins t
    ON t.id = s.user_id AND t.company_id = s.company_id
  WHERE s.user_id IS NOT NULL AND t.id IS NULL
  UNION ALL
  SELECT 'business_voucher_lines.trade_element_id -> trade_elements',
         count(*)
  FROM public.business_voucher_lines s
  LEFT JOIN public.trade_elements t
    ON t.id = s.trade_element_id AND t.company_id = s.company_id
  WHERE s.trade_element_id IS NOT NULL AND t.id IS NULL
  UNION ALL
  SELECT 'business_voucher_lines.store_id -> stores', count(*)
  FROM public.business_voucher_lines s
  LEFT JOIN public.stores t
    ON t.id = s.store_id AND t.company_id = s.company_id
  WHERE s.store_id IS NOT NULL AND t.id IS NULL
  UNION ALL
  SELECT 'business_voucher_lines.uom_id -> units_of_measure', count(*)
  FROM public.business_voucher_lines s
  LEFT JOIN public.units_of_measure t
    ON t.id = s.uom_id AND t.company_id = s.company_id
  WHERE s.uom_id IS NOT NULL AND t.id IS NULL
  UNION ALL
  SELECT 'business_voucher_lines.voucher_id -> business_vouchers',
         count(*)
  FROM public.business_voucher_lines s
  LEFT JOIN public.business_vouchers t
    ON t.id = s.voucher_id AND t.company_id = s.company_id
  WHERE s.voucher_id IS NOT NULL AND t.id IS NULL
  UNION ALL
  SELECT 'business_voucher_payments.created_by -> company_admins',
         count(*)
  FROM public.business_voucher_payments s
  LEFT JOIN public.company_admins t
    ON t.id = s.created_by AND t.company_id = s.company_id
  WHERE s.created_by IS NOT NULL AND t.id IS NULL
  UNION ALL
  SELECT 'business_vouchers.from_store_id -> stores', count(*)
  FROM public.business_vouchers s
  LEFT JOIN public.stores t
    ON t.id = s.from_store_id AND t.company_id = s.company_id
  WHERE s.from_store_id IS NOT NULL AND t.id IS NULL
  UNION ALL
  SELECT 'business_vouchers.to_store_id -> stores', count(*)
  FROM public.business_vouchers s
  LEFT JOIN public.stores t
    ON t.id = s.to_store_id AND t.company_id = s.company_id
  WHERE s.to_store_id IS NOT NULL AND t.id IS NULL
  UNION ALL
  SELECT 'business_vouchers.store_id -> stores', count(*)
  FROM public.business_vouchers s
  LEFT JOIN public.stores t
    ON t.id = s.store_id AND t.company_id = s.company_id
  WHERE s.store_id IS NOT NULL AND t.id IS NULL
  UNION ALL
  SELECT 'business_vouchers.related_voucher_id -> business_vouchers',
         count(*)
  FROM public.business_vouchers s
  LEFT JOIN public.business_vouchers t
    ON t.id = s.related_voucher_id AND t.company_id = s.company_id
  WHERE s.related_voucher_id IS NOT NULL AND t.id IS NULL
  UNION ALL
  SELECT 'company_admin_login_history.company_admin_id -> company_admins',
         count(*)
  FROM public.company_admin_login_history s
  LEFT JOIN public.company_admins t
    ON t.id = s.company_admin_id AND t.company_id = s.company_id
  WHERE s.company_admin_id IS NOT NULL
    AND s.company_id IS NOT NULL
    AND t.id IS NULL
  UNION ALL
  SELECT 'password_reset_tokens.user_id -> company_admins', count(*)
  FROM public.password_reset_tokens s
  LEFT JOIN public.company_admins t
    ON t.id = s.user_id AND t.company_id = s.company_id
  WHERE s.user_id IS NOT NULL AND t.id IS NULL
  UNION ALL
  SELECT 'stores.branch_id -> company_branches', count(*)
  FROM public.stores s
  LEFT JOIN public.company_branches t
    ON t.id = s.branch_id AND t.company_id = s.company_id
  WHERE s.branch_id IS NOT NULL AND t.id IS NULL
  UNION ALL
  SELECT 'stores.manager_person_id -> persons', count(*)
  FROM public.stores s
  LEFT JOIN public.persons t
    ON t.id = s.manager_person_id AND t.company_id = s.company_id
  WHERE s.manager_person_id IS NOT NULL AND t.id IS NULL
  UNION ALL
  SELECT 'trade_element_opening_balances.trade_element_id -> trade_elements',
         count(*)
  FROM public.trade_element_opening_balances s
  LEFT JOIN public.trade_elements t
    ON t.id = s.trade_element_id AND t.company_id = s.company_id
  WHERE s.trade_element_id IS NOT NULL AND t.id IS NULL
  UNION ALL
  SELECT 'trade_element_opening_balances.store_id -> stores', count(*)
  FROM public.trade_element_opening_balances s
  LEFT JOIN public.stores t
    ON t.id = s.store_id AND t.company_id = s.company_id
  WHERE s.store_id IS NOT NULL AND t.id IS NULL
  UNION ALL
  SELECT 'trade_element_opening_balances.created_by -> company_admins',
         count(*)
  FROM public.trade_element_opening_balances s
  LEFT JOIN public.company_admins t
    ON t.id = s.created_by AND t.company_id = s.company_id
  WHERE s.created_by IS NOT NULL AND t.id IS NULL
  UNION ALL
  SELECT 'trade_elements.created_by -> company_admins', count(*)
  FROM public.trade_elements s
  LEFT JOIN public.company_admins t
    ON t.id = s.created_by AND t.company_id = s.company_id
  WHERE s.created_by IS NOT NULL AND t.id IS NULL
  UNION ALL
  SELECT 'trade_elements.uom_id -> units_of_measure', count(*)
  FROM public.trade_elements s
  LEFT JOIN public.units_of_measure t
    ON t.id = s.uom_id AND t.company_id = s.company_id
  WHERE s.uom_id IS NOT NULL AND t.id IS NULL
  UNION ALL
  SELECT 'trade_elements.updated_by -> company_admins', count(*)
  FROM public.trade_elements s
  LEFT JOIN public.company_admins t
    ON t.id = s.updated_by AND t.company_id = s.company_id
  WHERE s.updated_by IS NOT NULL AND t.id IS NULL
  UNION ALL
  SELECT 'user_roles.role_id -> roles', count(*)
  FROM public.user_roles s
  LEFT JOIN public.roles t
    ON t.id = s.role_id AND t.company_id = s.company_id
  WHERE s.role_id IS NOT NULL AND t.id IS NULL
  UNION ALL
  SELECT 'user_roles.user_id -> company_admins', count(*)
  FROM public.user_roles s
  LEFT JOIN public.company_admins t
    ON t.id = s.user_id AND t.company_id = s.company_id
  WHERE s.user_id IS NOT NULL AND t.id IS NULL
  UNION ALL
  SELECT 'user_sessions.user_id -> company_admins', count(*)
  FROM public.user_sessions s
  LEFT JOIN public.company_admins t
    ON t.id = s.user_id AND t.company_id = s.company_id
  WHERE s.user_id IS NOT NULL AND t.id IS NULL
  UNION ALL
  SELECT 'settings_audit_logs.user_id -> company_admins', count(*)
  FROM public.settings_audit_logs s
  LEFT JOIN public.company_admins t
    ON t.id = s.user_id AND t.company_id = s.company_id
  WHERE s.user_id IS NOT NULL AND t.id IS NULL
)
SELECT relationship, mismatches
FROM checks
ORDER BY relationship;

COMMIT;

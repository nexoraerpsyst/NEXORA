WITH modules(module_name) AS (
  VALUES
    ('dashboard'),
    ('calendar'),
    ('security'),
    ('activity-log'),
    ('settings'),
    ('settings-general-settings'),
    ('settings-security-user-management'),
    ('settings-roles-permissions'),
    ('settings-department-management'),
    ('settings-system-licence-subscription'),
    ('settings-company-preferences'),
    ('settings-notification-settings'),
    ('settings-backup-restore'),
    ('settings-audit-logs'),
    ('settings-system-information'),
    ('messages'),
    ('notifications'),
    ('backup'),
    ('employee'),
    ('misc-cart'),
    ('employee-categories'),
    ('misc-countries-languages'),
    ('misc-currency'),
    ('misc-voucher'),
    ('misc-activity'),
    ('misc-payment-methods'),
    ('misc-inquiry-gender'),
    ('misc-inquiry-employee-identification'),
    ('misc-inquiry-personal-identification-type'),
    ('misc-inquiry-religion'),
    ('misc-inquiry-business-type'),
    ('misc-inquiry-organization-identification-type'),
    ('misc-inquiry-organization-unit-type'),
    ('misc-store'),
    ('misc-unit-of-measurement'),
    ('opening-balance'),
    ('item'),
    ('product'),
    ('service'),
    ('business-entities-persons'),
    ('business-entities-organizations'),
    ('customer'),
    ('supplier'),
    ('cash-sales'),
    ('credit-sales'),
    ('sales-return'),
    ('purchase-order'),
    ('goods-receiving'),
    ('store-request'),
    ('store-issue'),
    ('store-transfer'),
    ('store-return'),
    ('stock-adjustment'),
    ('item-consumption'),
    ('voucher'),
    ('report-executive-dashboard'),
    ('report-consolidated-business-performance'),
    ('report-financial-position'),
    ('report-inventory-stock')
),
actions(action_name) AS (
  VALUES
    ('view'),
    ('create'),
    ('edit'),
    ('delete'),
    ('approve'),
    ('post'),
    ('reject'),
    ('print'),
    ('export'),
    ('manage'),
    ('configure')
),
approved_permissions AS (
  SELECT modules.module_name, actions.action_name
  FROM modules
  CROSS JOIN actions
  WHERE
    (modules.module_name IN ('dashboard', 'calendar', 'security')
      AND actions.action_name = 'view')
    OR (modules.module_name = 'voucher'
      AND actions.action_name IN ('view', 'create', 'edit', 'delete', 'approve', 'post'))
    OR modules.module_name NOT IN ('dashboard', 'calendar', 'security', 'voucher')
)
INSERT INTO public.permissions (
  permission_code, permission_name, module_name, description
)
SELECT
  module_name || ':' || action_name,
  INITCAP(REPLACE(module_name, '-', ' ')) || ' ' || INITCAP(action_name),
  module_name,
  'Allows ' || action_name || ' access to the ' || REPLACE(module_name, '-', ' ') || ' module'
FROM approved_permissions
ON CONFLICT (permission_code) DO NOTHING;

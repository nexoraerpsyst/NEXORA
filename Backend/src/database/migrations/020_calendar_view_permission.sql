INSERT INTO public.permissions (
  permission_code, permission_name, module_name, description
)
VALUES (
  'calendar:view',
  'View calendar',
  'calendar',
  'View the company calendar'
)
ON CONFLICT (permission_code) DO NOTHING;

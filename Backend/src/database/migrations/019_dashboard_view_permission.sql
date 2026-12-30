INSERT INTO public.permissions (
  permission_code, permission_name, module_name, description
)
VALUES (
  'dashboard:view',
  'View dashboard',
  'dashboard',
  'View the company business dashboard'
)
ON CONFLICT (permission_code) DO NOTHING;

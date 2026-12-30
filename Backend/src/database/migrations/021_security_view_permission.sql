INSERT INTO public.permissions (
  permission_code, permission_name, module_name, description
)
VALUES (
  'security:view',
  'View account security',
  'security',
  'View the company account security page'
)
ON CONFLICT (permission_code) DO NOTHING;

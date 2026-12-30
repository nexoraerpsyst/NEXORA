INSERT INTO public.permissions (
  permission_code, permission_name, module_name, description
)
VALUES (
  'settings-roles-permissions:delegate',
  'Delegate role permissions',
  'settings-roles-permissions',
  'Grant company roles permissions within the actor''s effective permission ceiling'
)
ON CONFLICT (permission_code) DO NOTHING;

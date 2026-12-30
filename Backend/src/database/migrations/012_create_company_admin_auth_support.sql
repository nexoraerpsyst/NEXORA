DO $$
DECLARE
  company_admin_id_type TEXT;
BEGIN
  SELECT format_type(attribute.atttypid, attribute.atttypmod)
  INTO company_admin_id_type
  FROM pg_attribute attribute
  WHERE attribute.attrelid = 'public.company_admins'::regclass
    AND attribute.attname = 'id'
    AND NOT attribute.attisdropped;

  IF company_admin_id_type IS NULL THEN
    RAISE EXCEPTION 'public.company_admins.id is required before auth support can be installed';
  END IF;

  EXECUTE format(
    'CREATE TABLE IF NOT EXISTS public.company_admin_sessions (
      id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      company_admin_id %s NOT NULL REFERENCES public.company_admins(id) ON DELETE CASCADE,
      refresh_token_hash TEXT NOT NULL UNIQUE,
      expires_at TIMESTAMPTZ NOT NULL,
      revoked_at TIMESTAMPTZ,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )',
    company_admin_id_type
  );

  EXECUTE format(
    'CREATE TABLE IF NOT EXISTS public.company_admin_password_reset_tokens (
      id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      company_admin_id %s NOT NULL REFERENCES public.company_admins(id) ON DELETE CASCADE,
      token_hash TEXT NOT NULL UNIQUE,
      expires_at TIMESTAMPTZ NOT NULL,
      used_at TIMESTAMPTZ,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )',
    company_admin_id_type
  );
END $$;

CREATE INDEX IF NOT EXISTS idx_company_admin_sessions_admin
  ON public.company_admin_sessions(company_admin_id, revoked_at);

CREATE INDEX IF NOT EXISTS idx_company_admin_password_reset_tokens_admin
  ON public.company_admin_password_reset_tokens(company_admin_id, used_at);

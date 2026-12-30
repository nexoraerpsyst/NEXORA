DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM information_schema.columns
    WHERE table_schema = 'public'
      AND table_name = 'company_admins'
      AND column_name = 'full_name'
  ) THEN
    IF EXISTS (SELECT 1 FROM company_admins) THEN
      RAISE EXCEPTION 'company_admins.full_name requires a data backfill before applying this migration';
    END IF;
    ALTER TABLE company_admins ADD COLUMN full_name VARCHAR(150) NOT NULL;
  END IF;
END;
$$;

ALTER TABLE company_admins
  ADD COLUMN IF NOT EXISTS phone_number VARCHAR(30),
  ADD COLUMN IF NOT EXISTS role VARCHAR(50) NOT NULL DEFAULT 'COMPANY_SYSTEM_ADMIN';

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conname = 'company_admins_role_check'
      AND conrelid = 'public.company_admins'::regclass
  ) THEN
    ALTER TABLE company_admins
      ADD CONSTRAINT company_admins_role_check
      CHECK (role = 'COMPANY_SYSTEM_ADMIN');
  END IF;
END;
$$;

CREATE UNIQUE INDEX IF NOT EXISTS company_admins_company_lower_username_key
  ON company_admins (company_id, LOWER(BTRIM(username)));

CREATE UNIQUE INDEX IF NOT EXISTS company_admins_company_lower_email_key
  ON company_admins (company_id, LOWER(BTRIM(email)));

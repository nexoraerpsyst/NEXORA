CREATE TABLE IF NOT EXISTS persons (
  id BIGSERIAL PRIMARY KEY,
  company_id BIGINT NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  person_code VARCHAR(50),
  person_name VARCHAR(150) NOT NULL,
  phone VARCHAR(30),
  email VARCHAR(150),
  status VARCHAR(20) NOT NULL DEFAULT 'ACTIVE'
    CHECK (status IN ('ACTIVE', 'INACTIVE')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT uq_person_company_code UNIQUE (company_id, person_code),
  CONSTRAINT uq_person_id_company UNIQUE (id, company_id)
);

INSERT INTO persons (
  company_id, person_code, person_name, phone, email, status
)
SELECT
  admin.company_id,
  'EMP-' || company.company_code || '-' ||
    LPAD(
      ROW_NUMBER() OVER (
        PARTITION BY admin.company_id
        ORDER BY admin.created_at, admin.id
      )::text,
      5,
      '0'
    ),
  admin.full_name,
  admin.phone_number,
  admin.email,
  CASE WHEN admin.account_status = 'ACTIVE' THEN 'ACTIVE' ELSE 'INACTIVE' END
FROM company_admins admin
JOIN companies company ON company.id = admin.company_id
WHERE NOT EXISTS (
  SELECT 1
  FROM persons person
  WHERE person.company_id = admin.company_id
    AND LOWER(BTRIM(person.person_name)) = LOWER(BTRIM(admin.full_name))
);

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conname = 'fk_store_manager'
      AND conrelid = 'stores'::regclass
  ) THEN
    ALTER TABLE stores
      ADD CONSTRAINT fk_store_manager
      FOREIGN KEY (manager_person_id)
      REFERENCES persons(id)
      ON DELETE SET NULL;
  END IF;
END $$;

CREATE TABLE IF NOT EXISTS store_code_sequences (
  company_id BIGINT PRIMARY KEY REFERENCES companies(id) ON DELETE CASCADE,
  last_number BIGINT NOT NULL DEFAULT 0,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

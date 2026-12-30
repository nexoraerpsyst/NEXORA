ALTER TABLE persons
  ADD COLUMN IF NOT EXISTS first_name VARCHAR(100),
  ADD COLUMN IF NOT EXISTS middle_name VARCHAR(100),
  ADD COLUMN IF NOT EXISTS last_name VARCHAR(100),
  ADD COLUMN IF NOT EXISTS gender VARCHAR(30),
  ADD COLUMN IF NOT EXISTS date_of_birth DATE,
  ADD COLUMN IF NOT EXISTS alternative_phone VARCHAR(30),
  ADD COLUMN IF NOT EXISTS tin_number VARCHAR(100),
  ADD COLUMN IF NOT EXISTS country VARCHAR(100),
  ADD COLUMN IF NOT EXISTS region VARCHAR(100),
  ADD COLUMN IF NOT EXISTS city VARCHAR(100),
  ADD COLUMN IF NOT EXISTS sub_city VARCHAR(100),
  ADD COLUMN IF NOT EXISTS woreda VARCHAR(100),
  ADD COLUMN IF NOT EXISTS address TEXT,
  ADD COLUMN IF NOT EXISTS photo_url TEXT,
  ADD COLUMN IF NOT EXISTS notes TEXT;

CREATE TABLE IF NOT EXISTS business_entity_code_sequences (
  company_id BIGINT NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  entity_type VARCHAR(20) NOT NULL
    CHECK (entity_type IN ('PERSON', 'ORGANIZATION')),
  role_type VARCHAR(20) NOT NULL,
  last_number BIGINT NOT NULL DEFAULT 0 CHECK (last_number >= 0),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (company_id, entity_type, role_type),
  CHECK (
    (entity_type = 'PERSON' AND role_type IN ('EMPLOYEE', 'CUSTOMER', 'SUPPLIER'))
    OR (entity_type = 'ORGANIZATION' AND role_type IN ('CUSTOMER', 'SUPPLIER'))
  )
);

CREATE TABLE IF NOT EXISTS employee_category_sequences (
  company_id BIGINT PRIMARY KEY REFERENCES companies(id) ON DELETE CASCADE,
  last_number BIGINT NOT NULL DEFAULT 0 CHECK (last_number >= 0),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE UNIQUE INDEX IF NOT EXISTS employee_categories_company_name_unique
  ON employee_categories (company_id, LOWER(BTRIM(category_name)));

CREATE INDEX IF NOT EXISTS idx_persons_company_status_name
  ON persons (company_id, status, person_name);
CREATE INDEX IF NOT EXISTS idx_person_business_roles_company_role_status
  ON person_business_roles (company_id, role_type, status, person_id);
CREATE INDEX IF NOT EXISTS idx_organizations_company_status_name
  ON organizations (company_id, status, organization_name);
CREATE INDEX IF NOT EXISTS idx_organization_business_roles_company_role_status
  ON organization_business_roles (company_id, role_type, status, organization_id);
CREATE INDEX IF NOT EXISTS idx_employee_categories_company_status
  ON employee_categories (company_id, status);

INSERT INTO person_business_roles (
  company_id, person_id, role_type, role_code, status
)
SELECT person.company_id, person.id, 'EMPLOYEE', person.person_code, person.status
FROM persons person
JOIN companies company ON company.id = person.company_id
WHERE person.person_code ~ ('^EMP-' || company.company_code || '-[0-9]{5}$')
ON CONFLICT (person_id, role_type) DO NOTHING;

INSERT INTO business_entity_code_sequences (
  company_id, entity_type, role_type, last_number
)
SELECT codes.company_id, codes.entity_type, codes.role_type, MAX(codes.code_number)
FROM (
  SELECT company_id, 'PERSON' AS entity_type, role_type,
         substring(role_code FROM '([0-9]{5})$')::BIGINT AS code_number
  FROM person_business_roles
  WHERE role_code ~ '-[0-9]{5}$'
  UNION ALL
  SELECT company_id, 'ORGANIZATION', role_type,
         substring(role_code FROM '([0-9]{5})$')::BIGINT
  FROM organization_business_roles
  WHERE role_code ~ '-[0-9]{5}$'
  UNION ALL
  SELECT person.company_id, 'PERSON', 'EMPLOYEE',
         substring(person.person_code FROM '([0-9]{5})$')::BIGINT
  FROM persons person
  JOIN companies company ON company.id = person.company_id
  WHERE person.person_code ~ ('^EMP-' || company.company_code || '-[0-9]{5}$')
) codes
GROUP BY codes.company_id, codes.entity_type, codes.role_type
ON CONFLICT (company_id, entity_type, role_type) DO UPDATE
SET last_number = GREATEST(
      business_entity_code_sequences.last_number,
      EXCLUDED.last_number
    ),
    updated_at = NOW();

INSERT INTO employee_category_sequences (company_id, last_number)
SELECT category.company_id,
       COALESCE(MAX(substring(category.category_code FROM '([0-9]+)$')::BIGINT), 0)
FROM employee_categories category
WHERE category.category_code ~ '[0-9]+$'
GROUP BY category.company_id
ON CONFLICT (company_id) DO UPDATE
SET last_number = GREATEST(
      employee_category_sequences.last_number,
      EXCLUDED.last_number
    ),
    updated_at = NOW();

DO $$
DECLARE
  company_row RECORD;
  default_category_name TEXT;
  next_number BIGINT;
BEGIN
  FOR company_row IN
    SELECT id, company_code FROM companies ORDER BY id
  LOOP
    INSERT INTO employee_category_sequences (company_id, last_number)
    VALUES (company_row.id, 0)
    ON CONFLICT (company_id) DO NOTHING;

    FOREACH default_category_name IN ARRAY ARRAY[
      'Full-Time Employee',
      'Part-Time Employee',
      'Contract',
      'Temporary',
      'Permanent'
    ]
    LOOP
      IF NOT EXISTS (
        SELECT 1 FROM employee_categories
        WHERE company_id = company_row.id
          AND LOWER(BTRIM(employee_categories.category_name)) =
              LOWER(BTRIM(default_category_name))
      ) THEN
        UPDATE employee_category_sequences
        SET last_number = last_number + 1, updated_at = NOW()
        WHERE company_id = company_row.id
        RETURNING last_number INTO next_number;

        INSERT INTO employee_categories (
          company_id, category_code, category_name, description, status
        )
        VALUES (
          company_row.id,
          'EC-' || company_row.company_code || '-' || LPAD(next_number::TEXT, 5, '0'),
          default_category_name,
          '',
          'ACTIVE'
        )
        ON CONFLICT DO NOTHING;
      END IF;
    END LOOP;
  END LOOP;
END $$;

CREATE INDEX IF NOT EXISTS idx_employee_details_company_category
  ON employee_details (company_id, employee_category_id);

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'fk_company_admin_employee'
      AND conrelid = 'company_admins'::regclass
  ) THEN
    ALTER TABLE company_admins
      ADD CONSTRAINT fk_company_admin_employee
      FOREIGN KEY (employee_id, company_id)
      REFERENCES persons(id, company_id)
      ON DELETE RESTRICT;
  END IF;
END $$;

CREATE TABLE IF NOT EXISTS business_entity_categories (
  id BIGSERIAL PRIMARY KEY,
  company_id BIGINT NOT NULL REFERENCES companies(id) ON DELETE RESTRICT,
  category_code VARCHAR(50) NOT NULL,
  category_name VARCHAR(150) NOT NULL,
  entity_type VARCHAR(20) NOT NULL
    CHECK (entity_type IN ('PERSON', 'ORGANIZATION')),
  parent_category_id BIGINT,
  description TEXT,
  status VARCHAR(20) NOT NULL DEFAULT 'ACTIVE'
    CHECK (status IN ('ACTIVE', 'INACTIVE')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT business_entity_categories_company_code_unique
    UNIQUE (company_id, category_code)
);

CREATE UNIQUE INDEX IF NOT EXISTS business_entity_categories_company_name_unique
  ON business_entity_categories (
    company_id,
    entity_type,
    LOWER(BTRIM(category_name))
  );
CREATE UNIQUE INDEX IF NOT EXISTS business_entity_categories_company_entity_unique
  ON business_entity_categories (company_id, entity_type, id);
CREATE INDEX IF NOT EXISTS idx_business_entity_categories_company
  ON business_entity_categories(company_id, entity_type, status);
CREATE INDEX IF NOT EXISTS idx_business_entity_categories_parent
  ON business_entity_categories(company_id, parent_category_id);

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'business_entity_categories_parent_company_fk'
      AND conrelid = 'business_entity_categories'::regclass
  ) THEN
    ALTER TABLE business_entity_categories
      ADD CONSTRAINT business_entity_categories_parent_company_fk
      FOREIGN KEY (company_id, entity_type, parent_category_id)
      REFERENCES business_entity_categories(company_id, entity_type, id)
      ON DELETE RESTRICT;
  END IF;
END $$;

CREATE TABLE IF NOT EXISTS business_entity_category_sequences (
  company_id BIGINT PRIMARY KEY REFERENCES companies(id) ON DELETE CASCADE,
  last_number BIGINT NOT NULL DEFAULT 0 CHECK (last_number >= 0),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

INSERT INTO business_entity_category_sequences (company_id, last_number)
SELECT category.company_id,
       COALESCE(MAX(SUBSTRING(category.category_code FROM '([0-9]{5})$')::BIGINT), 0)
FROM business_entity_categories category
WHERE category.category_code ~ '[0-9]{5}$'
GROUP BY category.company_id
ON CONFLICT (company_id) DO UPDATE
SET last_number = GREATEST(
      business_entity_category_sequences.last_number,
      EXCLUDED.last_number
    ),
    updated_at = NOW();

CREATE TABLE IF NOT EXISTS business_entity_category_assignments (
  id BIGSERIAL PRIMARY KEY,
  company_id BIGINT NOT NULL REFERENCES companies(id) ON DELETE RESTRICT,
  category_id BIGINT NOT NULL,
  entity_type VARCHAR(20) NOT NULL
    CHECK (entity_type IN ('PERSON', 'ORGANIZATION')),
  entity_id VARCHAR(255) NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT business_entity_category_assignment_unique
    UNIQUE (company_id, entity_type, entity_id)
);

CREATE INDEX IF NOT EXISTS idx_business_entity_category_assignments_category
  ON business_entity_category_assignments(company_id, category_id);

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'business_entity_category_assignments_category_company_fk'
      AND conrelid = 'business_entity_category_assignments'::regclass
  ) THEN
    ALTER TABLE business_entity_category_assignments
      ADD CONSTRAINT business_entity_category_assignments_category_company_fk
      FOREIGN KEY (company_id, entity_type, category_id)
      REFERENCES business_entity_categories(company_id, entity_type, id)
      ON DELETE RESTRICT;
  END IF;
END $$;

DO $$
DECLARE
  company_row RECORD;
  default_category TEXT;
  entity_kind TEXT;
  next_number BIGINT;
BEGIN
  FOR company_row IN
    SELECT id, company_code FROM companies ORDER BY id
  LOOP
    INSERT INTO business_entity_category_sequences (company_id, last_number)
    VALUES (company_row.id, 0)
    ON CONFLICT (company_id) DO NOTHING;

    FOREACH entity_kind IN ARRAY ARRAY['PERSON', 'ORGANIZATION']
    LOOP
      FOREACH default_category IN ARRAY CASE entity_kind
        WHEN 'PERSON' THEN ARRAY['Employee', 'Customer', 'Supplier']
        ELSE ARRAY['Company', 'Customer', 'Supplier']
      END
      LOOP
        IF NOT EXISTS (
          SELECT 1 FROM business_entity_categories category
          WHERE category.company_id = company_row.id
            AND category.entity_type = entity_kind
            AND LOWER(BTRIM(category.category_name)) =
                LOWER(BTRIM(default_category))
        ) THEN
          UPDATE business_entity_category_sequences
          SET last_number = last_number + 1, updated_at = NOW()
          WHERE company_id = company_row.id
          RETURNING last_number INTO next_number;

          INSERT INTO business_entity_categories (
            company_id, category_code, category_name, entity_type,
            parent_category_id, description, status
          )
          VALUES (
            company_row.id,
            'BEC-' || company_row.company_code || '-' || LPAD(next_number::TEXT, 5, '0'),
            default_category,
            entity_kind,
            NULL,
            '',
            'ACTIVE'
          )
          ON CONFLICT DO NOTHING;
        END IF;
      END LOOP;
    END LOOP;
  END LOOP;
END $$;

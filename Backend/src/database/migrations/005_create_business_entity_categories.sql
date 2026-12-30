CREATE TABLE IF NOT EXISTS business_entity_categories (
  id BIGSERIAL PRIMARY KEY,
  company_id BIGINT NOT NULL REFERENCES companies(id) ON DELETE RESTRICT,
  category_code VARCHAR(50) NOT NULL,
  category_name VARCHAR(150) NOT NULL,
  entity_type VARCHAR(20) NOT NULL,
  parent_category_id BIGINT REFERENCES business_entity_categories(id) ON DELETE RESTRICT,
  description TEXT,
  status VARCHAR(20) NOT NULL DEFAULT 'ACTIVE',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT business_entity_categories_entity_type_check
    CHECK (entity_type IN ('PERSON', 'ORGANIZATION')),
  CONSTRAINT business_entity_categories_status_check
    CHECK (status IN ('ACTIVE', 'INACTIVE')),
  CONSTRAINT business_entity_categories_company_code_unique
    UNIQUE (company_id, category_code)
);

ALTER TABLE business_entity_categories
  ADD COLUMN IF NOT EXISTS entity_type VARCHAR(20),
  ADD COLUMN IF NOT EXISTS parent_category_id BIGINT,
  ADD COLUMN IF NOT EXISTS description TEXT;

UPDATE business_entity_categories
SET entity_type = CASE
  WHEN UPPER(COALESCE(category_type, '')) IN ('PERSON', 'PERSONAL') THEN 'PERSON'
  WHEN UPPER(COALESCE(category_type, '')) IN ('ORGANIZATION', 'ORGANISATION') THEN 'ORGANIZATION'
  ELSE 'PERSON'
END
WHERE entity_type IS NULL;

ALTER TABLE business_entity_categories
  ALTER COLUMN entity_type SET NOT NULL,
  ADD COLUMN IF NOT EXISTS status VARCHAR(20);

UPDATE business_entity_categories
SET status = CASE WHEN UPPER(COALESCE(status, '')) = 'INACTIVE' THEN 'INACTIVE' ELSE 'ACTIVE' END
WHERE status IS NULL OR status NOT IN ('ACTIVE', 'INACTIVE');

ALTER TABLE business_entity_categories
  ALTER COLUMN status SET NOT NULL,
  ALTER COLUMN status SET DEFAULT 'ACTIVE';

CREATE UNIQUE INDEX IF NOT EXISTS business_entity_categories_company_name_unique
  ON business_entity_categories (
    company_id,
    entity_type,
    LOWER(BTRIM(category_name))
  );

CREATE TABLE IF NOT EXISTS business_entity_category_sequences (
  company_id BIGINT PRIMARY KEY REFERENCES companies(id) ON DELETE CASCADE,
  last_number BIGINT NOT NULL DEFAULT 0,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS business_entity_category_assignments (
  id BIGSERIAL PRIMARY KEY,
  company_id BIGINT NOT NULL REFERENCES companies(id) ON DELETE RESTRICT,
  category_id BIGINT NOT NULL REFERENCES business_entity_categories(id) ON DELETE RESTRICT,
  entity_type VARCHAR(20) NOT NULL,
  entity_id VARCHAR(255) NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (company_id, entity_type, entity_id)
);

CREATE INDEX IF NOT EXISTS idx_business_entity_categories_company
  ON business_entity_categories(company_id, entity_type, status);
CREATE INDEX IF NOT EXISTS idx_business_entity_categories_parent
  ON business_entity_categories(parent_category_id);
CREATE INDEX IF NOT EXISTS idx_business_entity_category_assignments_category
  ON business_entity_category_assignments(company_id, category_id);

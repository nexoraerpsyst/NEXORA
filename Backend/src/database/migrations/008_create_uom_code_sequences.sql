CREATE TABLE IF NOT EXISTS uom_code_sequences (
  company_id BIGINT PRIMARY KEY REFERENCES companies(id) ON DELETE CASCADE,
  last_number BIGINT NOT NULL DEFAULT 0 CHECK (last_number >= 0),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

INSERT INTO uom_code_sequences (company_id, last_number)
SELECT
  company_id,
  MAX(((regexp_match(uom_code, '^UOM-.*-([0-9]+)$'))[1])::BIGINT)
FROM units_of_measure
WHERE uom_code ~ '^UOM-.*-[0-9]+$'
GROUP BY company_id
ON CONFLICT (company_id) DO UPDATE
SET last_number = GREATEST(
  uom_code_sequences.last_number,
  EXCLUDED.last_number
),
updated_at = NOW();

CREATE INDEX IF NOT EXISTS idx_uom_company_created
  ON units_of_measure (company_id, created_at DESC, id DESC);

CREATE UNIQUE INDEX IF NOT EXISTS uq_persons_company_tin
  ON persons (company_id, LOWER(BTRIM(tin_number)))
  WHERE NULLIF(BTRIM(tin_number), '') IS NOT NULL;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid = 'public.trade_element_categories'::regclass
      AND contype = 'c'
      AND position('company_id' IN pg_get_constraintdef(oid)) > 0
      AND position('company_code' IN pg_get_constraintdef(oid)) > 0
  ) THEN
    ALTER TABLE public.trade_element_categories
      ADD CONSTRAINT trade_element_categories_scope_check
      CHECK ((company_id IS NULL) = (company_code IS NULL));
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid = 'public.trade_elements'::regclass
      AND contype = 'c'
      AND position('active' IN pg_get_constraintdef(oid)) > 0
      AND position('inactive' IN pg_get_constraintdef(oid)) > 0
      AND position('archived' IN pg_get_constraintdef(oid)) > 0
  ) THEN
    ALTER TABLE public.trade_elements
      ADD CONSTRAINT trade_elements_status_check
      CHECK (status IN ('active', 'inactive', 'archived'));
  END IF;
END $$;

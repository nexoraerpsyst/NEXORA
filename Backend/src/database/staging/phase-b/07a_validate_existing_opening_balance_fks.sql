-- REVIEW ONLY. Validates only the two pre-existing NOT VALID composite FKs.
-- Run after 07_tenant_integrity_preflight.sql reports zero for both
-- opening-balance element/store relationships. This file does not create,
-- replace, or change either constraint.

BEGIN;

ALTER TABLE public.trade_element_opening_balances
  VALIDATE CONSTRAINT trade_element_opening_balances_element_company_fk;
ALTER TABLE public.trade_element_opening_balances
  VALIDATE CONSTRAINT trade_element_opening_balances_store_company_fk;

COMMIT;

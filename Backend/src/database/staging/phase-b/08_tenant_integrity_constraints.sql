-- REVIEW ONLY. Additive tenant-local constraints for the live BIGINT schema.
-- Run only after 07_tenant_integrity_preflight.sql is clean and 11_supporting_indexes.sql
-- has successfully built the concurrent indexes. No historical migration
-- replay. Global tax/category and legacy users actor relationships are excluded.

BEGIN;

DO $$
BEGIN
  IF current_database() <> 'neondb' THEN
    RAISE EXCEPTION 'Unexpected database';
  END IF;

  IF EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conname IN (
      'uq_company_admins_company_id_id',
      'uq_company_branches_company_id_id',
      'fk_activity_logs_user_company',
      'fk_business_voucher_lines_element_company',
      'fk_business_voucher_lines_store_company',
      'fk_business_voucher_lines_uom_company',
      'fk_business_voucher_lines_voucher_company',
      'fk_business_voucher_payments_creator_company',
      'fk_business_vouchers_from_store_company',
      'fk_business_vouchers_to_store_company',
      'fk_business_vouchers_store_company',
      'fk_company_admin_login_history_admin_company',
      'fk_password_reset_tokens_user_company',
      'fk_stores_branch_company',
      'fk_stores_manager_company',
      'fk_trade_element_opening_balances_creator_company',
      'fk_trade_elements_creator_company',
      'fk_trade_elements_uom_company',
      'fk_trade_elements_updater_company',
      'fk_user_roles_role_company',
      'fk_user_roles_user_company',
      'fk_user_sessions_user_company',
      'fk_settings_audit_logs_user_company'
    )
  ) THEN
    RAISE EXCEPTION 'A proposed constraint name already exists; inspect before continuing';
  END IF;

  IF NOT EXISTS (
    SELECT 1
    FROM pg_class index_object
    JOIN pg_namespace index_schema ON index_schema.oid = index_object.relnamespace
    JOIN pg_index index_data ON index_data.indexrelid = index_object.oid
    JOIN pg_class table_object ON table_object.oid = index_data.indrelid
    JOIN pg_namespace table_schema ON table_schema.oid = table_object.relnamespace
    WHERE index_schema.nspname = 'public'
      AND table_schema.nspname = 'public'
      AND table_object.relname = 'company_admins'
      AND index_object.relname = 'uq_company_admins_company_id_id'
      AND index_data.indisunique
      AND index_data.indisvalid
      AND index_data.indisready
      AND pg_get_indexdef(index_object.oid) LIKE '%(company_id, id)'
  ) OR NOT EXISTS (
    SELECT 1
    FROM pg_class index_object
    JOIN pg_namespace index_schema ON index_schema.oid = index_object.relnamespace
    JOIN pg_index index_data ON index_data.indexrelid = index_object.oid
    JOIN pg_class table_object ON table_object.oid = index_data.indrelid
    JOIN pg_namespace table_schema ON table_schema.oid = table_object.relnamespace
    WHERE index_schema.nspname = 'public'
      AND table_schema.nspname = 'public'
      AND table_object.relname = 'company_branches'
      AND index_object.relname = 'uq_company_branches_company_id_id'
      AND index_data.indisunique
      AND index_data.indisvalid
      AND index_data.indisready
      AND pg_get_indexdef(index_object.oid) LIKE '%(company_id, id)'
  ) THEN
    RAISE EXCEPTION 'Required concurrent unique indexes are missing, invalid, or have the wrong key order';
  END IF;
END;
$$;

-- These indexes are prepared concurrently in 11_supporting_indexes.sql.
-- The reverse-order business_vouchers and trade_elements keys are reused.
ALTER TABLE public.company_admins
  ADD CONSTRAINT uq_company_admins_company_id_id
  UNIQUE USING INDEX uq_company_admins_company_id_id;
ALTER TABLE public.company_branches
  ADD CONSTRAINT uq_company_branches_company_id_id
  UNIQUE USING INDEX uq_company_branches_company_id_id;

-- Audit tables are owned by nexora_audit_owner. Grant REFERENCES only while
-- adding their company-admin relationships, then revoke it in this transaction.
GRANT REFERENCES ON TABLE public.company_admins TO nexora_audit_owner;
SET LOCAL ROLE nexora_audit_owner;
ALTER TABLE public.activity_logs
  ADD CONSTRAINT fk_activity_logs_user_company
  FOREIGN KEY (company_id, user_id)
  REFERENCES public.company_admins (company_id, id)
  ON DELETE SET NULL (user_id) NOT VALID;
ALTER TABLE public.settings_audit_logs
  ADD CONSTRAINT fk_settings_audit_logs_user_company
  FOREIGN KEY (company_id, user_id)
  REFERENCES public.company_admins (company_id, id)
  ON DELETE SET NULL (user_id) NOT VALID;
RESET ROLE;
REVOKE REFERENCES ON TABLE public.company_admins FROM nexora_audit_owner;

ALTER TABLE public.business_voucher_lines
  ADD CONSTRAINT fk_business_voucher_lines_element_company
  FOREIGN KEY (company_id, trade_element_id)
  REFERENCES public.trade_elements (company_id, id)
  NOT VALID;
ALTER TABLE public.business_voucher_lines
  ADD CONSTRAINT fk_business_voucher_lines_store_company
  FOREIGN KEY (store_id, company_id)
  REFERENCES public.stores (id, company_id)
  NOT VALID;
ALTER TABLE public.business_voucher_lines
  ADD CONSTRAINT fk_business_voucher_lines_uom_company
  FOREIGN KEY (uom_id, company_id)
  REFERENCES public.units_of_measure (id, company_id)
  NOT VALID;
ALTER TABLE public.business_voucher_lines
  ADD CONSTRAINT fk_business_voucher_lines_voucher_company
  FOREIGN KEY (company_id, voucher_id)
  REFERENCES public.business_vouchers (company_id, id)
  ON DELETE CASCADE NOT VALID;

ALTER TABLE public.business_voucher_payments
  ADD CONSTRAINT fk_business_voucher_payments_creator_company
  FOREIGN KEY (company_id, created_by)
  REFERENCES public.company_admins (company_id, id)
  NOT VALID;

ALTER TABLE public.business_vouchers
  ADD CONSTRAINT fk_business_vouchers_from_store_company
  FOREIGN KEY (from_store_id, company_id)
  REFERENCES public.stores (id, company_id)
  NOT VALID;
ALTER TABLE public.business_vouchers
  ADD CONSTRAINT fk_business_vouchers_to_store_company
  FOREIGN KEY (to_store_id, company_id)
  REFERENCES public.stores (id, company_id)
  NOT VALID;
ALTER TABLE public.business_vouchers
  ADD CONSTRAINT fk_business_vouchers_store_company
  FOREIGN KEY (store_id, company_id)
  REFERENCES public.stores (id, company_id)
  NOT VALID;

ALTER TABLE public.company_admin_login_history
  ADD CONSTRAINT fk_company_admin_login_history_admin_company
  FOREIGN KEY (company_id, company_admin_id)
  REFERENCES public.company_admins (company_id, id)
  ON DELETE SET NULL (company_admin_id) NOT VALID;

ALTER TABLE public.password_reset_tokens
  ADD CONSTRAINT fk_password_reset_tokens_user_company
  FOREIGN KEY (company_id, user_id)
  REFERENCES public.company_admins (company_id, id)
  ON DELETE CASCADE NOT VALID;

ALTER TABLE public.stores
  ADD CONSTRAINT fk_stores_branch_company
  FOREIGN KEY (company_id, branch_id)
  REFERENCES public.company_branches (company_id, id)
  ON DELETE RESTRICT NOT VALID;
ALTER TABLE public.stores
  ADD CONSTRAINT fk_stores_manager_company
  FOREIGN KEY (manager_person_id, company_id)
  REFERENCES public.persons (id, company_id)
  ON DELETE SET NULL (manager_person_id) NOT VALID;

ALTER TABLE public.trade_element_opening_balances
  ADD CONSTRAINT fk_trade_element_opening_balances_creator_company
  FOREIGN KEY (company_id, created_by)
  REFERENCES public.company_admins (company_id, id)
  ON DELETE SET NULL (created_by) NOT VALID;

ALTER TABLE public.trade_elements
  ADD CONSTRAINT fk_trade_elements_creator_company
  FOREIGN KEY (company_id, created_by)
  REFERENCES public.company_admins (company_id, id)
  ON DELETE SET NULL (created_by) NOT VALID;
ALTER TABLE public.trade_elements
  ADD CONSTRAINT fk_trade_elements_uom_company
  FOREIGN KEY (uom_id, company_id)
  REFERENCES public.units_of_measure (id, company_id)
  ON DELETE RESTRICT NOT VALID;
ALTER TABLE public.trade_elements
  ADD CONSTRAINT fk_trade_elements_updater_company
  FOREIGN KEY (company_id, updated_by)
  REFERENCES public.company_admins (company_id, id)
  ON DELETE SET NULL (updated_by) NOT VALID;

ALTER TABLE public.user_roles
  ADD CONSTRAINT fk_user_roles_role_company
  FOREIGN KEY (role_id, company_id)
  REFERENCES public.roles (id, company_id)
  ON DELETE CASCADE NOT VALID;
ALTER TABLE public.user_roles
  ADD CONSTRAINT fk_user_roles_user_company
  FOREIGN KEY (company_id, user_id)
  REFERENCES public.company_admins (company_id, id)
  ON DELETE CASCADE NOT VALID;

ALTER TABLE public.user_sessions
  ADD CONSTRAINT fk_user_sessions_user_company
  FOREIGN KEY (company_id, user_id)
  REFERENCES public.company_admins (company_id, id)
  ON DELETE CASCADE NOT VALID;

COMMIT;

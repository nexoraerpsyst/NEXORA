ALTER TABLE public.business_vouchers
  ADD CONSTRAINT uq_business_vouchers_company_id_id UNIQUE (company_id, id);

ALTER TABLE public.business_vouchers
  ADD CONSTRAINT fk_business_vouchers_related_company
  FOREIGN KEY (company_id, related_voucher_id)
  REFERENCES public.business_vouchers (company_id, id)
  NOT VALID;

ALTER TABLE public.business_vouchers
  VALIDATE CONSTRAINT fk_business_vouchers_related_company;

ALTER TABLE public.business_voucher_lines
  ADD COLUMN accepted_quantity NUMERIC(18,3),
  ADD COLUMN damaged_quantity NUMERIC(18,3),
  ADD COLUMN batch_number VARCHAR(100),
  ADD COLUMN expiry_date DATE,
  ADD COLUMN system_quantity NUMERIC(18,3),
  ADD COLUMN physical_quantity NUMERIC(18,3);

UPDATE public.business_voucher_lines line
SET accepted_quantity = line.quantity,
    damaged_quantity = 0
FROM public.business_vouchers voucher
WHERE voucher.id = line.voucher_id
  AND voucher.company_id = line.company_id
  AND voucher.voucher_type = 'GOODS_RECEIVING'
  AND line.accepted_quantity IS NULL
  AND line.damaged_quantity IS NULL;

ALTER TABLE public.business_voucher_lines
  ADD CONSTRAINT chk_bvl_receiving_split
  CHECK (
    (accepted_quantity IS NULL AND damaged_quantity IS NULL)
    OR (
      accepted_quantity IS NOT NULL
      AND damaged_quantity IS NOT NULL
      AND accepted_quantity >= 0
      AND damaged_quantity >= 0
      AND accepted_quantity + damaged_quantity = quantity
    )
  ),
  ADD CONSTRAINT chk_bvl_adjustment_counts
  CHECK (
    (system_quantity IS NULL AND physical_quantity IS NULL)
    OR (
      system_quantity IS NOT NULL
      AND physical_quantity IS NOT NULL
      AND system_quantity >= 0
      AND physical_quantity >= 0
      AND quantity = ABS(physical_quantity - system_quantity)
      AND quantity > 0
      AND (
        (physical_quantity > system_quantity AND adjustment_direction = 'increase')
        OR
        (physical_quantity < system_quantity AND adjustment_direction = 'decrease')
      )
    )
  );

CREATE TABLE public.business_voucher_metadata (
  company_id BIGINT NOT NULL,
  voucher_id BIGINT NOT NULL,
  department_id BIGINT,
  responsible_employee_id BIGINT,
  authorized_employee_id BIGINT,
  reason TEXT,
  purpose TEXT,
  condition_code VARCHAR(30),
  order_date DATE,
  expected_date DATE,
  receiving_date DATE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (company_id, voucher_id),
  CONSTRAINT fk_bvm_voucher_company
    FOREIGN KEY (company_id, voucher_id)
    REFERENCES public.business_vouchers (company_id, id) ON DELETE CASCADE,
  CONSTRAINT fk_bvm_department_company
    FOREIGN KEY (department_id, company_id)
    REFERENCES public.departments (id, company_id),
  CONSTRAINT fk_bvm_responsible_employee_company
    FOREIGN KEY (responsible_employee_id, company_id)
    REFERENCES public.employee_details (id, company_id),
  CONSTRAINT fk_bvm_authorized_employee_company
    FOREIGN KEY (authorized_employee_id, company_id)
    REFERENCES public.employee_details (id, company_id),
  CONSTRAINT chk_bvm_condition
    CHECK (condition_code IS NULL OR condition_code IN ('good', 'damaged', 'lost'))
);

CREATE TABLE public.business_voucher_payments (
  id BIGSERIAL PRIMARY KEY,
  company_id BIGINT NOT NULL,
  voucher_id BIGINT NOT NULL,
  payment_date DATE NOT NULL DEFAULT CURRENT_DATE,
  amount NUMERIC(18,2) NOT NULL CHECK (amount > 0),
  applied_amount NUMERIC(18,2) NOT NULL CHECK (applied_amount >= 0),
  change_amount NUMERIC(18,2) NOT NULL DEFAULT 0 CHECK (change_amount >= 0),
  payment_method VARCHAR(100) NOT NULL,
  payment_reference VARCHAR(150),
  status VARCHAR(12) NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending', 'posted')),
  created_by BIGINT NOT NULL REFERENCES public.company_admins(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT chk_bvp_payment_allocation
    CHECK (amount = applied_amount + change_amount),
  CONSTRAINT fk_bvp_voucher_company
    FOREIGN KEY (company_id, voucher_id)
    REFERENCES public.business_vouchers (company_id, id)
);

CREATE INDEX idx_bvp_company_voucher_status
  ON public.business_voucher_payments (company_id, voucher_id, status);

INSERT INTO public.permissions (
  permission_code, permission_name, module_name, description
)
VALUES
  ('voucher:view', 'View vouchers', 'voucher', 'View company vouchers'),
  ('voucher:create', 'Create vouchers', 'voucher', 'Create company vouchers'),
  ('voucher:edit', 'Edit vouchers', 'voucher', 'Edit draft company vouchers'),
  ('voucher:delete', 'Delete vouchers', 'voucher', 'Delete draft company vouchers'),
  ('voucher:approve', 'Approve vouchers', 'voucher', 'Approve company vouchers'),
  ('voucher:post', 'Post vouchers', 'voucher', 'Post approved company vouchers')
ON CONFLICT (permission_code) DO NOTHING;

CREATE OR REPLACE FUNCTION public.protect_posted_voucher_mutations()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
DECLARE
  target_voucher_id BIGINT;
  current_status VARCHAR;
BEGIN
  IF TG_TABLE_NAME = 'business_vouchers' THEN
    IF OLD.status = 'posted' THEN
      IF TG_OP = 'UPDATE'
        AND OLD.voucher_type = 'PURCHASE_ORDER'
        AND NEW.status IN ('partially_received', 'completed')
        AND (to_jsonb(NEW) - ARRAY['status', 'updated_at'])
            = (to_jsonb(OLD) - ARRAY['status', 'updated_at'])
        AND EXISTS (
          SELECT 1
          FROM public.business_vouchers receipt
          WHERE receipt.company_id = OLD.company_id
            AND receipt.related_voucher_id = OLD.id
            AND receipt.voucher_type = 'GOODS_RECEIVING'
            AND receipt.status = 'posted'
        )
      THEN
        RETURN NEW;
      END IF;
      RAISE EXCEPTION 'Posted vouchers are immutable'
        USING ERRCODE = '55000';
    END IF;
    IF TG_OP = 'DELETE' THEN
      RETURN OLD;
    END IF;
    RETURN NEW;
  END IF;

  IF TG_OP = 'UPDATE' THEN
    FOR target_voucher_id IN
      SELECT DISTINCT candidate_id
      FROM unnest(ARRAY[OLD.voucher_id, NEW.voucher_id]) AS candidates(candidate_id)
      ORDER BY candidate_id
    LOOP
      SELECT voucher.status
      INTO current_status
      FROM public.business_vouchers voucher
      WHERE voucher.id = target_voucher_id
      FOR SHARE;
      IF current_status = 'posted' THEN
        RAISE EXCEPTION 'Lines of posted vouchers are immutable'
          USING ERRCODE = '55000';
      END IF;
    END LOOP;
    RETURN NEW;
  END IF;

  IF TG_OP = 'INSERT' THEN
    target_voucher_id := NEW.voucher_id;
  ELSE
    target_voucher_id := OLD.voucher_id;
  END IF;
  SELECT voucher.status
  INTO current_status
  FROM public.business_vouchers voucher
  WHERE voucher.id = target_voucher_id
  FOR SHARE;
  IF current_status = 'posted' THEN
    RAISE EXCEPTION 'Lines of posted vouchers are immutable'
      USING ERRCODE = '55000';
  END IF;

  IF TG_OP = 'DELETE' THEN
    RETURN OLD;
  END IF;
  RETURN NEW;
END;
$$;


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

CREATE TRIGGER protect_posted_voucher_header
BEFORE UPDATE OR DELETE ON public.business_vouchers
FOR EACH ROW
EXECUTE FUNCTION public.protect_posted_voucher_mutations();

CREATE TRIGGER protect_posted_voucher_lines
BEFORE INSERT OR UPDATE OR DELETE ON public.business_voucher_lines
FOR EACH ROW
EXECUTE FUNCTION public.protect_posted_voucher_mutations();

DO $$
BEGIN
  IF EXISTS (
    SELECT 1
    FROM pg_attribute
    WHERE attrelid = 'public.trade_element_opening_balances'::regclass
      AND attname = 'total_value'
      AND NOT attisdropped
      AND attgenerated = ''
  ) THEN
    UPDATE public.trade_element_opening_balances
    SET total_value = opening_quantity * unit_cost
    WHERE total_value IS DISTINCT FROM opening_quantity * unit_cost;

    EXECUTE $ddl$
      CREATE OR REPLACE FUNCTION public.set_trade_element_opening_balance_total_value()
      RETURNS trigger
      LANGUAGE plpgsql
      AS $body$
      BEGIN
        NEW.total_value := NEW.opening_quantity * NEW.unit_cost;
        RETURN NEW;
      END;
      $body$
    $ddl$;

    DROP TRIGGER IF EXISTS trade_element_opening_balance_total_value
      ON public.trade_element_opening_balances;
    CREATE TRIGGER trade_element_opening_balance_total_value
      BEFORE INSERT OR UPDATE OF opening_quantity, unit_cost
      ON public.trade_element_opening_balances
      FOR EACH ROW
      EXECUTE FUNCTION public.set_trade_element_opening_balance_total_value();
  END IF;
END $$;

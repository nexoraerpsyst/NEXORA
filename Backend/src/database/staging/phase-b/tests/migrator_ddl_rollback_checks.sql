-- REVIEW ONLY. Connect directly as nexora_migrator after external staging
-- identity verification. All DDL and data are rolled back.
\set ON_ERROR_STOP on

BEGIN;

DO $$
DECLARE
  v_table_name text := 'nexora_migrator_probe_' || txid_current()::text;
BEGIN
  EXECUTE format('CREATE TABLE public.%I (id bigint)', v_table_name);
  EXECUTE format('ALTER TABLE public.%I ADD COLUMN label text', v_table_name);
  EXECUTE format('INSERT INTO public.%I (id, label) VALUES (1, %L)',
                 v_table_name, 'staging rollback test');
  EXECUTE format('TRUNCATE TABLE public.%I', v_table_name);
  EXECUTE format('DROP TABLE public.%I', v_table_name);
END;
$$;

ROLLBACK;

-- REVIEW ONLY. Run only on the separately verified staging branch.
-- Do not add passwords here. Provision credentials through the approved
-- secret-management path after role creation.

BEGIN;

DO $$
BEGIN
  IF current_database() <> 'neondb' OR current_user <> 'neondb_owner' THEN
    RAISE EXCEPTION 'Unexpected staging database or role';
  END IF;

  IF EXISTS (
    SELECT 1
    FROM pg_roles
    WHERE rolname IN (
      'nexora_app_runtime',
      'nexora_migrator',
      'nexora_audit_owner'
    )
  ) THEN
    RAISE EXCEPTION 'A proposed NEXORA role already exists; stop and inspect it';
  END IF;
END;
$$;

-- Roles created with SQL do not receive Neon administrative memberships.
CREATE ROLE nexora_app_runtime
  LOGIN NOINHERIT NOSUPERUSER NOCREATEDB NOCREATEROLE
  NOREPLICATION NOBYPASSRLS;

CREATE ROLE nexora_migrator
  LOGIN NOINHERIT NOSUPERUSER NOCREATEDB NOCREATEROLE
  NOREPLICATION NOBYPASSRLS;

CREATE ROLE nexora_audit_owner
  NOLOGIN NOINHERIT NOSUPERUSER NOCREATEDB NOCREATEROLE
  NOREPLICATION NOBYPASSRLS;

GRANT CONNECT ON DATABASE neondb
  TO nexora_app_runtime, nexora_migrator;

GRANT USAGE ON SCHEMA public TO nexora_app_runtime;
GRANT USAGE, CREATE ON SCHEMA public
  TO nexora_migrator, nexora_audit_owner;

-- Controlled migrations may SET ROLE to the NOLOGIN audit owner. Runtime is
-- deliberately not a member of this role.
GRANT nexora_audit_owner TO nexora_migrator
  WITH INHERIT FALSE, SET TRUE;

COMMIT;

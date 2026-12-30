ALTER TABLE company_admins
  ALTER COLUMN email DROP NOT NULL;

ALTER TABLE company_admins
  DROP CONSTRAINT IF EXISTS company_admins_role_check;

ALTER TABLE company_admins
  ADD COLUMN IF NOT EXISTS department VARCHAR(150),
  ADD COLUMN IF NOT EXISTS employee_id_value VARCHAR(100);

CREATE TABLE IF NOT EXISTS role_permissions (
  role_id BIGINT NOT NULL,
  permission_id BIGINT NOT NULL REFERENCES permissions(id) ON DELETE CASCADE,
  company_id BIGINT NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (role_id, permission_id, company_id),
  CONSTRAINT role_permissions_role_company_fkey
    FOREIGN KEY (role_id, company_id) REFERENCES roles(id, company_id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS user_roles (
  user_id BIGINT NOT NULL,
  role_id BIGINT NOT NULL,
  company_id BIGINT NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (user_id, role_id, company_id),
  CONSTRAINT user_roles_user_fkey
    FOREIGN KEY (user_id) REFERENCES company_admins(id) ON DELETE CASCADE,
  CONSTRAINT user_roles_role_fkey
    FOREIGN KEY (role_id) REFERENCES roles(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS password_reset_tokens (
  id BIGSERIAL PRIMARY KEY,
  user_id BIGINT NOT NULL,
  company_id BIGINT NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  token_hash TEXT NOT NULL UNIQUE,
  expires_at TIMESTAMPTZ NOT NULL,
  used_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  ,
  CONSTRAINT password_reset_tokens_user_fkey
    FOREIGN KEY (user_id) REFERENCES company_admins(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS user_sessions (
  id BIGSERIAL PRIMARY KEY,
  user_id BIGINT NOT NULL,
  company_id BIGINT NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  refresh_token_hash TEXT NOT NULL UNIQUE,
  expires_at TIMESTAMPTZ NOT NULL,
  revoked_at TIMESTAMPTZ,
  ip_address INET,
  user_agent TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  ,
  CONSTRAINT user_sessions_user_fkey
    FOREIGN KEY (user_id) REFERENCES company_admins(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_role_permissions_company_role
  ON role_permissions(company_id, role_id);
CREATE INDEX IF NOT EXISTS idx_user_roles_company_user
  ON user_roles(company_id, user_id);
CREATE INDEX IF NOT EXISTS idx_password_reset_tokens_company_user
  ON password_reset_tokens(company_id, user_id);
CREATE INDEX IF NOT EXISTS idx_user_sessions_company_user
  ON user_sessions(company_id, user_id);

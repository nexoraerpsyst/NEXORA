const fakeDatabaseUrls = {
  production: "postgresql://unit:unit@production.invalid/main",
};

process.env.NODE_ENV = "production";
process.env.DATABASE_URL = fakeDatabaseUrls.production;
process.env.NEXORA_DATABASE_TARGET = "production";
process.env.NEXORA_EXPECTED_PRODUCTION_HOST = "production.invalid";
process.env.NEXORA_EXPECTED_PRODUCTION_DATABASE = "main";
process.env.NEXORA_DATABASE_VERIFICATION = "1";
process.env.NEXORA_EXPECTED_PRODUCTION_DATABASE_ROLE = "unit_runtime";
delete process.env.NEXORA_RUN_DB_INTEGRATION;

# NEXORA Backend - Phase 2.4 Production-Only Configuration

## Setup

1. Install dependencies with `npm.cmd install`.
2. Provide production environment variables through approved secret storage.
   Do not use `.env` for this procedure or pass unrestricted production
   environments to test commands.
3. Configure authentication, mail, and application settings as required.
   Never print or commit secret values.

## Database Target Configuration

The only supported application database target is `production`. Both
`npm.cmd start` and `npm.cmd run dev` require `NODE_ENV=production` and
explicitly select `NEXORA_DATABASE_TARGET=production`. The only selected URL is
`DATABASE_URL`; there is no fallback target or alternate database.

Configure `NEXORA_EXPECTED_PRODUCTION_HOST` and
`NEXORA_EXPECTED_PRODUCTION_DATABASE=main` independently from the URL.
Connections fail closed unless the parsed URL host and database match those
expected identities. Startup also requires
`NEXORA_DATABASE_VERIFICATION=1` and
`NEXORA_EXPECTED_PRODUCTION_DATABASE_ROLE`; connectivity and runtime-role
checks run before the server listens.

Neon TLS certificate-chain and hostname verification are mandatory
(`rejectUnauthorized: true`). No insecure TLS fallback is available. The
development launcher passes only its allowlisted application environment to
the server and explicitly selects the same production target as `npm start`.

## Production Data and Operational Safety

The original Neon `main` database is the only application database. No local,
test, integration, or staging database is selected, created, or used by normal
application commands. Historical `nexora_staging` material is archival only;
the application does not operate on or modify it.

`npm.cmd test` runs source-level tests in a child environment with no database
credentials. Database-writing integration tests are disabled. The direct
test-database diagnostic also refuses to run.

Migrations, seeds, and password reset scripts are blocked. No automatic
migrations or seeds run during startup. Do not perform schema changes until
the schema reconciliation is complete and there is a verified backup or
recovery point, a reviewed SQL change plan, explicit operator approval, a
verified production identity, and a known schema and migration ledger. The
current code does not implement that approval workflow; all migration and
seed/reset commands therefore fail closed. Migration history must remain
truthful; do not fabricate baseline markers or migration records.

The historical migration files have not been changed. A clean-install baseline
is not ready: migration 001 alters tables before creating them, identifier
types conflict across migrations, required tables are missing, migration 004
is absent, and the legacy runner assumes a pre-existing schema/ledger. No
baseline has been created or verified. Do not run migrations, seeds, or
database-writing tests against production.

The authenticated application continues to enforce authorization and
`company_id` tenant scoping. Do not use production business records as test
fixtures. First-account setup and all normal business writes must be performed
only through authorized application workflows; seed/reset CLI commands remain
disabled.

## Super Admin Authentication API

- `POST /api/super-admin/auth/login`
- `POST /api/super-admin/auth/refresh`
- `POST /api/super-admin/auth/logout`
- `POST /api/super-admin/auth/forgot-password`
- `POST /api/super-admin/auth/reset-password`
- `POST /api/super-admin/auth/change-password`
- `GET /api/super-admin/auth/me`
- `POST /api/super-admin/admins` (active `SUPER_ADMIN` access token required)

To create another Super Admin, sign in first and send the new account's `fullName`,
`username`, `email`, and `password` as JSON to `/api/super-admin/admins`.
The password must contain at least 4 characters. The endpoint hashes it with
bcrypt, creates an active `SUPER_ADMIN`, and records the action in the audit log.
It is not a public bootstrap endpoint; create the first account with the seed
script.

## Super Admin Dashboard API

All dashboard endpoints require an active Super Admin access token:

- `GET /api/super-admin/dashboard/summary`
- `GET /api/super-admin/dashboard/company-statistics`
- `GET /api/super-admin/dashboard/subscription-statistics`
- `GET /api/super-admin/dashboard/recent-activities`
- `GET /api/super-admin/dashboard/recent-companies`
- `GET /api/super-admin/dashboard/system-overview`

Company registration trends include the current and previous 11 calendar months.
The recent companies response intentionally omits the Company Verification Code.
Successful Super Admin logins are recorded in `super_admin_audit_logs` for the
recent activities dashboard.

## Super Admin Company API

These company endpoints require an active Super Admin JWT:

- `POST /api/super-admin/company-logos/upload-signature` — issue a signed
  Cloudinary upload configuration for the company-registration logo.
- `POST /api/super-admin/companies` — atomically create a company, its first
  Company System Administrator, and both audit entries.
- `GET /api/super-admin/companies` — paginated company list; accepts `page`,
  `limit` (maximum 100), `search`, `companyStatus`, and `subscriptionStatus`.
- `GET /api/super-admin/companies/:id` — company details, including its
  verification code.
- `PUT /api/super-admin/companies/:id` — update company information and the
  existing subscription/license record in one transaction. Company ID, code,
  and verification code are read-only.
- `GET /api/super-admin/companies/:companyId/system-admin` — retrieve the
  designated System Admin, or `null` when none is assigned.
- `POST /api/super-admin/companies/:companyId/system-admin` — assign the
  company's first System Admin; the server generates and emails a temporary
  password. A company-level lock prevents duplicate assignments.
- `PATCH /api/super-admin/company-admins/:id/profile` — edit the assigned
  System Admin's name, username, email, and phone number.
- `PATCH /api/super-admin/companies/:companyId/system-admin/:adminId/status` —
  activate or deactivate only the System Admin belonging to that company.
- `GET /api/super-admin/company-admins` — paginated System Admin list; accepts
  `page`, `limit`, `search`, `companyId`, and `status`.
- `GET /api/super-admin/company-admins/:id` — administrator details without
  password hashes.
- `PATCH /api/super-admin/company-admins/:id/status` — set `ACTIVE`, `INACTIVE`,
  or `SUSPENDED` for a System Admin; deactivation revokes sessions and
  outstanding reset tokens.
- `POST /api/super-admin/company-admins/:id/recreate-initial-password` — send
  `{ "companyId": "..." }`; verifies the admin/company relationship, rotates the
  password, revokes sessions, audits, then emails new initial credentials.

Company logo upload in the registration form requires
`CLOUDINARY_CLOUD_NAME`, `CLOUDINARY_API_KEY`, and `CLOUDINARY_API_SECRET` in the
backend runtime environment. The browser receives a signed upload configuration
from the authenticated API and uploads directly to Cloudinary; the API secret
is never sent to the browser. Restart the backend after changing these settings
so its allowlisted runtime environment is refreshed.

Company creation requires `companyName`, `email`, `phoneNumber`, `address`,
`country`, `businessType`, and `subscriptionPlan`. Subscription dates and TIN
are optional; new companies default to `ACTIVE` company and subscription
statuses so their first administrator can sign in. Select `PENDING` when the
company should wait for activation. The `systemAdmin` object requires
`fullName`, `username`, `email`, `initialPassword`, and `confirmInitialPassword`,
with optional `phoneNumber`. The password must contain at least 4 non-space
characters; no character-class complexity is required. Longer passwords are
safer. It is limited to bcrypt's 72-byte maximum. The server allocates
`companyCode`
from the existing PostgreSQL `company_code_sequence`, generates a separate
verification code, and never accepts either identifier from the caller. The
ordinary list response omits verification codes. Duplicate email and TIN checks
are serialized in the creation transaction.

Company, first administrator, and both audit rows commit in one transaction.
The supplied initial password is hashed with bcrypt (12 rounds); only that hash
is stored, and the password is never returned by the API or logged. The email
is sent to the administrator address only after commit. A failed email does not
undo the committed accounts; use the password-recreation endpoint to issue a
fresh temporary password and retry delivery.

The approved schema migration is in
`src/database/migrations/002_company_admin_identity_fields.sql`. It adds
administrator identity/role fields and case-insensitive, tenant-scoped unique
indexes. It has already been applied to the inspected Neon database; do not
replay it manually. Subsequent migrations are tracked by `schema_migrations`.

Logo upload is deferred until a server-side Cloudinary integration is configured.
Company editing accepts only an HTTP(S) logo URL; it does not accept browser
image data. Company and System Admin edits are recorded in
`super_admin_audit_logs`; no login-history table is created by this feature.

The login and refresh flows issue a short-lived JWT access token and an opaque refresh token. Refresh tokens are stored only as SHA-256 hashes and are rotated after use.

Company System Admin authentication endpoints:

- `POST /api/company/auth/validate-code` — validates an active company's
  verification code without returning company data.
- `POST /api/company/auth/login` — accepts `verificationCode`, `username` or
  email, and `password`; returns access/refresh tokens and
  `mustChangePassword`.
- `POST /api/company/auth/refresh` — rotates a refresh token.
- `POST /api/company/auth/change-password` — authenticated; accepts
  `currentPassword`, `newPassword`, and `confirmPassword`; requires at least
  4 non-space characters and clears the first-login password-change flag.
- `GET /api/company/auth/me` and `POST /api/company/auth/logout` require a
  valid active company-admin session.

Company Admin JWTs are tied to persisted sessions and the database company ID.
Company login is tenant-scoped by the Company Verification Code and admin
username/email; the verification code is not an authentication credential.
The login page may remember a verified Company Verification Code in browser
storage for convenience, but every login revalidates it and authenticates the
user against the company on the backend.

## Company Unit of Measurement API

The UOM API requires an active Company Admin access token and the corresponding
`misc-unit-of-measurement` permission. Every read and write is scoped to the
authenticated company. UOM codes and company IDs are server-managed.

- `GET /api/uom` — search by `search` (code, name, or symbol); filter by
  `category` and `status`; accepts `page` and `limit` (maximum 100).
- `POST /api/uom` — create a unit; accepts `unitName`, `unitSymbol`,
  `unitCategory`, `isBaseUnit`, `baseUnitId`, decimal-string
  `conversionFactor`, optional `status`, and optional `description`.
- `GET /api/uom/:id` — get one company-owned unit.
- `PUT /api/uom/:id` — update unit name, symbol, category, base unit,
  conversion factor, and description. It does not accept company ID or UOM code.
- `PATCH /api/uom/:id/status` — set `ACTIVE` or `INACTIVE`.
- `DELETE /api/uom/:id` — delete only when no unit or database foreign key
  references it.
- `POST /api/uom/convert` — convert a decimal-string quantity between active
  units sharing the same company, category, and base unit. PostgreSQL `NUMERIC`
  performs the calculation.

Example base-unit request:

```json
{
  "unitName": "Kilogram",
  "unitSymbol": "KG",
  "unitCategory": "WEIGHT",
  "isBaseUnit": true,
  "baseUnitId": null,
  "conversionFactor": "1",
  "status": "ACTIVE"
}
```

Use the returned `data.id` as `baseUnitId` when creating a derived unit:

```json
{
  "unitName": "Gram",
  "unitSymbol": "G",
  "unitCategory": "WEIGHT",
  "isBaseUnit": false,
  "baseUnitId": "1",
  "conversionFactor": "0.001",
  "status": "ACTIVE"
}
```

Conversion request:

```json
{
  "sourceUomId": "2",
  "targetUomId": "1",
  "quantity": "500"
}
```

Migration `src/database/migrations/008_create_uom_code_sequences.sql` adds the
company-specific atomic code counter and a list index. It does not recreate or
alter the existing `units_of_measure` table. It has been applied to Neon.
Trade Element registration reads active UOM options from this API.

## Unified Trade Elements API

Items, products, and services are stored in `public.trade_elements`; the
`element_type` values are `item`, `product`, and `service`. The
Migrations `013_unified_trade_elements.sql` and
`014_trade_element_scope_constraints.sql` extend the existing catalog tables
without recreating them or deleting records.
`015_opening_balance_total_value_compat.sql` preserves decimal total-value
calculation across the existing generated column and fresh-schema definitions.
Database status values retain the
existing lowercase convention (`active`, `inactive`, `archived`); the API
returns the UI's uppercase status values.

The API requires a Company Admin access token and the corresponding
`trade-elements` permission. Company identity and audit identity come from the
authenticated Company Admin record, never request fields. Element codes are
generated transactionally per company and type (`ITEM`, `PRD`, `SRV`) and
include the company's database code. Archived elements are retained, so codes
are not reused.

- `GET /api/trade-elements` — company-scoped search and pagination; supports
  `element_type`, `category_id`, `status`, and `search`.
- `GET /api/trade-elements/:id` — retrieve a company-scoped element.
- `POST /api/trade-elements` — create an item, product, or service.
- `PUT /api/trade-elements/:id` — update an element without changing its type.
- `PATCH /api/trade-elements/:id/status` — activate or deactivate an element.
- `GET /api/trade-elements/options?element_type=item|product|service` — list
  matching global/company categories and available tax rates.
- `POST /api/trade-elements/categories` — create a company-specific category
  with a server-generated category code.
- `GET /api/trade-elements/categories?element_type=item|product|service` —
  list matching global and company categories, including inactive categories
  for management.
- `PUT /api/trade-elements/categories/:categoryId` and
  `PATCH /api/trade-elements/categories/:categoryId/status` — edit or
  activate/deactivate a category owned by the authenticated company or a
  shared global category. Global changes affect every company.
- `DELETE /api/trade-elements/categories/:categoryId` — delete an unused
  company-owned or global category. Deletion is rejected while any trade
  elements reference it; deleting a global category affects every company.
- `GET /api/trade-elements/opening-balances?element_type=item|product` — list
  opening balances for inventory-capable types.
- `POST /api/trade-elements/opening-balances` and
  `PUT /api/trade-elements/opening-balances/:balanceId` — create/update an
  opening balance after checking the element and store belong to the active
  company. The existing Neon constraint requires a positive quantity.
- `DELETE /api/trade-elements/opening-balances/:balanceId` — delete a scoped
  opening-balance record.

Services are always saved with inventory tracking disabled. The API rejects
service opening-balance requests and only permits opening balances for
inventory-tracked items/products. Opening balances associate an element with a
store; no store ID is stored on `trade_elements`.

The existing authentication model identifies request actors in
`company_admins`, not `users` (`users` currently has no records in Neon), so
trade-element audit columns reference the authenticated Company Admin ID. This
preserves the existing authentication and audit conventions.

The Voucher API below provides the database-backed posting path for inventory
vouchers. Existing frontend voucher forms and inventory reports still use
browser storage and are not wired to these endpoints by this change.

## Voucher API

The voucher API uses the existing `business_vouchers` and
`business_voucher_lines` tables. It does not create or alter database tables.
Voucher numbers are generated server-side from the authenticated company's
database company code and the voucher type, under a transaction-scoped lock.
The existing unique constraint remains the final duplicate guard.

Every endpoint requires a Company Admin access token. Company scope comes from
the authenticated session. Role permissions use the existing frontend module
names for each voucher type (`cash-sales`, `goods-receiving`,
`store-transfer`, etc.); creating requires `create`, reading requires `view`,
draft updates and approval/posting require `edit`, and draft deletion requires
`delete`. A voucher can only be approved from `draft`/`pending` and posted from
`approved`. Repeating a post request for an already-posted voucher returns its
current record without posting its stock effect a second time.

- `GET /api/vouchers` — company-scoped list; accepts `voucher_type`, `status`,
  `store_id`, `search`, `page`, and `limit` (maximum 100).
- `GET /api/vouchers/:id` — company-scoped voucher and lines.
- `POST /api/vouchers` — create a draft; the server supplies company identity,
  voucher number, and financial totals.
- `PUT /api/vouchers/:id` — replace the lines/header of a draft only. Voucher
  type cannot be changed after creation.
- `DELETE /api/vouchers/:id` — delete a draft only.
- `POST /api/vouchers/:id/approve` — approve a draft/pending voucher.
- `POST /api/vouchers/:id/post` — atomically post an approved voucher.

The create/update body accepts `voucherType`, optional `voucherDate`,
`dueDate`, `businessEntityId`, `storeId`, `fromStoreId`, `toStoreId`,
`paymentMethod`, `paymentReference`, `referenceNumber`, `remarks`,
`currencyCode`, and a `lines` array. Each line accepts `tradeElementId`,
`uomId`, optional `storeId`, `quantity`, `unitPrice`, optional
`discountPercent`/`discountAmount`, optional `taxId`, optional
`adjustmentDirection` (`increase`/`decrease`), and optional `description`.
Totals and tax rates are calculated from decimal PostgreSQL values and
company-visible trade-element, UOM, and tax records; request-supplied totals,
tax rates, company IDs, and voucher numbers are rejected.

Stock balances are derived from opening balances plus posted voucher lines;
there is no separate stock-balance or stock-movement table in the inspected
schema. Posting serializes concurrent voucher stock checks by company,
element, and store, rejects insufficient outbound stock, and commits the
`posted` status in the same transaction. Services are rejected in inventory
voucher types and excluded from sales stock deltas. Transfers create equal
outbound/inbound ledger effects from their header stores.

The current schema stores the authenticated actor in `company_admins`, while
voucher `prepared_by`/`approved_by` foreign keys point to `users` (which has no
rows). To avoid false attribution or a foreign-key failure, the API leaves
those nullable fields unset. The existing voucher schema also has no dedicated
columns for damaged-received quantity, batch number, or expiry date; those
fields are not accepted or persisted by this API.

## Business Entities API

The Persons, Organizations, and Employee Categories APIs require an active
Company Admin access token and the corresponding module permission. Reads and
writes are always scoped to the authenticated company. Codes are generated by
transactional company-specific counters; request bodies cannot supply codes or
company IDs.

- `POST /api/persons` — create a person with one or more `businessRoles`
  (`EMPLOYEE`, `CUSTOMER`, `SUPPLIER`). When `EMPLOYEE` is selected, provide an
  `employee` object with an active `employeeCategoryId` and a required email.
  `departmentId`, when supplied, must identify a department in the same company.
  Optional person TINs are unique within the company.
- `GET /api/persons` — search by code, name, phone, or email; filter by `role`
  and `status`; accepts `page` and `limit` (maximum 100).
- `GET /api/persons/:id`, `PUT /api/persons/:id`,
  `PATCH /api/persons/:id/status`, and `DELETE /api/persons/:id` — retrieve,
  update personal details/roles, change status, or delete when not linked to a
  user account or store manager.
- `POST /api/organizations` — create an organization with one or both roles
  (`CUSTOMER`, `SUPPLIER`).
- `GET /api/organizations` — search, role/status filter, and paginate.
- `GET /api/organizations/:id`, `PUT /api/organizations/:id`,
  `PATCH /api/organizations/:id/status`, and
  `DELETE /api/organizations/:id` — scoped detail and management operations.
- `GET /api/employee-categories` — list the five company-specific default
  categories and user-created categories; accepts `search` and `status`.
- `POST /api/employee-categories`, `GET /api/employee-categories/:id`,
  `PUT /api/employee-categories/:id`,
  `PATCH /api/employee-categories/:id/status`, and
  `DELETE /api/employee-categories/:id` — category management. Deletion is
  blocked while employees reference a category.

Create a person assigned as both an employee and customer:

```json
{
  "firstName": "Alem",
  "middleName": "M",
  "lastName": "Example",
  "phone": "+251911000000",
  "email": "alem@example.com",
  "businessRoles": ["EMPLOYEE", "CUSTOMER"],
  "status": "ACTIVE",
  "employee": {
    "employeeCategoryId": "1",
    "hireDate": "2026-01-15",
    "departmentId": "2",
    "department": "Finance",
    "jobTitle": "Accountant",
    "basicSalary": "12500.00",
    "employmentStatus": "ACTIVE"
  }
}
```

Create an organization assigned as both customer and supplier:

```json
{
  "organizationName": "Example Trading PLC",
  "organizationType": "PRIVATE LIMITED COMPANY (PLC)",
  "tinNumber": "0012345678",
  "businessRoles": ["CUSTOMER", "SUPPLIER"],
  "status": "ACTIVE"
}
```

Create a user account linked to an existing active employee by including that
employee's `personId` in the `/api/company/access-control/sync` user object.
The existing authentication model stores this relationship in
`company_admins.employee_id` (a same-company foreign key to `persons.id`);
the legacy `users` table is not used for Company Admin authentication.

Migration `src/database/migrations/009_business_entities.sql` adds missing
person profile columns, role/category code counters, indexes, default employee
categories, and the employee-account link constraint. It preserves the existing
entity tables and backfills the existing employee's role from its current
employee code. Person profile uploads are stored in the existing
`persons.photo_url` field as image data URLs (PNG, JPG, or WebP, up to 600 KB);
organization logos remain URLs.

Migration `src/database/migrations/010_restore_business_entity_categories.sql`
restores the company-scoped Person/Organization category tables and counters,
seeds the six default categories for existing companies, and adds same-company
constraints for category parents and assignments. It repairs installations
where migration 005 was recorded as applied but its tables were not created.
Run `npm run migrate` to apply pending migrations.

Migration `src/database/migrations/011_unique_person_tin.sql` adds a
company-scoped unique index for non-empty person TINs. The existing
`employee_details.department_id` same-company foreign key is used for the
registration form's department selection.

Business Entity Categories use the authenticated company context at
`/api/company/business-entity-categories` (GET/POST), with `/:id` for GET, PUT,
and DELETE, and `/:id/status` for PATCH. Codes are generated server-side as
`BEC-<company-code>-NNNNN`; parent categories must match the company and entity
type. Person and organization forms can assign only categories for their entity
type and company. Categories with child or assigned records cannot be deleted.

## Department Management

Department Management uses the existing `departments`,
`department_code_sequences`, `department_default_roles`, and
`employee_details.department_id` schema in Neon; no schema migration is
required. Department routes require Company Admin authentication and the
`settings-department-management` permission. Tenant IDs are taken only from
the authenticated session.

- `GET /api/departments` — company-scoped list; accepts `search` (department
  name/code), `status`, `page`, and `limit`.
- `POST /api/departments`, `GET /api/departments/:id`,
  `PUT /api/departments/:id`, `PATCH /api/departments/:id/status`, and
  `DELETE /api/departments/:id` — CRUD and status operations. Codes use an
  atomic company-specific counter (`DEP-<company-code>-NNNNN`). Deletion is
  rejected while employees are assigned.
- `POST /api/departments/standard` — add any missing standard departments
  (Administration, Sales, Store, Finance, and Human Resources) to the
  authenticated company. Repeated requests skip departments that already exist.
- `GET /api/departments/available-employees` and
  `GET /api/departments/:id/employees` — same-company employee records; the
  available list requires an active Employee business role.
- `PATCH /api/employees/:id/department` — assign, move, or unassign an
  employee using `{ "departmentId": "..." }` (or `null` to unassign).
- `GET /api/departments/:id/default-roles` and
  `PUT /api/departments/:id/default-roles` — read or replace
  `{ "roleIds": ["..."] }` recommendations. Default roles are not granted to
  employee accounts.

Example Postman requests use the Company Admin access token:

```http
POST /api/departments
Authorization: Bearer <company-admin-access-token>
Content-Type: application/json

{
  "departmentName": "Finance",
  "managerPersonId": "42",
  "description": "Finance operations",
  "status": "ACTIVE",
  "defaultRoleIds": ["3"]
}

PATCH /api/employees/42/department
Authorization: Bearer <company-admin-access-token>
Content-Type: application/json

{
  "departmentId": "7"
}
```

Do not send `companyId` or `departmentCode`; the server derives the tenant and
generates the code. Role choices come from the existing
`GET /api/company/access-control` response.

## System Settings

System Settings uses the existing Neon tables; this integration does not add
or alter tables. Company endpoints use the authenticated Company Admin and
derive `company_id` from its verified session. Super Admin license operations
use the authenticated Super Admin context.

- `GET`, `PUT /api/company/settings/general` — read or update the current
  company's profile fields in `companies`.
- `GET`, `PUT /api/company/settings/security` — read or update supported
  password requirements and session timeout in `security_settings`. Password
  rules are enforced when company-admin passwords are created or changed.
- `GET`, `PUT /api/company/settings/preferences` — read or update currency,
  date format, time zone, language, financial-year start, decimal precision,
  theme, logo display, and notification preferences in `company_preferences`.
  Existing module availability preferences remain managed by the current
  frontend preference model.
- `GET /api/company/settings/license` — read the current company's
  subscription and latest license. License identifiers are not exposed to
  company users.
- `GET /api/company/access-control` — read company roles, permissions,
  departments, and user accounts.
- `POST /api/company/access-control/roles` — synchronize roles and
  permissions. `POST /api/company/access-control/users` — create or update
  company user accounts linked to existing employee `persons` records.
  Authentication accounts are stored in `company_admins`, with role
  assignments in `user_roles`; the legacy `users` table is not used for these
  accounts. Both routes enforce the corresponding settings permissions.
  Permissions are granted through roles; per-user permission overrides are not
  persisted by the existing schema.
- `GET`, `PUT /api/super-admin/companies/:companyId/license` — allow a
  Super Admin to view or activate, suspend, expire, or renew the company's
  latest `company_licenses` record and synchronize the existing
  `companies.subscription_*` fields.

Department CRUD and employee assignment endpoints are listed above. Settings,
access-control, and department writes are recorded in
`settings_audit_logs`. Login-attempt lockout, password history, and two-factor
authentication are intentionally unavailable because the existing
authentication schema does not provide the tracking or challenge state those
controls require.

Postman company-create JSON includes the company fields and this nested account:

```json
{
  "companyName": "Example Company",
  "email": "company@example.com",
  "phoneNumber": "+251911000000",
  "address": "Addis Ababa",
  "country": "Ethiopia",
  "businessType": "Technology",
  "subscriptionPlan": "STANDARD",
  "systemAdmin": {
    "fullName": "Company Administrator",
    "username": "companyadmin",
    "email": "admin@example.com",
    "phoneNumber": "+251922000000",
    "initialPassword": "Choose-A-Strong-Password-123!",
    "confirmInitialPassword": "Choose-A-Strong-Password-123!"
  }
}
```

Send `Authorization: Bearer <super-admin-access-token>` and JSON content type.
Success is HTTP 201 and includes the Company Verification Code, administrator
identity, and `emailDelivery.status`; it never includes the password.

Brevo currently rejects this account with SMTP `502 5.7.0` until the SMTP
account is activated. Database account creation can succeed while delivery is
reported as `FAILED`; activate the Brevo SMTP account before expecting the
welcome email to arrive.

Password reset requests return the same neutral response whether or not an active
account matches. Reset links are sent through the configured Brevo SMTP transport,
expire after 15 minutes, and contain a token whose SHA-256 hash alone is stored in
the database. Previous unused reset tokens are invalidated, and successful resets
revoke the account's existing sessions.
`EMAIL_FROM` must be a sender address verified in Brevo; it is not inferred from
the SMTP login.

The frontend recovery page is `/super-admin/forgot-password`; email links open
`/super-admin/reset-password?token=...`. The reset API accepts:

```json
{
  "token": "reset-token-from-email",
  "newPassword": "your-new-password"
}
```

Passwords require at least 4 characters and may not exceed bcrypt's 72-byte
input limit.

Company accounts can request a reset at `/company/forgot-password` using their
Company Verification Code and registered email address. Reset links open
`/company/reset-password?token=...`; they expire after 15 minutes, are stored as
SHA-256 hashes, and revoke the account's existing sessions when used. Company
password reset emails use the configured Brevo SMTP transport.

## Tests

```powershell
npm.cmd test
```

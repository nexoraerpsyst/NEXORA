const { METADATA_FIELDS_BY_TYPE } = require("./voucher.validation");

function metadataError(message) {
  return Object.assign(new Error(message), { statusCode: 400 });
}

function dateText(value) {
  if (value instanceof Date) return value.toISOString().slice(0, 10);
  return value || null;
}

function normalizeMetadata(metadata) {
  if (!metadata) return null;
  return {
    departmentId: metadata.departmentId ?? metadata.department_id ?? null,
    responsibleEmployeeId: metadata.responsibleEmployeeId ?? metadata.responsible_employee_id ?? null,
    authorizedEmployeeId: metadata.authorizedEmployeeId ?? metadata.authorized_employee_id ?? null,
    reason: metadata.reason ?? null,
    purpose: metadata.purpose ?? null,
    conditionCode: (metadata.conditionCode ?? metadata.condition_code ?? null) === null
      ? null
      : String(metadata.conditionCode ?? metadata.condition_code).toLowerCase(),
    orderDate: dateText(metadata.orderDate ?? metadata.order_date),
    expectedDate: dateText(metadata.expectedDate ?? metadata.expected_date),
    receivingDate: dateText(metadata.receivingDate ?? metadata.receiving_date),
  };
}

async function validateVoucherMetadata(client, companyId, voucherType, metadata) {
  if (!metadata) return null;
  const fields = METADATA_FIELDS_BY_TYPE[voucherType];
  const normalized = normalizeMetadata(metadata);
  for (const key of [
    "departmentId",
    "responsibleEmployeeId",
    "authorizedEmployeeId",
    "reason",
    "purpose",
    "conditionCode",
    "orderDate",
    "expectedDate",
    "receivingDate",
  ]) {
    const column = {
      departmentId: "departmentId",
      responsibleEmployeeId: "responsibleEmployeeId",
      authorizedEmployeeId: "authorizedEmployeeId",
      reason: "reason",
      purpose: "purpose",
      conditionCode: "conditionCode",
      orderDate: "orderDate",
      expectedDate: "expectedDate",
      receivingDate: "receivingDate",
    }[key];
    const snake = key.replace(/[A-Z]/g, (letter) => `_${letter.toLowerCase()}`);
    if (!fields.has(key) && normalized[column] !== null) {
      throw metadataError(`Metadata field ${key} is not supported for ${voucherType}`);
    }
    if (normalized[column] === null) continue;
    if (["departmentId", "responsibleEmployeeId", "authorizedEmployeeId"].includes(key)) {
      continue;
    }
    if (["orderDate", "expectedDate", "receivingDate"].includes(key)) continue;
    if (typeof normalized[column] !== "string") {
      throw metadataError(`Metadata field ${snake} must be text`);
    }
  }

  if (normalized.conditionCode !== null &&
      !["good", "damaged", "lost"].includes(String(normalized.conditionCode).toLowerCase())) {
    throw metadataError("Metadata condition must be good, damaged, or lost");
  }
  if (normalized.orderDate && normalized.expectedDate &&
      normalized.expectedDate < normalized.orderDate) {
    throw metadataError("Expected date cannot be before the order date");
  }

  if (normalized.departmentId !== null) {
    const department = await client.query(
      `SELECT id FROM public.departments
       WHERE id = $1 AND company_id = $2 AND status = 'ACTIVE'`,
      [normalized.departmentId, companyId],
    );
    if (department.rowCount === 0) {
      throw metadataError("Department is missing, inactive, or belongs to another company");
    }
  }
  const employeeIds = [
    normalized.responsibleEmployeeId,
    normalized.authorizedEmployeeId,
  ].filter((id) => id !== null).map(String);
  if (employeeIds.length) {
    const employees = await client.query(
      `SELECT id FROM public.employee_details
       WHERE company_id = $1 AND id = ANY($2::bigint[])
         AND employment_status = 'ACTIVE'`,
      [companyId, [...new Set(employeeIds)]],
    );
    if (employees.rowCount !== new Set(employeeIds).size) {
      throw metadataError("Every employee must be active and belong to the authenticated company");
    }
  }
  return normalized;
}

async function loadVoucherMetadata(client, companyId, voucherId) {
  const result = await client.query(
    `SELECT department_id, responsible_employee_id, authorized_employee_id,
            reason, purpose, condition_code, order_date, expected_date,
            receiving_date
     FROM public.business_voucher_metadata
     WHERE company_id = $1 AND voucher_id = $2`,
    [companyId, voucherId],
  );
  return result.rowCount ? result.rows[0] : null;
}

async function saveVoucherMetadata(client, companyId, voucherId, metadata) {
  const normalized = normalizeMetadata(metadata);
  await client.query(
    `INSERT INTO public.business_voucher_metadata (
       company_id, voucher_id, department_id, responsible_employee_id,
       authorized_employee_id, reason, purpose, condition_code, order_date,
       expected_date, receiving_date
     )
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)
     ON CONFLICT (company_id, voucher_id) DO UPDATE
     SET department_id = EXCLUDED.department_id,
         responsible_employee_id = EXCLUDED.responsible_employee_id,
         authorized_employee_id = EXCLUDED.authorized_employee_id,
         reason = EXCLUDED.reason,
         purpose = EXCLUDED.purpose,
         condition_code = EXCLUDED.condition_code,
         order_date = EXCLUDED.order_date,
         expected_date = EXCLUDED.expected_date,
         receiving_date = EXCLUDED.receiving_date,
         updated_at = NOW()`,
    [
      companyId,
      voucherId,
      normalized.departmentId,
      normalized.responsibleEmployeeId,
      normalized.authorizedEmployeeId,
      normalized.reason,
      normalized.purpose,
      normalized.conditionCode,
      normalized.orderDate,
      normalized.expectedDate,
      normalized.receivingDate,
    ],
  );
}

module.exports = {
  validateVoucherMetadata,
  loadVoucherMetadata,
  saveVoucherMetadata,
  normalizeMetadata,
};

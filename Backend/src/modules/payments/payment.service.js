const pool = require("../../config/database");
const { recordActivityLog } = require("../activity-logs/activityLog.service");

function httpError(message, statusCode) {
  return Object.assign(new Error(message), { statusCode });
}

async function inTransaction(callback) {
  const client = await pool.connect();
  let started = false;
  try {
    await client.query("BEGIN");
    started = true;
    const result = await callback(client);
    await client.query("COMMIT");
    started = false;
    return result;
  } catch (error) {
    if (started) {
      try {
        await client.query("ROLLBACK");
      } catch (rollbackError) {
        error.rollbackError = rollbackError;
      }
    }
    throw error;
  } finally {
    client.release();
  }
}

function convertUniqueViolation(error, message) {
  if (error.code === "23505") return httpError(message, 409);
  return error;
}

function moneyInMinorUnits(value) {
  const [whole, fraction = ""] = String(value).split(".");
  return BigInt(whole) * 100n + BigInt(fraction.padEnd(2, "0"));
}

async function assertActiveActor(client, companyId, actorId) {
  const result = await client.query(
    `SELECT id
     FROM public.company_admins
     WHERE id = $1 AND company_id = $2 AND account_status = 'ACTIVE'
     FOR SHARE`,
    [actorId, companyId],
  );
  if (result.rowCount === 0) {
    throw httpError("Authenticated company administrator is unavailable", 403);
  }
}

async function listPaymentMethods(companyId, includeInactive = true) {
  const result = await pool.query(
    `SELECT id::text AS id, company_id::text AS "companyId",
            method_code AS "methodCode", method_name AS "methodName",
            description, method_type AS "methodType", is_system AS "isSystem",
            is_active AS "isActive", requires_reference AS "requiresReference",
            display_order AS "displayOrder", created_at AS "createdAt",
            updated_at AS "updatedAt",
            CASE WHEN company_id IS NULL THEN 'global' ELSE 'company' END AS scope
     FROM public.payment_methods
     WHERE (company_id IS NULL OR company_id = $1)
       AND ($2::boolean OR is_active = TRUE)
     ORDER BY display_order, method_name, id`,
    [companyId, includeInactive],
  );
  return result.rows;
}

async function createPaymentMethod(companyId, input, actor) {
  try {
    return await inTransaction(async (client) => {
      await assertActiveActor(client, companyId, actor.userId);
      const result = await client.query(
        `INSERT INTO public.payment_methods (
           company_id, method_code, method_name, description, method_type,
           is_system, is_active, requires_reference, display_order
         )
         VALUES ($1, UPPER($2), BTRIM($3), NULLIF(BTRIM($4), ''),
                 UPPER($5), FALSE, TRUE, $6, COALESCE($7, 0))
         RETURNING id::text AS id`,
        [
          companyId,
          input.methodCode,
          input.methodName,
          input.description || null,
          input.methodType || "OTHER",
          input.requiresReference === true,
          input.displayOrder ?? 0,
        ],
      );
      await recordActivityLog({
        companyId,
        userId: actor.userId,
        action: "CREATE",
        module: "misc-payment-methods",
        entityType: "payment_method",
        entityId: result.rows[0].id,
        description: "Created a company payment method",
        ipAddress: actor.ipAddress,
        userAgent: actor.userAgent,
      }, client);
      return result.rows[0].id;
    });
  } catch (error) {
    throw convertUniqueViolation(error, "A payment method with this code already exists for the company");
  }
}

async function updatePaymentMethod(companyId, methodId, input, actor) {
  try {
    return await inTransaction(async (client) => {
      await assertActiveActor(client, companyId, actor.userId);
      const result = await client.query(
        `UPDATE public.payment_methods
         SET method_code = COALESCE(UPPER($3), method_code),
             method_name = COALESCE(BTRIM($4), method_name),
             description = CASE WHEN $5::boolean THEN NULLIF(BTRIM($6), '')
                                ELSE description END,
             method_type = COALESCE(UPPER($7), method_type),
             is_active = COALESCE($8, is_active),
             requires_reference = COALESCE($9, requires_reference),
             display_order = COALESCE($10, display_order),
             updated_at = NOW()
         WHERE id = $1 AND company_id = $2 AND is_system = FALSE
         RETURNING id::text AS id`,
        [
          methodId,
          companyId,
          input.methodCode || null,
          input.methodName || null,
          input.description !== undefined,
          input.description || null,
          input.methodType || null,
          input.isActive ?? null,
          input.requiresReference ?? null,
          input.displayOrder ?? null,
        ],
      );
      if (result.rowCount === 0) throw httpError("Company payment method not found", 404);
      await recordActivityLog({
        companyId,
        userId: actor.userId,
        action: "UPDATE",
        module: "misc-payment-methods",
        entityType: "payment_method",
        entityId: methodId,
        description: "Updated a company payment method",
        ipAddress: actor.ipAddress,
        userAgent: actor.userAgent,
      }, client);
      return result.rows[0].id;
    });
  } catch (error) {
    throw convertUniqueViolation(error, "A payment method with this code already exists for the company");
  }
}

async function listPaymentAccounts(companyId, includeInactive = true) {
  const result = await pool.query(
    `SELECT account.id::text AS id,
            account.payment_method_id::text AS "paymentMethodId",
            method.method_code AS "methodCode",
            method.method_name AS "methodName",
            account.account_name AS "accountName",
            account.account_type AS "accountType",
            account.currency_code AS "currencyCode",
            account.status,
            account.created_at AS "createdAt",
            account.updated_at AS "updatedAt"
     FROM public.payment_accounts account
     JOIN public.payment_methods method ON method.id = account.payment_method_id
     WHERE account.company_id = $1
       AND ($2::boolean OR account.status = 'ACTIVE')
     ORDER BY account.account_type, account.account_name, account.id`,
    [companyId, includeInactive],
  );
  return result.rows;
}

async function validateCompanyMethod(client, companyId, methodId) {
  const result = await client.query(
    `SELECT id, company_id, method_type, is_active
     FROM public.payment_methods
     WHERE id = $1 AND (company_id IS NULL OR company_id = $2)
     FOR SHARE`,
    [methodId, companyId],
  );
  if (!result.rows[0] || !result.rows[0].is_active) {
    throw httpError("Payment method is unavailable", 400);
  }
  return result.rows[0];
}

function accountTypeMatches(methodType, accountType) {
  if (methodType === "CASH") return accountType === "CASH";
  if (methodType === "BANK" || methodType === "CARD" || methodType === "CHEQUE") {
    return accountType === "BANK";
  }
  if (methodType === "MOBILE_MONEY") return accountType === "MOBILE_MONEY";
  return true;
}

async function createPaymentAccount(companyId, input, actor) {
  try {
    return await inTransaction(async (client) => {
      await assertActiveActor(client, companyId, actor.userId);
      const method = await validateCompanyMethod(client, companyId, input.paymentMethodId);
      if (!accountTypeMatches(method.method_type, input.accountType)) {
        throw httpError("Payment account type does not match the selected method type", 400);
      }
      const result = await client.query(
        `INSERT INTO public.payment_accounts (
           company_id, payment_method_id, account_name, account_type,
           currency_code, status, created_by
         )
         VALUES ($1, $2, BTRIM($3), UPPER($4), UPPER($5), 'ACTIVE', $6)
         RETURNING id::text AS id`,
        [
          companyId,
          input.paymentMethodId,
          input.accountName,
          input.accountType,
          input.currencyCode || "ETB",
          actor.userId,
        ],
      );
      await recordActivityLog({
        companyId,
        userId: actor.userId,
        action: "CREATE",
        module: "payment-accounts",
        entityType: "payment_account",
        entityId: result.rows[0].id,
        description: "Created a company payment account",
        ipAddress: actor.ipAddress,
        userAgent: actor.userAgent,
      }, client);
      return result.rows[0].id;
    });
  } catch (error) {
    throw convertUniqueViolation(error, "A payment account with this name already exists for the company");
  }
}

async function updatePaymentAccount(companyId, accountId, input, actor) {
  try {
    return await inTransaction(async (client) => {
      await assertActiveActor(client, companyId, actor.userId);
      const current = await client.query(
        `SELECT payment_method_id::text AS "paymentMethodId",
                account_type AS "accountType"
         FROM public.payment_accounts
         WHERE company_id = $1 AND id = $2
         FOR UPDATE`,
        [companyId, accountId],
      );
      if (current.rowCount === 0) throw httpError("Payment account not found", 404);
      const method = await validateCompanyMethod(
        client,
        companyId,
        input.paymentMethodId || current.rows[0].paymentMethodId,
      );
      if (!accountTypeMatches(
        method.method_type,
        String(input.accountType || current.rows[0].accountType).toUpperCase(),
      )) {
        throw httpError("Payment account type does not match the selected method type", 400);
      }
      const result = await client.query(
        `UPDATE public.payment_accounts
         SET payment_method_id = COALESCE($3, payment_method_id),
             account_name = COALESCE(BTRIM($4), account_name),
             account_type = COALESCE(UPPER($5), account_type),
             currency_code = COALESCE(UPPER($6), currency_code),
             status = COALESCE(UPPER($7), status),
             updated_by = $8,
             updated_at = NOW()
         WHERE id = $1 AND company_id = $2
         RETURNING id::text AS id`,
        [
          accountId,
          companyId,
          input.paymentMethodId || null,
          input.accountName || null,
          input.accountType || null,
          input.currencyCode || null,
          input.status || null,
          actor.userId,
        ],
      );
      if (result.rowCount === 0) throw httpError("Payment account not found", 404);
      await recordActivityLog({
        companyId,
        userId: actor.userId,
        action: "UPDATE",
        module: "payment-accounts",
        entityType: "payment_account",
        entityId: accountId,
        description: "Updated a company payment account",
        ipAddress: actor.ipAddress,
        userAgent: actor.userAgent,
      }, client);
      return result.rows[0].id;
    });
  } catch (error) {
    throw convertUniqueViolation(error, "A payment account with this name already exists for the company");
  }
}

async function lockEligibleVouchers(client, companyId, direction, allocations, paymentId = null) {
  const voucherIds = allocations.map((allocation) => String(allocation.voucherId)).sort(
    (left, right) => BigInt(left) < BigInt(right) ? -1 : BigInt(left) > BigInt(right) ? 1 : 0,
  );
  const result = await client.query(
    `SELECT id::text AS id, voucher_type, status, grand_total::text AS "grandTotal",
            related_voucher_id::text AS "relatedVoucherId"
     FROM public.business_vouchers
     WHERE company_id = $1 AND id = ANY($2::bigint[])
     ORDER BY id
     FOR UPDATE`,
    [companyId, voucherIds],
  );
  if (result.rowCount !== voucherIds.length) {
    throw httpError("One or more vouchers are unavailable to this company", 404);
  }
  const vouchersById = new Map(result.rows.map((voucher) => [String(voucher.id), voucher]));
  for (const allocation of allocations) {
    const voucher = vouchersById.get(String(allocation.voucherId));
    const eligibleType = direction === "INCOMING"
      ? ["CREDIT_SALE", "CASH_SALE"].includes(voucher.voucher_type)
      : voucher.voucher_type === "SALES_RETURN";
    if (!eligibleType || voucher.status !== "posted") {
      throw httpError(
        direction === "INCOMING"
          ? "Customer receipts can only be allocated to posted cash or credit sales"
          : "Cash refunds can only be allocated to posted sales returns",
        400,
      );
    }
    if (direction === "OUTGOING" && !voucher.related_voucher_id) {
      throw httpError("A sales return must reference its original sale before it can be refunded", 400);
    }
    if (direction === "OUTGOING") {
      const originalSale = await client.query(
        `SELECT id
         FROM public.business_vouchers
         WHERE company_id = $1 AND id = $2
           AND voucher_type IN ('CASH_SALE', 'CREDIT_SALE')
           AND status = 'posted'
         FOR SHARE`,
        [companyId, voucher.related_voucher_id],
      );
      if (originalSale.rowCount === 0) {
        throw httpError("The sales return's original sale is not available for refund", 409);
      }
    }

    const reservedResult = await client.query(
      `SELECT
         COALESCE((
           SELECT SUM(legacy.applied_amount)
           FROM public.business_voucher_payments legacy
           WHERE legacy.company_id = $1 AND legacy.voucher_id = $2
             AND legacy.direction = $3
             AND legacy.status IN ('pending', 'approved', 'posted')
             AND legacy.id <> COALESCE($4::bigint, 0)
             AND NOT EXISTS (
               SELECT 1 FROM public.payment_allocations allocation
               WHERE allocation.company_id = legacy.company_id
                 AND allocation.payment_id = legacy.id
             )
         ), 0)
         +
         COALESCE((
           SELECT SUM(allocation.allocated_amount)
           FROM public.payment_allocations allocation
           JOIN public.business_voucher_payments payment
             ON payment.company_id = allocation.company_id
            AND payment.id = allocation.payment_id
           WHERE allocation.company_id = $1 AND allocation.voucher_id = $2
             AND payment.direction = $3
             AND payment.status IN ('pending', 'approved', 'posted')
             AND allocation.status IN ('pending', 'approved', 'posted')
             AND payment.id <> COALESCE($4::bigint, 0)
         ), 0)::numeric AS reserved_amount`,
      [companyId, voucher.id, direction, paymentId],
    );
    const isWithinAvailableAmount = await client.query(
      `SELECT $1::numeric + $2::numeric <= $3::numeric AS allowed`,
      [
        reservedResult.rows[0].reserved_amount,
        allocation.amount,
        voucher.grandTotal,
      ],
    );
    if (!isWithinAvailableAmount.rows[0].allowed) {
      throw httpError("Allocation exceeds the remaining eligible voucher amount", 409);
    }
  }
}

async function createPayment(companyId, input, actor) {
  try {
    return await inTransaction(async (client) => {
      await assertActiveActor(client, companyId, actor.userId);
      const accountResult = await client.query(
        `SELECT id, payment_method_id, currency_code
         FROM public.payment_accounts
         WHERE id = $1 AND company_id = $2 AND status = 'ACTIVE'
         FOR SHARE`,
        [input.paymentAccountId, companyId],
      );
      const account = accountResult.rows[0];
      if (!account) throw httpError("Active payment account is required", 400);
      const direction = String(input.direction).toUpperCase();
      const methodId = input.paymentMethodId || (
        direction === "TRANSFER" ? String(account.payment_method_id) : null
      );
      if (!methodId || String(account.payment_method_id) !== String(methodId)) {
        throw httpError("Active payment account does not belong to the selected payment method", 400);
      }
      const method = await validateCompanyMethod(client, companyId, methodId);
      const currencyCode = String(input.currencyCode || account.currency_code || "ETB").toUpperCase();
      if (currencyCode !== account.currency_code) {
        throw httpError("Payment currency must match the selected payment account", 400);
      }
      let destinationAccountId = null;
      if (direction === "TRANSFER") {
        const destination = await client.query(
          `SELECT id, currency_code
           FROM public.payment_accounts
           WHERE id = $1 AND company_id = $2 AND status = 'ACTIVE'
           FOR SHARE`,
          [input.transferToAccountId, companyId],
        );
        if (destination.rowCount === 0 ||
            String(destination.rows[0].id) === String(account.id)) {
          throw httpError("Choose a different active destination account in this company", 400);
        }
        if (destination.rows[0].currency_code !== account.currency_code) {
          throw httpError("Both transfer accounts must use the same currency", 400);
        }
        destinationAccountId = destination.rows[0].id;
      }
      if (method.requires_reference && !String(input.reference || "").trim()) {
        throw httpError("A reference is required for this payment method", 400);
      }
      const allocations = input.allocations || [];
      if (direction !== "TRANSFER") {
        await lockEligibleVouchers(client, companyId, direction, allocations);
        const allocationTotal = allocations.reduce(
          (sum, allocation) => sum + moneyInMinorUnits(allocation.amount),
          0n,
        );
        if (allocationTotal !== moneyInMinorUnits(input.amount)) {
          throw httpError("Payment amount must equal the total allocated amount", 400);
        }
      }
      const paymentResult = await client.query(
        `INSERT INTO public.business_voucher_payments (
           company_id, voucher_id, payment_date, amount, applied_amount,
           change_amount, payment_method, payment_reference, status, created_by,
           payment_method_id, payment_account_id, transfer_to_account_id,
           direction, currency_code
         )
         SELECT $1, NULL, COALESCE($2::date, CURRENT_DATE), $3::numeric,
                CASE WHEN $6 = 'TRANSFER' THEN 0 ELSE $3::numeric END,
                0, CASE WHEN $6 = 'TRANSFER' THEN 'Account transfer'
                        ELSE method.method_name END,
                NULLIF(BTRIM($4), ''), 'pending', $5,
                method.id, account.id, $10, UPPER($6), UPPER($7)
         FROM public.payment_methods method
         JOIN public.payment_accounts account
           ON account.id = $8 AND account.company_id = $1
         WHERE method.id = $9
         RETURNING id::text AS id`,
        [
          companyId,
          input.paymentDate || null,
          input.amount,
          input.reference || null,
          actor.userId,
          input.direction,
          currencyCode,
          input.paymentAccountId,
          methodId,
          destinationAccountId,
        ],
      );
      if (paymentResult.rowCount !== 1) {
        throw httpError("Payment method or account is unavailable", 400);
      }
      const paymentId = paymentResult.rows[0].id;
      for (const allocation of allocations) {
        await client.query(
          `INSERT INTO public.payment_allocations (
             company_id, payment_id, voucher_id, allocated_amount, created_by
           )
           VALUES ($1, $2, $3, $4::numeric, $5)`,
          [companyId, paymentId, allocation.voucherId, allocation.amount, actor.userId],
        );
      }
      await recordActivityLog({
        companyId,
        userId: actor.userId,
        action: "CREATE",
        module: "payment",
        entityType: "payment_transaction",
        entityId: paymentId,
        description: "Created a pending payment transaction",
        ipAddress: actor.ipAddress,
        userAgent: actor.userAgent,
      }, client);
      return fetchPayment(client, companyId, paymentId);
    });
  } catch (error) {
    throw convertUniqueViolation(error, "This payment reference already exists for the selected method");
  }
}

async function fetchPayment(client, companyId, paymentId) {
  const result = await client.query(
    `SELECT payment.id::text AS id, payment.payment_date AS "paymentDate",
            payment.amount::text AS amount, payment.applied_amount::text AS "appliedAmount",
            payment.change_amount::text AS "changeAmount",
            payment.payment_method AS "paymentMethod",
            payment.payment_method_id::text AS "paymentMethodId",
            payment.payment_account_id::text AS "paymentAccountId",
            account.account_name AS "paymentAccountName",
            payment.transfer_to_account_id::text AS "transferToAccountId",
            destination.account_name AS "transferToAccountName",
            payment.payment_reference AS reference, payment.direction,
            payment.currency_code AS "currencyCode", payment.status,
            payment.created_by::text AS "createdBy", payment.posted_by::text AS "postedBy",
            payment.created_at AS "createdAt", payment.updated_at AS "updatedAt",
            payment.reversed_at AS "reversedAt", payment.reversal_reason AS "reversalReason",
            payment.reversal_of_payment_id::text AS "reversalOfPaymentId"
     FROM public.business_voucher_payments payment
     LEFT JOIN public.payment_accounts account
       ON account.company_id = payment.company_id
      AND account.id = payment.payment_account_id
     LEFT JOIN public.payment_accounts destination
       ON destination.company_id = payment.company_id
      AND destination.id = payment.transfer_to_account_id
     WHERE payment.company_id = $1 AND payment.id = $2`,
    [companyId, paymentId],
  );
  if (result.rowCount === 0) throw httpError("Payment not found", 404);
  const allocations = await client.query(
    `SELECT allocation.id::text AS id,
            COALESCE(allocation.voucher_id, payment.voucher_id)::text AS "voucherId",
            voucher.voucher_number AS "voucherNumber",
            COALESCE(allocation.allocated_amount, payment.applied_amount)::text AS amount,
            COALESCE(allocation.status, payment.status) AS status
     FROM public.business_voucher_payments payment
     LEFT JOIN public.payment_allocations allocation
       ON allocation.company_id = payment.company_id
      AND allocation.payment_id = payment.id
     JOIN public.business_vouchers voucher
       ON voucher.company_id = payment.company_id
      AND voucher.id = COALESCE(allocation.voucher_id, payment.voucher_id)
     WHERE payment.company_id = $1 AND payment.id = $2
       AND (allocation.id IS NOT NULL OR payment.voucher_id IS NOT NULL)
     ORDER BY allocation.id NULLS FIRST`,
    [companyId, paymentId],
  );
  return { ...result.rows[0], allocations: allocations.rows };
}

async function getPayment(companyId, paymentId) {
  const client = await pool.connect();
  try {
    return await fetchPayment(client, companyId, paymentId);
  } finally {
    client.release();
  }
}

async function listPayments(companyId, query) {
  const filters = ["payment.company_id = $1"];
  const values = [companyId];
  if (query.direction) {
    values.push(String(query.direction).toUpperCase());
    filters.push(`payment.direction = $${values.length}`);
  }
  if (query.status) {
    values.push(String(query.status).toLowerCase());
    filters.push(`payment.status = $${values.length}`);
  }
  if (query.from) {
    values.push(query.from);
    filters.push(`payment.payment_date >= $${values.length}::date`);
  }
  if (query.to) {
    values.push(query.to);
    filters.push(`payment.payment_date <= $${values.length}::date`);
  }
  const where = filters.join(" AND ");
  const page = Number(query.page || 1);
  const limit = Number(query.limit || 25);
  const count = await pool.query(
    `SELECT COUNT(*)::int AS total
     FROM public.business_voucher_payments payment
     WHERE ${where}`,
    values,
  );
  const listValues = [...values, limit, (page - 1) * limit];
  const result = await pool.query(
    `SELECT payment.id::text AS id,
            payment.payment_date AS "paymentDate",
            payment.amount::text AS amount,
            payment.applied_amount::text AS "appliedAmount",
            payment.payment_method AS "paymentMethod",
            payment.payment_reference AS reference,
            payment.direction, payment.currency_code AS "currencyCode",
            payment.status, payment.created_at AS "createdAt",
            payment.reversed_at AS "reversedAt",
            source_account.account_name AS "paymentAccountName",
            destination_account.account_name AS "transferToAccountName",
            COALESCE(
              JSONB_AGG(DISTINCT JSONB_BUILD_OBJECT(
                'voucherId', voucher.id::text,
                'voucherNumber', voucher.voucher_number,
                'amount', COALESCE(allocation.allocated_amount, payment.applied_amount)::text
              )) FILTER (WHERE voucher.id IS NOT NULL),
              '[]'::jsonb
            ) AS allocations
     FROM public.business_voucher_payments payment
     LEFT JOIN public.payment_allocations allocation
       ON allocation.company_id = payment.company_id
      AND allocation.payment_id = payment.id
     LEFT JOIN public.business_vouchers voucher
       ON voucher.company_id = payment.company_id
      AND voucher.id = COALESCE(allocation.voucher_id, payment.voucher_id)
     LEFT JOIN public.payment_accounts source_account
       ON source_account.company_id = payment.company_id
      AND source_account.id = payment.payment_account_id
     LEFT JOIN public.payment_accounts destination_account
       ON destination_account.company_id = payment.company_id
      AND destination_account.id = payment.transfer_to_account_id
     WHERE ${where}
     GROUP BY payment.id, source_account.account_name, destination_account.account_name
     ORDER BY payment.payment_date DESC, payment.id DESC
     LIMIT $${listValues.length - 1} OFFSET $${listValues.length}`,
    listValues,
  );
  return {
    payments: result.rows,
    pagination: {
      page,
      limit,
      total: count.rows[0].total,
      totalPages: Math.ceil(count.rows[0].total / limit),
    },
  };
}

async function listEligibleVouchers(companyId, direction) {
  const voucherType = direction === "INCOMING" ? "CREDIT_SALE" : "SALES_RETURN";
  const result = await pool.query(
    `SELECT voucher.id::text AS id,
            voucher.voucher_number AS "voucherNumber",
            voucher.voucher_date AS "voucherDate",
            voucher.business_entity_id::text AS "businessEntityId",
            voucher.currency_code AS "currencyCode",
            voucher.grand_total::text AS "grandTotal",
            GREATEST(
              voucher.grand_total
              - COALESCE((
                SELECT SUM(legacy.applied_amount)
                FROM public.business_voucher_payments legacy
                WHERE legacy.company_id = voucher.company_id
                  AND legacy.voucher_id = voucher.id
                  AND legacy.direction = $2
                  AND legacy.status IN ('pending', 'approved', 'posted')
                  AND NOT EXISTS (
                    SELECT 1 FROM public.payment_allocations allocation
                    WHERE allocation.company_id = legacy.company_id
                      AND allocation.payment_id = legacy.id
                  )
              ), 0)
              - COALESCE((
                SELECT SUM(allocation.allocated_amount)
                FROM public.payment_allocations allocation
                JOIN public.business_voucher_payments payment
                  ON payment.company_id = allocation.company_id
                 AND payment.id = allocation.payment_id
                WHERE allocation.company_id = voucher.company_id
                  AND allocation.voucher_id = voucher.id
                  AND allocation.status IN ('pending', 'approved', 'posted')
                  AND payment.status IN ('pending', 'approved', 'posted')
                  AND payment.direction = $2
              ), 0),
              0
            )::text AS "outstandingBalance"
     FROM public.business_vouchers voucher
     WHERE voucher.company_id = $1
       AND voucher.voucher_type = $3
       AND voucher.status = 'posted'
       AND voucher.grand_total > 0
       AND (
         $2 = 'INCOMING'
         OR EXISTS (
           SELECT 1
           FROM public.business_vouchers original_sale
           WHERE original_sale.company_id = voucher.company_id
             AND original_sale.id = voucher.related_voucher_id
             AND original_sale.voucher_type IN ('CASH_SALE', 'CREDIT_SALE')
             AND original_sale.status = 'posted'
         )
       )
     ORDER BY voucher.voucher_date DESC, voucher.id DESC
     LIMIT 500`,
    [companyId, direction, voucherType],
  );
  return result.rows;
}

async function updatePaymentStatus(companyId, paymentId, action, actor, reason = null) {
  return inTransaction(async (client) => {
    await assertActiveActor(client, companyId, actor.userId);
    const paymentResult = await client.query(
      `SELECT id::text AS id, status, direction, amount::text AS amount,
              applied_amount::text AS "appliedAmount"
       FROM public.business_voucher_payments
       WHERE company_id = $1 AND id = $2
       FOR UPDATE`,
      [companyId, paymentId],
    );
    const payment = paymentResult.rows[0];
    if (!payment) throw httpError("Payment not found", 404);
    if (action === "approve" && payment.status !== "pending") {
      throw httpError("Only pending payments can be approved", 409);
    }
    if (action === "post" && payment.status !== "approved") {
      throw httpError("Only approved payments can be posted", 409);
    }
    if (action === "reverse" && payment.status !== "posted") {
      throw httpError("Only posted payments can be reversed", 409);
    }

    const allocations = await client.query(
      `SELECT voucher_id::text AS "voucherId",
              allocated_amount::text AS amount
       FROM public.payment_allocations
       WHERE company_id = $1 AND payment_id = $2
       ORDER BY voucher_id
       FOR UPDATE`,
      [companyId, paymentId],
    );
    if (action !== "reverse" &&
        payment.direction !== "TRANSFER" &&
        allocations.rowCount === 0) {
      throw httpError("Payment has no eligible voucher allocations", 409);
    }
    if (action === "post" && payment.direction !== "TRANSFER") {
      await lockEligibleVouchers(
        client,
        companyId,
        payment.direction,
        allocations.rows,
        paymentId,
      );
      const total = await client.query(
        `SELECT COALESCE(SUM(allocated_amount), 0)::numeric AS amount
         FROM public.payment_allocations
         WHERE company_id = $1 AND payment_id = $2 AND status = 'approved'`,
        [companyId, paymentId],
      );
      const amountMatches = await client.query(
        `SELECT $1::numeric = $2::numeric AS matches`,
        [total.rows[0].amount, payment.applied_amount],
      );
      if (!amountMatches.rows[0].matches) {
        throw httpError("Payment allocations no longer match the payment total", 409);
      }
    }

    if (action === "approve") {
      await client.query(
        `UPDATE public.payment_allocations
         SET status = 'approved', updated_at = NOW()
         WHERE company_id = $1 AND payment_id = $2 AND status = 'pending'`,
        [companyId, paymentId],
      );
      await client.query(
        `UPDATE public.business_voucher_payments
         SET status = 'approved', updated_at = NOW()
         WHERE company_id = $1 AND id = $2`,
        [companyId, paymentId],
      );
    } else if (action === "post") {
      await client.query(
        `UPDATE public.payment_allocations
         SET status = 'posted', updated_at = NOW()
         WHERE company_id = $1 AND payment_id = $2 AND status = 'approved'`,
        [companyId, paymentId],
      );
      await client.query(
        `UPDATE public.business_voucher_payments
         SET status = 'posted',
             posted_by = $3,
             updated_at = NOW()
         WHERE company_id = $1 AND id = $2`,
        [companyId, paymentId, actor.userId],
      );
    } else {
      await client.query(
        `UPDATE public.payment_allocations
         SET status = 'reversed', updated_at = NOW()
         WHERE company_id = $1 AND payment_id = $2 AND status = 'posted'`,
        [companyId, paymentId],
      );
      await client.query(
        `UPDATE public.business_voucher_payments
         SET status = 'reversed',
             reversed_at = NOW(),
             reversed_by = $3,
             reversal_reason = $4,
             updated_at = NOW()
         WHERE company_id = $1 AND id = $2`,
        [companyId, paymentId, actor.userId, reason],
      );
    }
    await recordActivityLog({
      companyId,
      userId: actor.userId,
      action: action.toUpperCase(),
      module: "payment",
      entityType: "payment_transaction",
      entityId: paymentId,
      description: action === "reverse"
        ? "Reversed a posted payment transaction"
        : `${action[0].toUpperCase()}${action.slice(1)}d a payment transaction`,
      ipAddress: actor.ipAddress,
      userAgent: actor.userAgent,
    }, client);
    return fetchPayment(client, companyId, paymentId);
  });
}

async function paymentDashboard(companyId) {
  const result = await pool.query(
    `SELECT payment.currency_code AS "currencyCode",
            COALESCE(SUM(payment.applied_amount) FILTER (
              WHERE payment.direction = 'INCOMING' AND payment.status = 'posted'
            ), 0)::text AS "totalReceived",
            COALESCE(SUM(payment.amount) FILTER (
              WHERE payment.direction = 'OUTGOING' AND payment.status = 'posted'
            ), 0)::text AS "totalPaid",
            COUNT(*) FILTER (WHERE payment.status IN ('pending', 'approved'))::int
              AS "pendingApprovals"
     FROM public.business_voucher_payments payment
     WHERE payment.company_id = $1
     GROUP BY payment.currency_code
     ORDER BY payment.currency_code`,
    [companyId],
  );
  const receivables = await pool.query(
    `SELECT voucher.currency_code AS "currencyCode",
            COALESCE(SUM(
              GREATEST(voucher.grand_total - COALESCE(paid.amount, 0), 0)
            ), 0)::text AS amount
     FROM public.business_vouchers voucher
     LEFT JOIN LATERAL (
       SELECT
         COALESCE((
           SELECT SUM(payment.applied_amount)
           FROM public.business_voucher_payments payment
           WHERE payment.company_id = voucher.company_id
             AND payment.voucher_id = voucher.id
             AND payment.direction = 'INCOMING'
             AND payment.status = 'posted'
             AND NOT EXISTS (
               SELECT 1 FROM public.payment_allocations allocation
               WHERE allocation.company_id = payment.company_id
                 AND allocation.payment_id = payment.id
             )
         ), 0)
         +
         COALESCE((
           SELECT SUM(allocation.allocated_amount)
           FROM public.payment_allocations allocation
           JOIN public.business_voucher_payments payment
             ON payment.company_id = allocation.company_id
            AND payment.id = allocation.payment_id
           WHERE allocation.company_id = voucher.company_id
             AND allocation.voucher_id = voucher.id
             AND allocation.status = 'posted'
             AND payment.direction = 'INCOMING'
             AND payment.status = 'posted'
         ), 0) AS amount
     ) paid ON TRUE
     WHERE voucher.company_id = $1
       AND voucher.voucher_type = 'CREDIT_SALE'
       AND voucher.status = 'posted'
     GROUP BY voucher.currency_code
     ORDER BY voucher.currency_code`,
    [companyId],
  );
  const methods = await pool.query(
    `SELECT payment.payment_method AS "paymentMethod",
            payment.direction,
            payment.currency_code AS "currencyCode",
            SUM(CASE WHEN payment.direction = 'INCOMING'
                     THEN payment.applied_amount ELSE payment.amount END)::text AS amount,
            COUNT(*)::int AS count
     FROM public.business_voucher_payments payment
     WHERE payment.company_id = $1 AND payment.status = 'posted'
       AND payment.direction IN ('INCOMING', 'OUTGOING')
     GROUP BY payment.payment_method, payment.direction, payment.currency_code
     ORDER BY payment.payment_method, payment.direction, payment.currency_code`,
    [companyId],
  );
  const recent = await pool.query(
    `SELECT payment.id::text AS id,
            payment.payment_date AS "paymentDate",
            payment.amount::text AS amount,
            payment.payment_method AS "paymentMethod",
            payment.direction, payment.currency_code AS "currencyCode",
            payment.status, payment.payment_reference AS reference
     FROM public.business_voucher_payments payment
     WHERE payment.company_id = $1
     ORDER BY payment.created_at DESC, payment.id DESC
     LIMIT 10`,
    [companyId],
  );
  return {
    byCurrency: result.rows,
    receivablesByCurrency: receivables.rows,
    methodBreakdown: methods.rows,
    recentPayments: recent.rows,
    cashBalance: null,
    bankBalances: null,
  };
}

module.exports = {
  listPaymentMethods,
  createPaymentMethod,
  updatePaymentMethod,
  listPaymentAccounts,
  createPaymentAccount,
  updatePaymentAccount,
  createPayment,
  getPayment,
  listPayments,
  listEligibleVouchers,
  updatePaymentStatus,
  paymentDashboard,
};

function buildVoucherAuditInput({
  companyId,
  voucherId,
  voucherNumber,
  voucherType,
  action,
  actor,
}) {
  const username = String(actor.username || "").trim();
  return {
    companyId,
    userId: String(actor.userId),
    action,
    module: "vouchers",
    entityType: "business_voucher",
    entityId: String(voucherId),
    description:
      `${action} ${voucherType} voucher ${voucherNumber}; ` +
      `company admin ${actor.userId}${username ? ` (${username})` : ""}`,
    ipAddress: actor.ipAddress || null,
    userAgent: actor.userAgent || null,
  };
}

module.exports = { buildVoucherAuditInput };

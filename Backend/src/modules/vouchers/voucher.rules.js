function ruleError(message, statusCode) {
  return Object.assign(new Error(message), { statusCode });
}

function assertDraftVoucher(status, action) {
  if (status !== "draft") {
    throw ruleError(`Only draft vouchers can be ${action}`, 409);
  }
}

function assertVoucherHasLines(lineCount) {
  if (lineCount < 1) {
    throw ruleError("A voucher without lines cannot be posted", 409);
  }
}

function postingDecision(status) {
  if (status === "posted") return "already-posted";
  if (status !== "approved") {
    throw ruleError("Voucher must be approved before posting", 409);
  }
  return "post";
}

module.exports = {
  assertDraftVoucher,
  assertVoucherHasLines,
  postingDecision,
};

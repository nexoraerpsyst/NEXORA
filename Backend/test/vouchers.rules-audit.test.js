const test = require("node:test");
const assert = require("node:assert/strict");
const {
  assertDraftVoucher,
  assertVoucherHasLines,
  postingDecision,
} = require("../src/modules/vouchers/voucher.rules");
const { buildVoucherAuditInput } = require("../src/modules/vouchers/voucher.audit");

test("does not permit editing or deleting posted vouchers and prevents empty posting", () => {
  assert.throws(() => assertDraftVoucher("posted", "edited"), {
    statusCode: 409,
    message: "Only draft vouchers can be edited",
  });
  assert.throws(() => assertDraftVoucher("posted", "deleted"), {
    statusCode: 409,
    message: "Only draft vouchers can be deleted",
  });
  assert.throws(() => assertVoucherHasLines(0), /without lines cannot be posted/);
});

test("treats duplicate posting as idempotent", () => {
  assert.equal(postingDecision("posted"), "already-posted");
  assert.equal(postingDecision("approved"), "post");
  for (const status of ["draft", "pending", "rejected", "cancelled"]) {
    assert.throws(() => postingDecision(status), { statusCode: 409 });
  }
});

test("records the authenticated company-admin ID without using a users.id identity", () => {
  const audit = buildVoucherAuditInput({
    companyId: "12",
    voucherId: "34",
    voucherNumber: "GRV-C001-00001",
    voucherType: "GOODS_RECEIVING",
    action: "POSTED",
    actor: {
      userId: "56",
      username: "company.admin",
      ipAddress: "127.0.0.1",
      userAgent: "NEXORA test",
    },
  });

  assert.equal(audit.companyId, "12");
  assert.equal(audit.userId, "56");
  assert.equal(audit.entityId, "34");
  assert.match(audit.description, /company admin 56 \(company\.admin\)/);
});

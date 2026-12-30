const WRITE_OPERATIONS_DISABLED =
  "Production seed/reset writes are disabled until an auditable approval workflow is implemented.";

function assertProductionWriteAuthorization() {
  throw new Error(WRITE_OPERATIONS_DISABLED);
}

module.exports = {
  assertProductionWriteAuthorization,
  WRITE_OPERATIONS_DISABLED,
};

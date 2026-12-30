const test = require("node:test");
const assert = require("node:assert/strict");
require("../testSupport/configureFakeDatabase");

const voucherService = require("../src/modules/vouchers/voucher.service");
const tradeElementService = require("../src/modules/trade-elements/tradeElement.service");
const storeService = require("../src/modules/stores/store.service");
const { getReportData } = require("../src/modules/reports/report.service");

test("report datasets are loaded for the authenticated company and map posted vouchers", async () => {
  const originals = {
    listVouchers: voucherService.listVouchers,
    getStockBalances: voucherService.getStockBalances,
    listTradeElements: tradeElementService.listTradeElements,
    listStores: storeService.listStores,
  };
  const observedCompanyIds = [];
  voucherService.listVouchers = async (companyId, query) => {
    observedCompanyIds.push(companyId);
    const voucher = {
      id: `${companyId}-${query.voucher_type}`,
      voucherType: query.voucher_type,
      voucherNumber: "V-1",
      voucherDate: "2026-01-02",
      status: "posted",
      paymentMethod: "Cash",
      grandTotal: "100",
      businessEntityId: "7",
      storeId: "9",
      paymentSummary: { amountPaid: "40", outstandingBalance: "60" },
      lines: [{ elementName: "Widget", quantity: "2" }],
    };
    return { vouchers: [voucher], pagination: { total: 1 } };
  };
  voucherService.getStockBalances = async (companyId) => {
    observedCompanyIds.push(companyId);
    return {
      stockBalances: [{
        trade_element_id: "11",
        element_name: "Widget",
        store_id: "9",
        store_name: "Main",
        current_quantity: "5",
        opening_quantity: "1",
        total_stock_in: "4",
        total_stock_out: "0",
        net_movement: "4",
      }],
    };
  };
  tradeElementService.listTradeElements = async (companyId, options) => {
    observedCompanyIds.push(companyId);
    return {
      tradeElements: options.element_type === "item"
        ? [{
          id: "11",
          elementCode: "IT-11",
          elementName: "Widget",
          categoryName: "Parts",
          purchasePrice: "12",
          uomName: "Each",
        }]
        : [],
      pagination: { totalPages: 1 },
    };
  };
  storeService.listStores = async (companyId) => {
    observedCompanyIds.push(companyId);
    return {
      stores: [{ id: "9", storeName: "Main", branchName: "North" }],
      pagination: { totalPages: 1 },
    };
  };

  try {
    const data = await getReportData("42", "report-executive-dashboard");
    assert.ok(observedCompanyIds.length > 0);
    assert.ok(observedCompanyIds.every((companyId) => companyId === "42"));
    assert.equal(data.salesVouchers.length, 2);
    assert.equal(data.salesVouchers[0].branch, "North");
    assert.equal(data.salesVouchers[0].outstanding, "60");
    assert.equal(data.purchaseOrders.length, 1);
    assert.equal(data.stockBalances[0].quantity, "5");
    assert.equal(data.items[0].name, "Widget");
  } finally {
    Object.assign(voucherService, { listVouchers: originals.listVouchers, getStockBalances: originals.getStockBalances });
    tradeElementService.listTradeElements = originals.listTradeElements;
    storeService.listStores = originals.listStores;
  }
});

test("inventory report does not load financial voucher data", async () => {
  const originalListVouchers = voucherService.listVouchers;
  const originalGetStockBalances = voucherService.getStockBalances;
  const originalListTradeElements = tradeElementService.listTradeElements;
  const originalListStores = storeService.listStores;
  let voucherQueries = 0;
  voucherService.listVouchers = async () => {
    voucherQueries += 1;
    return { vouchers: [], pagination: { total: 0 } };
  };
  voucherService.getStockBalances = async () => ({ stockBalances: [] });
  tradeElementService.listTradeElements = async () => ({
    tradeElements: [],
    pagination: { totalPages: 1 },
  });
  storeService.listStores = async () => ({ stores: [], pagination: { totalPages: 1 } });

  try {
    const data = await getReportData("42", "report-inventory-stock");
    assert.equal(voucherQueries, 0);
    assert.deepEqual(data.salesVouchers, []);
    assert.deepEqual(data.purchaseOrders, []);
  } finally {
    voucherService.listVouchers = originalListVouchers;
    voucherService.getStockBalances = originalGetStockBalances;
    tradeElementService.listTradeElements = originalListTradeElements;
    storeService.listStores = originalListStores;
  }
});

const voucherService = require("../vouchers/voucher.service");
const { VOUCHER_TYPES } = require("../vouchers/voucher.validation");
const tradeElementService = require("../trade-elements/tradeElement.service");
const storeService = require("../stores/store.service");

const REPORT_VOUCHER_TYPES = [
  "CASH_SALE",
  "CREDIT_SALE",
  "SALES_RETURN",
  "PURCHASE_ORDER",
  "STORE_RETURN",
];
const PAGE_SIZE = 100;

async function loadPages(loadPage) {
  const rows = [];
  let page = 1;
  let totalPages = 1;
  while (page <= totalPages) {
    const result = await loadPage(page);
    rows.push(...result.rows);
    totalPages = result.totalPages;
    page += 1;
  }
  return rows;
}

async function listAllVouchers(companyId, voucherType) {
  return loadPages(async (page) => {
    const result = await voucherService.listVouchers(
      companyId,
      { voucher_type: voucherType, status: "posted", page, limit: PAGE_SIZE },
      VOUCHER_TYPES,
    );
    return {
      rows: result.vouchers,
      totalPages: Math.ceil(result.pagination.total / PAGE_SIZE),
    };
  });
}

async function listAllTradeElements(companyId, elementType) {
  return loadPages(async (page) => {
    const result = await tradeElementService.listTradeElements(companyId, {
      element_type: elementType,
      page,
      limit: PAGE_SIZE,
    });
    return {
      rows: result.tradeElements,
      totalPages: result.pagination.totalPages,
    };
  });
}

async function listAllStores(companyId) {
  return loadPages(async (page) => {
    const result = await storeService.listStores(companyId, { page, limit: PAGE_SIZE });
    return {
      rows: result.stores,
      totalPages: result.pagination.totalPages,
    };
  });
}

async function getReportData(companyId, reportId) {
  const needsTransactions = [
    "report-executive-dashboard",
    "report-consolidated-business-performance",
    "report-financial-position",
  ].includes(reportId);
  const needsInventory = [
    "report-executive-dashboard",
    "report-financial-position",
    "report-inventory-stock",
  ].includes(reportId);
  const [voucherGroups, balances, items, products, stores] = await Promise.all([
    needsTransactions
      ? Promise.all(REPORT_VOUCHER_TYPES.map((type) => listAllVouchers(companyId, type)))
      : Promise.resolve([]),
    needsInventory ? voucherService.getStockBalances(companyId) : Promise.resolve({ stockBalances: [] }),
    needsInventory ? listAllTradeElements(companyId, "item") : Promise.resolve([]),
    needsInventory ? listAllTradeElements(companyId, "product") : Promise.resolve([]),
    needsTransactions || needsInventory ? listAllStores(companyId) : Promise.resolve([]),
  ]);
  const vouchers = voucherGroups.flat();
  const storesById = new Map(stores.map((store) => [String(store.id), store]));
  const withStore = (voucher) => {
    const store = storesById.get(String(voucher.storeId));
    return {
      businessEntityId: voucher.businessEntityId,
      storeId: voucher.storeId,
      store: store?.storeName || "",
      branch: store?.branchName || store?.storeName || "",
    };
  };

  return {
    sales: [],
    creditSales: [],
    salesVouchers: vouchers
      .filter((voucher) => ["CASH_SALE", "CREDIT_SALE"].includes(voucher.voucherType))
      .map((voucher) => ({
        id: voucher.id,
        voucherNumber: voucher.voucherNumber,
        voucherDate: voucher.voucherDate,
        status: voucher.status,
        paymentMethod: voucher.paymentMethod || "",
        salesType: voucher.voucherType === "CREDIT_SALE" ? "Credit" : "Cash",
        grandTotal: voucher.grandTotal,
        amountPaid: voucher.paymentSummary?.amountPaid || "0",
        outstanding: voucher.paymentSummary?.outstandingBalance || "0",
        lines: voucher.lines.map((line) => ({
          itemName: line.elementName,
          quantity: line.quantity,
        })),
        ...withStore(voucher),
      })),
    purchaseOrders: vouchers
      .filter((voucher) => voucher.voucherType === "PURCHASE_ORDER")
      .map((voucher) => ({
        id: voucher.id,
        reference: voucher.voucherNumber,
        orderDate: voucher.voucherDate,
        status: voucher.status,
        paymentMethod: voucher.paymentMethod || "",
        grandTotal: voucher.grandTotal,
        amountPaid: voucher.paymentSummary?.amountPaid || "0",
        outstanding: voucher.paymentSummary?.outstandingBalance || "0",
        ...withStore(voucher),
      })),
    salesReturns: vouchers
      .filter((voucher) => voucher.voucherType === "SALES_RETURN")
      .map((voucher) => ({
        id: voucher.id,
        returnDate: voucher.voucherDate,
        status: voucher.status,
        refundAmount: voucher.grandTotal,
        ...withStore(voucher),
      })),
    storeReturns: vouchers
      .filter((voucher) => voucher.voucherType === "STORE_RETURN")
      .map((voucher) => ({
        id: voucher.id,
        returnDate: voucher.voucherDate,
        status: voucher.status,
        quantity: voucher.lines.reduce((sum, line) => sum + Number(line.quantity || 0), 0),
        value: voucher.grandTotal,
        ...withStore(voucher),
      })),
    stockBalances: balances.stockBalances.map((balance) => {
      return {
        tradeElementId: balance.trade_element_id,
        item: balance.element_name,
        itemId: balance.trade_element_id,
        storeId: balance.store_id,
        store: balance.store_name,
        quantity: balance.current_quantity,
        openingQuantity: balance.opening_quantity,
        totalStockIn: balance.total_stock_in,
        totalStockOut: balance.total_stock_out,
        netMovement: balance.net_movement,
      };
    }),
    stockMovements: [],
    openingBalances: [],
    stockAdjustments: [],
    items: items.map((item) => ({
      id: item.id,
      elementCode: item.elementCode,
      elementName: item.elementName,
      categoryName: item.categoryName,
      uomName: item.uomName,
      code: item.elementCode,
      name: item.elementName,
      category: item.categoryName,
      uom: item.uomName,
      minimumStock: 0,
    })),
    products: products.map((item) => ({
      id: item.id,
      elementCode: item.elementCode,
      elementName: item.elementName,
      categoryName: item.categoryName,
      uomName: item.uomName,
      code: item.elementCode,
      name: item.elementName,
      category: item.categoryName,
      uom: item.uomName,
      minimumStock: 0,
    })),
    stores: stores.map((store) => ({
      id: store.id,
      code: store.storeCode,
      name: store.storeName,
      branch: store.branchName || store.storeName || "",
    })),
    expensesTotal: null,
    otherExpensesTotal: null,
  };
}

module.exports = { getReportData };

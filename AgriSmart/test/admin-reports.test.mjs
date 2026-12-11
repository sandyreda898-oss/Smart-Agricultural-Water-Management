import assert from "node:assert/strict";
import test from "node:test";
import {
  adminOrderTotals,
  inventoryCsvRows,
  inventoryTotalsByUnit,
  orderCsvRows,
} from "../src/lib/admin-reports.ts";

function listing(overrides = {}) {
  return {
    id: "listing-dynamic",
    sku: 12,
    name: "Fresh test tomatoes",
    ownerName: "Test Farmer",
    rootCategoryAr: "منتجات زراعية",
    rootCategoryEn: "Agricultural products",
    categoryAr: "خضروات",
    categoryEn: "Vegetables",
    subcategoryAr: "خضروات طازجة",
    subcategoryEn: "Fresh vegetables",
    price: 4.25,
    stock: 7.5,
    unit: "kg",
    active: true,
    approvalStatus: "approved",
    ...overrides,
  };
}

test("Admin inventory reports include dynamic products and group stock by unit", () => {
  const products = [
    listing(),
    listing({
      id: "listing-box",
      sku: 13,
      name: "Seedling tray",
      stock: 4,
      unit: "tray",
      approvalStatus: "pending",
      active: false,
    }),
  ];

  assert.deepEqual(inventoryTotalsByUnit(products), [
    { unit: "kg", quantity: 7.5 },
    { unit: "tray", quantity: 4 },
  ]);
  const rows = inventoryCsvRows(products, "en");
  assert.deepEqual(rows[0], [
    "Product ID",
    "SKU",
    "Product",
    "Farmer",
    "Root category",
    "Category",
    "Subcategory",
    "Price (EGP)",
    "Stock quantity",
    "Unit",
    "Availability",
    "Listing status",
    "Approval status",
  ]);
  assert.deepEqual(rows[1], [
    "listing-dynamic",
    12,
    "Fresh test tomatoes",
    "Test Farmer",
    "Agricultural products",
    "Vegetables",
    "Fresh vegetables",
    4.25,
    7.5,
    "Kilogram",
    "In stock",
    "Active",
    "Approved",
  ]);
  assert.equal(rows[2][10], "In stock");
  assert.equal(rows[2][11], "Inactive");
  assert.equal(rows[2][12], "Pending approval");
});

test("Admin order reports use all dynamic itemDetails and separate order amounts", () => {
  const orders = [
    {
      id: 45,
      step: 7,
      total: 14.5,
      deliveryFee: 3.25,
      items: [0, 0, 0, 0, 0, 0],
      itemDetails: [
        {
          productId: "listing-12",
          sku: 12,
          name: "Fresh tomatoes",
          quantity: 2,
          unit: "kg",
          unitPrice: 4.25,
        },
        {
          productId: "listing-13",
          sku: 13,
          name: "Seedling tray",
          quantity: 1,
          unit: "tray",
          unitPrice: 6,
        },
      ],
    },
  ];

  assert.deepEqual(adminOrderTotals(orders), {
    productSubtotal: 14.5,
    deliveryFees: 3.25,
    customerTotal: 17.75,
  });
  const rows = orderCsvRows(orders, "en");
  assert.deepEqual(rows[0], [
    "Order",
    "Status",
    "Products",
    "Product subtotal (EGP)",
    "Delivery fee (EGP)",
    "Customer order total (EGP)",
  ]);
  assert.equal(rows[1][2], "Fresh tomatoes × 2 Kilogram @ 4.25 EGP/unit | Seedling tray × 1 Seedling tray @ 6 EGP/unit");
  assert.equal(rows[1][1], "Delivered");
  assert.deepEqual(rows[1].slice(3), [14.5, 3.25, 17.75]);
});

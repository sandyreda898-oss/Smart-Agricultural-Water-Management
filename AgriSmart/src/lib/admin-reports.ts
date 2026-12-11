import { goods, states, type Order } from "./farm.ts";
import { englishDeliveryStates, englishProducts } from "./language.ts";
import { PRODUCT_UNITS } from "./product-catalog.ts";
import type { MarketProduct } from "./products-api";
import type { Language } from "./language";

type InventoryProduct = Pick<
  MarketProduct,
  | "id"
  | "sku"
  | "name"
  | "ownerName"
  | "rootCategoryAr"
  | "rootCategoryEn"
  | "categoryAr"
  | "categoryEn"
  | "subcategoryAr"
  | "subcategoryEn"
  | "price"
  | "stock"
  | "unit"
  | "active"
  | "approvalStatus"
>;

type ReportOrder = Pick<
  Order,
  "id" | "step" | "total" | "deliveryFee" | "items" | "itemDetails"
>;

function unitName(unitId: string, language: Language) {
  const unit = PRODUCT_UNITS.find((option) => option.id === unitId);
  return unit ? (language === "en" ? unit.en : unit.ar) : unitId;
}

function approvalLabel(
  status: MarketProduct["approvalStatus"],
  language: Language,
) {
  const labels = {
    pending: ["بانتظار الموافقة", "Pending approval"],
    approved: ["معتمد", "Approved"],
    rejected: ["مرفوض", "Rejected"],
    changes_requested: ["مطلوب تعديلات", "Changes requested"],
  } as const;
  const [ar, en] = labels[status];
  return language === "en" ? en : ar;
}

export function inventoryTotalsByUnit(products: readonly InventoryProduct[]) {
  const totals = new Map<string, number>();
  for (const product of products)
    totals.set(product.unit, (totals.get(product.unit) || 0) + product.stock);
  return Array.from(totals, ([unit, quantity]) => ({ unit, quantity }));
}

export function adminOrderTotals(orders: readonly ReportOrder[]) {
  const productSubtotal = orders.reduce((sum, order) => sum + order.total, 0);
  const deliveryFees = orders.reduce(
    (sum, order) => sum + (order.deliveryFee ?? 0),
    0,
  );
  const roundMoney = (value: number) =>
    Math.round((value + Number.EPSILON) * 100) / 100;
  const subtotal = roundMoney(productSubtotal);
  const fees = roundMoney(deliveryFees);
  return {
    productSubtotal: subtotal,
    deliveryFees: fees,
    customerTotal: roundMoney(subtotal + fees),
  };
}

export function inventoryCsvRows(
  products: readonly InventoryProduct[],
  language: Language,
): (string | number)[][] {
  const headers =
    language === "en"
      ? [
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
        ]
      : [
          "معرّف المنتج",
          "رمز المنتج",
          "المنتج",
          "المزارع",
          "التصنيف الرئيسي",
          "التصنيف",
          "التصنيف الفرعي",
          "السعر (جنيه)",
          "كمية المخزون",
          "الوحدة",
          "التوفر",
          "حالة العرض",
          "حالة الموافقة",
        ];
  return [
    headers,
    ...products.map((product) => [
      product.id,
      product.sku,
      product.name,
      product.ownerName,
      language === "en" ? product.rootCategoryEn : product.rootCategoryAr,
      language === "en" ? product.categoryEn : product.categoryAr,
      language === "en" ? product.subcategoryEn : product.subcategoryAr,
      product.price,
      product.stock,
      unitName(product.unit, language),
      product.stock > 0
        ? language === "en"
          ? "In stock"
          : "متوفر"
        : language === "en"
          ? "Out of stock"
          : "نفد المخزون",
      product.active
        ? language === "en"
          ? "Active"
          : "نشط"
        : language === "en"
          ? "Inactive"
          : "متوقف",
      approvalLabel(product.approvalStatus, language),
    ]),
  ];
}

export function orderCsvRows(
  orders: readonly ReportOrder[],
  language: Language,
): (string | number)[][] {
  const headers =
    language === "en"
      ? [
          "Order",
          "Status",
          "Products",
          "Product subtotal (EGP)",
          "Delivery fee (EGP)",
          "Customer order total (EGP)",
        ]
      : [
          "رقم الطلب",
          "الحالة",
          "المنتجات",
          "إجمالي المنتجات (جنيه)",
          "رسوم التوصيل (جنيه)",
          "إجمالي طلب العميل (جنيه)",
        ];
  return [
    headers,
    ...orders.map((order) => {
      const products = order.itemDetails?.length
        ? order.itemDetails.map(
            (item) =>
              `${item.name} × ${item.quantity} ${unitName(item.unit, language)} @ ${item.unitPrice} ${language === "en" ? "EGP/unit" : "جنيه/وحدة"}`,
          )
        : order.items
            .map((quantity, sku) =>
              quantity > 0
                ? `${language === "en" ? englishProducts[sku] : goods[sku]} × ${quantity} ${unitName("kg", language)}`
                : "",
            )
            .filter(Boolean);
      const deliveryFee = order.deliveryFee ?? 0;
      return [
        order.id,
        (language === "en" ? englishDeliveryStates : states)[order.step] ||
          String(order.step),
        products.join(" | "),
        order.total,
        deliveryFee,
        Math.round((order.total + deliveryFee + Number.EPSILON) * 100) / 100,
      ];
    }),
  ];
}

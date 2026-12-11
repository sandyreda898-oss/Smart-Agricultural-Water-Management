export const PRODUCT_UNITS = [
  { id: "kg", ar: "كيلوجرام", en: "Kilogram", precision: 3 },
  { id: "ton", ar: "طن", en: "Tonne", precision: 3 },
  { id: "g", ar: "جرام", en: "Gram", precision: 0 },
  { id: "box", ar: "صندوق", en: "Box", precision: 0 },
  { id: "sack", ar: "شيكارة", en: "Sack", precision: 0 },
  { id: "package", ar: "عبوة", en: "Package", precision: 0 },
  { id: "piece", ar: "قطعة", en: "Piece", precision: 0 },
  { id: "tray", ar: "صينية شتلات", en: "Seedling tray", precision: 0 },
  { id: "meter", ar: "متر", en: "Meter", precision: 2 },
  { id: "set", ar: "طقم", en: "Set", precision: 0 },
  { id: "litre", ar: "لتر", en: "Litre", precision: 3 },
  { id: "bottle", ar: "زجاجة", en: "Bottle", precision: 0 },
] as const;

export type ProductUnit = (typeof PRODUCT_UNITS)[number]["id"];

export const PRODUCT_TAXONOMY = [
  {
    id: "agricultural-products",
    parentId: null,
    ar: "منتجات زراعية",
    en: "Agricultural products",
    units: [],
  },
  {
    id: "agricultural-supplies",
    parentId: null,
    ar: "مستلزمات زراعية",
    en: "Agricultural supplies",
    units: [],
  },
  {
    id: "vegetables",
    parentId: "agricultural-products",
    ar: "خضروات",
    en: "Vegetables",
    units: [],
  },
  {
    id: "fruits",
    parentId: "agricultural-products",
    ar: "فاكهة",
    en: "Fruit",
    units: [],
  },
  {
    id: "grains-crops",
    parentId: "agricultural-products",
    ar: "حبوب ومحاصيل",
    en: "Grains and crops",
    units: [],
  },
  {
    id: "seeds",
    parentId: "agricultural-products",
    ar: "بذور",
    en: "Seeds",
    units: [],
  },
  {
    id: "seedlings-plants",
    parentId: "agricultural-products",
    ar: "شتلات ونباتات",
    en: "Seedlings and plants",
    units: [],
  },
  {
    id: "fertilizers",
    parentId: "agricultural-supplies",
    ar: "أسمدة",
    en: "Fertilizers",
    units: [],
  },
  {
    id: "irrigation-supplies",
    parentId: "agricultural-supplies",
    ar: "مستلزمات ري",
    en: "Irrigation supplies",
    units: [],
  },
  {
    id: "tools-equipment",
    parentId: "agricultural-supplies",
    ar: "أدوات ومعدات زراعية",
    en: "Agricultural tools and equipment",
    units: [],
  },
  {
    id: "soil-cultivation",
    parentId: "agricultural-supplies",
    ar: "تربة وتجهيز أرض",
    en: "Soil and cultivation",
    units: [],
  },
  {
    id: "harvesting-storage",
    parentId: "agricultural-supplies",
    ar: "حصاد وتخزين",
    en: "Harvesting and storage",
    units: [],
  },
  {
    id: "other-approved-supplies",
    parentId: "agricultural-supplies",
    ar: "مستلزمات زراعية أخرى",
    en: "Other agricultural supplies",
    units: [],
  },
  {
    id: "fresh-vegetables",
    parentId: "vegetables",
    ar: "خضروات طازجة",
    en: "Fresh vegetables",
    units: ["kg", "ton", "g", "box"],
  },
  {
    id: "fresh-fruit",
    parentId: "fruits",
    ar: "فاكهة طازجة",
    en: "Fresh fruit",
    units: ["kg", "ton", "g", "box"],
  },
  {
    id: "harvested-grains",
    parentId: "grains-crops",
    ar: "حبوب ومحاصيل جاهزة",
    en: "Harvested grains and crops",
    units: ["kg", "ton", "g", "sack"],
  },
  {
    id: "planting-seeds",
    parentId: "seeds",
    ar: "بذور للزراعة",
    en: "Planting seeds",
    units: ["g", "kg", "package", "sack"],
  },
  {
    id: "nursery-seedlings",
    parentId: "seedlings-plants",
    ar: "شتلات جاهزة للزراعة",
    en: "Ready-to-plant seedlings",
    units: ["piece", "tray"],
  },
  {
    id: "soil-fertilizers",
    parentId: "fertilizers",
    ar: "أسمدة للتربة",
    en: "Soil fertilizers",
    units: ["kg", "ton", "sack", "package"],
  },
  {
    id: "liquid-fertilizers",
    parentId: "fertilizers",
    ar: "أسمدة سائلة",
    en: "Liquid fertilizers",
    units: ["litre", "bottle", "package"],
  },
  {
    id: "irrigation-parts",
    parentId: "irrigation-supplies",
    ar: "قطع ومستلزمات الري",
    en: "Irrigation parts and supplies",
    units: ["piece", "meter", "set", "package"],
  },
  {
    id: "farm-tools",
    parentId: "tools-equipment",
    ar: "أدوات ومعدات المزرعة",
    en: "Farm tools and equipment",
    units: ["piece", "set", "package"],
  },
  {
    id: "soil-products",
    parentId: "soil-cultivation",
    ar: "تربة ومستلزمات تجهيز الأرض",
    en: "Soil and cultivation supplies",
    units: ["kg", "ton", "sack", "package"],
  },
  {
    id: "storage-products",
    parentId: "harvesting-storage",
    ar: "مستلزمات الحصاد والتخزين",
    en: "Harvesting and storage supplies",
    units: ["piece", "box", "sack", "set"],
  },
  {
    id: "other-farm-supplies",
    parentId: "other-approved-supplies",
    ar: "مستلزمات زراعية أخرى",
    en: "Other agricultural supplies",
    units: ["piece", "package", "set"],
  },
] as const;

export const PRODUCT_CONDITIONS = [
  { id: "new", ar: "جديد", en: "New" },
  { id: "used", ar: "مستعمل", en: "Used" },
  { id: "refurbished", ar: "مجدد", en: "Refurbished" },
] as const;

export const PRODUCT_APPROVAL_STATUSES = [
  "pending",
  "approved",
  "rejected",
  "changes_requested",
] as const;

export type ProductApprovalStatus =
  (typeof PRODUCT_APPROVAL_STATUSES)[number];

export function isQuantityAligned(value: number, precision: number): boolean {
  const scale = 10 ** precision;
  return Math.abs(value * scale - Math.round(value * scale)) < 1e-7;
}

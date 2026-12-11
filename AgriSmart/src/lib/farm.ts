export const goods = ["طماطم", "بطاطس", "جزر", "فراولة", "خيار", "ذرة"];
export const productCategories = [
  "خضروات",
  "خضروات",
  "خضروات",
  "فاكهة",
  "خضروات",
  "حبوب",
] as const;
export const productDescriptions = [
  { ar: "طماطم طازجة للاستخدام اليومي والطبخ.", en: "Fresh tomatoes for everyday meals and cooking." },
  { ar: "بطاطس مناسبة للطهي والتحضير المنزلي.", en: "Potatoes for everyday cooking and home meals." },
  { ar: "جزر طازج للوجبات والسلطات.", en: "Fresh carrots for meals and salads." },
  { ar: "فراولة طازجة للتحلية والوجبات الخفيفة.", en: "Fresh strawberries for desserts and snacks." },
  { ar: "خيار طازج للسلطات والوجبات الخفيفة.", en: "Fresh cucumbers for salads and light meals." },
  { ar: "ذرة مناسبة للطهي والوجبات المنزلية.", en: "Corn for cooking and home meals." },
] as const;
export const productImages = [
  "https://images.unsplash.com/photo-1727060801129-063f96888064?auto=format&fit=crop&fm=jpg&q=82&w=1600",
  "https://images.unsplash.com/photo-1635847163737-c93e3d73bcc6?auto=format&fit=crop&fm=jpg&q=82&w=1600",
  "https://images.unsplash.com/photo-1742805255888-e66dc9b651a9?auto=format&fit=crop&fm=jpg&q=82&w=1600",
  "https://images.unsplash.com/photo-1647924124055-5256a05159e6?auto=format&fit=crop&fm=jpg&q=82&w=1600",
  "/field/veg-4.webp",
  "https://images.unsplash.com/photo-1503788125311-ae8d4da8ab54?auto=format&fit=crop&fm=jpg&q=82&w=1600",
];
export const places = ["دمياط", "دمياط الجديدة", "كفر سعد", "رأس البر", "فارسكور", "الزرقا"];
export const farms = [
  "مزرعة النخيل",
  "مزرعة الوادي",
  "مزرعة النخيل",
  "مزرعة السفح",
  "مزرعة الوادي",
  "مزرعة السفح",
];

export const states = [
  "بانتظار السائق",
  "تم قبول التوصيل",
  "في الطريق إلى المزرعة",
  "وصل السائق إلى المزرعة",
  "تم استلام المنتجات",
  "في الطريق إلى العميل",
  "وصل السائق إلى العميل",
  "تم التسليم",
];
export const deliveredStep = states.length - 1;

export type DeliveryIncident = {
  type: string;
  note?: string;
  createdAt: string;
};

export type Order = {
  id: number;
  step: number;
  total: number;
  deliveryFee?: number;
  deliveryGovernorateId?: string;
  deliveryGovernorate?: string;
  deliveryPricingModel?: "legacy" | "governorate_fee";
  deliveryRatePerKm?: number;
  deliveryDistanceKm?: number;
  pricingMode?: "legacy" | "admin_demo_estimate";
  pickupArea?: string;
  pickupAddress?: string;
  deliveryArea?: string;
  deliveryAddress?: string;
  items: number[];
  itemDetails?: {
    productId: string;
    sku: number;
    name: string;
    quantity: number;
    unit: string;
    unitPrice: number;
  }[];
  assignedDriverId?: string;
  assignedDriverName?: string;
  driverAverageRating?: number;
  driverReviewCount?: number;
  driverReviewId?: number;
  driverReviewReportStatus?: "open" | "reviewed";
  acceptedAt?: string;
  tripStartedAt?: string;
  customerTripStartedAt?: string;
  deliveredAt?: string;
  etaMinutes?: number;
  delayReason?: string;
  delayNote?: string;
  delayMinutes?: number;
  delayAt?: string;
  delayResolvedAt?: string;
  incident?: DeliveryIncident;
};

export type PickupLocation = {
  farmer_id: string;
  farmer_name?: string;
  farmer_email?: string;
  pickup_area: string;
  address: string;
  status: "not_submitted" | "pending" | "approved" | "rejected";
  demo_distance_km: number | null;
  review_note: string;
  reviewed_by: string | null;
  reviewed_at: string | null;
  updated_at: string;
};

export type DriverReviewReport = {
  id: number;
  review_id: number;
  reporter_id: string;
  reporter_name: string;
  reason: string;
  status: "open" | "reviewed";
  created_at: string;
  reviewed_at: string | null;
  order_id: number;
  driver_id: string;
  driver_name: string;
  rating: number;
  comment: string;
};

export type DriverRatings = {
  averageRating: number | null;
  reviewCount: number;
  reviews: {
    id: number;
    orderId: number;
    rating: number;
    comment: string;
    createdAt: string;
    customerName: string;
  }[];
};

export type Farm = {
  schemaVersion?: number;
  price: number[];
  stock: number[];
  basket: number[];
  orders: Order[];
  vehicle: string;
  catalog?: import("./products-api").MarketProduct[];
  cartItems?: (import("./products-api").MarketProduct & { quantity: number })[];
  deliveryGovernorateFees?: {
    governorateId: string;
    fee: number | null;
    configured: boolean;
  }[];
  deliverySetup?: {
    farmerId: string;
    pickupStatus: "not_submitted" | "pending" | "approved" | "rejected";
  }[];
  pickupLocation?: PickupLocation | null;
  pickupLocations?: PickupLocation[];
  driverOnline?: boolean;
  driverRatings?: DriverRatings;
  availableDeliveries?: (Order & { farmerName: string })[];
  driverReviewReports?: DriverReviewReport[];
  productOwnerIds?: (string | null)[];
  productOwnerNames?: string[];
  productFarmNames?: string[];
  farmers?: { id: string; name: string; email: string }[];
  drivers?: { id: string; name: string; email: string; online?: boolean }[];
  users?: { id: string; name: string; email: string; role: string; active: boolean; isDemo: boolean; created_at: string }[];
  monthlySales?: { month: string; total: number }[];
};

export function initial(): Farm {
  return {
    schemaVersion: 2,
    price: [6, 4, 5, 18, 4, 7],
    stock: [48, 64, 35, 20, 40, 26],
    basket: [0, 0, 0, 0, 0, 0],
    orders: [
      { id: 1003, step: 5, total: 54, items: [3,0,0,2,0,0], acceptedAt: new Date(Date.now()-36*60000).toISOString(), tripStartedAt: new Date(Date.now()-30*60000).toISOString(), customerTripStartedAt: new Date(Date.now()-12*60000).toISOString(), etaMinutes: 16 },
      { id: 1002, step: 2, total: 38, items: [0,4,2,0,3,0], acceptedAt: new Date(Date.now()-10*60000).toISOString(), tripStartedAt: new Date(Date.now()-5*60000).toISOString(), etaMinutes: 22 },
      { id: 1001, step: 7, total: 42, items: [2,0,0,0,4,2], deliveredAt: new Date(Date.now()-26*3600000).toISOString() },
    ],
    vehicle: "مركبة مبردة",
  };
}

export function normalize(input: Farm): Farm {
  if (!input.schemaVersion || input.schemaVersion < 2) {
    const legacyMap = [0, 2, 4, 5, 7];
    input.orders = (input.orders || []).map((o) => ({ ...o, step: legacyMap[Math.max(0, Math.min(4, o.step))] ?? 0 }));
    input.schemaVersion = 2;
  }
  input.orders = (input.orders || []).map((o) => ({ ...o, step: Math.max(0, Math.min(deliveredStep, o.step ?? 0)) }));
  return input;
}

export type Action = {
  kind:
    | "basket"
    | "cart_product"
    | "edit"
    | "checkout"
    | "advance"
    | "vehicle"
    | "delay"
    | "incident"
    | "clear_delay"
    | "assign_product"
    | "assign_driver"
    | "set_user_active"
    | "save_pickup_location"
    | "review_pickup_location"
    | "set_governorate_fee"
    | "set_driver_online"
    | "driver_heartbeat"
    | "accept_delivery"
    | "decline_delivery"
    | "review_driver"
    | "report_driver_review"
    | "review_driver_report";
  index?: number;
  value?: number;
  productId?: string;
  quantity?: number;
  price?: number;
  vehicle?: string;
  ownerId?: string;
  driverId?: string;
  userId?: string;
  active?: boolean;
  id?: number;
  reason?: string;
  note?: string;
  minutes?: number;
  incidentType?: string;
  pickupArea?: string;
  pickupAddress?: string;
  pickupStatus?: "approved" | "rejected";
  governorateId?: string;
  fee?: number;
  online?: boolean;
  deliveryArea?: string;
  deliveryAddress?: string;
  deliveryGovernorateId?: string;
  rating?: number;
  comment?: string;
  farmerId?: string;
};

export function change(s: Farm, a: Action): string | undefined {
  normalize(s);
  const idx = a.index ?? -1,
    v = a.value ?? -1;

  if (a.kind === "vehicle") {
    if (!["مركبة مبردة", "شاحنة خفيفة", "شاحنة متوسطة"].includes(a.vehicle || ""))
      return "اختر نوع المركبة.";
    s.vehicle = a.vehicle!;
    return;
  }

  if (["advance", "delay", "incident", "clear_delay"].includes(a.kind)) {
    const o = s.orders.find((order) => order.id === a.id);
    if (!o) return "تعذّر العثور على طلب التوصيل.";

    if (a.kind === "advance") {
      if (o.step >= deliveredStep || !s.vehicle)
        return "سجّل مركبتك واختر طلب نقل مفتوحًا.";
      const now = new Date().toISOString();
      if (o.step === 0) o.acceptedAt = now;
      if (o.step === 1) {
        o.tripStartedAt = now;
        o.etaMinutes = 28;
      }
      if (o.step === 4) {
        o.customerTripStartedAt = now;
        o.etaMinutes = 18;
      }
      o.step++;
      if (o.step === 3) { o.etaMinutes = 0; if (o.delayReason && !o.delayResolvedAt) o.delayResolvedAt = now; }
      if (o.step === 5) o.etaMinutes = Math.max(12, o.etaMinutes || 18);
      if (o.step === 6) { o.etaMinutes = 0; if (o.delayReason && !o.delayResolvedAt) o.delayResolvedAt = now; }
      if (o.step === deliveredStep) {
        o.deliveredAt = now;
        o.etaMinutes = 0;
      }
      return;
    }

    if (a.kind === "delay") {
      if (o.step === 0 || o.step >= deliveredStep) return "يمكن الإبلاغ عن تأخير أثناء رحلة نشطة فقط.";
      const allowed = ["ازدحام مروري", "حادث على الطريق", "إغلاق طريق", "مشكلة في المركبة", "ظروف جوية", "تأخير عند الاستلام", "سبب آخر"];
      if (!a.reason || !allowed.includes(a.reason)) return "اختر سبب التأخير.";
      const mins = Math.max(5, Math.min(120, Math.round(a.minutes || 15)));
      o.delayReason = a.reason;
      o.delayNote = a.note?.trim() || undefined;
      o.delayMinutes = mins;
      o.delayAt = new Date().toISOString();
      o.delayResolvedAt = undefined;
      o.etaMinutes = Math.max(0, (o.etaMinutes || 15) + mins);
      return;
    }

    if (a.kind === "clear_delay") {
      if (o.delayReason && !o.delayResolvedAt) o.delayResolvedAt = new Date().toISOString();
      return;
    }

    const incidentTypes = ["حادث", "عطل في المركبة", "مشكلة عند الاستلام", "مشكلة في التسليم", "موقع غير صحيح", "العميل غير متاح", "أخرى"];
    if (!a.incidentType || !incidentTypes.includes(a.incidentType)) return "اختر نوع المشكلة.";
    o.incident = { type: a.incidentType, note: a.note?.trim() || undefined, createdAt: new Date().toISOString() };
    return;
  }

  if (a.kind === "checkout") {
    if (!s.basket.some(Boolean)) return "السلة فارغة.";
    const weight=s.basket.reduce((sum,quantity)=>sum+quantity,0);
    if(weight<10) return "الحد الأدنى لإجمالي الطلب 10 كغ.";
    if (s.basket.some((n, i) => n > s.stock[i]))
      return "الكمية المطلوبة تتجاوز المخزون.";
    s.orders.unshift({
      id: (s.orders[0]?.id || 1000) + 1,
      step: 0,
      items: [...s.basket],
      total: s.basket.reduce((t, n, i) => t + n * s.price[i], 0),
    });
    s.stock = s.stock.map((n, i) => n - s.basket[i]);
    s.basket.fill(0);
    return;
  }

  if (!Number.isInteger(idx) || idx < 0 || idx >= goods.length || !Number.isInteger(v))
    return "تحقق من المنتج والكمية.";

  if (a.kind === "edit") {
    if (v < 0 || v > 999 || !Number.isFinite(a.price) || a.price! <= 0 || a.price! > 999)
      return "أدخل سعرًا وكمية صالحين.";
    s.price[idx] = a.price!;
    s.stock[idx] = v;
    s.basket[idx] = Math.min(v, s.basket[idx]);
    return;
  }

  if (v < 0 || v > s.stock[idx]) return "الكمية المطلوبة تتجاوز المخزون.";
  s.basket[idx] = v;
}

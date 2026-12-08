import { change, deliveredStep, goods } from "../src/lib/farm.ts";
import { EGYPTIAN_GOVERNORATES } from "../src/lib/delivery.ts";

const actionKinds = new Set([
  "basket",
  "cart_product",
  "edit",
  "checkout",
  "vehicle",
  "advance",
  "delay",
  "incident",
  "clear_delay",
  "assign_product",
  "assign_driver",
  "set_user_active",
  "save_pickup_location",
  "review_pickup_location",
  "set_governorate_fee",
  "set_driver_online",
  "driver_heartbeat",
  "accept_delivery",
  "decline_delivery",
  "review_driver",
  "report_driver_review",
  "review_driver_report",
]);
const vehicles = new Set(["مركبة مبردة", "شاحنة خفيفة", "شاحنة متوسطة"]);

function roundMoney(value) {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

function send(res, status, data) {
  res.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store",
  });
  res.end(JSON.stringify(data));
}

function fail(res, status, code, error, errorEn) {
  return send(res, status, { code, error, errorEn });
}

function readJson(req) {
  return (async () => {
    if (!req.headers["content-type"]?.startsWith("application/json"))
      return { error: "invalid_request" };
    let body = "";
    let size = 0;
    for await (const chunk of req) {
      size += chunk.length;
      if (size > 4096) return { error: "invalid_request" };
      body += chunk.toString("utf8");
    }
    try {
      return { value: JSON.parse(body) };
    } catch {
      return { error: "invalid_request" };
    }
  })();
}

function orderModel(row, itemsForOrder, viewerRole = "") {
  const items = Array(goods.length).fill(0);
  const itemDetails = itemsForOrder.all(row.id).map((item) => {
    if (item.sku < goods.length) items[item.sku] = item.quantity;
    return {
      productId: item.product_id,
      sku: item.sku,
      name: item.name,
      quantity: item.quantity,
      unit: item.unit,
      unitPrice: item.unit_price,
    };
  });
  const order = {
    id: row.id,
    step: row.step,
    total: row.total,
    deliveryFee: row.delivery_fee ?? 0,
    deliveryGovernorateId: row.delivery_governorate_id || undefined,
    deliveryGovernorate: row.delivery_governorate || undefined,
    deliveryPricingModel: row.delivery_pricing_model || "legacy",
    deliveryRatePerKm: row.delivery_rate_per_km ?? undefined,
    deliveryDistanceKm: row.delivery_distance_km ?? undefined,
    pricingMode: row.pricing_mode || "legacy",
    pickupArea: row.pickup_area || "",
    deliveryArea: row.delivery_area || "",
    items,
    itemDetails,
  };
  if (row.own_driver_review_id) order.driverReviewId = row.own_driver_review_id;
  if (row.own_report_status) order.driverReviewReportStatus = row.own_report_status;
  if (["admin", "customer"].includes(viewerRole) && row.driver_id) {
    order.assignedDriverId = row.driver_id;
    order.assignedDriverName = row.driver_name || "";
    if (viewerRole === "customer") {
      order.driverAverageRating = Number(row.driver_average_rating) || 0;
      order.driverReviewCount = Number(row.driver_review_count) || 0;
    }
  }
  if (
    viewerRole === "admin" ||
    viewerRole === "customer" ||
    (viewerRole === "driver" && row.driver_id)
  ) {
    order.pickupAddress = row.pickup_address || "";
    order.deliveryAddress = row.delivery_address || "";
  }
  for (const [field, column] of [
    ["acceptedAt", "accepted_at"],
    ["tripStartedAt", "trip_started_at"],
    ["customerTripStartedAt", "customer_trip_started_at"],
    ["deliveredAt", "delivered_at"],
    ["etaMinutes", "eta_minutes"],
    ["delayReason", "delay_reason"],
    ["delayNote", "delay_note"],
    ["delayMinutes", "delay_minutes"],
    ["delayAt", "delay_at"],
    ["delayResolvedAt", "delay_resolved_at"],
  ]) {
    if (row[column] !== null && row[column] !== undefined)
      order[field] = row[column];
  }
  if (row.incident_type) {
    order.incident = {
      type: row.incident_type,
      ...(row.incident_note ? { note: row.incident_note } : {}),
      createdAt: row.incident_created_at,
    };
  }
  return order;
}

export function createFarmApi(db, productApi) {
  const getProducts = db.prepare(`
    SELECT products.*, users.name AS owner_name
    FROM products LEFT JOIN users ON users.id = products.owner_id
    ORDER BY products.sku
  `);
  const getCart = db.prepare(`
    SELECT products.sku, carts.quantity
    FROM carts JOIN products ON products.id = carts.product_id
    WHERE carts.customer_id = ? AND products.sku < ? AND products.owner_id IS NULL
  `);
  const getCartItems = db.prepare(`
    SELECT products.*,users.name AS owner_name,
      category.name_ar AS category_name_ar,category.name_en AS category_name_en,
      subcategory.name_ar AS subcategory_name_ar,
      subcategory.name_en AS subcategory_name_en,
      parent.id AS root_category_id,
      root.name_ar AS root_category_name_ar,
      root.name_en AS root_category_name_en,
      carts.quantity AS cart_quantity
    FROM carts
    JOIN products ON products.id=carts.product_id
    LEFT JOIN users ON users.id=products.owner_id
    LEFT JOIN product_categories AS subcategory ON subcategory.id=products.subcategory_id
    LEFT JOIN product_categories AS category ON category.id=products.category_id
    LEFT JOIN product_categories AS parent ON parent.id=category.parent_id
    LEFT JOIN product_categories AS root ON root.id=category.parent_id
    WHERE carts.customer_id=? ORDER BY products.sku
  `);
  const orderItemsForOrder = db.prepare(`
    SELECT order_items.product_id,order_items.quantity,order_items.unit_price,
      products.sku,
      COALESCE(NULLIF(order_items.product_name,''),products.name) AS name,
      COALESCE(NULLIF(order_items.unit,''),products.unit) AS unit
    FROM order_items JOIN products ON products.id = order_items.product_id
    WHERE order_items.order_id = ?
  `);
  const driverRatingSummary = db.prepare(`
    SELECT ROUND(AVG(rating),1) AS average_rating,COUNT(*) AS review_count
    FROM driver_reviews WHERE driver_id=?
  `);
  const driverRatings = db.prepare(`
    SELECT reviews.id,reviews.order_id AS orderId,reviews.rating,
      reviews.comment,reviews.created_at AS createdAt,
      customer.name AS customerName
    FROM driver_reviews AS reviews
    JOIN users AS customer ON customer.id=reviews.customer_id
    WHERE reviews.driver_id=?
    ORDER BY reviews.created_at DESC,reviews.id DESC
  `);
  const getRevision = db.prepare(
    "SELECT revision FROM user_revisions WHERE user_id = ?",
  );
  const ensureRevision = db.prepare(
    "INSERT OR IGNORE INTO user_revisions(user_id,revision) VALUES (?,0)",
  );
  const getVehicle = db.prepare(
    "SELECT vehicle FROM driver_vehicles WHERE driver_id = ?",
  );
  const getPresence = db.prepare(
    "SELECT online,last_seen_at FROM driver_presence WHERE driver_id=?",
  );
  const getGovernorateFees = db.prepare(
    "SELECT governorate_id,fee FROM governorate_delivery_fees",
  );
  const getFarmerPickup = db.prepare(
    "SELECT * FROM farmer_pickup_locations WHERE farmer_id=?",
  );
  const getDeliverySetup = db.prepare(`
    SELECT farmers.id AS farmer_id,
      COALESCE(pickup.status,'not_submitted') AS pickup_status
    FROM users AS farmers
    LEFT JOIN farmer_pickup_locations AS pickup ON pickup.farmer_id=farmers.id
    WHERE farmers.role='farmer'
      AND EXISTS (
        SELECT 1 FROM products
        WHERE products.owner_id=farmers.id
          AND products.approval_status='approved' AND products.is_active=1
      )
    ORDER BY farmers.id
  `);
  const getPickupLocations = db.prepare(`
    SELECT users.id AS farmer_id,users.name AS farmer_name,users.email AS farmer_email,
      COALESCE(pickup.pickup_area,'') AS pickup_area,
      COALESCE(pickup.address,'') AS address,
      COALESCE(pickup.status,'not_submitted') AS status,
      pickup.demo_distance_km,COALESCE(pickup.review_note,'') AS review_note,
      pickup.reviewed_by,pickup.reviewed_at,
      COALESCE(pickup.updated_at,users.created_at) AS updated_at
    FROM users
    LEFT JOIN farmer_pickup_locations AS pickup ON pickup.farmer_id=users.id
    WHERE users.role='farmer'
    ORDER BY CASE COALESCE(pickup.status,'not_submitted')
      WHEN 'pending' THEN 0 WHEN 'rejected' THEN 1 WHEN 'not_submitted' THEN 2
      ELSE 3 END,users.name
  `);

  function driverIsOnline(driverId) {
    const presence = getPresence.get(driverId);
    return Boolean(
      presence?.online &&
      Date.now() - new Date(presence.last_seen_at).getTime() < 120_000,
    );
  }

  function productsSnapshot(user) {
    const products = getProducts.all();
    const legacy = Array.from({ length: goods.length }, (_, sku) =>
      products.find((product) => product.sku === sku),
    );
    return {
      price: legacy.map((product) => product?.price || 0),
      stock: legacy.map((product) => product?.stock || 0),
      productOwnerIds: legacy.map((product) => product?.owner_id || null),
      productOwnerNames: legacy.map((product) => product?.owner_name || ""),
      productFarmNames: legacy.map(
        (product) => product?.owner_name || product?.legacy_farm_name || "",
      ),
      catalog: productApi.visibleProductsFor(user),
    };
  }

  function governorateFees() {
    const savedFees = new Map(
      getGovernorateFees.all().map((row) => [row.governorate_id, row.fee]),
    );
    return EGYPTIAN_GOVERNORATES.map((governorate) => {
      const fee = savedFees.get(governorate.id);
      return {
        governorateId: governorate.id,
        fee: fee ?? null,
        configured: fee !== undefined,
      };
    });
  }

  function ordersFor(user) {
    let rows;
    const select = `
      SELECT orders.*,driver.name AS driver_name,
        COALESCE(driver_reviews.average_rating,0) AS driver_average_rating,
        COALESCE(driver_reviews.review_count,0) AS driver_review_count,
        own_review.id AS own_driver_review_id,
        own_report.status AS own_report_status
      FROM orders
      LEFT JOIN users AS driver ON driver.id=orders.driver_id
      LEFT JOIN (
        SELECT driver_id,AVG(rating) AS average_rating,COUNT(*) AS review_count
        FROM driver_reviews GROUP BY driver_id
      ) AS driver_reviews ON driver_reviews.driver_id=orders.driver_id
      LEFT JOIN driver_reviews AS own_review
        ON own_review.order_id=orders.id AND own_review.customer_id=orders.customer_id
      LEFT JOIN (
        SELECT review_id,reporter_id,MAX(status) AS status
        FROM driver_review_reports GROUP BY review_id,reporter_id
      ) AS own_report
        ON own_report.review_id=own_review.id AND own_report.reporter_id=orders.customer_id
    `;
    if (user.role === "admin") {
      rows = db.prepare(`${select} ORDER BY orders.id DESC`).all();
    } else if (user.role === "customer") {
      rows = db
        .prepare(`${select} WHERE orders.customer_id = ? ORDER BY orders.id DESC`)
        .all(user.id);
    } else if (user.role === "farmer") {
      rows = db
        .prepare(`${select} WHERE orders.farmer_id = ? ORDER BY orders.id DESC`)
        .all(user.id);
    } else {
      rows = db
        .prepare(`${select} WHERE orders.driver_id = ? ORDER BY orders.id DESC`)
        .all(user.id);
    }
    return rows.map((row) => orderModel(row, orderItemsForOrder, user.role));
  }

  function availableDeliveriesFor(user) {
    if (
      user.role !== "driver" ||
      !driverIsOnline(user.id) ||
      !getVehicle.get(user.id)?.vehicle
    )
      return [];
    return db.prepare(`
      SELECT orders.*,farmer.name AS farmer_name
      FROM orders
      JOIN users AS farmer ON farmer.id=orders.farmer_id
      WHERE orders.driver_id IS NULL AND orders.step=0
        AND (
          orders.delivery_governorate_id IS NOT NULL OR
          orders.pricing_mode='admin_demo_estimate'
        )
        AND orders.delivery_address<>''
        AND EXISTS (
          SELECT 1 FROM farmer_pickup_locations AS pickup
          WHERE pickup.farmer_id=orders.farmer_id AND pickup.status='approved'
        )
        AND NOT EXISTS (
          SELECT 1 FROM delivery_declines AS decline
          WHERE decline.order_id=orders.id AND decline.driver_id=?
        )
      ORDER BY orders.id
    `).all(user.id).map((row) => ({
      ...orderModel(row, orderItemsForOrder, "opportunity"),
      farmerName: row.farmer_name,
    }));
  }

  function getSnapshot(user) {
    ensureRevision.run(user.id);
    const productData = productsSnapshot(user);
    const ratings = user.role === "driver" ? driverRatingSummary.get(user.id) : null;
    const basket = Array(goods.length).fill(0);
    let cartItems = [];
    if (user.role === "customer") {
      for (const item of getCart.all(user.id, goods.length)) basket[item.sku] = item.quantity;
      cartItems = getCartItems.all(user.id).map((item) => ({
        ...productApi.serialize(item),
        quantity: item.cart_quantity,
        purchasable: productApi.isPurchasable(item),
      }));
    }
    const state = {
      schemaVersion: 5,
      ...productData,
      basket,
      cartItems,
      orders: ordersFor(user),
      vehicle: user.role === "driver" ? getVehicle.get(user.id)?.vehicle || "" : "",
      driverOnline: user.role === "driver" ? driverIsOnline(user.id) : false,
      driverRatings: ratings
        ? {
            averageRating:
              ratings.average_rating === null
                ? null
                : Number(ratings.average_rating),
            reviewCount: Number(ratings.review_count),
            reviews: driverRatings.all(user.id),
          }
        : undefined,
      availableDeliveries: availableDeliveriesFor(user),
      deliveryGovernorateFees: governorateFees(),
      deliverySetup:
        user.role === "customer"
          ? getDeliverySetup.all().map((row) => ({
              farmerId: row.farmer_id,
              pickupStatus: row.pickup_status,
            }))
          : [],
    };

    if (user.role === "farmer")
      state.pickupLocation = getFarmerPickup.get(user.id) || null;

    if (user.role === "admin") {
      state.farmers = db
        .prepare("SELECT id,name,email FROM users WHERE role='farmer' ORDER BY name")
        .all();
      state.drivers = db
        .prepare("SELECT id,name,email FROM users WHERE role='driver' AND active=1 ORDER BY name")
        .all();
      state.drivers = state.drivers.map((driver) => ({
        ...driver,
        online: driverIsOnline(driver.id),
      }));
      state.pickupLocations = getPickupLocations.all();
      state.driverReviewReports = db.prepare(`
        SELECT reports.id,reports.review_id,reports.reporter_id,
          reporter.name AS reporter_name,reports.reason,reports.status,
          reports.created_at,reports.reviewed_at,reviews.order_id,
          reviews.driver_id,driver.name AS driver_name,reviews.rating,
          reviews.comment
        FROM driver_review_reports AS reports
        JOIN users AS reporter ON reporter.id=reports.reporter_id
        JOIN driver_reviews AS reviews ON reviews.id=reports.review_id
        JOIN users AS driver ON driver.id=reviews.driver_id
        ORDER BY CASE reports.status WHEN 'open' THEN 0 ELSE 1 END,reports.id DESC
      `).all();
      state.users = db
        .prepare("SELECT id,name,email,role,active,created_at FROM users ORDER BY created_at DESC")
        .all()
        .map((account) => ({
          ...account,
          active: Boolean(account.active),
          isDemo: account.id.startsWith("demo-"),
        }));
      const now = new Date();
      const months = Array.from({ length: 12 }, (_, index) =>
        new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 11 + index, 1))
          .toISOString()
          .slice(0, 7),
      );
      const firstMonth = months[0] + "-01T00:00:00.000Z";
      const totals = new Map(
        db.prepare(`
          SELECT substr(created_at,1,7) AS month, SUM(total) AS total
          FROM orders WHERE created_at>=? GROUP BY substr(created_at,1,7)
        `).all(firstMonth).map((row) => [row.month, row.total]),
      );
      state.monthlySales = months.map((month) => ({
        month,
        total: totals.get(month) || 0,
      }));
    }
    return {
      rev: getRevision.get(user.id)?.revision ?? 0,
      state,
    };
  }

  function getMarketSnapshot() {
    return {
      rev: 0,
      state: {
        schemaVersion: 4,
        ...productsSnapshot({ role: "customer" }),
        catalog: productApi.publicProducts(),
        basket: Array(goods.length).fill(0),
        cartItems: [],
        orders: [],
        vehicle: "",
        deliveryGovernorateFees: governorateFees(),
      },
    };
  }

  function userCanSeeOrder(user, order) {
    if (user.role === "admin") return true;
    if (user.role === "customer") return order.customer_id === user.id;
    if (user.role === "farmer") return order.farmer_id === user.id;
    return order.driver_id === user.id;
  }

  function applyAction(user, action) {
    if (action.kind === "basket") {
      if (user.role !== "customer") return { status: 403, code: "forbidden" };
      if (!Number.isInteger(action.index) || !Number.isInteger(action.value) || action.value < 0)
        return { status: 400, code: "invalid_input" };
      const product = db.prepare("SELECT * FROM products WHERE sku=?").get(action.index);
      if (!product) return { status: 404, code: "not_found" };
      if (action.value > 0 && !productApi.isPurchasable(product))
        return { status: 409, code: "product_unavailable" };
      if (action.value > product.stock)
        return { status: 409, code: "stock_changed" };
      if (
        action.value > 0 &&
        !productApi.precisionIsValid(product, action.value)
      )
        return { status: 400, code: "invalid_quantity" };
      if (
        action.value > 0 &&
        !productApi.quantityIsValid(product, action.value)
      )
        return { status: 400, code: "product_minimum_order" };
      if (!action.value) {
        db.prepare("DELETE FROM carts WHERE customer_id=? AND product_id=?").run(user.id, product.id);
      } else {
        db.prepare(`
          INSERT INTO carts(customer_id,product_id,quantity) VALUES (?,?,?)
          ON CONFLICT(customer_id,product_id) DO UPDATE SET quantity=excluded.quantity
        `).run(user.id, product.id, action.value);
      }
      return {};
    }

    if (action.kind === "cart_product") {
      if (user.role !== "customer") return { status: 403, code: "forbidden" };
      if (
        typeof action.productId !== "string" ||
        typeof action.quantity !== "number" ||
        !Number.isFinite(action.quantity) ||
        action.quantity < 0
      )
        return { status: 400, code: "invalid_input" };
      const product = productApi.productForId(action.productId);
      if (!product) return { status: 404, code: "not_found" };
      if (action.quantity > 0 && !productApi.isPurchasable(product))
        return { status: 409, code: "product_unavailable" };
      if (action.quantity > product.stock)
        return { status: 409, code: "stock_changed" };
      if (
        action.quantity > 0 &&
        !productApi.precisionIsValid(product, action.quantity)
      )
        return { status: 400, code: "invalid_quantity" };
      if (!action.quantity) {
        db.prepare("DELETE FROM carts WHERE customer_id=? AND product_id=?")
          .run(user.id, product.id);
      } else {
        db.prepare(`
          INSERT INTO carts(customer_id,product_id,quantity) VALUES (?,?,?)
          ON CONFLICT(customer_id,product_id) DO UPDATE SET quantity=excluded.quantity
        `).run(user.id, product.id, action.quantity);
      }
      return {};
    }

    if (action.kind === "save_pickup_location") {
      if (user.role !== "farmer") return { status: 403, code: "forbidden" };
      if (
        typeof action.pickupArea !== "string" ||
        typeof action.pickupAddress !== "string"
      )
        return { status: 400, code: "invalid_input" };
      const pickupArea = action.pickupArea.trim();
      const pickupAddress = action.pickupAddress.trim();
      if (pickupArea.length < 2 || pickupArea.length > 100 ||
          pickupAddress.length < 8 || pickupAddress.length > 300)
        return { status: 400, code: "invalid_input" };
      db.prepare(`
        INSERT INTO farmer_pickup_locations
          (farmer_id,pickup_area,address,status,demo_distance_km,review_note,
           reviewed_by,reviewed_at,updated_at)
        VALUES (?,?,?,'pending',NULL,'',NULL,NULL,?)
        ON CONFLICT(farmer_id) DO UPDATE SET
          pickup_area=excluded.pickup_area,address=excluded.address,
          status='pending',demo_distance_km=NULL,review_note='',
          reviewed_by=NULL,reviewed_at=NULL,updated_at=excluded.updated_at
      `).run(user.id, pickupArea, pickupAddress, new Date().toISOString());
      return {};
    }

    if (action.kind === "review_pickup_location") {
      if (user.role !== "admin") return { status: 403, code: "forbidden" };
      if (
        typeof action.farmerId !== "string" ||
        !["approved", "rejected"].includes(action.pickupStatus)
      )
        return { status: 400, code: "invalid_input" };
      const location = getFarmerPickup.get(action.farmerId);
      if (!location) return { status: 404, code: "not_found" };
      const note = typeof action.note === "string" ? action.note.trim() : "";
      if (note.length > 500) return { status: 400, code: "invalid_input" };
      const reviewedAt = new Date().toISOString();
      db.prepare(`
        UPDATE farmer_pickup_locations
        SET status=?,review_note=?,reviewed_by=?,reviewed_at=?,updated_at=?
        WHERE farmer_id=?
      `).run(
        action.pickupStatus,
        note,
        user.id,
        reviewedAt,
        reviewedAt,
        action.farmerId,
      );
      return {};
    }

    if (action.kind === "set_governorate_fee") {
      if (user.role !== "admin") return { status: 403, code: "forbidden" };
      if (!EGYPTIAN_GOVERNORATES.some(({ id }) => id === action.governorateId))
        return { status: 400, code: "invalid_governorate" };
      if (
        typeof action.fee !== "number" ||
        !Number.isFinite(action.fee) ||
        action.fee < 0 ||
        action.fee > 100_000 ||
        Math.abs(action.fee * 100 - Math.round(action.fee * 100)) > 1e-7
      )
        return { status: 400, code: "invalid_delivery_fee" };
      const fee = roundMoney(action.fee);
      db.prepare(`
        INSERT INTO governorate_delivery_fees(governorate_id,fee,updated_by,updated_at)
        VALUES (?,?,?,?)
        ON CONFLICT(governorate_id) DO UPDATE SET
          fee=excluded.fee,updated_by=excluded.updated_by,updated_at=excluded.updated_at
      `).run(
        action.governorateId,
        fee,
        user.id,
        new Date().toISOString(),
      );
      return {};
    }

    if (action.kind === "set_driver_online") {
      if (user.role !== "driver") return { status: 403, code: "forbidden" };
      if (typeof action.online !== "boolean")
        return { status: 400, code: "invalid_input" };
      const now = new Date().toISOString();
      db.prepare(`
        INSERT INTO driver_presence(driver_id,online,last_seen_at) VALUES (?,?,?)
        ON CONFLICT(driver_id) DO UPDATE SET online=excluded.online,last_seen_at=excluded.last_seen_at
      `).run(user.id, action.online ? 1 : 0, now);
      return {};
    }

    if (action.kind === "driver_heartbeat") {
      if (user.role !== "driver") return { status: 403, code: "forbidden" };
      db.prepare(`
        INSERT INTO driver_presence(driver_id,online,last_seen_at) VALUES (?,0,?)
        ON CONFLICT(driver_id) DO UPDATE SET last_seen_at=excluded.last_seen_at
      `).run(user.id, new Date().toISOString());
      return {};
    }

    if (action.kind === "edit") {
      if (!["farmer", "admin"].includes(user.role))
        return { status: 403, code: "forbidden" };
      if (
        !Number.isInteger(action.index) ||
        !Number.isInteger(action.value) ||
        action.value < 0 ||
        action.value > 999 ||
        !Number.isFinite(action.price) ||
        action.price <= 0 ||
        action.price > 999
      )
        return { status: 400, code: "invalid_input" };
      const product = db.prepare("SELECT * FROM products WHERE sku=?").get(action.index);
      if (!product) return { status: 404, code: "not_found" };
      if (user.role === "farmer" && product.owner_id !== user.id)
        return { status: 403, code: "forbidden" };
      const reserved = db
        .prepare("SELECT COALESCE(SUM(quantity),0) AS quantity FROM carts WHERE product_id=?")
        .get(product.id).quantity;
      if (action.value < reserved)
        return { status: 409, code: "stock_reserved" };
      db.prepare("UPDATE products SET stock=?,price=? WHERE id=?").run(
        action.value,
        action.price,
        product.id,
      );
      return {};
    }

    if (action.kind === "assign_product") {
      if (user.role !== "admin") return { status: 403, code: "forbidden" };
      if (!Number.isInteger(action.index) || typeof action.ownerId !== "string")
        return { status: 400, code: "invalid_input" };
      const product = db.prepare("SELECT * FROM products WHERE sku=?").get(action.index);
      const owner = db.prepare("SELECT id FROM users WHERE id=? AND role='farmer'").get(action.ownerId);
      if (!product || !owner) return { status: 404, code: "not_found" };
      if (product.owner_id && product.owner_id !== owner.id)
        return { status: 409, code: "already_assigned" };
      db.prepare("UPDATE products SET owner_id=? WHERE id=?").run(owner.id, product.id);
      return {};
    }

    if (action.kind === "checkout") {
      if (user.role !== "customer") return { status: 403, code: "forbidden" };
      try {
        const cart = db.prepare(`
          SELECT products.*, carts.quantity
          FROM carts JOIN products ON products.id=carts.product_id
          WHERE carts.customer_id=? ORDER BY products.sku
        `).all(user.id);
        const reject = (status, code) => {
          const error = new Error(code);
          error.status = status;
          error.code = code;
          throw error;
        };
        if (!cart.length) reject(400, "empty_cart");
        if (cart.some((item) => !item.owner_id))
          reject(409, "seller_unassigned");
        if (cart.some((item) => !productApi.isPurchasable(item)))
          reject(409, "product_unavailable");
        if (cart.some((item) => item.quantity > item.stock))
          reject(409, "stock_changed");
        if (cart.some((item) => !productApi.quantityIsValid(item, item.quantity)))
          reject(400, "product_minimum_order");

        const governorate = EGYPTIAN_GOVERNORATES.find(
          ({ id }) => id === action.deliveryGovernorateId,
        );
        if (!governorate) reject(400, "invalid_governorate");
        const deliveryArea =
          typeof action.deliveryArea === "string" ? action.deliveryArea.trim() : "";
        const deliveryAddress =
          typeof action.deliveryAddress === "string"
           ? action.deliveryAddress.trim()
           : "";
        if (
          deliveryArea.length < 2 ||
          deliveryArea.length > 100 ||
          deliveryAddress.length < 8 ||
          deliveryAddress.length > 300
        )
          reject(400, "address_required");
        const savedFee = db.prepare(`
          SELECT fee FROM governorate_delivery_fees WHERE governorate_id=?
        `).get(governorate.id);
        if (!savedFee) reject(409, "governorate_fee_unavailable");

        const byFarmer = new Map();
        for (const item of cart) {
          const group = byFarmer.get(item.owner_id) || [];
          group.push(item);
          byFarmer.set(item.owner_id, group);
        }
        const deliveryLegs = new Map();
        for (const farmerId of byFarmer.keys()) {
          const pickup = getFarmerPickup.get(farmerId);
          if (!pickup || pickup.status !== "approved")
            reject(409, "pickup_setup_incomplete");
          deliveryLegs.set(farmerId, { pickup, fee: savedFee.fee });
        }
        const now = new Date().toISOString();
        for (const [farmerId, items] of byFarmer) {
          const total = roundMoney(
            items.reduce(
              (sum, item) => sum + roundMoney(item.quantity * item.price),
              0,
            ),
          );
          const leg = deliveryLegs.get(farmerId);
          const result = db.prepare(`
            INSERT INTO orders(
              customer_id,farmer_id,step,total,pickup_area,pickup_address,
              delivery_area,delivery_address,delivery_fee,
              delivery_governorate_id,delivery_governorate,
              delivery_pricing_model,pricing_mode,created_at
            )
            VALUES (?,?,0,?,?,?,?,?,?,?,?, 'governorate_fee','legacy',?)
          `).run(
            user.id,
            farmerId,
            total,
            leg.pickup.pickup_area,
            leg.pickup.address,
            deliveryArea,
            deliveryAddress,
            leg.fee,
            governorate.id,
            governorate.ar,
            now,
          );
          const orderId = Number(result.lastInsertRowid);
          for (const item of items) {
            const reserved = db.prepare(
              "UPDATE products SET stock=stock-? WHERE id=? AND stock>=?",
            ).run(item.quantity, item.id, item.quantity);
            if (!reserved.changes) reject(409, "stock_changed");
            db.prepare(`
              INSERT INTO order_items
                (order_id,product_id,quantity,unit_price,product_name,unit)
              VALUES (?,?,?,?,?,?)
            `).run(
              orderId,
              item.id,
              item.quantity,
              item.price,
              item.name,
              item.unit,
            );
          }
        }
        db.prepare("DELETE FROM carts WHERE customer_id=?").run(user.id);
        return {};
      } catch (error) {
        if (error instanceof Error && "status" in error)
          return { status: error.status, code: error.code };
        throw error;
      }
    }

    if (action.kind === "vehicle") {
      if (user.role !== "driver") return { status: 403, code: "forbidden" };
      if (!vehicles.has(action.vehicle))
        return { status: 400, code: "invalid_input" };
      db.prepare(`
        INSERT INTO driver_vehicles(driver_id,vehicle) VALUES (?,?)
        ON CONFLICT(driver_id) DO UPDATE SET vehicle=excluded.vehicle
      `).run(user.id, action.vehicle);
      return {};
    }

    if (action.kind === "accept_delivery" || action.kind === "decline_delivery") {
      if (user.role !== "driver") return { status: 403, code: "forbidden" };
      if (!Number.isSafeInteger(action.id) || action.id <= 0)
        return { status: 400, code: "invalid_input" };
      if (!driverIsOnline(user.id))
        return { status: 409, code: "driver_offline" };
      if (!getVehicle.get(user.id)?.vehicle)
        return { status: 409, code: "vehicle_required" };
      const order = db
        .prepare("SELECT id,driver_id,step FROM orders WHERE id=?")
        .get(action.id);
      if (!order) return { status: 404, code: "not_found" };
      if (order.driver_id || order.step !== 0)
        return { status: 409, code: "delivery_unavailable" };
      if (action.kind === "decline_delivery") {
        db.prepare(`
          INSERT OR IGNORE INTO delivery_declines(order_id,driver_id,created_at)
          VALUES (?,?,?)
        `).run(action.id, user.id, new Date().toISOString());
        return {};
      }
      const now = new Date().toISOString();
      const result = db.prepare(`
        UPDATE orders SET driver_id=?,step=1,accepted_at=?
        WHERE id=? AND driver_id IS NULL AND step=0
      `).run(user.id, now, action.id);
      if (!result.changes)
        return { status: 409, code: "delivery_unavailable" };
      return {};
    }

    if (action.kind === "review_driver") {
      if (user.role !== "customer") return { status: 403, code: "forbidden" };
      if (
        !Number.isSafeInteger(action.id) ||
        action.id <= 0 ||
        !Number.isInteger(action.rating) ||
        action.rating < 1 ||
        action.rating > 5 ||
        typeof action.comment !== "string" ||
        action.comment.trim().length > 500
      )
        return { status: 400, code: "invalid_input" };
      const order = db.prepare(`
        SELECT id,driver_id,step FROM orders WHERE id=? AND customer_id=?
      `).get(action.id, user.id);
      if (!order || order.step !== 7 || !order.driver_id)
        return { status: 409, code: "review_not_eligible" };
      if (db.prepare("SELECT 1 FROM driver_reviews WHERE order_id=?").get(order.id))
        return { status: 409, code: "review_exists" };
      db.prepare(`
        INSERT INTO driver_reviews(order_id,customer_id,driver_id,rating,comment,created_at)
        VALUES (?,?,?,?,?,?)
      `).run(
        order.id,
        user.id,
        order.driver_id,
        action.rating,
        action.comment.trim(),
        new Date().toISOString(),
      );
      return {};
    }

    if (action.kind === "report_driver_review") {
      if (user.role !== "customer") return { status: 403, code: "forbidden" };
      if (
        !Number.isSafeInteger(action.id) ||
        action.id <= 0 ||
        typeof action.reason !== "string" ||
        action.reason.trim().length < 3 ||
        action.reason.trim().length > 500
      )
        return { status: 400, code: "invalid_input" };
      const review = db.prepare(`
        SELECT reviews.id
        FROM driver_reviews AS reviews
        JOIN orders ON orders.id=reviews.order_id
        WHERE reviews.id=? AND reviews.customer_id=? AND orders.step=7
      `).get(action.id, user.id);
      if (!review) return { status: 404, code: "not_found" };
      if (db.prepare(`
        SELECT 1 FROM driver_review_reports WHERE review_id=? AND reporter_id=?
      `).get(review.id, user.id))
        return { status: 409, code: "report_exists" };
      db.prepare(`
        INSERT INTO driver_review_reports(review_id,reporter_id,reason,created_at)
        VALUES (?,?,?,?)
      `).run(review.id, user.id, action.reason.trim(), new Date().toISOString());
      return {};
    }

    if (action.kind === "review_driver_report") {
      if (user.role !== "admin") return { status: 403, code: "forbidden" };
      if (!Number.isSafeInteger(action.id) || action.id <= 0)
        return { status: 400, code: "invalid_input" };
      const result = db.prepare(`
        UPDATE driver_review_reports
        SET status='reviewed',reviewed_by=?,reviewed_at=?
        WHERE id=? AND status='open'
      `).run(user.id, new Date().toISOString(), action.id);
      if (!result.changes) return { status: 404, code: "not_found" };
      return {};
    }

    if (action.kind === "assign_driver") {
      if (user.role !== "admin") return { status: 403, code: "forbidden" };
      if (!Number.isSafeInteger(action.id) || typeof action.driverId !== "string")
        return { status: 400, code: "invalid_input" };
      const driver = db.prepare("SELECT id FROM users WHERE id=? AND role='driver'").get(action.driverId);
      if (!driver) return { status: 404, code: "not_found" };
      const current = db.prepare("SELECT driver_id,step FROM orders WHERE id=?").get(action.id);
      if (!current) return { status: 404, code: "not_found" };
      if (current.step !== 0) return { status: 409, code: "delivery_assigned" };
      if (current.driver_id === driver.id) return {};
      const result = db.prepare(`
        UPDATE orders SET driver_id=?
        WHERE id=? AND driver_id IS ? AND step=0
      `).run(driver.id, action.id, current.driver_id);
      if (!result.changes) return { status: 409, code: "delivery_assigned" };
      return {};
    }

    if (action.kind === "set_user_active") {
      if (user.role !== "admin") return { status: 403, code: "forbidden" };
      if (typeof action.userId !== "string" || typeof action.active !== "boolean")
        return { status: 400, code: "invalid_input" };
      const target = db.prepare("SELECT id,role FROM users WHERE id=?").get(action.userId);
      if (!target) return { status: 404, code: "not_found" };
      if (target.id === user.id || target.role === "admin" || target.id.startsWith("demo-"))
        return { status: 403, code: "forbidden" };
      db.prepare("UPDATE users SET active=? WHERE id=?").run(
        action.active ? 1 : 0,
        target.id,
      );
      if (!action.active) {
        db.prepare("DELETE FROM sessions WHERE user_id=?").run(target.id);
        if (target.role === "driver")
          db.prepare("UPDATE driver_presence SET online=0 WHERE driver_id=?")
            .run(target.id);
      }
      return {};
    }

    if (["advance", "delay", "incident", "clear_delay"].includes(action.kind)) {
      if (user.role !== "driver") return { status: 403, code: "forbidden" };
      if (!Number.isSafeInteger(action.id))
        return { status: 400, code: "invalid_input" };
      const row = db.prepare("SELECT * FROM orders WHERE id=?").get(action.id);
      if (!row || !userCanSeeOrder(user, row))
        return { status: 404, code: "not_found" };
      const vehicle = getVehicle.get(user.id)?.vehicle || "";
      const order = orderModel(row, orderItemsForOrder);
      const deliveryState = {
        schemaVersion: 3,
        price: [],
        stock: [],
        basket: [],
        orders: [order],
        vehicle,
      };
      const result = change(deliveryState, action);
      if (result)
        return {
          status: 400,
          code: "invalid_input",
          message: result,
          messageEn: "The delivery update is not valid for this order.",
        };
      const updatedOrder = deliveryState.orders[0];
      db.prepare(`
        UPDATE orders SET step=?,accepted_at=?,trip_started_at=?,
          customer_trip_started_at=?,delivered_at=?,eta_minutes=?,
          delay_reason=?,delay_note=?,delay_minutes=?,delay_at=?,
          delay_resolved_at=?,incident_type=?,incident_note=?,incident_created_at=?
        WHERE id=? AND driver_id=?
      `).run(
        updatedOrder.step,
        updatedOrder.acceptedAt || null,
        updatedOrder.tripStartedAt || null,
        updatedOrder.customerTripStartedAt || null,
        updatedOrder.deliveredAt || null,
        updatedOrder.etaMinutes ?? null,
        updatedOrder.delayReason || null,
        updatedOrder.delayNote || null,
        updatedOrder.delayMinutes ?? null,
        updatedOrder.delayAt || null,
        updatedOrder.delayResolvedAt || null,
        updatedOrder.incident?.type || null,
        updatedOrder.incident?.note || null,
        updatedOrder.incident?.createdAt || null,
        action.id,
        user.id,
      );
      return {};
    }

    return { status: 400, code: "invalid_request" };
  }

  async function handle(req, res, user) {
    if (req.method === "GET") return send(res, 200, getSnapshot(user));
    if (req.method !== "POST")
      return fail(res, 405, "invalid_request", "تعذر تنفيذ الطلب بهذه الطريقة. حدّث الصفحة وحاول مرة أخرى.", "This action is not available here. Refresh the page and try again.");

    const parsed = await readJson(req);
    const action = parsed.value;
    if (
      parsed.error ||
      !action ||
      !Number.isSafeInteger(action.rev) ||
      !actionKinds.has(action.kind)
    )
      return fail(res, 400, "invalid_request", "تعذر فهم الطلب. حدّث الصفحة وحاول مرة أخرى.", "The request could not be understood. Refresh the page and try again.");

    db.exec("BEGIN IMMEDIATE");
    try {
      ensureRevision.run(user.id);
      const revision = getRevision.get(user.id).revision;
      if (action.rev !== revision) {
        db.exec("ROLLBACK");
        return fail(
          res,
          409,
          "stale",
          "تغيّرت البيانات في نافذة أخرى. راجع التحديث وأعد المحاولة.",
          "The data changed in another session. Refresh and try again.",
        );
      }
      const outcome = applyAction(user, action);
      if (outcome.status) {
        db.exec("ROLLBACK");
        const localized = {
          forbidden: ["ليس لديك صلاحية لتنفيذ هذا الإجراء.", "You are not allowed to perform this action."],
          not_found: ["تعذر العثور على العنصر المطلوب.", "The requested item was not found."],
          invalid_input: ["تحقق من البيانات المدخلة.", "Please check the provided information."],
          invalid_governorate: ["اختر محافظة مصرية صحيحة.", "Choose a valid Egyptian governorate."],
          invalid_delivery_fee: ["أدخل رسوم توصيل بين 0 و100000 جنيه وبحد أقصى منزلتين عشريتين.", "Enter a delivery fee from 0 to EGP 100,000 with no more than two decimal places."],
          empty_cart: ["السلة فارغة.", "The cart is empty."],
          minimum_order: ["الحد الأدنى لإجمالي الطلب 10 كغ.", "The minimum order is 10 kg."],
          product_minimum_order: ["الكمية لا تحقق أقل كمية للطلب المحددة لأحد المنتجات.", "One or more items do not meet their listing-specific minimum order quantity."],
          seller_unassigned: ["لم يتم إسناد أحد المنتجات إلى مزارع بعد.", "A product has not been assigned to a farmer yet."],
          stock_changed: ["الكمية المطلوبة تتجاوز المخزون الحالي.", "The requested quantity exceeds current stock."],
          stock_reserved: ["لا يمكن خفض المخزون عن الكمية الموجودة في سلال العملاء.", "Stock cannot be reduced below quantities in customer carts."],
          product_unavailable: ["المنتج لم يعد متاحًا للشراء.", "This product is no longer available for purchase."],
          invalid_quantity: ["تحقق من الكمية ووحدة البيع.", "Check the quantity and selling unit."],
          already_assigned: ["هذا المنتج مسند إلى مزارع آخر بالفعل.", "This product is already assigned to another farmer."],
          delivery_assigned: ["هذا الطلب مسند بالفعل أو بدأت معالجته.", "This order is already assigned or has started processing."],
          address_required: ["أدخل منطقة وعنوان توصيل صالحين.", "Enter a valid delivery area and address."],
          invalid_request: ["تعذر فهم الطلب. حدّث الصفحة وحاول مرة أخرى.", "The request could not be understood. Refresh the page and try again."],
          pickup_setup_incomplete: ["لم يكتمل إعداد موقع استلام هذا المزارع بعد. تواصل مع الإدارة أو حاول لاحقًا.", "This farmer's pickup details are not ready yet. Contact Admin or try again later."],
          governorate_fee_unavailable: ["التوصيل للمحافظة المختارة غير متاح حاليًا.", "Delivery to the selected governorate is not available yet."],
          delivery_pricing_unavailable: ["رسوم التوصيل غير متاحة حاليًا. حاول مرة أخرى لاحقًا.", "Delivery pricing is not available right now. Please try again later."],
          delivery_pricing_changed: ["تغيرت رسوم التوصيل. حدّث الصفحة وحاول مرة أخرى.", "Delivery fees changed. Refresh the page and try again."],
          driver_offline: ["يجب أن تكون متصلًا لقبول فرصة توصيل.", "You must be online to accept a delivery opportunity."],
          vehicle_required: ["سجل بيانات المركبة قبل قبول فرص التوصيل.", "Register your vehicle before accepting delivery opportunities."],
          delivery_unavailable: ["تم قبول الطلب أو لم يعد متاحًا.", "This delivery has already been claimed or is no longer available."],
          review_not_eligible: ["يمكن تقييم السائق بعد إتمام التوصيل فقط.", "You can review the driver only after delivery is complete."],
          review_exists: ["تم تقييم هذا التوصيل من قبل.", "This delivery has already been reviewed."],
          report_exists: ["تم الإبلاغ عن هذا التقييم من قبل.", "This review has already been reported."],
        }[outcome.code] || ["تعذر تنفيذ الإجراء.", "The action could not be completed."];
        return fail(
          res,
          outcome.status,
          outcome.code,
          outcome.message || localized[0],
          outcome.messageEn || localized[1],
        );
      }
      db.prepare(
        "UPDATE user_revisions SET revision=revision+1 WHERE user_id=?",
      ).run(user.id);
      const snapshot = getSnapshot(user);
      db.exec("COMMIT");
      return send(res, 200, snapshot);
    } catch (error) {
      db.exec("ROLLBACK");
      throw error;
    }
  }

  handle.market = async (req, res) => {
    if (req.method !== "GET")
      return fail(res, 405, "invalid_request", "طريقة غير مدعومة.", "Method not allowed.");
    return send(res, 200, getMarketSnapshot());
  };
  return handle;
}

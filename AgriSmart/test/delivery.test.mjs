import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Readable } from "node:stream";
import test from "node:test";
import { createDatabase } from "../server/database.mjs";
import { createFarmApi } from "../server/farm.mjs";
import { createProductApi } from "../server/products.mjs";

function fixture({ fileBacked = false } = {}) {
  const rootDirectory = mkdtempSync(join(tmpdir(), "agrismart-delivery-"));
  const databaseFile = fileBacked ? join(rootDirectory, "test.sqlite") : ":memory:";
  const db = createDatabase(databaseFile);
  const accounts = [
    ["farmer-1", "farmer", "Farmer One"],
    ["farmer-2", "farmer", "Farmer Two"],
    ["customer-1", "customer", "Customer One"],
    ["customer-2", "customer", "Customer Two"],
    ["admin-1", "admin", "Admin One"],
    ["driver-1", "driver", "Driver One"],
    ["driver-2", "driver", "Driver Two"],
    ["driver-3", "driver", "Driver Three"],
  ];
  const insertAccount = db.prepare(`
    INSERT INTO users(id,name,email,role,password_hash,created_at)
    VALUES (?,?,?,?,?,?)
  `);
  for (const [id, role, name] of accounts)
    insertAccount.run(
      id,
      name,
      `${id}@example.invalid`,
      role,
      "test-only-hash",
      new Date().toISOString(),
    );
  db.prepare(`
    UPDATE products
    SET owner_id=?,approval_status='approved',is_active=1
    WHERE sku=0
  `).run("farmer-1");
  db.prepare(`
    UPDATE products
    SET owner_id=?,approval_status='approved',is_active=1
    WHERE sku=1
  `).run("farmer-2");
  const products = createProductApi(db, { rootDirectory });
  const farm = createFarmApi(db, products);
  const users = Object.fromEntries(
    accounts.map(([id, role, name]) => [id, { id, name, role }]),
  );
  users.farmer = users["farmer-1"];
  users.otherFarmer = users["farmer-2"];
  users.customer = users["customer-1"];
  users.otherCustomer = users["customer-2"];
  users.admin = users["admin-1"];
  return { db, databaseFile, farm, products, rootDirectory, users };
}

function makeRequest(method, body) {
  const req = Readable.from(body === undefined ? [] : [JSON.stringify(body)]);
  req.method = method;
  req.headers =
    body === undefined ? {} : { "content-type": "application/json" };
  return req;
}

function makeResponse() {
  return {
    status: 0,
    headers: {},
    body: "",
    writeHead(status, headers = {}) {
      this.status = status;
      this.headers = headers;
      return this;
    },
    end(body = "") {
      this.body = body;
    },
  };
}

async function call(handler, method, user, body) {
  const req = makeRequest(method, body);
  const res = makeResponse();
  await handler(req, res, user);
  return { ...res, json: res.body ? JSON.parse(res.body) : null };
}

async function act(app, user, action) {
  const snapshot = await call(app.farm, "GET", user);
  return call(app.farm, "POST", user, {
    ...action,
    rev: snapshot.json.rev,
  });
}

async function configurePickup(app, farmer, pickupArea, pickupAddress) {
  assert.equal(
    (
      await act(app, farmer, {
        kind: "save_pickup_location",
        pickupArea,
        pickupAddress,
      })
    ).status,
    200,
  );
  assert.equal(
    (
      await act(app, app.users.admin, {
        kind: "review_pickup_location",
        farmerId: farmer.id,
        pickupStatus: "approved",
      })
    ).status,
    200,
  );
}

async function setFee(app, governorateId, fee) {
  return act(app, app.users.admin, {
    kind: "set_governorate_fee",
    governorateId,
    fee,
  });
}

async function addToCart(app, customer, sku, quantity) {
  const product = app.db.prepare("SELECT id FROM products WHERE sku=?").get(sku);
  return act(app, customer, {
    kind: "cart_product",
    productId: product.id,
    quantity,
  });
}

function checkoutInput(governorateId = "damietta", deliveryArea = "Customer district") {
  return {
    kind: "checkout",
    deliveryGovernorateId: governorateId,
    deliveryArea,
    deliveryAddress: "Building 15, Market Street, Test District",
  };
}

async function placeOrder(app, customer, governorateId = "damietta", deliveryArea = "Customer district") {
  const existingOrderIds = new Set(
    (await call(app.farm, "GET", customer)).json.state.orders.map((order) => order.id),
  );
  const result = await act(
    app,
    customer,
    checkoutInput(governorateId, deliveryArea),
  );
  assert.equal(result.status, 200, result.json?.code);
  return result.json.state.orders.filter((order) => !existingOrderIds.has(order.id));
}

test("Admin fees validate, update, and persist independently of pickups and orders", async (t) => {
  const app = fixture({ fileBacked: true });
  t.after(() => {
    app.db.close();
    rmSync(app.rootDirectory, { recursive: true, force: true });
  });

  const initial = await call(app.farm, "GET", app.users.admin);
  assert.equal(initial.json.state.deliveryGovernorateFees.length, 27);
  assert.equal(
    initial.json.state.deliveryGovernorateFees.filter((fee) => fee.configured)
      .length,
    0,
  );
  assert.equal(dbCount(app.db, "orders"), 0);
  assert.equal(dbCount(app.db, "farmer_pickup_locations"), 0);

  const missingRevision = await call(app.farm, "POST", app.users.admin, {
    kind: "set_governorate_fee",
    governorateId: "damietta",
    fee: 12.5,
  });
  assert.equal(missingRevision.status, 400);
  assert.equal(missingRevision.json.error, "تعذر فهم الطلب. حدّث الصفحة وحاول مرة أخرى.");
  assert.equal(
    missingRevision.json.errorEn,
    "The request could not be understood. Refresh the page and try again.",
  );

  const saved = await setFee(app, "damietta", 12.5);
  assert.equal(saved.status, 200);
  assert.equal(
    app.db
      .prepare("SELECT fee FROM governorate_delivery_fees WHERE governorate_id=?")
      .get("damietta").fee,
    12.5,
  );
  assert.equal((await setFee(app, "cairo", -1)).json.code, "invalid_delivery_fee");
  assert.equal((await setFee(app, "cairo", 1.001)).json.code, "invalid_delivery_fee");
  assert.equal((await setFee(app, "not-a-governorate", 10)).json.code, "invalid_governorate");
  assert.equal(
    (
      await act(app, app.users.customer, {
        kind: "set_governorate_fee",
        governorateId: "cairo",
        fee: 10,
      })
    ).status,
    403,
  );

  app.db.close();
  app.db = createDatabase(app.databaseFile);
  app.products = createProductApi(app.db, { rootDirectory: app.rootDirectory });
  app.farm = createFarmApi(app.db, app.products);
  const refreshed = await call(app.farm, "GET", app.users.admin);
  const damietta = refreshed.json.state.deliveryGovernorateFees.find(
    (fee) => fee.governorateId === "damietta",
  );
  assert.deepEqual(damietta, {
    governorateId: "damietta",
    fee: 12.5,
    configured: true,
  });

  assert.equal((await setFee(app, "damietta", 23.5)).status, 200);
  assert.equal(
    (
      await call(app.farm, "GET", app.users.admin)
    ).json.state.deliveryGovernorateFees.find((fee) => fee.governorateId === "damietta").fee,
    23.5,
  );
});

test("checkout validates governorate fees, charges per farmer, and preserves saved order totals", async (t) => {
  const app = fixture();
  t.after(() => {
    app.db.close();
    rmSync(app.rootDirectory, { recursive: true, force: true });
  });
  assert.equal((await setFee(app, "damietta", 23.5)).status, 200);
  await configurePickup(
    app,
    app.users.farmer,
    "Damietta",
    "Farm road, gate 2",
  );
  await configurePickup(
    app,
    app.users.otherFarmer,
    "Kafr Saad",
    "Canal road, farm entrance",
  );

  assert.equal((await addToCart(app, app.users.customer, 0, 2)).status, 200);
  const unavailable = await act(
    app,
    app.users.customer,
    checkoutInput("cairo"),
  );
  assert.equal(unavailable.status, 409);
  assert.equal(unavailable.json.code, "governorate_fee_unavailable");
  assert.equal(unavailable.json.error, "التوصيل للمحافظة المختارة غير متاح حاليًا.");
  assert.equal(
    unavailable.json.errorEn,
    "Delivery to the selected governorate is not available yet.",
  );
  assert.equal(dbCount(app.db, "orders"), 0);
  assert.equal(dbCount(app.db, "carts"), 1);

  const singleFarmerOrders = await placeOrder(app, app.users.customer);
  assert.equal(singleFarmerOrders.length, 1);
  assert.equal(singleFarmerOrders[0].total, 12);
  assert.equal(singleFarmerOrders[0].deliveryFee, 23.5);
  assert.equal(singleFarmerOrders[0].deliveryGovernorateId, "damietta");
  assert.equal(singleFarmerOrders[0].deliveryGovernorate, "دمياط");
  assert.equal(singleFarmerOrders[0].deliveryPricingModel, "governorate_fee");
  assert.equal(singleFarmerOrders[0].total + singleFarmerOrders[0].deliveryFee, 35.5);

  assert.equal((await addToCart(app, app.users.customer, 0, 1)).status, 200);
  assert.equal((await addToCart(app, app.users.customer, 1, 1)).status, 200);
  const multiFarmerOrders = await placeOrder(app, app.users.customer);
  assert.equal(multiFarmerOrders.length, 2);
  assert.deepEqual(
    multiFarmerOrders.map((order) => order.total).sort((a, b) => a - b),
    [4, 6],
  );
  assert.deepEqual(
    multiFarmerOrders.map((order) => ({
      fee: order.deliveryFee,
      governorate: order.deliveryGovernorateId,
    })),
    [
      { fee: 23.5, governorate: "damietta" },
      { fee: 23.5, governorate: "damietta" },
    ],
  );
  assert.equal(multiFarmerOrders.reduce((sum, order) => sum + order.deliveryFee, 0), 47);

  assert.equal((await setFee(app, "damietta", 40)).status, 200);
  const persistedOrders = app.db.prepare(`
    SELECT total,delivery_fee,delivery_governorate_id
    FROM orders ORDER BY id
  `).all();
  assert.deepEqual(
    persistedOrders.map((order) => ({
      total: order.total,
      fee: order.delivery_fee,
      governorate: order.delivery_governorate_id,
    })),
    [
      { total: 12, fee: 23.5, governorate: "damietta" },
      { total: 6, fee: 23.5, governorate: "damietta" },
      { total: 4, fee: 23.5, governorate: "damietta" },
    ],
  );
});

test("driver opportunities remain available for governorate-priced orders", async (t) => {
  const app = fixture();
  t.after(() => {
    app.db.close();
    rmSync(app.rootDirectory, { recursive: true, force: true });
  });
  await configurePickup(
    app,
    app.users.farmer,
    "Damietta",
    "Farm road, gate 2",
  );
  assert.equal((await setFee(app, "damietta", 24)).status, 200);
  assert.equal((await addToCart(app, app.users.customer, 0, 2)).status, 200);
  const createdOrders = await placeOrder(
    app,
    app.users.customer,
    "damietta",
    "New Damietta",
  );
  const orderId = createdOrders[0].id;

  const earlyReview = await act(app, app.users.customer, {
    kind: "review_driver",
    id: orderId,
    rating: 5,
    comment: "Too early",
  });
  assert.equal(earlyReview.status, 409);

  for (const driver of [app.users["driver-1"], app.users["driver-2"], app.users["driver-3"]]) {
    assert.equal((await act(app, driver, {
      kind: "vehicle",
      vehicle: "شاحنة خفيفة",
    })).status, 200);
    assert.equal((await act(app, driver, {
      kind: "set_driver_online",
      online: true,
    })).status, 200);
  }

  const offer = (await call(
    app.farm,
    "GET",
    app.users["driver-1"],
  )).json.state.availableDeliveries[0];
  assert.equal(offer.id, orderId);
  assert.equal(offer.pickupArea, "Damietta");
  assert.equal(offer.deliveryArea, "New Damietta");
  assert.equal(offer.deliveryFee, 24);
  assert.equal(offer.deliveryGovernorateId, "damietta");
  assert.equal(Object.hasOwn(offer, "deliveryAddress"), false);

  assert.equal((await act(app, app.users["driver-1"], {
    kind: "decline_delivery",
    id: orderId,
  })).status, 200);
  assert.equal(
    (await call(app.farm, "GET", app.users["driver-1"])).json.state.availableDeliveries.length,
    0,
  );
  assert.equal(
    (await call(app.farm, "GET", app.users["driver-2"])).json.state.availableDeliveries.length,
    1,
  );

  const claims = await Promise.all([
    act(app, app.users["driver-2"], { kind: "accept_delivery", id: orderId }),
    act(app, app.users["driver-3"], { kind: "accept_delivery", id: orderId }),
  ]);
  assert.deepEqual(claims.map((result) => result.status).sort(), [200, 409]);
  const winner = claims.find((result) => result.status === 200).json.state.orders[0];
  const assignedDriver = app.db
    .prepare("SELECT driver_id FROM orders WHERE id=?")
    .get(orderId).driver_id;
  assert.ok(["driver-2", "driver-3"].includes(assignedDriver));
  assert.equal(winner.step, 1);
  assert.equal(winner.deliveryAddress, "Building 15, Market Street, Test District");

  const driver = app.users[assignedDriver];
  for (let expectedStep = 2; expectedStep <= 7; expectedStep++) {
    const advanced = await act(app, driver, { kind: "advance", id: orderId });
    assert.equal(advanced.status, 200);
    assert.equal(advanced.json.state.orders[0].step, expectedStep);
  }
  const savedReview = await act(app, app.users.customer, {
    kind: "review_driver",
    id: orderId,
    rating: 4,
    comment: "Careful delivery",
  });
  assert.equal(savedReview.status, 200);
  assert.equal(savedReview.json.state.orders[0].driverAverageRating, 4);
  assert.equal(savedReview.json.state.orders[0].driverReviewCount, 1);
  assert.equal(
    app.db.prepare("SELECT driver_id FROM driver_reviews WHERE order_id=?").get(orderId).driver_id,
    assignedDriver,
  );
  const driverSnapshot = (
    await call(app.farm, "GET", driver)
  ).json.state.driverRatings;
  assert.equal(driverSnapshot.averageRating, 4);
  assert.equal(driverSnapshot.reviewCount, 1);
  assert.deepEqual(driverSnapshot.reviews.map(({ orderId, rating, comment, customerName }) => ({
    orderId,
    rating,
    comment,
    customerName,
  })), [{
    orderId,
    rating: 4,
    comment: "Careful delivery",
    customerName: "Customer One",
  }]);
  const otherDriverSnapshot = (
    await call(app.farm, "GET", app.users["driver-1"])
  ).json.state.driverRatings;
  assert.equal(otherDriverSnapshot.averageRating, null);
  assert.equal(otherDriverSnapshot.reviewCount, 0);
  assert.deepEqual(otherDriverSnapshot.reviews, []);
  assert.equal(dbCount(app.db, "reviews"), 0);

  const duplicate = await act(app, app.users.customer, {
    kind: "review_driver",
    id: orderId,
    rating: 5,
    comment: "",
  });
  assert.equal(duplicate.status, 409);
  const reviewId = savedReview.json.state.orders[0].driverReviewId;
  assert.equal((await act(app, app.users.customer, {
    kind: "report_driver_review",
    id: reviewId,
    reason: "Please investigate this review",
  })).status, 200);
  const reports = (await call(app.farm, "GET", app.users.admin)).json.state.driverReviewReports;
  assert.equal(reports.length, 1);
  assert.equal(reports[0].status, "open");
  const investigated = await act(app, app.users.admin, {
    kind: "review_driver_report",
    id: reports[0].id,
  });
  assert.equal(investigated.status, 200);
  assert.equal(investigated.json.state.driverReviewReports[0].status, "reviewed");
});

function dbCount(db, table) {
  return db.prepare(`SELECT COUNT(*) AS count FROM ${table}`).get().count;
}

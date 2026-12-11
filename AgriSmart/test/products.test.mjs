import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Readable, Writable } from "node:stream";
import test from "node:test";
import { createDatabase } from "../server/database.mjs";
import { createFarmApi } from "../server/farm.mjs";
import { createProductApi } from "../server/products.mjs";
import { createFavoritesApi } from "../server/favorites.mjs";
import { createComplaintsApi } from "../server/complaints.mjs";

const pngData =
  "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/lWQAAAAASUVORK5CYII=";

function fixture() {
  const rootDirectory = mkdtempSync(join(tmpdir(), "agrismart-products-"));
  const db = createDatabase(":memory:");
  const accounts = [
    ["farmer-1", "farmer", "Farmer One"],
    ["farmer-2", "farmer", "Farmer Two"],
    ["customer-1", "customer", "Customer One"],
    ["admin-1", "admin", "Admin One"],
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
  const products = createProductApi(db, { rootDirectory });
  const farm = createFarmApi(db, products);
  const favorites = createFavoritesApi(db);
  return {
    db,
    products,
    farm,
    favorites,
    rootDirectory,
    farmer: { id: "farmer-1", name: "Farmer One", role: "farmer" },
    otherFarmer: { id: "farmer-2", name: "Farmer Two", role: "farmer" },
    customer: { id: "customer-1", name: "Customer One", role: "customer" },
    admin: { id: "admin-1", name: "Admin One", role: "admin" },
  };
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

async function call(handler, method, path, user, body) {
  const req = makeRequest(method, body);
  const res = makeResponse();
  await handler(req, res, user, path);
  return { ...res, json: res.body ? JSON.parse(res.body) : null };
}

async function callImage(handler, path, user) {
  const chunks = [];
  const res = new Writable({
    write(chunk, _encoding, callback) {
      chunks.push(Buffer.from(chunk));
      callback();
    },
  });
  res.status = 0;
  res.headers = {};
  res.writeHead = function (status, headers = {}) {
    this.status = status;
    this.headers = headers;
    return this;
  };
  const finished = new Promise((resolve, reject) => {
    res.once("finish", resolve);
    res.once("error", reject);
  });
  await handler(makeRequest("GET"), res, user, path);
  await finished;
  return {
    status: res.status,
    headers: res.headers,
    body: Buffer.concat(chunks),
  };
}

function productInput(overrides = {}) {
  return {
    name: "Fresh test tomatoes",
    description: "Fresh produce grown on a small test farm.",
    rootCategoryId: "agricultural-products",
    categoryId: "vegetables",
    subcategoryId: "fresh-vegetables",
    price: 4.5,
    quantity: 12,
    minimumOrder: 2,
    unit: "kg",
    location: "Test location",
    imageData: pngData,
    ...overrides,
  };
}

function configureDemoDelivery(app, farmerId, fee = 20) {
  const now = new Date().toISOString();
  app.db.prepare(`
    INSERT INTO farmer_pickup_locations
      (farmer_id,pickup_area,address,status,updated_at)
    VALUES (?,?,?,'approved',?)
    ON CONFLICT(farmer_id) DO UPDATE SET
      status='approved',updated_at=excluded.updated_at
  `).run(farmerId, "Test pickup area", "Test farm pickup address", now);
  app.db.prepare(`
    INSERT INTO governorate_delivery_fees(governorate_id,fee,updated_at)
    VALUES ('damietta',?,?)
    ON CONFLICT(governorate_id) DO UPDATE SET fee=excluded.fee,updated_at=excluded.updated_at
  `).run(fee, now);
}

function checkoutInput() {
  return {
    deliveryGovernorateId: "damietta",
    deliveryArea: "Test customer area",
    deliveryAddress: "Test customer street and building",
  };
}

test("farmer listings remain pending until admin approval and are owner-isolated", async (t) => {
  const app = fixture();
  t.after(() => {
    app.db.close();
    rmSync(app.rootDirectory, { recursive: true, force: true });
  });

  const created = await call(
    app.products,
    "POST",
    "/api/farmer/products",
    app.farmer,
    productInput(),
  );
  assert.equal(created.status, 201);
  assert.equal(created.json.product.approvalStatus, "pending");
  assert.equal(app.products.publicProducts().length, 0);
  const pendingImage = await call(
    app.products,
    "GET",
    created.json.product.image,
    app.customer,
  );
  assert.equal(pendingImage.status, 404);

  const forbidden = await call(
    app.products,
    "PATCH",
    `/api/farmer/products/${created.json.product.id}`,
    app.otherFarmer,
    { ...productInput(), active: false },
  );
  assert.equal(forbidden.status, 404);

  const changesRequested = await call(
    app.products,
    "PATCH",
    `/api/admin/products/${created.json.product.id}/review`,
    app.admin,
    { status: "changes_requested", feedback: "Add a clearer product photo." },
  );
  assert.equal(changesRequested.status, 200);
  assert.equal(app.products.publicProducts().length, 0);

  const resubmitted = await call(
    app.products,
    "PATCH",
    `/api/farmer/products/${created.json.product.id}`,
    app.farmer,
    { ...productInput(), imageData: undefined, active: true, resubmit: true },
  );
  assert.equal(resubmitted.status, 200);
  assert.equal(resubmitted.json.product.approvalStatus, "pending");

  const approved = await call(
    app.products,
    "PATCH",
    `/api/admin/products/${created.json.product.id}/review`,
    app.admin,
    { status: "approved", feedback: "" },
  );
  assert.equal(approved.status, 200);
  assert.equal(app.products.publicProducts().length, 1);
  const soldOut = await call(
    app.products,
    "PATCH",
    `/api/farmer/products/${created.json.product.id}`,
    app.farmer,
    { ...productInput({ quantity: 0 }), imageData: undefined, active: true },
  );
  assert.equal(soldOut.status, 200);
  assert.equal(soldOut.json.product.stock, 0);
  assert.equal(app.products.publicProducts().length, 1);
});

test("approved marketplace images can be loaded by anonymous visitors", async (t) => {
  const app = fixture();
  t.after(() => {
    app.db.close();
    rmSync(app.rootDirectory, { recursive: true, force: true });
  });

  const created = await call(
    app.products,
    "POST",
    "/api/farmer/products",
    app.farmer,
    productInput(),
  );
  const reference = created.json.product.image;
  const guest = { id: null, role: "guest" };
  const pendingImage = await callImage(app.products, reference, guest);
  assert.equal(pendingImage.status, 404);

  const approved = await call(
    app.products,
    "PATCH",
    `/api/admin/products/${created.json.product.id}/review`,
    app.admin,
    { status: "approved", feedback: "" },
  );
  assert.equal(approved.status, 200);

  const publicImage = await callImage(app.products, reference, guest);
  assert.equal(publicImage.status, 200);
  assert.equal(publicImage.headers["Content-Type"], "image/png");
  assert.deepEqual(
    publicImage.body,
    Buffer.from(pngData.slice(pngData.indexOf(",") + 1), "base64"),
  );
});

test("low-SKU farmer listings remain visible and use their own minimum at checkout", async (t) => {
  const app = fixture();
  t.after(() => {
    app.db.close();
    rmSync(app.rootDirectory, { recursive: true, force: true });
  });
  const created = await call(
    app.products,
    "POST",
    "/api/farmer/products",
    app.farmer,
    productInput(),
  );
  const productId = created.json.product.id;
  app.db.prepare("DELETE FROM products WHERE sku=0").run();
  app.db.prepare("UPDATE products SET sku=0 WHERE id=?").run(productId);
  await call(
    app.products,
    "PATCH",
    `/api/admin/products/${productId}/review`,
    app.admin,
    { status: "approved", feedback: "" },
  );

  assert.deepEqual(
    app.products.publicProducts().map((product) => product.id),
    [productId],
  );
  async function act(action) {
    const revision =
      app.db
        .prepare("SELECT revision FROM user_revisions WHERE user_id=?")
        .get(app.customer.id)?.revision ?? 0;
    return call(app.farm, "POST", "/api/farm", app.customer, {
      ...action,
      rev: revision,
    });
  }
  assert.equal((await act({ kind: "cart_product", productId, quantity: 2 })).status, 200);
  configureDemoDelivery(app, app.farmer.id);
  assert.equal((await act({ kind: "checkout", ...checkoutInput() })).status, 200);
  assert.equal(dbCount(app.db, "orders"), 1);
});

test("admin rejection hides a listing and blocks stale carts without deleting records", async (t) => {
  const app = fixture();
  t.after(() => {
    app.db.close();
    rmSync(app.rootDirectory, { recursive: true, force: true });
  });
  const created = await call(
    app.products,
    "POST",
    "/api/farmer/products",
    app.farmer,
    productInput(),
  );
  const product = created.json.product;
  await call(
    app.products,
    "PATCH",
    `/api/admin/products/${product.id}/review`,
    app.admin,
    { status: "approved", feedback: "" },
  );
  async function act(action) {
    const revision =
      app.db
        .prepare("SELECT revision FROM user_revisions WHERE user_id=?")
        .get(app.customer.id)?.revision ?? 0;
    return call(app.farm, "POST", "/api/farm", app.customer, {
      ...action,
      rev: revision,
    });
  }

  assert.equal((await act({ kind: "cart_product", productId: product.id, quantity: 2 })).status, 200);
  assert.equal(
    (await call(
      app.favorites,
      "POST",
      "/api/customer/favorites",
      app.customer,
      { productId: product.id },
    )).status,
    200,
  );
  const rejected = await call(
    app.products,
    "PATCH",
    `/api/admin/products/${product.id}/review`,
    app.admin,
    { status: "rejected", feedback: "Not suitable for marketplace." },
  );
  assert.equal(rejected.status, 200);
  assert.equal(rejected.json.product.approvalStatus, "rejected");
  assert.equal(
    app.db.prepare("SELECT approval_status FROM products WHERE id=?").get(product.id).approval_status,
    "rejected",
  );
  assert.equal(app.products.publicProducts().some((item) => item.id === product.id), false);
  assert.equal(
    (await call(
      app.favorites,
      "GET",
      "/api/customer/favorites",
      app.customer,
    )).json.productIds.includes(product.id),
    false,
  );
  const snapshot = await call(app.farm, "GET", "/api/farm", app.customer);
  assert.equal(snapshot.json.state.cartItems.find((item) => item.id === product.id).purchasable, false);
  assert.equal((await act({ kind: "cart_product", productId: product.id, quantity: 3 })).json.code, "product_unavailable");
  assert.equal((await act({ kind: "basket", index: product.sku, value: 3 })).json.code, "product_unavailable");
  assert.equal((await act({ kind: "checkout" })).json.code, "product_unavailable");
  assert.equal((await act({ kind: "cart_product", productId: product.id, quantity: 0 })).status, 200);
  assert.equal(
    app.db.prepare("SELECT COUNT(*) AS count FROM products WHERE id=?").get(product.id).count,
    1,
  );
  assert.equal(dbCount(app.db, "favorites"), 1);
  assert.equal(dbCount(app.db, "orders"), 0);
});

test("product validation rejects quantities outside unit precision and minimum rules", async (t) => {
  const app = fixture();
  t.after(() => {
    app.db.close();
    rmSync(app.rootDirectory, { recursive: true, force: true });
  });
  const badPrecision = await call(
    app.products,
    "POST",
    "/api/farmer/products",
    app.farmer,
    productInput({ quantity: 0.0001, minimumOrder: 0.0001 }),
  );
  assert.equal(badPrecision.status, 400);
  assert.equal(badPrecision.json.code, "invalid_quantity");

  const zeroInitialQuantity = await call(
    app.products,
    "POST",
    "/api/farmer/products",
    app.farmer,
    productInput({ quantity: 0 }),
  );
  assert.equal(zeroInitialQuantity.status, 400);
  assert.equal(zeroInitialQuantity.json.code, "invalid_quantity");

  const minimumTooLarge = await call(
    app.products,
    "POST",
    "/api/farmer/products",
    app.farmer,
    productInput({ minimumOrder: 13 }),
  );
  assert.equal(minimumTooLarge.status, 400);
  assert.equal(minimumTooLarge.json.code, "invalid_minimum");

  const invalidPricePrecision = await call(
    app.products,
    "POST",
    "/api/farmer/products",
    app.farmer,
    productInput({ price: 4.501 }),
  );
  assert.equal(invalidPricePrecision.status, 400);
  assert.equal(invalidPricePrecision.json.code, "invalid_price");

  const invalidImage = await call(
    app.products,
    "POST",
    "/api/farmer/products",
    app.farmer,
    productInput({ imageData: "data:image/png;base64,ZmFrZQ==" }),
  );
  assert.equal(invalidImage.status, 400);
  assert.equal(invalidImage.json.code, "invalid_image");
});

test("complaints no longer accept irrigation as a marketplace support category", async (t) => {
  const app = fixture();
  t.after(() => {
    app.db.close();
    rmSync(app.rootDirectory, { recursive: true, force: true });
  });
  const complaints = createComplaintsApi(app.db);
  const irrigation = await call(
    complaints,
    "POST",
    "/api/complaints",
    app.farmer,
    {
      category: "الري",
      priority: "عادية",
      subject: "Irrigation issue",
      message: "Please review this irrigation request.",
    },
  );
  assert.equal(irrigation.status, 400);
  assert.equal(irrigation.json.code, "invalid_input");

  const marketplace = await call(
    complaints,
    "POST",
    "/api/complaints",
    app.farmer,
    {
      category: "المنتجات",
      priority: "عادية",
      subject: "Product issue",
      message: "Please review this product request.",
    },
  );
  assert.equal(marketplace.status, 201);
});

test("checkout enforces per-listing minimum and commits stock, order, and cart atomically", async (t) => {
  const app = fixture();
  t.after(() => {
    app.db.close();
    rmSync(app.rootDirectory, { recursive: true, force: true });
  });

  const created = await call(
    app.products,
    "POST",
    "/api/farmer/products",
    app.farmer,
    productInput(),
  );
  const productId = created.json.product.id;
  await call(
    app.products,
    "PATCH",
    `/api/admin/products/${productId}/review`,
    app.admin,
    { status: "approved", feedback: "" },
  );

  async function act(action) {
    const revision =
      app.db
        .prepare("SELECT revision FROM user_revisions WHERE user_id=?")
        .get(app.customer.id)?.revision ?? 0;
    return call(app.farm, "POST", "/api/farm", app.customer, {
      ...action,
      rev: revision,
    });
  }

  assert.equal(
    (
      await act({ kind: "cart_product", productId, quantity: 1 })
    ).status,
    200,
  );
  const rejected = await act({ kind: "checkout" });
  assert.equal(rejected.status, 400);
  assert.equal(rejected.json.code, "product_minimum_order");
  assert.equal(dbCount(app.db, "orders"), 0);
  assert.equal(
    app.db.prepare("SELECT stock FROM products WHERE id=?").get(productId)
      .stock,
    12,
  );

  assert.equal(
    (
      await act({ kind: "cart_product", productId, quantity: 2 })
    ).status,
    200,
  );
  configureDemoDelivery(app, app.farmer.id);
  const ordered = await act({ kind: "checkout", ...checkoutInput() });
  assert.equal(ordered.status, 200);
  assert.equal(dbCount(app.db, "orders"), 1);
  assert.equal(dbCount(app.db, "order_items"), 1);
  assert.equal(dbCount(app.db, "carts"), 0);
  assert.equal(
    app.db.prepare("SELECT stock FROM products WHERE id=?").get(productId)
      .stock,
    10,
  );
  assert.equal(ordered.json.state.orders[0].itemDetails[0].productId, productId);
  assert.equal(ordered.json.state.orders[0].itemDetails[0].name, "Fresh test tomatoes");
  app.db.prepare("UPDATE products SET name=? WHERE id=?").run("Renamed listing", productId);
  const refreshed = await call(app.farm, "GET", "/api/farm", app.customer);
  assert.equal(
    refreshed.json.state.orders[0].itemDetails[0].name,
    "Fresh test tomatoes",
  );
});

function dbCount(db, table) {
  return db.prepare(`SELECT COUNT(*) AS count FROM ${table}`).get().count;
}

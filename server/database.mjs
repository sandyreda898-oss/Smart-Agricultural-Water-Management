import { DatabaseSync } from "node:sqlite";
import { mkdirSync } from "node:fs";
import { dirname } from "node:path";
import { farms, goods, initial, places, productImages } from "../src/lib/farm.ts";
import { PRODUCT_TAXONOMY } from "../src/lib/product-catalog.ts";

export function createDatabase(file) {
  mkdirSync(dirname(file), { recursive: true });
  const db = new DatabaseSync(file);
  db.exec(`
    PRAGMA foreign_keys = ON;
    PRAGMA journal_mode = WAL;

    CREATE TABLE IF NOT EXISTS farm_previews(
      token TEXT PRIMARY KEY,
      revision INTEGER NOT NULL,
      payload TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS users(
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      email TEXT NOT NULL COLLATE NOCASE UNIQUE,
      phone TEXT,
      role TEXT NOT NULL CHECK(role IN ('farmer','customer','driver','admin')),
      password_hash TEXT NOT NULL,
      active INTEGER NOT NULL DEFAULT 1 CHECK(active IN (0,1)),
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS sessions(
      token_hash TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      expires_at TEXT NOT NULL,
      created_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS sessions_expiry ON sessions(expires_at);

    CREATE TABLE IF NOT EXISTS user_revisions(
      user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
      revision INTEGER NOT NULL DEFAULT 0
    );

    CREATE TABLE IF NOT EXISTS products(
      id TEXT PRIMARY KEY,
      sku INTEGER NOT NULL UNIQUE,
      name TEXT NOT NULL,
      image TEXT NOT NULL,
      location TEXT NOT NULL,
      legacy_farm_name TEXT NOT NULL,
      price REAL NOT NULL CHECK(price > 0),
      stock INTEGER NOT NULL CHECK(stock >= 0),
      owner_id TEXT REFERENCES users(id) ON DELETE RESTRICT
    );

    CREATE TABLE IF NOT EXISTS product_categories(
      id TEXT PRIMARY KEY,
      parent_id TEXT REFERENCES product_categories(id) ON DELETE RESTRICT,
      name_ar TEXT NOT NULL,
      name_en TEXT NOT NULL,
      allowed_units TEXT NOT NULL DEFAULT '[]',
      active INTEGER NOT NULL DEFAULT 1 CHECK(active IN (0,1)),
      created_by TEXT REFERENCES users(id) ON DELETE SET NULL,
      created_at TEXT NOT NULL,
      UNIQUE(parent_id,name_ar),
      UNIQUE(parent_id,name_en)
    );

    CREATE TABLE IF NOT EXISTS carts(
      customer_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      product_id TEXT NOT NULL REFERENCES products(id) ON DELETE RESTRICT,
      quantity INTEGER NOT NULL CHECK(quantity > 0),
      PRIMARY KEY(customer_id, product_id)
    );

    CREATE TABLE IF NOT EXISTS favorites(
      customer_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      product_id TEXT NOT NULL REFERENCES products(id) ON DELETE CASCADE,
      created_at TEXT NOT NULL,
      PRIMARY KEY(customer_id, product_id)
    );

    CREATE TABLE IF NOT EXISTS orders(
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      customer_id TEXT NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
      farmer_id TEXT NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
      driver_id TEXT REFERENCES users(id) ON DELETE RESTRICT,
      step INTEGER NOT NULL DEFAULT 0 CHECK(step BETWEEN 0 AND 7),
      total REAL NOT NULL CHECK(total >= 0),
      accepted_at TEXT,
      trip_started_at TEXT,
      customer_trip_started_at TEXT,
      delivered_at TEXT,
      eta_minutes INTEGER,
      delay_reason TEXT,
      delay_note TEXT,
      delay_minutes INTEGER,
      delay_at TEXT,
      delay_resolved_at TEXT,
      incident_type TEXT,
      incident_note TEXT,
      incident_created_at TEXT,
      pickup_area TEXT NOT NULL DEFAULT '',
      pickup_address TEXT NOT NULL DEFAULT '',
      delivery_area TEXT NOT NULL DEFAULT '',
      delivery_address TEXT NOT NULL DEFAULT '',
      delivery_distance_km REAL,
      delivery_rate_per_km REAL,
      delivery_fee REAL NOT NULL DEFAULT 0 CHECK(delivery_fee >= 0),
      delivery_governorate_id TEXT,
      delivery_governorate TEXT NOT NULL DEFAULT '',
      delivery_pricing_model TEXT NOT NULL DEFAULT 'legacy',
      pricing_mode TEXT NOT NULL DEFAULT 'legacy'
        CHECK(pricing_mode IN ('legacy','admin_demo_estimate')),
      created_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS orders_customer ON orders(customer_id, id);
    CREATE INDEX IF NOT EXISTS orders_farmer ON orders(farmer_id, id);
    CREATE INDEX IF NOT EXISTS orders_driver ON orders(driver_id, id);
    CREATE INDEX IF NOT EXISTS orders_available ON orders(driver_id, step, id);

    CREATE TABLE IF NOT EXISTS order_items(
      order_id INTEGER NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
      product_id TEXT NOT NULL REFERENCES products(id) ON DELETE RESTRICT,
      quantity INTEGER NOT NULL CHECK(quantity > 0),
      unit_price REAL NOT NULL CHECK(unit_price > 0),
      product_name TEXT NOT NULL DEFAULT '',
      unit TEXT NOT NULL DEFAULT '',
      PRIMARY KEY(order_id, product_id)
    );

    CREATE TABLE IF NOT EXISTS reviews(
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      order_id INTEGER NOT NULL,
      product_id TEXT NOT NULL,
      rating INTEGER NOT NULL CHECK(rating BETWEEN 1 AND 5),
      comment TEXT NOT NULL DEFAULT '' CHECK(length(comment) <= 1000),
      created_at TEXT NOT NULL,
      FOREIGN KEY(order_id, product_id)
        REFERENCES order_items(order_id, product_id) ON DELETE CASCADE,
      UNIQUE(order_id, product_id)
    );
    CREATE INDEX IF NOT EXISTS reviews_product_created
      ON reviews(product_id, created_at DESC, id DESC);

    CREATE TABLE IF NOT EXISTS driver_vehicles(
      driver_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
      vehicle TEXT NOT NULL CHECK(vehicle IN ('مركبة مبردة','شاحنة خفيفة','شاحنة متوسطة'))
    );

    CREATE TABLE IF NOT EXISTS farmer_pickup_locations(
      farmer_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
      pickup_area TEXT NOT NULL,
      address TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'pending'
        CHECK(status IN ('pending','approved','rejected')),
      demo_distance_km REAL CHECK(demo_distance_km IS NULL OR demo_distance_km > 0),
      review_note TEXT NOT NULL DEFAULT '',
      reviewed_by TEXT REFERENCES users(id) ON DELETE SET NULL,
      reviewed_at TEXT,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS delivery_settings(
      id INTEGER PRIMARY KEY CHECK(id=1),
      price_per_km REAL NOT NULL DEFAULT 0 CHECK(price_per_km >= 0),
      updated_by TEXT REFERENCES users(id) ON DELETE SET NULL,
      updated_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS governorate_delivery_fees(
      governorate_id TEXT PRIMARY KEY,
      fee REAL NOT NULL CHECK(fee >= 0 AND fee <= 100000),
      updated_by TEXT REFERENCES users(id) ON DELETE SET NULL,
      updated_at TEXT NOT NULL
    );
    INSERT OR IGNORE INTO delivery_settings(id,price_per_km,updated_at)
      VALUES (1,0,'');

    CREATE TABLE IF NOT EXISTS driver_presence(
      driver_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
      online INTEGER NOT NULL DEFAULT 0 CHECK(online IN (0,1)),
      last_seen_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS delivery_declines(
      order_id INTEGER NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
      driver_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      created_at TEXT NOT NULL,
      PRIMARY KEY(order_id,driver_id)
    );

    CREATE TABLE IF NOT EXISTS driver_reviews(
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      order_id INTEGER NOT NULL UNIQUE REFERENCES orders(id) ON DELETE RESTRICT,
      customer_id TEXT NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
      driver_id TEXT NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
      rating INTEGER NOT NULL CHECK(rating BETWEEN 1 AND 5),
      comment TEXT NOT NULL DEFAULT '' CHECK(length(comment) <= 500),
      created_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS driver_reviews_driver_created
      ON driver_reviews(driver_id,created_at DESC,id DESC);

    CREATE TABLE IF NOT EXISTS driver_review_reports(
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      review_id INTEGER NOT NULL REFERENCES driver_reviews(id) ON DELETE CASCADE,
      reporter_id TEXT NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
      reason TEXT NOT NULL CHECK(length(reason) BETWEEN 3 AND 500),
      status TEXT NOT NULL DEFAULT 'open' CHECK(status IN ('open','reviewed')),
      created_at TEXT NOT NULL,
      reviewed_by TEXT REFERENCES users(id) ON DELETE SET NULL,
      reviewed_at TEXT,
      UNIQUE(review_id,reporter_id)
    );

    CREATE TABLE IF NOT EXISTS complaints(
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
      category TEXT NOT NULL,
      subject TEXT NOT NULL,
      message TEXT NOT NULL,
      priority TEXT NOT NULL CHECK(priority IN ('عادية','مرتفعة','عاجلة')),
      status TEXT NOT NULL DEFAULT 'مفتوحة' CHECK(status IN ('مفتوحة','قيد المراجعة','تم الحل')),
      created_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS complaints_user ON complaints(user_id, created_at);
  `);

  const userColumns = db.prepare("PRAGMA table_info(users)").all();
  if (!userColumns.some((column) => column.name === "active"))
    db.exec("ALTER TABLE users ADD COLUMN active INTEGER NOT NULL DEFAULT 1 CHECK(active IN (0,1))");

  const productColumns = db.prepare("PRAGMA table_info(products)").all();
  const productColumnNames = new Set(productColumns.map((column) => column.name));
  const additiveColumns = [
    ["description", "TEXT NOT NULL DEFAULT ''"],
    ["category_id", "TEXT"],
    ["subcategory_id", "TEXT"],
    ["unit", "TEXT NOT NULL DEFAULT 'kg'"],
    ["minimum_order", "REAL NOT NULL DEFAULT 1 CHECK(minimum_order > 0)"],
    ["brand_variety", "TEXT NOT NULL DEFAULT ''"],
    ["condition", "TEXT NOT NULL DEFAULT ''"],
    ["specifications", "TEXT NOT NULL DEFAULT ''"],
    ["approval_status", "TEXT NOT NULL DEFAULT 'approved' CHECK(approval_status IN ('pending','approved','rejected','changes_requested'))"],
    ["approval_feedback", "TEXT NOT NULL DEFAULT ''"],
    ["is_active", "INTEGER NOT NULL DEFAULT 1 CHECK(is_active IN (0,1))"],
    ["created_at", "TEXT NOT NULL DEFAULT ''"],
    ["updated_at", "TEXT NOT NULL DEFAULT ''"],
  ];
  for (const [name, definition] of additiveColumns) {
    if (!productColumnNames.has(name))
      db.exec(`ALTER TABLE products ADD COLUMN ${name} ${definition}`);
  }
  const orderColumnNames = new Set(
    db.prepare("PRAGMA table_info(orders)").all().map((column) => column.name),
  );
  for (const [name, definition] of [
    ["pickup_area", "TEXT NOT NULL DEFAULT ''"],
    ["pickup_address", "TEXT NOT NULL DEFAULT ''"],
    ["delivery_area", "TEXT NOT NULL DEFAULT ''"],
    ["delivery_address", "TEXT NOT NULL DEFAULT ''"],
    ["delivery_distance_km", "REAL"],
    ["delivery_rate_per_km", "REAL"],
    ["delivery_fee", "REAL NOT NULL DEFAULT 0 CHECK(delivery_fee >= 0)"],
    ["delivery_governorate_id", "TEXT"],
    ["delivery_governorate", "TEXT NOT NULL DEFAULT ''"],
    ["delivery_pricing_model", "TEXT NOT NULL DEFAULT 'legacy'"],
    ["pricing_mode", "TEXT NOT NULL DEFAULT 'legacy' CHECK(pricing_mode IN ('legacy','admin_demo_estimate'))"],
  ]) {
    if (!orderColumnNames.has(name))
      db.exec(`ALTER TABLE orders ADD COLUMN ${name} ${definition}`);
  }
  const orderItemColumnNames = new Set(
    db.prepare("PRAGMA table_info(order_items)").all().map((column) => column.name),
  );
  for (const [name, definition] of [
    ["product_name", "TEXT NOT NULL DEFAULT ''"],
    ["unit", "TEXT NOT NULL DEFAULT ''"],
  ]) {
    if (!orderItemColumnNames.has(name))
      db.exec(`ALTER TABLE order_items ADD COLUMN ${name} ${definition}`);
  }
  db.exec(`
    UPDATE order_items
    SET product_name=(SELECT name FROM products WHERE products.id=order_items.product_id)
    WHERE product_name='';
    UPDATE order_items
    SET unit=(SELECT unit FROM products WHERE products.id=order_items.product_id)
    WHERE unit='';
  `);

  const insertCategory = db.prepare(`
    INSERT OR IGNORE INTO product_categories
      (id,parent_id,name_ar,name_en,allowed_units,created_at)
    VALUES (?,?,?,?,?,?)
  `);
  const categorySeededAt = new Date().toISOString();
  db.exec("BEGIN");
  try {
    for (const category of PRODUCT_TAXONOMY)
      insertCategory.run(
        category.id,
        category.parentId,
        category.ar,
        category.en,
        JSON.stringify(category.units),
        categorySeededAt,
      );
    db.exec("COMMIT");
  } catch (error) {
    db.exec("ROLLBACK");
    throw error;
  }

  const legacyCategories = [
    ["vegetables", "fresh-vegetables"],
    ["vegetables", "fresh-vegetables"],
    ["vegetables", "fresh-vegetables"],
    ["fruits", "fresh-fruit"],
    ["vegetables", "fresh-vegetables"],
    ["grains-crops", "harvested-grains"],
  ];
  const now = new Date().toISOString();
  const updateLegacy = db.prepare(`
    UPDATE products
    SET category_id=COALESCE(category_id,?),
        subcategory_id=COALESCE(subcategory_id,?),
        created_at=CASE WHEN created_at='' THEN ? ELSE created_at END,
        updated_at=CASE WHEN updated_at='' THEN ? ELSE updated_at END
    WHERE sku=?
  `);
  legacyCategories.forEach(([categoryId, subcategoryId], sku) =>
    updateLegacy.run(categoryId, subcategoryId, now, now, sku),
  );
  db.exec(`
    CREATE INDEX IF NOT EXISTS products_owner ON products(owner_id, sku);
    CREATE INDEX IF NOT EXISTS products_market
      ON products(approval_status, is_active, sku);
  `);

  const existingProducts = db.prepare("SELECT COUNT(*) AS count FROM products").get().count;
  if (existingProducts === 0) {
    const seed = initial();
    const insert = db.prepare(
      `INSERT INTO products
        (id, sku, name, image, location, legacy_farm_name, price, stock)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    );
    db.exec("BEGIN");
    try {
      goods.forEach((name, sku) => {
        insert.run(
          `produce-${sku}`,
          sku,
          name,
          productImages[sku],
          places[sku],
          farms[sku],
          seed.price[sku],
          seed.stock[sku],
        );
      });
      db.exec("COMMIT");
    } catch (error) {
      db.exec("ROLLBACK");
      throw error;
    }
  }
  legacyCategories.forEach(([categoryId, subcategoryId], sku) =>
    updateLegacy.run(categoryId, subcategoryId, now, now, sku),
  );
  db.prepare("DELETE FROM sessions WHERE expires_at <= ?").run(new Date().toISOString());
  return db;
}

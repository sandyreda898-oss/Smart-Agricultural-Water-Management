import { randomBytes } from "node:crypto";
import { hashPassword } from "./auth.mjs";

const demoUsers = [
  { id: "demo-customer", role: "customer", name: "Demo Customer", email: "customer@demo.agrismart.invalid" },
  { id: "demo-farmer", role: "farmer", name: "Demo Farmer", email: "farmer@demo.agrismart.invalid" },
  { id: "demo-driver", role: "driver", name: "Demo Driver", email: "driver@demo.agrismart.invalid" },
  { id: "demo-admin", role: "admin", name: "Demo Admin", email: "admin@demo.agrismart.invalid" },
];

export async function initializeDemoDatabase(db) {
  const accountIds = Object.fromEntries(demoUsers.map(({ role, id }) => [role, id]));
  const insertUser = db.prepare(`
    INSERT INTO users(id,name,email,role,password_hash,created_at)
    VALUES (?,?,?,?,?,?)
  `);
  const pendingUsers = [];

  for (const user of demoUsers) {
    const existingById = db.prepare("SELECT id,email,role FROM users WHERE id=?").get(user.id);
    const existingByEmail = db.prepare("SELECT id,email,role FROM users WHERE email=? COLLATE NOCASE").get(user.email);
    const existing = existingById || existingByEmail;
    if (
      (existingById && (existingById.email !== user.email || existingById.role !== user.role)) ||
      (existingByEmail && (existingByEmail.id !== user.id || existingByEmail.role !== user.role))
    )
      throw new Error(`Demo account conflicts with existing user data for role ${user.role}.`);
    if (!existing) {
      pendingUsers.push({
        ...user,
        passwordHash: await hashPassword(randomBytes(32).toString("base64url")),
      });
    }
  }

  db.exec(`
    CREATE TABLE IF NOT EXISTS demo_seed(
      key TEXT PRIMARY KEY,
      completed_at TEXT NOT NULL
    );
    BEGIN IMMEDIATE;
  `);
  try {
    const now = new Date().toISOString();
    for (const user of pendingUsers)
      insertUser.run(user.id, user.name, user.email, user.role, user.passwordHash, now);

    const seeded = db.prepare("SELECT key FROM demo_seed WHERE key='v1'").get();
    if (!seeded) {
      const productBySku = db.prepare("SELECT id,price,stock,owner_id FROM products WHERE sku=?");
      const assignOwner = db.prepare("UPDATE products SET owner_id=? WHERE sku=? AND owner_id IS NULL");
      for (let sku = 0; sku < 4; sku++) {
        const product = productBySku.get(sku);
        if (!product) throw new Error(`Demo catalog is missing product SKU ${sku}.`);
        assignOwner.run(accountIds.farmer, sku);
      }
      if (!db.prepare("SELECT 1 FROM products WHERE owner_id=? LIMIT 1").get(accountIds.farmer))
        throw new Error("The Demo Farmer has no products assigned in the Demo database.");

      const insertOrder = db.prepare(`
        INSERT INTO orders(customer_id,farmer_id,driver_id,step,total,accepted_at,
          trip_started_at,eta_minutes,created_at)
        VALUES (?,?,?,?,?,?,?,?,?)
      `);
      const insertItem = db.prepare(`
        INSERT INTO order_items(order_id,product_id,quantity,unit_price)
        VALUES (?,?,?,?)
      `);
      const reserveProduct = db.prepare(
        "UPDATE products SET stock=stock-? WHERE id=? AND stock>=?",
      );
      const addOrder = (driverId, step, sku, quantity, createdAt, tripStartedAt = null) => {
        const product = productBySku.get(sku);
        if (!product || product.owner_id !== accountIds.farmer)
          throw new Error(`Demo order product SKU ${sku} is not owned by the Demo Farmer.`);
        const total = product.price * quantity;
        const result = insertOrder.run(
          accountIds.customer,
          accountIds.farmer,
          driverId,
          step,
          total,
          step > 0 ? createdAt : null,
          tripStartedAt,
          step > 0 ? 22 : null,
          createdAt,
        );
        const orderId = Number(result.lastInsertRowid);
        insertItem.run(orderId, productBySku.get(sku).id, quantity, product.price);
        if (!reserveProduct.run(quantity, product.id, quantity).changes)
          throw new Error(`Not enough Demo database stock to seed product SKU ${sku}.`);
      };

      db.prepare(`
        INSERT OR IGNORE INTO driver_vehicles(driver_id,vehicle) VALUES (?,?)
      `).run(accountIds.driver, "مركبة مبردة");
      addOrder(
        accountIds.driver,
        2,
        1,
        10,
        new Date(Date.now() - 20 * 60_000).toISOString(),
        new Date(Date.now() - 15 * 60_000).toISOString(),
      );
      addOrder(
        null,
        0,
        0,
        10,
        new Date(Date.now() - 3 * 60_000).toISOString(),
      );

      const tomato = productBySku.get(0);
      if (!tomato || tomato.stock < 12)
        throw new Error("Not enough Demo database stock to seed the customer cart.");
      db.prepare(`
        INSERT OR IGNORE INTO carts(customer_id,product_id,quantity) VALUES (?,?,?)
      `).run(accountIds.customer, tomato.id, 12);
      db.prepare(`
        INSERT OR IGNORE INTO complaints
          (id,user_id,category,subject,message,priority,status,created_at)
        VALUES (?,?,?,?,?,?,?,?)
      `).run(
        "demo-feedback-001",
        accountIds.customer,
        "التوصيل",
        "متابعة موعد التوصيل",
        "يرجى تأكيد موعد التوصيل المتوقع للطلب.",
        "عادية",
        "مفتوحة",
        now,
      );
      db.prepare("INSERT INTO demo_seed(key,completed_at) VALUES ('v1',?)").run(now);
    }
    db.exec("COMMIT");
  } catch (error) {
    db.exec("ROLLBACK");
    throw error;
  }

  return accountIds;
}

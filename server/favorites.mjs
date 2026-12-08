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

async function readJson(req) {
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
}

export function createFavoritesApi(db) {
  const list = db.prepare(`
    SELECT products.id,products.sku
    FROM favorites
    JOIN products ON products.id=favorites.product_id
    JOIN users AS owners ON owners.id=products.owner_id
    WHERE favorites.customer_id=?
      AND products.approval_status='approved'
      AND products.is_active=1
      AND owners.active=1
      AND owners.role='farmer'
    ORDER BY favorites.created_at DESC, products.sku
  `);
  const findProductBySku = db.prepare("SELECT id,sku FROM products WHERE sku=?");
  const findProductById = db.prepare("SELECT id,sku FROM products WHERE id=?");
  const available = db.prepare(`
    SELECT 1 FROM products JOIN users ON users.id=products.owner_id
    WHERE products.id=? AND products.approval_status='approved'
      AND products.is_active=1 AND users.active=1 AND users.role='farmer'
  `);
  const add = db.prepare(`
    INSERT INTO favorites(customer_id,product_id,created_at)
    VALUES (?,?,?)
    ON CONFLICT(customer_id,product_id) DO NOTHING
  `);
  const remove = db.prepare(
    "DELETE FROM favorites WHERE customer_id=? AND product_id=?",
  );

  function response(customerId) {
    const favorites = list.all(customerId);
    return {
      productIds: favorites.map((favorite) => favorite.id),
      skus: favorites.map((favorite) => favorite.sku),
    };
  }

  return async function handle(req, res, user, path) {
    if (user.role !== "customer")
      return fail(
        res,
        403,
        "forbidden",
        "هذه الميزة متاحة لحسابات العملاء فقط.",
        "Favorites are available to customer accounts only.",
      );

    if (req.method === "GET" && path === "/api/customer/favorites")
      return send(res, 200, response(user.id));

    if (req.method === "POST" && path === "/api/customer/favorites") {
      const parsed = await readJson(req);
      const input = parsed.value;
      if (
        parsed.error ||
        !input ||
        (typeof input.productId !== "string" &&
          (!Number.isSafeInteger(input.sku) || input.sku < 0))
      )
        return fail(
          res,
          400,
          "invalid_input",
          "تحقق من المنتج المطلوب.",
          "Please check the selected product.",
        );
      const product = typeof input.productId === "string"
        ? findProductById.get(input.productId)
        : findProductBySku.get(input.sku);
      if (!product || !available.get(product.id))
        return fail(
          res,
          404,
          "not_found",
          "تعذر العثور على المنتج.",
          "The product could not be found.",
        );
      add.run(user.id, product.id, new Date().toISOString());
      return send(res, 200, response(user.id));
    }

    const match = path.match(/^\/api\/customer\/favorites\/([A-Za-z0-9-]+)$/);
    if (req.method === "DELETE" && match) {
      const sku = Number(match[1]);
      const productId = decodeURIComponent(match[1]);
      const product = Number.isSafeInteger(sku)
        ? findProductBySku.get(sku)
        : findProductById.get(productId);
      if (!product)
        return fail(
          res,
          400,
          "invalid_input",
          "تحقق من المنتج المطلوب.",
          "Please check the selected product.",
        );
      remove.run(user.id, product.id);
      return send(res, 200, response(user.id));
    }

    return fail(
      res,
      405,
      "invalid_request",
      "طريقة أو مسار الطلب غير مدعوم.",
      "The request method or path is not supported.",
    );
  };
}

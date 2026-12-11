import { deliveredStep } from "../src/lib/farm.ts";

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
    if (size > 16_384) return { error: "invalid_request" };
    body += chunk.toString("utf8");
  }
  try {
    return { value: JSON.parse(body) };
  } catch {
    return { error: "invalid_request" };
  }
}

const invalidReview = (res) =>
  fail(
    res,
    400,
    "invalid_input",
    "تحقق من التقييم والتعليق المدخلين.",
    "Please check the rating and comment.",
  );

export function createReviewsApi(db) {
  const findProduct = db.prepare(
    "SELECT id,sku,name FROM products WHERE sku=?",
  );
  const productRating = db.prepare(`
    SELECT ROUND(AVG(rating),1) AS average_rating, COUNT(*) AS review_count
    FROM reviews WHERE product_id=?
  `);
  const productDistribution = db.prepare(`
    SELECT rating,COUNT(*) AS count
    FROM reviews WHERE product_id=?
    GROUP BY rating
  `);
  const productReviews = db.prepare(`
    SELECT reviews.id,reviews.rating,reviews.comment,
      reviews.created_at AS createdAt,orders.id AS orderId,users.name AS customerName
    FROM reviews
    JOIN orders ON orders.id=reviews.order_id
    JOIN users ON users.id=orders.customer_id
    WHERE reviews.product_id=?
    ORDER BY reviews.created_at DESC,reviews.id DESC
    LIMIT 10
  `);
  const eligibleOrders = db.prepare(`
    SELECT orders.id,orders.delivered_at AS deliveredAt
    FROM orders
    JOIN order_items ON order_items.order_id=orders.id
    LEFT JOIN reviews
      ON reviews.order_id=orders.id AND reviews.product_id=order_items.product_id
    WHERE orders.customer_id=? AND orders.step=? AND order_items.product_id=?
      AND reviews.id IS NULL
    ORDER BY COALESCE(orders.delivered_at,orders.created_at) DESC,orders.id DESC
  `);
  const customerReviews = db.prepare(`
    SELECT reviews.id,reviews.rating,reviews.comment,
      reviews.created_at AS createdAt,orders.id AS orderId,
      products.sku AS productSku,products.name AS productName
    FROM reviews
    JOIN orders ON orders.id=reviews.order_id
    JOIN products ON products.id=reviews.product_id
    WHERE orders.customer_id=?
    ORDER BY reviews.created_at DESC,reviews.id DESC
  `);
  const farmerProducts = db.prepare(`
    SELECT products.sku AS productSku,products.name AS productName,
      ROUND(AVG(reviews.rating),1) AS averageRating,COUNT(reviews.id) AS reviewCount
    FROM products
    LEFT JOIN reviews ON reviews.product_id=products.id
    WHERE products.owner_id=?
    GROUP BY products.id
    ORDER BY products.sku
  `);
  const farmerReviews = db.prepare(`
    SELECT reviews.id,reviews.rating,reviews.comment,
      reviews.created_at AS createdAt,orders.id AS orderId,
      products.sku AS productSku,products.name AS productName,
      customers.name AS customerName
    FROM reviews
    JOIN products ON products.id=reviews.product_id
    JOIN orders ON orders.id=reviews.order_id
    JOIN users AS customers ON customers.id=orders.customer_id
    WHERE products.owner_id=?
    ORDER BY reviews.created_at DESC,reviews.id DESC
  `);
  const purchasedDeliveredProduct = db.prepare(`
    SELECT 1
    FROM orders
    JOIN order_items ON order_items.order_id=orders.id
    WHERE orders.id=? AND orders.customer_id=? AND orders.step=?
      AND order_items.product_id=?
  `);
  const existingReview = db.prepare(
    "SELECT 1 FROM reviews WHERE order_id=? AND product_id=?",
  );
  const insertReview = db.prepare(`
    INSERT INTO reviews(order_id,product_id,rating,comment,created_at)
    VALUES (?,?,?,?,?)
    ON CONFLICT(order_id,product_id) DO NOTHING
  `);

  function getProductSnapshot(product, user) {
    const aggregate = productRating.get(product.id);
    const distribution = Object.fromEntries(
      productDistribution.all(product.id).map((row) => [row.rating, row.count]),
    );
    return {
      product: { sku: product.sku, name: product.name },
      averageRating: aggregate.average_rating,
      reviewCount: aggregate.review_count,
      distribution: Object.fromEntries(
        [1, 2, 3, 4, 5].map((rating) => [
          rating,
          distribution[rating] || 0,
        ]),
      ),
      reviews: productReviews.all(product.id),
      eligibleOrders:
        user.role === "customer"
          ? eligibleOrders.all(user.id, deliveredStep, product.id)
          : [],
    };
  }

  return async function handle(req, res, user, path) {
    if (req.method === "GET" && path.startsWith("/api/reviews/products/")) {
      const skuText = path.slice("/api/reviews/products/".length);
      if (!/^\d+$/.test(skuText))
        return invalidReview(res);
      const sku = Number(skuText);
      if (!Number.isSafeInteger(sku) || sku < 0)
        return invalidReview(res);
      const product = findProduct.get(sku);
      if (!product)
        return fail(
          res,
          404,
          "not_found",
          "تعذر العثور على المنتج.",
          "The product could not be found.",
        );
      return send(res, 200, getProductSnapshot(product, user));
    }

    if (req.method === "GET" && path === "/api/reviews/mine") {
      if (user.role !== "customer")
        return fail(
          res,
          403,
          "forbidden",
          "هذه المراجعات متاحة لصاحب حساب العميل فقط.",
          "These reviews are available to customer accounts only.",
        );
      return send(res, 200, { reviews: customerReviews.all(user.id) });
    }

    if (req.method === "GET" && path === "/api/reviews/farmer") {
      if (user.role !== "farmer")
        return fail(
          res,
          403,
          "forbidden",
          "هذه المراجعات متاحة لحسابات المزارعين فقط.",
          "These reviews are available to farmer accounts only.",
        );
      return send(res, 200, {
        products: farmerProducts.all(user.id),
        reviews: farmerReviews.all(user.id),
      });
    }

    if (req.method === "POST" && path === "/api/reviews") {
      if (user.role !== "customer")
        return fail(
          res,
          403,
          "forbidden",
          "يمكن للعملاء الذين استلموا المنتج فقط إضافة تقييم.",
          "Only customers who received the product can submit a review.",
        );
      const parsed = await readJson(req);
      const input = parsed.value;
      if (
        parsed.error ||
        !input ||
        !Number.isSafeInteger(input.sku) ||
        input.sku < 0 ||
        !Number.isSafeInteger(input.orderId) ||
        input.orderId < 1 ||
        !Number.isSafeInteger(input.rating) ||
        input.rating < 1 ||
        input.rating > 5 ||
        (input.comment !== undefined && typeof input.comment !== "string")
      )
        return invalidReview(res);

      const product = findProduct.get(input.sku);
      if (!product)
        return fail(
          res,
          404,
          "not_found",
          "تعذر العثور على المنتج.",
          "The product could not be found.",
        );
      const comment = (input.comment || "")
        .normalize("NFC")
        .replace(/\r\n?/g, "\n")
        .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, "")
        .trim();
      if (Array.from(comment).length > 1000)
        return invalidReview(res);

      if (
        !purchasedDeliveredProduct.get(
          input.orderId,
          user.id,
          deliveredStep,
          product.id,
        )
      )
        return fail(
          res,
          403,
          "review_not_eligible",
          "يمكنك تقييم المنتج بعد استلامه ضمن طلب مكتمل.",
          "You can review this product after receiving it in a completed order.",
        );

      if (existingReview.get(input.orderId, product.id))
        return fail(
          res,
          409,
          "duplicate_review",
          "سبق أن قيّمت هذا المنتج في الطلب نفسه.",
          "You have already reviewed this product for that order.",
        );

      const inserted = insertReview.run(
        input.orderId,
        product.id,
        input.rating,
        comment,
        new Date().toISOString(),
      );
      if (!inserted.changes)
        return fail(
          res,
          409,
          "duplicate_review",
          "سبق أن قيّمت هذا المنتج في الطلب نفسه.",
          "You have already reviewed this product for that order.",
        );
      return send(res, 201, getProductSnapshot(product, user));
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

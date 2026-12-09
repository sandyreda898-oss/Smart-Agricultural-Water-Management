import { randomUUID } from "node:crypto";
import {
  createReadStream,
  existsSync,
  mkdirSync,
  unlinkSync,
  writeFileSync,
} from "node:fs";
import { extname, resolve } from "node:path";
import { PRODUCT_APPROVAL_STATUSES, PRODUCT_UNITS } from "../src/lib/product-catalog.ts";

const imageLimit = 2 * 1024 * 1024;
const unitById = new Map(PRODUCT_UNITS.map((unit) => [unit.id, unit]));
const equipmentCategory = "tools-equipment";

function send(res, status, data, headers = {}) {
  res.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store",
    ...headers,
  });
  res.end(JSON.stringify(data));
}

function fail(res, status, code, error, errorEn) {
  return send(res, status, { code, error, errorEn });
}

async function readJson(req, maxBytes = 16_384) {
  if (!req.headers["content-type"]?.startsWith("application/json"))
    return { error: "invalid_request" };
  let body = "";
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > maxBytes) return { error: "invalid_request" };
    body += chunk.toString("utf8");
  }
  try {
    return { value: JSON.parse(body) };
  } catch {
    return { error: "invalid_request" };
  }
}

function cleanText(value, maxLength) {
  const text = typeof value === "string"
    ? value.normalize("NFC").replace(/\r\n?/g, "\n").trim()
    : "";
  return text.length <= maxLength ? text : "";
}

function quantityIsValid(value, precision) {
  return (
    typeof value === "number" &&
    Number.isFinite(value) &&
    value > 0 &&
    value <= Number.MAX_SAFE_INTEGER &&
    Math.abs(value * 10 ** precision - Math.round(value * 10 ** precision)) < 1e-7
  );
}

function stockIsValid(value, precision) {
  return (
    typeof value === "number" &&
    Number.isFinite(value) &&
    value >= 0 &&
    value <= Number.MAX_SAFE_INTEGER &&
    Math.abs(value * 10 ** precision - Math.round(value * 10 ** precision)) < 1e-7
  );
}

function priceIsValid(value) {
  return (
    typeof value === "number" &&
    Number.isFinite(value) &&
    value > 0 &&
    Number.isSafeInteger(Math.round(value * 100)) &&
    Math.abs(value * 100 - Math.round(value * 100)) < 1e-7
  );
}

function imageBuffer(dataUrl) {
  if (typeof dataUrl !== "string") return null;
  const match = /^data:image\/(jpeg|png|webp);base64,([A-Za-z0-9+/]+={0,2})$/.exec(dataUrl);
  if (!match) return null;
  const bytes = Buffer.from(match[2], "base64");
  if (!bytes.length || bytes.length > imageLimit || bytes.toString("base64") !== match[2])
    return null;
  const type = match[1];
  const signatureValid =
    (type === "png" && bytes.subarray(0, 8).equals(Buffer.from("89504e470d0a1a0a", "hex"))) ||
    (type === "jpeg" && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) ||
    (type === "webp" &&
      bytes.toString("ascii", 0, 4) === "RIFF" &&
      bytes.toString("ascii", 8, 12) === "WEBP");
  return signatureValid ? { bytes, extension: type === "jpeg" ? "jpg" : type } : null;
}

function errorText(code) {
  const messages = {
    invalid_input: ["تحقق من بيانات المنتج المدخلة.", "Please check the product details."],
    invalid_category: ["التصنيف أو التصنيف الفرعي غير متاح.", "The selected category or subcategory is unavailable."],
    invalid_unit: ["وحدة البيع غير مناسبة للتصنيف.", "The selected selling unit is not allowed for this category."],
    invalid_quantity: ["أدخل كمية موجبة وبصيغة مناسبة لوحدة البيع.", "Enter a positive quantity using the precision allowed for this unit."],
    invalid_minimum: ["أقل كمية للطلب يجب أن تكون موجبة ولا تتجاوز الكمية المتاحة.", "The minimum order must be positive and cannot exceed available quantity."],
    invalid_price: ["أدخل سعرًا موجبًا بالجنيه المصري، حتى منزلتين عشريتين.", "Enter a positive EGP price with up to two decimal places."],
    invalid_image: ["اختر صورة JPG أو PNG أو WebP بحجم لا يتجاوز 2 ميجابايت.", "Choose a JPG, PNG, or WebP image no larger than 2 MB."],
    stock_reserved: ["لا يمكن خفض الكمية عن الكميات الموجودة في سلال العملاء.", "Stock cannot be reduced below quantities already in customer carts."],
    forbidden: ["ليس لديك صلاحية لتنفيذ هذا الإجراء.", "You are not allowed to perform this action."],
    not_found: ["تعذر العثور على المنتج المطلوب.", "The requested product could not be found."],
    invalid_review: ["أضف سببًا واضحًا للرفض أو طلب التعديل.", "Add a clear reason for rejection or requested changes."],
    category_exists: ["التصنيف الفرعي موجود بالفعل.", "That subcategory already exists."],
    invalid_request: ["تعذر فهم الطلب. تحقق من البيانات وحاول مرة أخرى.", "We could not understand the request. Check the information and try again."],
  };
  return messages[code] || ["تعذر تنفيذ الطلب.", "The request could not be completed."];
}

function failCode(res, status, code) {
  const [ar, en] = errorText(code);
  return fail(res, status, code, ar, en);
}

function productSelect(db, condition = "", order = "products.created_at DESC") {
  return db.prepare(`
    SELECT products.*, users.name AS owner_name,
      users.active AS owner_active, users.role AS owner_role,
      category.name_ar AS category_name_ar, category.name_en AS category_name_en,
      subcategory.name_ar AS subcategory_name_ar,
      subcategory.name_en AS subcategory_name_en,
      parent.id AS root_category_id,
      root.name_ar AS root_category_name_ar,
      root.name_en AS root_category_name_en
    FROM products
    LEFT JOIN users ON users.id=products.owner_id
    LEFT JOIN product_categories AS subcategory ON subcategory.id=products.subcategory_id
    LEFT JOIN product_categories AS category ON category.id=products.category_id
    LEFT JOIN product_categories AS root ON root.id=category.parent_id
    LEFT JOIN product_categories AS parent ON parent.id=category.parent_id
    ${condition}
    ORDER BY ${order}
  `);
}

function publicProduct(row) {
  return {
    id: row.id,
    sku: row.sku,
    name: row.name,
    description: row.description,
    image: row.image,
    location: row.location,
    price: row.price,
    quantity: row.stock,
    stock: row.stock,
    unit: row.unit,
    minimumOrder: row.minimum_order,
    brandVariety: row.brand_variety,
    condition: row.condition,
    specifications: row.specifications,
    categoryId: row.category_id,
    categoryAr: row.category_name_ar || "",
    categoryEn: row.category_name_en || "",
    subcategoryId: row.subcategory_id,
    subcategoryAr: row.subcategory_name_ar || "",
    subcategoryEn: row.subcategory_name_en || "",
    rootCategoryId: row.root_category_id || "",
    rootCategoryAr: row.root_category_name_ar || "",
    rootCategoryEn: row.root_category_name_en || "",
    ownerId: row.owner_id,
    ownerName: row.owner_name || row.legacy_farm_name || "",
    approvalStatus: row.approval_status,
    approvalFeedback: row.approval_feedback,
    active: Boolean(row.is_active),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export function createProductApi(db, { rootDirectory }) {
  const imageDirectory = resolve(rootDirectory, "data/product-images");
  const allProducts = productSelect(db);
  const getProduct = productSelect(db, "WHERE products.id=?");
  const categories = db.prepare(`
    SELECT id,parent_id,name_ar,name_en,allowed_units,active
    FROM product_categories WHERE active=1
    ORDER BY parent_id,name_ar
  `);
  const productImageOwner = db.prepare(`
    SELECT products.id FROM products
    LEFT JOIN users AS owners ON owners.id=products.owner_id
    WHERE products.image=? AND (
      (products.approval_status='approved' AND products.is_active=1
        AND owners.active=1 AND owners.role='farmer')
      OR products.owner_id=? OR ?='admin'
    )
    LIMIT 1
  `);

  function writeImage(dataUrl) {
    const parsed = imageBuffer(dataUrl);
    if (!parsed) return null;
    mkdirSync(imageDirectory, { recursive: true, mode: 0o700 });
    const fileName = `${randomUUID()}.${parsed.extension}`;
    writeFileSync(resolve(imageDirectory, fileName), parsed.bytes, {
      flag: "wx",
      mode: 0o600,
    });
    return { fileName, reference: `/api/product-images/${fileName}` };
  }

  function removeImage(reference) {
    const match = /^\/api\/product-images\/([0-9a-f-]{36}\.(?:jpg|png|webp))$/i.exec(
      reference || "",
    );
    if (match && existsSync(resolve(imageDirectory, match[1])))
      unlinkSync(resolve(imageDirectory, match[1]));
  }

  function categoryTree() {
    return categories.all().map((row) => ({
      id: row.id,
      parentId: row.parent_id,
      nameAr: row.name_ar,
      nameEn: row.name_en,
      units: JSON.parse(row.allowed_units),
    }));
  }

  function categoryRule(input) {
    if (
      typeof input.rootCategoryId !== "string" ||
      typeof input.categoryId !== "string" ||
      typeof input.subcategoryId !== "string"
    )
      return null;
    const row = db.prepare(`
      SELECT subcategory.id,subcategory.allowed_units
      FROM product_categories AS root
      JOIN product_categories AS category ON category.parent_id=root.id
      JOIN product_categories AS subcategory ON subcategory.parent_id=category.id
      WHERE root.id=? AND category.id=? AND subcategory.id=?
        AND root.active=1 AND category.active=1 AND subcategory.active=1
    `).get(input.rootCategoryId, input.categoryId, input.subcategoryId);
    if (!row) return null;
    let allowedUnits;
    try {
      allowedUnits = JSON.parse(row.allowed_units);
    } catch {
      return null;
    }
    return Array.isArray(allowedUnits) ? allowedUnits : null;
  }

  function validateProduct(input, existing = null) {
    if (!input || typeof input !== "object" || Array.isArray(input))
      return { code: "invalid_input" };
    if (input.resubmit !== undefined && typeof input.resubmit !== "boolean")
      return { code: "invalid_input" };
    const merged = {
      name: input.name ?? existing?.name,
      description: input.description ?? existing?.description,
      rootCategoryId: input.rootCategoryId ?? existing?.root_category_id,
      categoryId: input.categoryId ?? existing?.category_id,
      subcategoryId: input.subcategoryId ?? existing?.subcategory_id,
      price: input.price ?? existing?.price,
      quantity: input.quantity ?? existing?.stock,
      minimumOrder: input.minimumOrder ?? existing?.minimum_order,
      unit: input.unit ?? existing?.unit,
      location: input.location ?? existing?.location ?? "",
      brandVariety: input.brandVariety ?? existing?.brand_variety ?? "",
      condition: input.condition ?? existing?.condition ?? "",
      specifications: input.specifications ?? existing?.specifications ?? "",
      imageData: input.imageData,
    };
    const name = cleanText(merged.name, 120);
    const description = cleanText(merged.description, 3000);
    if (
      name.length < 2 ||
      description.length < 10 ||
      (typeof merged.name === "string" && !name) ||
      (typeof merged.description === "string" && !description)
    )
      return { code: "invalid_input" };
    const allowedUnits = categoryRule(merged);
    if (!allowedUnits) return { code: "invalid_category" };
    const unit = unitById.get(merged.unit);
    if (!unit || !allowedUnits.includes(unit.id))
      return { code: "invalid_unit" };
    if (
      !stockIsValid(merged.quantity, unit.precision) ||
      (!existing && merged.quantity === 0)
    )
      return { code: "invalid_quantity" };
    if (
      !quantityIsValid(merged.minimumOrder, unit.precision) ||
      (merged.quantity > 0 && merged.minimumOrder > merged.quantity)
    )
      return { code: "invalid_minimum" };
    if (!priceIsValid(merged.price)) return { code: "invalid_price" };
    const location = cleanText(merged.location, 120);
    const brandVariety = cleanText(merged.brandVariety, 100);
    const specifications = cleanText(merged.specifications, 1500);
    const category = db
      .prepare("SELECT id FROM product_categories WHERE id=?")
      .get(merged.categoryId);
    const condition = cleanText(merged.condition, 24);
    if (merged.categoryId === equipmentCategory) {
      if (!["new", "used", "refurbished"].includes(condition))
        return { code: "invalid_input" };
    } else if (condition) {
      return { code: "invalid_input" };
    }
    if (
      !category ||
      (merged.location && !location) ||
      (merged.brandVariety && !brandVariety) ||
      (merged.specifications && !specifications)
    )
      return { code: "invalid_input" };
    if (input.imageData !== undefined && !imageBuffer(input.imageData))
      return { code: "invalid_image" };
    if (!existing && input.imageData === undefined)
      return { code: "invalid_image" };
    const materialChanged =
      !existing ||
      name !== existing.name ||
      description !== existing.description ||
      merged.categoryId !== existing.category_id ||
      merged.subcategoryId !== existing.subcategory_id ||
      merged.unit !== existing.unit ||
      merged.minimumOrder !== existing.minimum_order ||
      brandVariety !== existing.brand_variety ||
      condition !== existing.condition ||
      specifications !== existing.specifications ||
      input.imageData !== undefined ||
      (input.resubmit === true &&
        ["rejected", "changes_requested"].includes(existing?.approval_status));
    return {
      value: {
        name,
        description,
        categoryId: merged.categoryId,
        subcategoryId: merged.subcategoryId,
        price: merged.price,
        quantity: merged.quantity,
        minimumOrder: merged.minimumOrder,
        unit: unit.id,
        location,
        brandVariety,
        condition,
        specifications,
        materialChanged,
      },
    };
  }

  function sendCategories(res) {
    return send(res, 200, { categories: categoryTree(), units: PRODUCT_UNITS });
  }

  async function handle(req, res, user, path) {
    if (req.method === "GET" && path === "/api/product-categories")
      return sendCategories(res);

    if (path === "/api/admin/product-categories") {
      if (user.role !== "admin") return failCode(res, 403, "forbidden");
      if (req.method !== "POST")
        return failCode(res, 405, "invalid_request");
      const parsed = await readJson(req);
      const input = parsed.value;
      const nameAr = cleanText(input?.nameAr, 80);
      const nameEn = cleanText(input?.nameEn, 80);
      const units = input?.units;
      const parent = typeof input?.parentId === "string"
        ? db.prepare(`
            SELECT child.id,root.parent_id
            FROM product_categories AS child
            JOIN product_categories AS root ON root.id=child.parent_id
            WHERE child.id=? AND child.active=1 AND root.active=1
          `).get(input.parentId)
        : null;
      if (
        parsed.error ||
        !parent ||
        !nameAr ||
        !nameEn ||
        nameAr.length > 80 ||
        nameEn.length > 80 ||
        !Array.isArray(units) ||
        !units.length ||
        units.some((id) => !unitById.has(id)) ||
        new Set(units).size !== units.length
      )
        return failCode(res, 400, "invalid_input");
      if (
        db.prepare(`
          SELECT 1 FROM product_categories
          WHERE parent_id=? AND (name_ar=? OR name_en=?)
        `).get(parent.id, nameAr, nameEn)
      )
        return failCode(res, 409, "category_exists");
      const id = `custom-${randomUUID()}`;
      db.prepare(`
        INSERT INTO product_categories
          (id,parent_id,name_ar,name_en,allowed_units,created_by,created_at)
        VALUES (?,?,?,?,?,?,?)
      `).run(
        id,
        parent.id,
        nameAr,
        nameEn,
        JSON.stringify(units),
        user.id,
        new Date().toISOString(),
      );
      return sendCategories(res);
    }

    if (path === "/api/farmer/products" || path.startsWith("/api/farmer/products/")) {
      if (user.role !== "farmer") return failCode(res, 403, "forbidden");
      if (req.method === "GET" && path === "/api/farmer/products") {
        const rows = allProducts.all().filter((row) => row.owner_id === user.id);
        return send(res, 200, { products: rows.map(publicProduct) });
      }
      if (req.method === "POST" && path === "/api/farmer/products") {
        const parsed = await readJson(req, 2_850_000);
        const checked = parsed.error ? { code: "invalid_request" } : validateProduct(parsed.value);
        if (checked.code) return failCode(res, checked.code === "invalid_request" ? 400 : 400, checked.code);
        const id = `listing-${randomUUID()}`;
        const now = new Date().toISOString();
        const storedImage = writeImage(parsed.value.imageData);
        if (!storedImage) return failCode(res, 400, "invalid_image");
        try {
          db.exec("BEGIN IMMEDIATE");
          const nextSku = db.prepare(
            "SELECT COALESCE(MAX(sku),-1)+1 AS sku FROM products",
          ).get().sku;
          if (!Number.isSafeInteger(nextSku))
            throw new RangeError("No safe product SKU remains.");
          db.prepare(`
            INSERT INTO products
              (id,sku,name,image,location,legacy_farm_name,price,stock,owner_id,
               description,category_id,subcategory_id,unit,minimum_order,
               brand_variety,condition,specifications,approval_status,
               approval_feedback,is_active,created_at,updated_at)
            VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,'pending','',1,?,?)
          `).run(
            id,
            nextSku,
            checked.value.name,
            storedImage.reference,
            checked.value.location,
            user.name,
            checked.value.price,
            checked.value.quantity,
            user.id,
            checked.value.description,
            checked.value.categoryId,
            checked.value.subcategoryId,
            checked.value.unit,
            checked.value.minimumOrder,
            checked.value.brandVariety,
            checked.value.condition,
            checked.value.specifications,
            now,
            now,
          );
          db.exec("COMMIT");
        } catch (error) {
          db.exec("ROLLBACK");
          removeImage(storedImage.reference);
          throw error;
        }
        return send(res, 201, { product: publicProduct(getProduct.get(id)) });
      }

      const match = /^\/api\/farmer\/products\/([A-Za-z0-9-]+)$/.exec(path);
      if (req.method === "PATCH" && match) {
        const existing = getProduct.get(match[1]);
        if (!existing || existing.owner_id !== user.id)
          return failCode(res, 404, "not_found");
        const parsed = await readJson(req, 2_850_000);
        if (parsed.error || !parsed.value || typeof parsed.value !== "object")
          return failCode(res, 400, "invalid_request");
        const input = parsed.value;
        const checked = validateProduct(input, existing);
        if (checked.code) return failCode(res, 400, checked.code);
        const active = input.active === undefined
          ? Boolean(existing.is_active)
          : input.active;
        if (typeof active !== "boolean") return failCode(res, 400, "invalid_input");
        const reserved = db.prepare(
          "SELECT COALESCE(SUM(quantity),0) AS quantity FROM carts WHERE product_id=?",
        ).get(existing.id).quantity;
        if (checked.value.quantity < reserved)
          return failCode(res, 409, "stock_reserved");
        const storedImage = input.imageData === undefined
          ? null
          : writeImage(input.imageData);
        if (input.imageData !== undefined && !storedImage)
          return failCode(res, 400, "invalid_image");
        const now = new Date().toISOString();
        try {
          db.exec("BEGIN IMMEDIATE");
          db.prepare(`
            UPDATE products SET name=?,description=?,category_id=?,subcategory_id=?,
              price=?,stock=?,unit=?,minimum_order=?,location=?,brand_variety=?,
              condition=?,specifications=?,image=?,is_active=?,
              approval_status=CASE WHEN ?=1 THEN 'pending' ELSE approval_status END,
              approval_feedback=CASE WHEN ?=1 THEN '' ELSE approval_feedback END,
              updated_at=? WHERE id=? AND owner_id=?
          `).run(
            checked.value.name,
            checked.value.description,
            checked.value.categoryId,
            checked.value.subcategoryId,
            checked.value.price,
            checked.value.quantity,
            checked.value.unit,
            checked.value.minimumOrder,
            checked.value.location,
            checked.value.brandVariety,
            checked.value.condition,
            checked.value.specifications,
            storedImage?.reference || existing.image,
            active ? 1 : 0,
            checked.value.materialChanged ? 1 : 0,
            checked.value.materialChanged ? 1 : 0,
            now,
            existing.id,
            user.id,
          );
          db.exec("COMMIT");
        } catch (error) {
          db.exec("ROLLBACK");
          if (storedImage) removeImage(storedImage.reference);
          throw error;
        }
        if (
          storedImage &&
          existing.image.startsWith("/api/product-images/") &&
          !db.prepare("SELECT 1 FROM products WHERE image=? LIMIT 1").get(existing.image)
        )
          removeImage(existing.image);
        return send(res, 200, { product: publicProduct(getProduct.get(existing.id)) });
      }
      return failCode(res, 405, "invalid_request");
    }

    if (path === "/api/admin/products" && req.method === "GET") {
      if (user.role !== "admin") return failCode(res, 403, "forbidden");
      return send(res, 200, {
        products: allProducts.all().map(publicProduct),
      });
    }

    const reviewMatch = /^\/api\/admin\/products\/([A-Za-z0-9-]+)\/review$/.exec(path);
    if (reviewMatch) {
      if (user.role !== "admin") return failCode(res, 403, "forbidden");
      if (req.method !== "PATCH") return failCode(res, 405, "invalid_request");
      const parsed = await readJson(req);
      const input = parsed.value;
      const feedback = cleanText(input?.feedback, 1000);
      if (
        parsed.error ||
        !input ||
        !PRODUCT_APPROVAL_STATUSES.includes(input.status) ||
        (input.feedback !== undefined &&
          (typeof input.feedback !== "string" ||
            input.feedback.trim().length > 1000)) ||
        (["rejected", "changes_requested"].includes(input.status) && feedback.length < 5)
      )
        return failCode(res, 400, "invalid_review");
      const result = db.prepare(`
        UPDATE products
        SET approval_status=?,approval_feedback=?,updated_at=?
        WHERE id=? AND owner_id IS NOT NULL
      `).run(input.status, feedback, new Date().toISOString(), reviewMatch[1]);
      if (!result.changes) return failCode(res, 404, "not_found");
      return send(res, 200, { product: publicProduct(getProduct.get(reviewMatch[1])) });
    }

    const imageMatch = /^\/api\/product-images\/([0-9a-f-]{36}\.(?:jpg|png|webp))$/i.exec(path);
    if (req.method === "GET" && imageMatch) {
      const reference = `/api/product-images/${imageMatch[1]}`;
      if (!productImageOwner.get(reference, user.id, user.role))
        return fail(res, 404, "not_found", ...errorText("not_found"));
      const file = resolve(imageDirectory, imageMatch[1]);
      const contentType = {
        ".jpg": "image/jpeg",
        ".png": "image/png",
        ".webp": "image/webp",
      }[extname(file).toLowerCase()];
      res.writeHead(200, {
        "Content-Type": contentType,
        "Cache-Control": "private, max-age=3600",
        "X-Content-Type-Options": "nosniff",
      });
      createReadStream(file)
        .on("error", (error) => {
          console.error(error);
          if (!res.headersSent) res.writeHead(404);
          res.end();
        })
        .pipe(res);
      return;
    }
    return false;
  }

  handle.publicProducts = () =>
    allProducts
      .all()
      .filter(
        (product) =>
          product.approval_status === "approved" &&
          product.is_active === 1 &&
          product.owner_id &&
          product.owner_active === 1 &&
          product.owner_role === "farmer",
      )
      .map(publicProduct);
  handle.visibleProductsFor = (user) => {
    const rows = allProducts.all();
    if (user.role === "admin") return rows.map(publicProduct);
    if (user.role === "farmer")
      return rows
        .filter((product) => product.owner_id === user.id)
        .map(publicProduct);
    return rows
      .filter(
        (product) =>
          product.approval_status === "approved" &&
          product.is_active === 1 &&
          product.owner_id &&
          product.owner_active === 1 &&
          product.owner_role === "farmer",
      )
      .map(publicProduct);
  };
  handle.categories = categoryTree;
  handle.productForId = (id) => {
    const row = getProduct.get(id);
    return row || null;
  };
  handle.serialize = publicProduct;
  handle.precisionIsValid = (product, quantity) => {
    const unit = unitById.get(product.unit);
    return Boolean(
      unit &&
      typeof quantity === "number" &&
      Number.isFinite(quantity) &&
      quantity > 0 &&
      quantity <= Number.MAX_SAFE_INTEGER &&
      Math.abs(quantity * 10 ** unit.precision - Math.round(quantity * 10 ** unit.precision)) < 1e-7,
    );
  };
  handle.isPurchasable = (product) => {
    const owner = db.prepare(
      "SELECT active,role FROM users WHERE id=?",
    ).get(product.owner_id);
    return Boolean(
      product.approval_status === "approved" &&
      product.is_active === 1 &&
      owner?.active === 1 &&
      owner.role === "farmer",
    );
  };
  handle.quantityIsValid = (product, quantity) => {
    const unit = unitById.get(product.unit);
    return Boolean(
      unit &&
      quantityIsValid(quantity, unit.precision) &&
      quantity >= product.minimum_order,
    );
  };
  handle.validateCategoryUnit = (product) => {
    const category = db.prepare(
      "SELECT allowed_units FROM product_categories WHERE id=? AND active=1",
    ).get(product.subcategory_id);
    if (!category) return false;
    const units = JSON.parse(category.allowed_units);
    const unit = unitById.get(product.unit);
    return Boolean(
      unit &&
      units.includes(product.unit) &&
      stockIsValid(product.stock, unit.precision) &&
      quantityIsValid(product.minimum_order, unit.precision) &&
      (product.stock === 0 || product.minimum_order <= product.stock),
    );
  };
  return handle;
}

import { randomBytes } from "node:crypto";

const categories = new Set(["عام", "طلب", "المنتجات", "التوصيل", "الحساب"]);
const priorities = new Set(["عادية", "مرتفعة", "عاجلة"]);
const statuses = new Set(["مفتوحة", "قيد المراجعة", "تم الحل"]);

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
    return { error: true };
  let body = "";
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > 8192) return { error: true };
    body += chunk.toString("utf8");
  }
  try {
    return { value: JSON.parse(body) };
  } catch {
    return { error: true };
  }
}

export function createComplaintsApi(db) {
  const listOwn = db.prepare(`
    SELECT complaints.id, complaints.user_id AS userId, users.name AS userName,
           users.role, complaints.category, complaints.subject, complaints.message,
           complaints.priority, complaints.status, complaints.created_at AS createdAt
    FROM complaints JOIN users ON users.id=complaints.user_id
    WHERE complaints.user_id=? ORDER BY complaints.created_at DESC
  `);
  const listAll = db.prepare(`
    SELECT complaints.id, complaints.user_id AS userId, users.name AS userName,
           users.role, complaints.category, complaints.subject, complaints.message,
           complaints.priority, complaints.status, complaints.created_at AS createdAt
    FROM complaints JOIN users ON users.id=complaints.user_id
    ORDER BY complaints.created_at DESC
  `);
  const insert = db.prepare(`
    INSERT INTO complaints(id,user_id,category,subject,message,priority,status,created_at)
    VALUES (?,?,?,?,?,?,'مفتوحة',?)
  `);
  const updateStatus = db.prepare(
    "UPDATE complaints SET status=? WHERE id=?",
  );
  const findById = db.prepare(`
    SELECT complaints.id, complaints.user_id AS userId, users.name AS userName,
           users.role, complaints.category, complaints.subject, complaints.message,
           complaints.priority, complaints.status, complaints.created_at AS createdAt
    FROM complaints JOIN users ON users.id=complaints.user_id
    WHERE complaints.id=?
  `);

  return async function complaints(req, res, user, path) {
    if (req.method === "GET" && path === "/api/complaints")
      return send(res, 200, {
        complaints: user.role === "admin" ? listAll.all() : listOwn.all(user.id),
      });

    if (req.method === "POST" && path === "/api/complaints") {
      const { value, error } = await readJson(req);
      if (
        error ||
        !value ||
        typeof value.category !== "string" ||
        !categories.has(value.category) ||
        typeof value.priority !== "string" ||
        !priorities.has(value.priority) ||
        typeof value.subject !== "string" ||
        value.subject.trim().length < 3 ||
        value.subject.trim().length > 160 ||
        typeof value.message !== "string" ||
        value.message.trim().length < 3 ||
        value.message.trim().length > 5000
      )
        return fail(res, 400, "invalid_input", "تحقق من بيانات الشكوى.", "Please check the complaint details.");
      const complaint = {
        id: `CMP-${randomBytes(6).toString("hex").toUpperCase()}`,
        userId: user.id,
        userName: user.name,
        role: user.role,
        category: value.category,
        subject: value.subject.trim(),
        message: value.message.trim(),
        priority: value.priority,
        status: "مفتوحة",
        createdAt: new Date().toISOString(),
      };
      insert.run(
        complaint.id,
        user.id,
        complaint.category,
        complaint.subject,
        complaint.message,
        complaint.priority,
        complaint.createdAt,
      );
      return send(res, 201, { complaint });
    }

    const statusMatch = /^\/api\/complaints\/([^/]+)$/.exec(path);
    if (req.method === "PATCH" && statusMatch) {
      if (user.role !== "admin")
        return fail(res, 403, "forbidden", "ليس لديك صلاحية لتنفيذ هذا الإجراء.", "You are not allowed to perform this action.");
      const { value, error } = await readJson(req);
      if (error || !value || !statuses.has(value.status))
        return fail(res, 400, "invalid_input", "حالة الشكوى غير صالحة.", "The complaint status is invalid.");
      const id = decodeURIComponent(statusMatch[1]);
      const result = updateStatus.run(value.status, id);
      if (!result.changes)
        return fail(res, 404, "not_found", "تعذر العثور على الشكوى.", "The complaint was not found.");
      return send(res, 200, { complaint: findById.get(id) });
    }

    return fail(res, 405, "invalid_request", "الطلب غير مدعوم.", "Method not allowed.");
  };
}

import {
  createHash,
  randomBytes,
  scrypt as scryptCallback,
  scryptSync,
  timingSafeEqual,
} from "node:crypto";
import { promisify } from "node:util";

const scrypt = promisify(scryptCallback);
const sessionLifetimeMs = 14 * 24 * 60 * 60 * 1000;
const allowedRegistrationRoles = new Set(["farmer", "customer", "driver"]);
const emailPattern = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const scryptOptions = { N: 32768, r: 8, p: 1, maxmem: 64 * 1024 * 1024 };

function hashPasswordSync(password) {
  const salt = randomBytes(16);
  const hash = scryptSync(password, salt, 64, scryptOptions);
  return `scrypt$32768$${salt.toString("base64url")}$${hash.toString("base64url")}`;
}

export async function hashPassword(password) {
  const salt = randomBytes(16);
  const hash = await scrypt(password, salt, 64, scryptOptions);
  return `scrypt$32768$${salt.toString("base64url")}$${Buffer.from(hash).toString("base64url")}`;
}

async function verifyPassword(password, stored) {
  const [algorithm, cost, saltValue, hashValue] = String(stored).split("$");
  if (algorithm !== "scrypt" || cost !== "32768" || !saltValue || !hashValue)
    return false;
  const expected = Buffer.from(hashValue, "base64url");
  if (expected.length !== 64) return false;
  const actual = Buffer.from(
    await scrypt(password, Buffer.from(saltValue, "base64url"), expected.length, scryptOptions),
  );
  return timingSafeEqual(actual, expected);
}

function safeUser(row) {
  return {
    id: row.id,
    name: row.name,
    email: row.email,
    role: row.role,
    ...(row.phone ? { phone: row.phone } : {}),
  };
}

function readCookie(header, name) {
  const prefix = `${name}=`;
  for (const pair of (header || "").split(";")) {
    const item = pair.trim();
    if (item.startsWith(prefix)) return item.slice(prefix.length);
  }
  return "";
}

function tokenDigest(token) {
  return createHash("sha256").update(token).digest("hex");
}

function errorText(code) {
  const messages = {
    invalid_input: ["تحقق من البيانات المدخلة.", "Please check the provided information."],
    invalid_credentials: ["البريد الإلكتروني أو كلمة المرور غير صحيحة.", "Email or password is incorrect."],
    email_in_use: ["هذا البريد الإلكتروني مستخدم بالفعل.", "This email address is already registered."],
    unauthenticated: ["انتهت الجلسة أو يلزم تسجيل الدخول.", "Your session expired or sign-in is required."],
    forbidden: ["ليس لديك صلاحية لتنفيذ هذا الإجراء.", "You are not allowed to perform this action."],
    not_found: ["تعذر العثور على العنصر المطلوب.", "The requested item was not found."],
    invalid_request: ["تعذر فهم الطلب. تحقق من البيانات وحاول مرة أخرى.", "We could not understand the request. Check the information and try again."],
    server_error: ["حدث خطأ في الخادم. حاول مرة أخرى.", "A server error occurred. Please try again."],
  };
  const [error, errorEn] = messages[code] || messages.server_error;
  return { error, errorEn, code };
}

function send(res, status, data, headers = {}) {
  res.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store",
    ...headers,
  });
  res.end(JSON.stringify(data));
}

async function readJson(req, maxBytes = 8192) {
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

function validateCredentials(email, password) {
  return (
    typeof email === "string" &&
    email.length <= 254 &&
    emailPattern.test(email.trim()) &&
    typeof password === "string" &&
    password.length >= 8 &&
    password.length <= 128
  );
}

export function createAuthApi(
  db,
  {
    secureCookies = false,
    demoAccounts = null,
    allowAdminBootstrap = true,
    allowLocalProvision = false,
    sessionCookieName = "agri_session",
  } = {},
) {
  const getSession = db.prepare(`
    SELECT users.id, users.name, users.email, users.phone, users.role,
           sessions.expires_at
    FROM sessions
    JOIN users ON users.id = sessions.user_id
    WHERE sessions.token_hash = ? AND users.active = 1
  `);
  const insertSession = db.prepare(
    "INSERT INTO sessions(token_hash,user_id,expires_at,created_at) VALUES (?,?,?,?)",
  );
  const deleteSession = db.prepare("DELETE FROM sessions WHERE token_hash=?");
  const findUser = db.prepare(
    "SELECT id,name,email,phone,role,password_hash,active FROM users WHERE email=? COLLATE NOCASE",
  );
  const insertUser = db.prepare(
    "INSERT INTO users(id,name,email,phone,role,password_hash,created_at) VALUES (?,?,?,?,?,?,?)",
  );

  if (allowAdminBootstrap) {
    const adminEmail = process.env.AGRISMART_ADMIN_EMAIL?.trim().toLowerCase();
    const adminPassword = process.env.AGRISMART_ADMIN_PASSWORD;
    if (Boolean(adminEmail) !== Boolean(adminPassword))
      throw new Error("Set both AGRISMART_ADMIN_EMAIL and AGRISMART_ADMIN_PASSWORD to bootstrap an admin.");
    if (adminEmail) {
      if (!emailPattern.test(adminEmail) || adminPassword.length < 12 || adminPassword.length > 128)
        throw new Error("The bootstrap admin email or password does not meet the required format.");
      const existing = findUser.get(adminEmail);
      if (!existing) {
        insertUser.run(
          "admin-" + randomBytes(16).toString("hex"),
          "AgriSmart Admin",
          adminEmail,
          null,
          "admin",
          hashPasswordSync(adminPassword),
          new Date().toISOString(),
        );
      } else if (existing.role !== "admin") {
        throw new Error("AGRISMART_ADMIN_EMAIL is already registered with a non-admin role.");
      }
    }
  }

  function cookie(value, maxAge) {
    return `${sessionCookieName}=${value}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAge}${secureCookies ? "; Secure" : ""}`;
  }

  async function getUser(req, res) {
    const token = readCookie(req.headers.cookie, sessionCookieName);
    if (!token) return { user: null, expired: false };
    if (!/^[A-Za-z0-9_-]{40,50}$/.test(token)) {
      res.setHeader("Set-Cookie", cookie("", 0));
      return { user: null, expired: true };
    }
    const digest = tokenDigest(token);
    const row = getSession.get(digest);
    if (!row || row.expires_at <= new Date().toISOString()) {
      deleteSession.run(digest);
      res.setHeader("Set-Cookie", cookie("", 0));
      return { user: null, expired: true };
    }
    return { user: safeUser(row), expired: false };
  }

  async function createSession(userId, res) {
    const token = randomBytes(32).toString("base64url");
    const now = new Date();
    const expires = new Date(now.getTime() + sessionLifetimeMs);
    insertSession.run(tokenDigest(token), userId, expires.toISOString(), now.toISOString());
    const header = cookie(token, Math.floor(sessionLifetimeMs / 1000));
    res.setHeader("Set-Cookie", header);
    return header;
  }

  async function handle(path, req, res) {
    if (req.method === "GET" && path === "/api/auth/config")
      return send(res, 200, { demoEnabled: Boolean(demoAccounts) });

    if (req.method === "GET" && path === "/api/auth/me") {
      const { user, expired } = await getUser(req, res);
      return send(res, 200, { user, expired });
    }

    if (req.method === "POST" && path === "/api/auth/logout") {
      const token = readCookie(req.headers.cookie, sessionCookieName);
      if (/^[A-Za-z0-9_-]{40,50}$/.test(token))
        deleteSession.run(tokenDigest(token));
      return send(res, 200, { ok: true }, { "Set-Cookie": cookie("", 0) });
    }

    if (req.method === "POST" && path === "/api/auth/demo-login") {
      if (!demoAccounts) return false;
      const parsed = await readJson(req);
      const role = parsed.value?.role;
      if (
        parsed.error ||
        !["farmer", "customer", "driver", "admin"].includes(role)
      )
        return send(res, 400, errorText("invalid_input"));
      const found = db
        .prepare("SELECT id,name,email,phone,role,active FROM users WHERE id=?")
        .get(demoAccounts[role]);
      if (!found || found.role !== role || !found.active)
        return send(res, 401, errorText("invalid_credentials"));
      const sessionCookieHeader = await createSession(found.id, res);
      return send(res, 200, { user: safeUser(found) }, {
        "Set-Cookie": sessionCookieHeader,
      });
    }

    if (req.method === "POST" && path === "/api/auth/provision") {
      const expectedKey = process.env.AGRISMART_PROVISION_KEY || "";
      const suppliedKey = req.headers["x-platform-provision-key"] || "";
      const loopbackAddresses = new Set(["127.0.0.1", "::1", "::ffff:127.0.0.1"]);
      const localDevelopmentRequest = allowLocalProvision && loopbackAddresses.has(req.socket.remoteAddress);
      const keyMatches = expectedKey && suppliedKey.length === expectedKey.length &&
        timingSafeEqual(Buffer.from(suppliedKey), Buffer.from(expectedKey));
      if (!keyMatches && !localDevelopmentRequest)
        return send(res, 403, errorText("forbidden"));
      const parsed = await readJson(req);
      if (parsed.error) return send(res, 400, errorText("invalid_request"));
      const input = parsed.value;
      const email = typeof input?.email === "string" ? input.email.trim().toLowerCase() : "";
      const name = typeof input?.name === "string" ? input.name.trim() : "";
      const phone = typeof input?.phone === "string" ? input.phone.trim() : "";
      if (!validateCredentials(email, input?.password) || name.length < 2 || name.length > 100 ||
          phone.length > 32 || !allowedRegistrationRoles.has(input?.role))
        return send(res, 400, errorText("invalid_input"));
      const existing = findUser.get(email);
      if (existing) return send(res, 200, { created: false, user: safeUser(existing) });
      const user = {
        id: randomBytes(16).toString("hex"), name, email, phone: phone || null,
        role: input.role,
      };
      try {
        insertUser.run(user.id, user.name, user.email, user.phone, user.role,
          await hashPassword(input.password), new Date().toISOString());
      } catch (error) {
        if (error?.code === "ERR_SQLITE_CONSTRAINT_UNIQUE" || error?.errcode === 2067) {
          const found = findUser.get(email);
          if (found) return send(res, 200, { created: false, user: safeUser(found) });
        }
        throw error;
      }
      return send(res, 201, { created: true, user: safeUser(user) });
    }

    if (req.method !== "POST" || !["/api/auth/login", "/api/auth/register"].includes(path))
      return false;

    const parsed = await readJson(req);
    if (parsed.error) return send(res, 400, errorText("invalid_request"));
    const input = parsed.value;
    if (!input || !validateCredentials(input.email, input.password))
      return send(res, 400, errorText("invalid_input"));

    const email = input.email.trim().toLowerCase();
    if (path === "/api/auth/login") {
      const found = findUser.get(email);
      if (
        !found ||
        !found.active ||
        !(await verifyPassword(input.password, found.password_hash))
      )
        return send(res, 401, errorText("invalid_credentials"));
      const sessionCookieHeader = await createSession(found.id, res);
      return send(res, 200, { user: safeUser(found) }, {
        "Set-Cookie": sessionCookieHeader,
      });
    }

    const role = input.role;
    const name = typeof input.name === "string" ? input.name.trim() : "";
    const phone = typeof input.phone === "string" ? input.phone.trim() : "";
    if (
      !allowedRegistrationRoles.has(role) ||
      name.length < 2 ||
      name.length > 100 ||
      phone.length > 32
    )
      return send(res, 400, errorText("invalid_input"));

    const user = {
      id: randomBytes(16).toString("hex"),
      name,
      email,
      phone: phone || null,
      role,
    };
    try {
      insertUser.run(
        user.id,
        user.name,
        user.email,
        user.phone,
        user.role,
        await hashPassword(input.password),
        new Date().toISOString(),
      );
    } catch (error) {
      if (error?.code === "ERR_SQLITE_CONSTRAINT_UNIQUE" || error?.errcode === 2067)
        return send(res, 409, errorText("email_in_use"));
      throw error;
    }
    const sessionCookieHeader = await createSession(user.id, res);
    return send(res, 201, { user }, { "Set-Cookie": sessionCookieHeader });
  }

  return { handle, getUser };
}

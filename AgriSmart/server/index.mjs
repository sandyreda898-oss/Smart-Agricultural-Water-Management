import { createServer } from "node:http";
import { createReadStream, existsSync, lstatSync } from "node:fs";
import { stat } from "node:fs/promises";
import { extname, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { createAuthApi } from "./auth.mjs";
import { createComplaintsApi } from "./complaints.mjs";
import { createDatabase } from "./database.mjs";
import { initializeDemoDatabase } from "./demo.mjs";
import { createFarmApi } from "./farm.mjs";
import { createFavoritesApi } from "./favorites.mjs";
import { createProductApi } from "./products.mjs";
import { createReviewsApi } from "./reviews.mjs";
const root = fileURLToPath(new URL("../", import.meta.url));
const dist = resolve(root, "dist"),
  dev = process.argv.includes("--dev");
const demoSetting = process.env.AGRISMART_DEMO_MODE;
if (demoSetting && !["0", "1"].includes(demoSetting))
  throw new Error("AGRISMART_DEMO_MODE must be set to 1 or 0.");
const demoMode = demoSetting === "1";
if (demoMode && process.env.NODE_ENV === "production")
  throw new Error("AgriSmart Demo Mode is not allowed in production.");
if (demoMode && !dev)
  throw new Error("AgriSmart Demo Mode is available only through the local development server.");
if (!dev && !existsSync(resolve(dist, "index.html")))
  throw Error("Build missing. Run npm ci and npm run build.");
const host = process.env.HOST || "127.0.0.1",
  requestedPort = Number(process.env.PORT || 5173),
  canAutoFallbackPort = !process.env.PORT;
const defaultDatabase = resolve(process.env.AGRISMART_DB || resolve(root, "data/farm.sqlite"));
let databaseFile = defaultDatabase;
if (demoMode) {
  const demoDirectory = resolve(root, "data/demo");
  databaseFile = resolve(
    process.env.AGRISMART_DEMO_DB || resolve(demoDirectory, "farm.sqlite"),
  );
  const demoRelative = relative(demoDirectory, databaseFile);
  const applicationRelative = relative(demoDirectory, defaultDatabase);
  if (!demoRelative || demoRelative.startsWith(".." + sep) || demoRelative === "..")
    throw new Error("AGRISMART_DEMO_DB must remain inside data/demo.");
  if (
    applicationRelative === "" ||
    (!applicationRelative.startsWith(".." + sep) && applicationRelative !== "..")
  )
    throw new Error("AGRISMART_DB must not point inside data/demo.");
  if (databaseFile === defaultDatabase)
    throw new Error("Demo and application databases must use different files.");
  const dataDirectory = resolve(root, "data");
  if (existsSync(dataDirectory) && lstatSync(dataDirectory).isSymbolicLink())
    throw new Error("Demo database paths cannot use symbolic links.");
  if (existsSync(demoDirectory) && lstatSync(demoDirectory).isSymbolicLink())
    throw new Error("Demo database paths cannot use symbolic links.");
  let parent = demoDirectory;
  for (const segment of demoRelative.split(sep).slice(0, -1)) {
    parent = resolve(parent, segment);
    if (existsSync(parent) && lstatSync(parent).isSymbolicLink())
      throw new Error("Demo database paths cannot use symbolic links.");
  }
  if (existsSync(databaseFile) && lstatSync(databaseFile).isSymbolicLink())
    throw new Error("Demo database paths cannot use symbolic links.");
}
const db = createDatabase(databaseFile);
const demoAccounts = demoMode ? await initializeDemoDatabase(db) : null;
const auth = createAuthApi(db, {
  secureCookies: process.env.NODE_ENV === "production",
  demoAccounts,
  allowAdminBootstrap: !demoMode,
  allowLocalProvision: process.env.NODE_ENV !== "production",
  sessionCookieName: demoMode ? "agri_demo_session" : "agri_session",
});
const products = createProductApi(db, { rootDirectory: root });
const farm = createFarmApi(db, products);
const favorites = createFavoritesApi(db);
const reviews = createReviewsApi(db);
const complaints = createComplaintsApi(db);
const mime = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".svg": "image/svg+xml",
  ".webp": "image/webp",
  ".jpg": "image/jpeg",
  ".mp4": "video/mp4",
  ".ttf": "font/ttf",
};
let vite;
const server = createServer(async (req, res) => {
  try {
    const path = new URL(req.url, "http://localhost").pathname;
    if (path.startsWith("/api/")) {
      if (["POST", "PATCH", "PUT", "DELETE"].includes(req.method)) {
        const origin = req.headers.origin;
        let sameOrigin = false;
        try {
          sameOrigin = Boolean(origin) && new URL(origin).host === req.headers.host;
        } catch {
          sameOrigin = false;
        }
        const loopbackAddresses = new Set(["127.0.0.1", "::1", "::ffff:127.0.0.1"]);
        const serverProvision = path === "/api/auth/provision" && (
          Boolean(req.headers["x-platform-provision-key"]) ||
          (process.env.NODE_ENV !== "production" && loopbackAddresses.has(req.socket.remoteAddress))
        );
        if (!sameOrigin && !serverProvision) {
          res.writeHead(403, { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" });
          res.end(JSON.stringify({
            code: "origin_rejected",
            error: "تعذر التحقق من مصدر الطلب.",
            errorEn: "The request origin could not be verified.",
          }));
          return;
        }
      }
      if (path === "/api/market") {
        await farm.market(req, res);
        return;
      }
      if (path.startsWith("/api/product-images/")) {
        const handled = await products(req, res, { id: null, role: "guest" }, path);
        if (handled === false) res.writeHead(404).end();
        return;
      }
      if (
        path === "/api/product-categories" ||
        path === "/api/admin/product-categories" ||
        path.startsWith("/api/farmer/products") ||
        path.startsWith("/api/admin/products")
      ) {
        const { user } = await auth.getUser(req, res);
        if (!user) {
          res.writeHead(401, { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" });
          res.end(JSON.stringify({
            code: "unauthenticated",
            error: "انتهت الجلسة أو يلزم تسجيل الدخول.",
            errorEn: "Your session expired or sign-in is required.",
          }));
          return;
        }
        const handled = await products(req, res, user, path);
        if (handled === false) res.writeHead(404).end();
        return;
      }
      if (path === "/api/reviews" || path.startsWith("/api/reviews/")) {
        const { user } = await auth.getUser(req, res);
        if (!user) {
          res.writeHead(401, { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" });
          res.end(JSON.stringify({
            code: "unauthenticated",
            error: "انتهت الجلسة أو يلزم تسجيل الدخول.",
            errorEn: "Your session expired or sign-in is required.",
          }));
          return;
        }
        await reviews(req, res, user, path);
        return;
      }
      if (path === "/api/customer/favorites" || path.startsWith("/api/customer/favorites/")) {
        const { user } = await auth.getUser(req, res);
        if (!user) {
          res.writeHead(401, { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" });
          res.end(JSON.stringify({
            code: "unauthenticated",
            error: "انتهت الجلسة أو يلزم تسجيل الدخول.",
            errorEn: "Your session expired or sign-in is required.",
          }));
          return;
        }
        await favorites(req, res, user, path);
        return;
      }
      if (path.startsWith("/api/auth/")) {
        const handled = await auth.handle(path, req, res);
        if (handled === false) {
          res.writeHead(404).end();
        }
        return;
      }
      if (path === "/api/farm" || path === "/api/complaints" || path.startsWith("/api/complaints/")) {
        const { user } = await auth.getUser(req, res);
        if (!user) {
          res.writeHead(401, { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" });
          res.end(JSON.stringify({
            code: "unauthenticated",
            error: "انتهت الجلسة أو يلزم تسجيل الدخول.",
            errorEn: "Your session expired or sign-in is required.",
          }));
          return;
        }
        if (path === "/api/farm") await farm(req, res, user);
        else await complaints(req, res, user, path);
        return;
      }
      res.writeHead(404).end();
      return;
    }
    if (dev) {
      vite.middlewares(req, res);
      return;
    }
    if (!["GET", "HEAD"].includes(req.method)) {
      res.writeHead(405).end();
      return;
    }
    const assets = path.startsWith("/field/"),
      base = assets ? resolve(root, "public/field") : dist;
    const relative = assets
      ? path.slice(7)
      : ["/", "/app", "/app/"].includes(path)
        ? "index.html"
        : path.slice(1);
    const file = resolve(base, decodeURIComponent(relative));
    if (!file.startsWith(base + sep)) {
      res.writeHead(404).end();
      return;
    }
    let info;
    try {
      info = await stat(file);
    } catch {
      res.writeHead(404).end();
      return;
    }
    if (!info.isFile()) {
      res.writeHead(404).end();
      return;
    }
    let start = 0,
      end = info.size - 1,
      status = 200;
    if (req.headers.range) {
      const match = /^bytes=(\d*)-(\d*)$/.exec(req.headers.range);
      if (match && (match[1] || match[2])) {
        if (match[1]) {
          start = Number(match[1]);
          end = match[2] ? Math.min(Number(match[2]), end) : end;
        } else start = Math.max(0, info.size - Number(match[2]));
        status = 206;
      }
      if (status !== 206 || start > end || start >= info.size) {
        res.writeHead(416, { "Content-Range": "bytes */" + info.size }).end();
        return;
      }
      res.setHeader(
        "Content-Range",
        "bytes " + start + "-" + end + "/" + info.size,
      );
    }
    res.writeHead(status, {
      "Content-Type": mime[extname(file)] || "application/octet-stream",
      "Accept-Ranges": "bytes",
      "Content-Length": end - start + 1,
    });
    if (req.method === "HEAD" || !info.size) res.end();
    else
      createReadStream(file, { start, end })
        .on("error", () => res.destroy())
        .pipe(res);
  } catch (error) {
    console.error(error);
    if (!res.headersSent) {
      res.writeHead(500, {
        "Content-Type": "application/json; charset=utf-8",
        "Cache-Control": "no-store",
      });
      res.end(JSON.stringify({
        code: "internal_error",
        error: "تعذر إكمال العملية بسبب مشكلة مؤقتة. حاول مرة أخرى.",
        errorEn: "We could not complete this action because of a temporary problem. Please try again.",
      }));
      return;
    }
    res.end();
  }
});
if (dev) {
  const { createServer: createViteServer } = await import("vite");
  vite = await createViteServer({
    root,
    server: { middlewareMode: true, hmr: { server } },
    appType: "spa",
  });
}
function listenWithFallback(port, retries = 10) {
  const onError = (error) => {
    if (
      error?.code === "EADDRINUSE" &&
      canAutoFallbackPort &&
      retries > 0
    ) {
      const nextPort = port + 1;
      console.warn(
        `Port ${port} is already in use. Trying http://${host}:${nextPort} instead...`,
      );
      server.off("listening", onListening);
      setTimeout(() => listenWithFallback(nextPort, retries - 1), 50);
      return;
    }
    throw error;
  };
  const onListening = () => {
    server.off("error", onError);
    console.log("AgriSmart: http://" + host + ":" + port);
  };
  server.once("error", onError);
  server.once("listening", onListening);
  server.listen(port, host);
}

listenWithFallback(requestedPort);

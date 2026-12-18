import fs from "node:fs/promises";
import path from "node:path";
import { staticRoot } from "./database-path.mjs";
const mime = {
  ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8", ".css": "text/css; charset=utf-8",
  ".svg": "image/svg+xml", ".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg",
  ".webp": "image/webp", ".woff2": "font/woff2", ".ico": "image/x-icon",
};
import { classifyStaticFile, hasInvalidPathByte, isPrivateSegment } from "../static-protection.mjs";

export async function readProductStatic(req, url, { user = null } = {}) {
  if (!["GET", "HEAD"].includes(req.method)) { return { status: 405 }; }
  const deny = () => { return { status: 404 }; };
  let decoded;
  try { decoded = decodeURIComponent(url.pathname); }
  catch { return { status: 400 }; }
  if (hasInvalidPathByte(decoded)) { return { status: 400 }; }
  if (decoded.split("/").some(isPrivateSegment)) return deny();
  // Root resolution/validation is configuration, not a missing request resource.
  const root = await fs.realpath(staticRoot);
  if (!(await fs.stat(root)).isDirectory()) throw new Error("静态资源根目录不可用。");
  const within = target => target === root || target.startsWith(root + path.sep);
  const resolved = path.resolve(root, `.${decoded}`);
  if (!within(resolved)) return deny();
  let data, adminHtml, contentType;
  try {
    // Resolve both directories and the final index; read the validated canonical file,
    // never go back to the unchecked URL path when delegating to the old dev server.
    const target = (await fs.stat(resolved)).isDirectory() ? path.join(resolved, "index.html") : resolved;
    const real = await fs.realpath(target);
    // Apply the same deny policy after symlink/index resolution, relative to the
    // canonical root so operator-owned dot directories above it remain usable.
    const relativeParts = path.relative(root, real).split(path.sep);
    if (!within(real) || relativeParts.some(isPrivateSegment)
      || !mime[path.extname(real)] || !(await fs.stat(real)).isFile()) return deny();
    const protection = await classifyStaticFile(root, real);
    if (protection.hidden) return deny();
    adminHtml = protection.adminPage && path.extname(real).toLowerCase() === ".html";
    if (adminHtml && !(user?.role === "admin" && user.status === "active")) {
      return { status: user ? 403 : 401, headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" }, body: req.method === "HEAD" ? undefined : "无法访问此页面。" };
    }
    data = await fs.readFile(real);
    contentType = mime[path.extname(real)];
  } catch (error) {
    if (error?.code === "ENOENT" || error?.code === "ENOTDIR") return deny();
    throw error;
  }
  return { status: 200, headers: { "Content-Type": contentType, "Cache-Control": adminHtml ? "no-store" : "no-cache", "X-Content-Type-Options": "nosniff" }, body: req.method === "HEAD" ? undefined : data };
}

export async function serveProductStatic(req, res, url, { user = null } = {}) {
  const result = await readProductStatic(req, url, { user });
  res.writeHead(result.status, result.headers);
  res.end(result.body);
}

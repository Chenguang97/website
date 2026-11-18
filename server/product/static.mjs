import fs from "node:fs/promises";
import path from "node:path";
import { staticRoot } from "./database-path.mjs";
const mime = {
  ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8", ".css": "text/css; charset=utf-8",
  ".svg": "image/svg+xml", ".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg",
  ".webp": "image/webp", ".woff2": "font/woff2", ".ico": "image/x-icon",
};
const isPrivateSegment = part => part.startsWith(".") || ["server", "node_modules"].includes(part);

export async function serveProductStatic(req, res, url, { user = null } = {}) {
  if (!["GET", "HEAD"].includes(req.method)) { res.writeHead(405); res.end(); return; }
  const decoded = decodeURIComponent(url.pathname);
  const deny = () => { res.writeHead(404); res.end(); };
  if (decoded.split("/").some(isPrivateSegment)) return deny();
  const root = await fs.realpath(staticRoot);
  const within = target => target === root || target.startsWith(root + path.sep);
  const resolved = path.resolve(root, `.${decoded}`);
  if (!within(resolved)) return deny();
  // Resolve both directories and the final index; read the validated canonical file,
  // never go back to the unchecked URL path when delegating to the old dev server.
  const target = (await fs.stat(resolved)).isDirectory() ? path.join(resolved, "index.html") : resolved;
  const real = await fs.realpath(target);
  // Apply the same deny policy after symlink/index resolution, relative to the
  // canonical root so operator-owned dot directories above it remain usable.
  const relativeParts = path.relative(root, real).split(path.sep);
  if (!within(real) || relativeParts.some(isPrivateSegment)
    || !mime[path.extname(real)] || !(await fs.stat(real)).isFile()) return deny();
  const adminHtml = relativeParts[0] === "admin" && relativeParts[1] !== "login" && path.extname(real) === ".html";
  if (adminHtml && !(user?.role === "admin" && user.status === "active")) {
    res.writeHead(user ? 403 : 401, { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" });
    res.end(req.method === "HEAD" ? undefined : "无法访问此页面。");
    return;
  }
  const data = await fs.readFile(real);
  res.writeHead(200, { "Content-Type": mime[path.extname(real)], "Cache-Control": adminHtml ? "no-store" : "no-cache", "X-Content-Type-Options": "nosniff" });
  res.end(req.method === "HEAD" ? undefined : data);
}

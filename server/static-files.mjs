import fs from "node:fs/promises";
import path from "node:path";
const mime = { ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".mjs": "text/javascript; charset=utf-8", ".css": "text/css; charset=utf-8", ".svg": "image/svg+xml", ".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".webp": "image/webp", ".woff2": "font/woff2", ".ico": "image/x-icon" };

// Missing files intentionally retain the existing outer 500 contract.
export async function serveStatic(req, res, pathname, root) {
  if (req.method !== "GET" && req.method !== "HEAD") { res.writeHead(405).end(); return; }
  const relative = decodeURIComponent(pathname);
  if (relative.split("/").some((part) => part.startsWith(".") || part === "node_modules" || part === "server")) { res.writeHead(404).end(); return; }
  let file = path.resolve(root, `.${relative}`);
  if (file !== root && !file.startsWith(root + path.sep)) { res.writeHead(404).end(); return; }
  if ((await fs.stat(file)).isDirectory()) file = path.join(file, "index.html");
  if (!mime[path.extname(file)]) { res.writeHead(404).end(); return; }
  const data = await fs.readFile(file);
  res.writeHead(200, { "Content-Type": mime[path.extname(file)], "Cache-Control": "no-cache", "X-Content-Type-Options": "nosniff" });
  res.end(req.method === "HEAD" ? undefined : data);
}

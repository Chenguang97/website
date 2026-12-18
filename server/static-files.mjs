import fs from "node:fs/promises";
import path from "node:path";
import { classifyStaticFile, hasInvalidPathByte, isPrivateSegment } from "./static-protection.mjs";
const mime = { ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".mjs": "text/javascript; charset=utf-8", ".css": "text/css; charset=utf-8", ".svg": "image/svg+xml", ".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".webp": "image/webp", ".woff2": "font/woff2", ".ico": "image/x-icon" };

export async function readStatic(req, pathname, root) {
  if (req.method !== "GET" && req.method !== "HEAD") { return { status: 405 }; }
  let relative;
  try { relative = decodeURIComponent(pathname); } catch { return { status: 400 }; }
  if (hasInvalidPathByte(relative)) { return { status: 400 }; }
  if (relative.split("/").some(isPrivateSegment)) { return { status: 404 }; }
  let file = path.resolve(root, `.${relative}`);
  if (file !== root && !file.startsWith(root + path.sep)) { return { status: 404 }; }
  let data;
  try {
    if ((await fs.stat(file)).isDirectory()) file = path.join(file, "index.html");
    if (!mime[path.extname(file)]) { return { status: 404 }; }
    const canonicalRoot = await fs.realpath(root), real = await fs.realpath(file);
    if (real !== canonicalRoot && !real.startsWith(canonicalRoot + path.sep)) { return { status: 404 }; }
    if ((await classifyStaticFile(canonicalRoot, real)).hidden) { return { status: 404 }; }
    data = await fs.readFile(real);
  } catch (error) {
    if (error?.code === "ENOENT" || error?.code === "ENOTDIR") { return { status: 404 }; }
    throw error;
  }
  return { status: 200, headers: { "Content-Type": mime[path.extname(file)], "Cache-Control": "no-cache", "X-Content-Type-Options": "nosniff" }, body: req.method === "HEAD" ? undefined : data };
}

export async function serveStatic(req, res, pathname, root) {
  const result = await readStatic(req, pathname, root);
  res.writeHead(result.status, result.headers);
  res.end(result.body);
}

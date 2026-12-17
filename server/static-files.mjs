import fs from "node:fs/promises";
import path from "node:path";
import { classifyStaticFile, hasInvalidPathByte, isPrivateSegment } from "./static-protection.mjs";
const mime = { ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".mjs": "text/javascript; charset=utf-8", ".css": "text/css; charset=utf-8", ".svg": "image/svg+xml", ".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".webp": "image/webp", ".woff2": "font/woff2", ".ico": "image/x-icon" };

export async function serveStatic(req, res, pathname, root) {
  if (req.method !== "GET" && req.method !== "HEAD") { res.writeHead(405).end(); return; }
  let relative;
  try { relative = decodeURIComponent(pathname); } catch { res.writeHead(400).end(); return; }
  if (hasInvalidPathByte(relative)) { res.writeHead(400).end(); return; }
  if (relative.split("/").some(isPrivateSegment)) { res.writeHead(404).end(); return; }
  let file = path.resolve(root, `.${relative}`);
  if (file !== root && !file.startsWith(root + path.sep)) { res.writeHead(404).end(); return; }
  let data;
  try {
    if ((await fs.stat(file)).isDirectory()) file = path.join(file, "index.html");
    if (!mime[path.extname(file)]) { res.writeHead(404).end(); return; }
    const canonicalRoot = await fs.realpath(root), real = await fs.realpath(file);
    if (real !== canonicalRoot && !real.startsWith(canonicalRoot + path.sep)) { res.writeHead(404).end(); return; }
    if ((await classifyStaticFile(canonicalRoot, real)).hidden) { res.writeHead(404).end(); return; }
    data = await fs.readFile(real);
  } catch (error) {
    if (error?.code === "ENOENT" || error?.code === "ENOTDIR") { res.writeHead(404).end(); return; }
    throw error;
  }
  res.writeHead(200, { "Content-Type": mime[path.extname(file)], "Cache-Control": "no-cache", "X-Content-Type-Options": "nosniff" });
  res.end(req.method === "HEAD" ? undefined : data);
}

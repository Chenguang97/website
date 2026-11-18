import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import { fileURLToPath } from "node:url";
import { ProductError } from "./errors.mjs";
export const staticRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
export function defaultDatabasePath() {
  return process.env.WEBSITE_DATABASE_PATH || path.join(os.homedir(), "Library", "Application Support", "IceCoach", "product.sqlite");
}
function resolvedTarget(file) {
  let ancestor = path.resolve(file);
  const remaining = [];
  while (!fs.existsSync(ancestor)) {
    remaining.unshift(path.basename(ancestor));
    const parent = path.dirname(ancestor);
    if (parent === ancestor) break;
    ancestor = parent;
  }
  return path.resolve(fs.realpathSync(ancestor), ...remaining);
}
export function validateDatabasePath(databasePath) {
  if (typeof databasePath !== "string" || !path.isAbsolute(databasePath)) {
    throw new ProductError(500, "database-path", "数据库必须使用站点目录外的绝对路径。");
  }
  const target = resolvedTarget(databasePath);
  const root = fs.realpathSync(staticRoot);
  if (target === root || target.startsWith(root + path.sep)) {
    throw new ProductError(500, "database-path", "数据库不能位于可访问的站点目录内。");
  }
  if (fs.existsSync(target) && (!fs.statSync(target).isFile() || fs.statSync(target).nlink > 1)) {
    throw new ProductError(500, "database-path", "数据库路径必须是独立的普通文件。");
  }
  return target;
}

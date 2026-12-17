import fs from "node:fs/promises";
import path from "node:path";

// Shared static-file protection for the product and dev servers.
// Case-insensitive and Unicode-equivalent file systems (macOS: /Server,
// /%C5%BFerver) can reach a protected directory through another spelling, so
// spelling checks are only a first filter; the decision uses on-disk identity.
const fold = part => part.normalize("NFKC").toLowerCase();
// Non-site directories: server code, dependencies, tooling scripts (local test
// passwords), tests, docs and build artifacts. Pages load only from the role
// directories, js/, css/ and assets/.
const privateNames = new Set(["server", "node_modules", "scripts", "tests", "docs", "artifacts"]);
// A NUL byte is never a valid file name; callers answer it with 400.
export const hasInvalidPathByte = value => value.includes("\0");
export const isPrivateSegment = part => fold(part).startsWith(".") || privateNames.has(fold(part));

const identity = stat => `${stat.dev}:${stat.ino}`;
async function identityOf(file) {
  try { return identity(await fs.stat(file)); } catch { return null; }
}
async function protectedIdentities(root) {
  const names = await fs.readdir(root);
  const hidden = await Promise.all(names.filter(isPrivateSegment).map(name => identityOf(path.join(root, name))));
  return { hidden: new Set(hidden.filter(Boolean)), admin: await identityOf(path.join(root, "admin")), adminLogin: await identityOf(path.join(root, "admin", "login")) };
}

// `real` must be a canonical path inside the canonical `root`.
export async function classifyStaticFile(root, real) {
  const ids = await protectedIdentities(root);
  let hidden = false, admin = false, adminLogin = false;
  for (let dir = real; dir !== root && path.dirname(dir) !== dir; dir = path.dirname(dir)) {
    const id = identity(await fs.stat(dir));
    if (ids.hidden.has(id)) hidden = true;
    if (id === ids.admin) admin = true;
    if (id === ids.adminLogin) adminLogin = true;
  }
  return { hidden, adminPage: admin && !adminLogin };
}

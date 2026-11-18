import path from "node:path";
import { fileURLToPath } from "node:url";
import { openProductStore, normalizeEmail } from "../server/product/store.mjs";
import { validateDatabasePath } from "../server/product/database-path.mjs";
import { hashPassword, validatePassword, publicUser } from "../server/product/auth.mjs";
import { ProductError, requireCondition } from "../server/product/errors.mjs";

async function readPassword(input) {
  requireCondition(!input.isTTY, 400, "password-stdin", "请通过专用标准输入传入密码，不在终端回显或命令参数中提供。");
  const chunks = []; let bytes = 0;
  for await (const chunk of input) {
    bytes += Buffer.byteLength(chunk);
    requireCondition(bytes <= 1024, 400, "invalid-password", "密码输入过长。");
    chunks.push(Buffer.from(chunk));
  }
  let password;
  try { password = new TextDecoder("utf-8", { fatal: true }).decode(Buffer.concat(chunks)); }
  catch { throw new ProductError(400, "invalid-password", "密码输入必须是有效 UTF-8。"); }
  // Permit the one terminal newline produced by a pipe; never trim password spaces.
  password = password.replace(/\r?\n$/, "");
  requireCondition(!/[\r\n]/.test(password), 400, "invalid-password", "标准输入只能包含一个密码。");
  validatePassword(password);
  return password;
}
export async function provisionFirstAdmin({ databasePath, name, email }, { passwordInput = process.stdin } = {}) {
  const file = validateDatabasePath(databasePath);
  const normalizedEmail = normalizeEmail(email);
  requireCondition(typeof name === "string" && name.trim().length > 0 && name.length <= 100 && !/[\x00-\x1f\x7f]/.test(name), 400, "invalid-name", "请提供 1 至 100 字符的有效姓名。");
  const passwordHash = await hashPassword(await readPassword(passwordInput));
  // Password derivation happens before taking SQLite's write lock.
  const store = openProductStore({ databasePath: file });
  try {
    return store.transaction(() => {
      requireCondition(!store.listUsers().some(user => user.role === "admin"), 409, "admin-exists", "数据库已有管理员（包括停用账户），不能再次初始化。");
      requireCondition(!store.findUserByEmail(normalizedEmail), 409, "email-exists", "该邮箱已有账户，不能通过初始化覆盖或升权。");
      const user = store.createUser({ name: name.trim(), email: normalizedEmail, role: "admin", status: "active", coachId: null, passwordHash });
      store.appendAudit({ actorId: user.id, action: "bootstrap-admin", details: { source: "explicit-local-operator" } });
      return { ok: true, user: publicUser(user) };
    });
  } finally { store.close(); }
}
export async function runAdminBootstrapCli(args, passwordInput = process.stdin) {
  const usage = "用法：node scripts/product-admin.mjs bootstrap --database /绝对站点外路径/product.sqlite --name 姓名 --email 邮箱 --password-stdin";
  requireCondition(args[0] === "bootstrap", 400, "usage", usage);
  const options = {}; let passwordStdin = false;
  for (let index = 1; index < args.length; index++) {
    const flag = args[index];
    if (flag === "--password-stdin") {
      requireCondition(!passwordStdin, 400, "usage", usage); passwordStdin = true;
    } else {
      const key = { "--database": "databasePath", "--name": "name", "--email": "email" }[flag];
      requireCondition(key && options[key] === undefined && typeof args[index + 1] === "string" && !args[index + 1].startsWith("--"), 400, "usage", usage);
      options[key] = args[++index];
    }
  }
  requireCondition(passwordStdin && options.databasePath && options.name && options.email, 400, "usage", usage);
  return provisionFirstAdmin(options, { passwordInput });
}
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try { console.log(JSON.stringify(await runAdminBootstrapCli(process.argv.slice(2)), null, 2)); }
  catch (error) {
    console.error(JSON.stringify({ ok: false, code: error instanceof ProductError ? error.code : "bootstrap-failed", message: error instanceof ProductError ? error.message : "管理员初始化失败，未输出敏感凭据。" }));
    process.exitCode = 1;
  }
}

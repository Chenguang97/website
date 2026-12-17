import fs from "node:fs";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { DatabaseSync } from "node:sqlite";
import { ProductError, requireCondition } from "./errors.mjs";
import { validateDatabasePath } from "./database-path.mjs";
import { applyMigrations } from "./migrations.mjs";

export function emptyWorkspace() {
  return { schemaVersion: 1, coachProfiles: {}, slots: [], scheduling: {
    configs: {}, generatedConfigFingerprints: {}, locks: [], blocks: [], templates: [], dateOverrides: [], suggestions: [],
  }, blockedExceptions: [], bookingRequests: [], rinks: [], freestyleSessions: [] };
}
export function normalizeEmail(email) {
  requireCondition(typeof email === "string" && email.length <= 254, 400, "invalid-email", "请填写有效邮箱。");
  const normalized = email.trim().toLowerCase();
  requireCondition(/^[^\s@\x00-\x1f\x7f]+@[^\s@\x00-\x1f\x7f]+\.[^\s@\x00-\x1f\x7f]+$/.test(normalized), 400, "invalid-email", "请填写有效邮箱。");
  return normalized;
}
function validateUser(user) {
  requireCondition(typeof user.name === "string" && user.name.trim().length >= 1 && user.name.length <= 100 && !/[\x00-\x1f\x7f]/.test(user.name), 400, "invalid-name", "请填写姓名。");
  requireCondition(["student", "coach", "admin"].includes(user.role), 400, "invalid-role", "账户角色无效。");
  requireCondition(["active", "pending", "suspended"].includes(user.status), 400, "invalid-status", "账户状态无效。");
  requireCondition(user.role !== "coach" || (typeof user.coachId === "string" && user.coachId.length > 0), 400, "invalid-coach", "教练账户缺少身份标识。");
  requireCondition(user.coachId === null || (typeof user.coachId === "string" && user.coachId.length <= 100), 400, "invalid-coach", "教练身份标识无效。");
  requireCondition(typeof user.passwordHash === "string" && user.passwordHash.startsWith("scrypt$"), 400, "invalid-password-hash", "密码凭据无效。");
}
function userRecord(row) {
  if (!row) return null;
  return { id: row.id, email: row.email, name: row.name, role: row.role, coachId: row.coach_id,
    status: row.status, passwordHash: row.password_hash, passwordVersion: row.password_version,
    createdAt: row.created_at, updatedAt: row.updated_at };
}
function json(value) {
  try {
    const encoded = JSON.stringify(value);
    if (encoded === undefined) throw new Error();
    return encoded;
  } catch { throw new ProductError(400, "invalid-data", "数据必须可序列化为 JSON。"); }
}
function canonicalWorkspace(value) {
  const data = JSON.parse(json(value));
  requireCondition(data && typeof data === "object" && !Array.isArray(data) && data.schemaVersion === 1, 400, "invalid-workspace", "工作区格式无效。");
  const defaults = emptyWorkspace();
  for (const key of ["slots", "blockedExceptions", "bookingRequests", "rinks", "freestyleSessions"]) {
    if (data[key] === undefined) data[key] = defaults[key];
    requireCondition(Array.isArray(data[key]), 400, "invalid-workspace", "工作区列表格式无效。");
  }
  for (const key of ["coachProfiles", "scheduling"]) {
    if (data[key] === undefined) data[key] = defaults[key];
    requireCondition(data[key] && typeof data[key] === "object" && !Array.isArray(data[key]), 400, "invalid-workspace", "工作区对象格式无效。");
  }
  data.scheduling = { ...defaults.scheduling, ...data.scheduling };
  data.slots = data.slots.map(slot => {
    requireCondition(slot && typeof slot === "object" && !Array.isArray(slot), 400, "invalid-workspace", "时段格式无效。");
    return slot.availabilityLocation ? slot : { ...slot, availabilityLocation: slot.location };
  });
  return data;
}
export function openProductStore({ databasePath }) {
  const file = validateDatabasePath(databasePath);
  fs.mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 });
  const db = new DatabaseSync(file);
  try {
    fs.chmodSync(file, 0o600);
    db.exec("PRAGMA foreign_keys=ON; PRAGMA busy_timeout=5000; PRAGMA journal_mode=WAL; PRAGMA synchronous=FULL;");
    applyMigrations(db);
    db.prepare("INSERT OR IGNORE INTO workspace(id,revision,data) VALUES(1,0,?)").run(json(emptyWorkspace()));
  } catch (error) { db.close(); throw error; }
  let inTransaction = false;
  let closed = false;
  function writable() { requireCondition(inTransaction, 500, "transaction-required", "写入必须在事务中执行。"); }
  function translate(error) {
    if (error instanceof ProductError) throw error;
    if (/UNIQUE constraint failed/.test(error.message)) throw new ProductError(409, "duplicate", "记录已存在。");
    if (/database is locked|database is busy/.test(error.message)) throw new ProductError(503, "database-busy", "服务繁忙，请稍后重试。");
    throw error;
  }
  // Fixed SQL only; statements belong to this connection, never cache results.
  // Compile lazily so failures still occur at the operation that uses the SQL.
  const statements = new Map();
  function statement(sql) {
    if (!statements.has(sql)) statements.set(sql, db.prepare(sql));
    return statements.get(sql);
  }
  const store = {
    transaction(fn) {
      requireCondition(!inTransaction && typeof fn === "function" && fn.constructor.name !== "AsyncFunction", 500, "invalid-transaction", "事务必须使用同步且不嵌套的函数。");
      try {
        db.exec("BEGIN IMMEDIATE");
        inTransaction = true;
        const result = fn();
        if (result && typeof result.then === "function") {
          // Consume a rejected promise, but never commit an asynchronous callback.
          Promise.resolve(result).catch(() => {});
          throw new ProductError(500, "invalid-transaction", "事务不能返回 Promise。");
        }
        db.exec("COMMIT");
        return result;
      } catch (error) {
        if (inTransaction) db.exec("ROLLBACK");
        return translate(error);
      } finally { inTransaction = false; }
    },
    readWorkspace() {
      const row = statement("SELECT revision,data FROM workspace WHERE id=1").get();
      return { revision: row.revision, data: JSON.parse(row.data) };
    },
    writeWorkspace({ expectedRevision, data }) {
      writable();
      requireCondition(Number.isSafeInteger(expectedRevision) && expectedRevision >= 0, 400, "invalid-revision", "请提供有效数据版本。");
      const next = canonicalWorkspace(data);
      const result = statement("UPDATE workspace SET revision=revision+1,data=? WHERE id=1 AND revision=?").run(json(next), expectedRevision);
      requireCondition(result.changes === 1, 409, "revision-conflict", "数据已更新，请刷新后重试。");
      return { revision: expectedRevision + 1, data: next };
    },
    getReceipt(actorId, key) {
      const row = statement("SELECT fingerprint,response FROM receipts WHERE actor_id=? AND key=?").get(actorId, key);
      return row ? { fingerprint: row.fingerprint, response: JSON.parse(row.response) } : null;
    },
    putReceipt({ actorId, key, fingerprint, response }) {
      writable();
      requireCondition(typeof key === "string" && key.length > 0 && key.length <= 200 && typeof fingerprint === "string" && fingerprint.length <= 256, 400, "invalid-receipt", "请求标识无效。");
      const prior = store.getReceipt(actorId, key);
      if (prior) {
        requireCondition(prior.fingerprint === fingerprint, 409, "idempotency-conflict", "请求标识已用于不同内容。");
        return prior;
      }
      statement("INSERT INTO receipts(actor_id,key,fingerprint,response) VALUES(?,?,?,?)").run(actorId, key, fingerprint, json(response));
      return { fingerprint, response: JSON.parse(json(response)) };
    },
    compactReceipts(actorId, keep) {
      writable();
      requireCondition(Number.isSafeInteger(keep) && keep >= 0, 500, "invalid-receipt", "回执保留数量无效。");
      statement("UPDATE receipts SET response=json_remove(response,'$.data') WHERE actor_id=? AND json_type(response,'$.data') IS NOT NULL AND rowid NOT IN (SELECT rowid FROM receipts WHERE actor_id=? ORDER BY rowid DESC LIMIT ?)").run(actorId, actorId, keep);
    },
    appendAudit({ actorId = null, action, details = {}, at = new Date().toISOString() }) {
      writable();
      requireCondition(typeof action === "string" && action.length > 0 && action.length <= 100, 400, "invalid-audit", "审计操作无效。");
      statement("INSERT INTO audit(actor_id,action,details,at) VALUES(?,?,?,?)").run(actorId, action, json(details), new Date(at).toISOString());
    },
    listAudit() { return statement("SELECT id,actor_id AS actorId,action,details,at FROM audit ORDER BY id").all().map(row => ({ ...row, details: JSON.parse(row.details) })); },
    findUserById(id) { return userRecord(statement("SELECT * FROM users WHERE id=?").get(id)); },
    findUserByEmail(email) { return userRecord(statement("SELECT * FROM users WHERE email=?").get(normalizeEmail(email))); },
    listUsers() { return statement("SELECT * FROM users ORDER BY created_at,id").all().map(userRecord); },
    createUser(input) {
      const user = { id: randomUUID(), coachId: null, status: "active", ...input, email: normalizeEmail(input.email) };
      validateUser(user);
      const at = new Date().toISOString();
      const run = () => {
        statement("INSERT INTO users(id,email,name,role,coach_id,status,password_hash,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?)")
          .run(user.id, user.email, user.name.trim(), user.role, user.coachId, user.status, user.passwordHash, at, at);
        return store.findUserById(user.id);
      };
      return inTransaction ? run() : store.transaction(run);
    },
    updateUser(id, patch) {
      const run = () => {
        const current = store.findUserById(id);
        requireCondition(current, 404, "user-not-found", "账户不存在。");
        const allowed = ["email", "name", "role", "coachId", "status", "passwordHash"];
        requireCondition(Object.keys(patch).every(key => allowed.includes(key)), 400, "invalid-user-update", "账户修改字段无效。");
        const next = { ...current, ...patch, email: normalizeEmail(patch.email ?? current.email) };
        validateUser(next);
        const version = current.passwordVersion + (patch.passwordHash !== undefined ? 1 : 0);
        statement("UPDATE users SET email=?,name=?,role=?,coach_id=?,status=?,password_hash=?,password_version=?,updated_at=? WHERE id=?")
          .run(next.email, next.name.trim(), next.role, next.coachId, next.status, next.passwordHash, version, new Date().toISOString(), id);
        if (next.status === "suspended" || next.role !== current.role || next.coachId !== current.coachId || next.email !== current.email || version !== current.passwordVersion) store.deleteUserSessions(id);
        return store.findUserById(id);
      };
      return inTransaction ? run() : store.transaction(run);
    },
    createSession({ tokenHash, userId, passwordVersion, createdAt, expiresAt }) {
      statement("INSERT INTO sessions(token_hash,user_id,password_version,created_at,expires_at) VALUES(?,?,?,?,?)").run(tokenHash, userId, passwordVersion, createdAt, expiresAt);
    },
    findSession(tokenHash) {
      const row = statement("SELECT * FROM sessions WHERE token_hash=?").get(tokenHash);
      return row ? { tokenHash: row.token_hash, userId: row.user_id, passwordVersion: row.password_version, createdAt: row.created_at, expiresAt: row.expires_at } : null;
    },
    deleteSession(tokenHash) { statement("DELETE FROM sessions WHERE token_hash=?").run(tokenHash); },
    deleteUserSessions(userId) { statement("DELETE FROM sessions WHERE user_id=?").run(userId); },
    pruneSessions(now) { statement("DELETE FROM sessions WHERE expires_at<=?").run(new Date(now).toISOString()); },
    consumeRateLimit({ key, limit, windowMs, now }) {
      const run = () => {
        const time = new Date(now).getTime();
        const previous = statement("SELECT started_at,attempts FROM rate_limits WHERE key=?").get(key);
        const active = previous && time >= previous.started_at && time - previous.started_at < windowMs;
        const started = active ? previous.started_at : time;
        const attempts = active ? previous.attempts + 1 : 1;
        statement("INSERT INTO rate_limits(key,started_at,attempts) VALUES(?,?,?) ON CONFLICT(key) DO UPDATE SET started_at=excluded.started_at,attempts=excluded.attempts").run(key, started, attempts);
        return { allowed: attempts <= limit, retryAfter: Math.max(1, Math.ceil((started + windowMs - time) / 1000)) };
      };
      return inTransaction ? run() : store.transaction(run);
    },
    getMetadata(key) { return statement("SELECT value FROM product_metadata WHERE key=?").get(key)?.value ?? null; },
    setMetadata(key, value) { writable(); statement("INSERT INTO product_metadata(key,value) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value").run(key, value); },
    validate() { return { integrity: statement("PRAGMA integrity_check").get().integrity_check, foreignKeys: statement("PRAGMA foreign_key_check").all(), migrations: statement("SELECT version FROM schema_migrations ORDER BY version").all().map(row => row.version), revision: store.readWorkspace().revision }; },
    close() { if (!closed) { db.close(); statements.clear(); closed = true; } },
  };
  return store;
}

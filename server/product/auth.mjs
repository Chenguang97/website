import { publicUser } from "./user-identity.mjs";
export { publicUser } from "./user-identity.mjs";
import { randomBytes, randomUUID, createHash, createHmac, scrypt, timingSafeEqual } from "node:crypto";
import { promisify } from "node:util";
import { ProductError, requireCondition } from "./errors.mjs";
import { normalizeEmail } from "./store.mjs";
const deriveKey = promisify(scrypt);
const params = { N: 32768, r: 8, p: 3, maxmem: 64 * 1024 * 1024 };
const cookieName = "icecoach_session";
const hash = value => createHash("sha256").update(value).digest("hex");
const csrfFor = token => createHmac("sha256", token).update("icecoach-csrf-v1").digest("base64url");
function safeEqual(a, b) {
  const first = Buffer.from(a), second = Buffer.from(b);
  return first.length === second.length && timingSafeEqual(first, second);
}
export function validatePassword(password) {
  requireCondition(typeof password === "string" && password.length >= 12 && password.length <= 128 && !password.includes("\0"), 400, "invalid-password", "密码需为 12 至 128 个字符。");
}
export async function hashPassword(password) {
  validatePassword(password);
  const salt = randomBytes(16).toString("hex");
  const key = await deriveKey(password, salt, 64, params);
  return `scrypt$32768$8$3$${salt}$${key.toString("hex")}`;
}
export async function verifyPassword(password, encoded) {
  if (typeof password !== "string" || password.length > 128 || typeof encoded !== "string") return false;
  const parts = encoded.split("$");
  if (parts.length !== 6 || parts.slice(0, 4).join("$") !== "scrypt$32768$8$3" || !/^[a-f0-9]{32}$/.test(parts[4]) || !/^[a-f0-9]{128}$/.test(parts[5])) return false;
  const key = await deriveKey(password, parts[4], 64, params);
  return timingSafeEqual(key, Buffer.from(parts[5], "hex"));
}
function cookieToken(req) {
  const cookies = String(req.headers.cookie || "").split(";").map(part => part.trim()).filter(part => part.startsWith(cookieName + "="));
  if (cookies.length !== 1) return null;
  const value = cookies[0].slice(cookieName.length + 1);
  return /^[A-Za-z0-9_-]{43}$/.test(value) ? value : null;
}
export function createAuthService({ store, clock = () => new Date(), sessionHours = 12, rememberDays = 30, rateLimits = {}, writeCookie = (res, value) => res.setHeader("Set-Cookie", value) }) {
  // loginAccount applies per (IP, account) so a stranger cannot lock a real user
  // out; loginAccountGlobal is a much higher cap against distributed guessing.
  const limits = { loginIp: 30, loginAccount: 10, loginAccountGlobal: 100, registerIp: 6, changePassword: 10, ...rateLimits };
  // A real dummy scrypt record equalizes credential checking for unknown accounts.
  let dummy;
  const dummyHash = () => dummy ||= hashPassword(randomBytes(32).toString("base64url"));
  function resolve(req) {
    const token = cookieToken(req);
    if (!token) return { user: null, session: null };
    const session = store.findSession(hash(token));
    if (!session) return { user: null, session: null };
    const user = store.findUserById(session.userId);
    if (!user || user.status === "suspended" || !["student", "coach", "admin"].includes(user.role) || session.passwordVersion !== user.passwordVersion || Date.parse(session.expiresAt) <= clock().getTime()) {
      store.deleteSession(session.tokenHash);
      return { user: null, session: null };
    }
    return { user, session: { ...session, csrfToken: csrfFor(token) } };
  }
  function checkCsrf(req, session) {
    requireCondition(session && typeof req.headers["x-csrf-token"] === "string" && safeEqual(req.headers["x-csrf-token"], session.csrfToken), 403, "csrf", "安全校验失败，请刷新页面重试。");
  }
  function clearCookie(res, secure) {
    writeCookie(res, `${cookieName}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0${secure ? "; Secure" : ""}`);
  }
  function issue(req, res, user, { remember = false, secure = false } = {}) {
    const now = clock();
    const token = randomBytes(32).toString("base64url");
    const expiresAt = new Date(now.getTime() + (remember ? rememberDays * 86400_000 : sessionHours * 3600_000)).toISOString();
    const previous = cookieToken(req);
    if (previous) store.deleteSession(hash(previous));
    store.pruneSessions(now);
    store.createSession({ tokenHash: hash(token), userId: user.id, passwordVersion: user.passwordVersion, createdAt: now.toISOString(), expiresAt });
    writeCookie(res, `${cookieName}=${token}; Path=/; HttpOnly; SameSite=Lax${remember ? `; Max-Age=${Math.floor(rememberDays * 86400)}` : ""}${secure ? "; Secure" : ""}`);
    return { service: true, user: publicUser(user), csrfToken: csrfFor(token) };
  }
  function throttle(req, kind, account = "") {
    const ip = req.socket?.remoteAddress || "unknown";
    const now = clock();
    const entries = kind === "login"
      ? [[`login-ip:${hash(ip)}`, limits.loginIp, 900_000], [`login-account:${hash(`${ip}\n${account}`)}`, limits.loginAccount, 900_000], [`login-account-all:${hash(account)}`, limits.loginAccountGlobal, 900_000]]
      : kind === "register" ? [[`register:${hash(ip)}`, limits.registerIp, 3600_000]]
        : [[`password:${hash(account)}`, limits.changePassword, 900_000]];
    for (const [key, limit, windowMs] of entries) {
      const result = store.consumeRateLimit({ key, limit, windowMs, now });
      if (!result.allowed) throw new ProductError(429, "rate-limit", "尝试过于频繁，请稍后再试。", { retryAfter: result.retryAfter });
    }
  }
  function fields(body, allowed) {
    requireCondition(body && typeof body === "object" && !Array.isArray(body) && Object.keys(body).every(key => allowed.includes(key)), 400, "invalid-input", "请求字段无效。");
  }
  return {
    resolve, checkCsrf,
    sessionResponse(context) { return { service: true, user: publicUser(context.user), csrfToken: context.session?.csrfToken ?? null }; },
    async login(req, res, body, context, secure) {
      fields(body, ["email", "password", "remember", "entryRole"]);
      requireCondition(!Object.hasOwn(body, "entryRole") || ["student", "coach", "admin"].includes(body.entryRole), 400, "invalid-input", "登录身份无效。");
      const email = normalizeEmail(body.email);
      requireCondition(body.remember === undefined || typeof body.remember === "boolean", 400, "invalid-input", "记住登录选项无效。");
      throttle(req, "login", email);
      const user = store.findUserByEmail(email);
      const valid = await verifyPassword(body.password, user?.passwordHash || await dummyHash());
      requireCondition(valid && user && user.status !== "suspended", 401, "invalid-credentials", "邮箱或密码不正确，或账户无法登录。");
      // Re-read after async password hashing; another request may suspend/change it.
      return store.transaction(() => {
        const current = store.findUserById(user.id);
        requireCondition(current && current.status !== "suspended" && current.passwordVersion === user.passwordVersion && current.role === user.role && current.coachId === user.coachId && current.email === user.email, 401, "invalid-credentials", "邮箱或密码不正确，或账户无法登录。");
        if (Object.hasOwn(body, "entryRole") && body.entryRole !== current.role) {
          throw new ProductError(409, "role-mismatch", "此账户不属于当前登录身份。", { role: current.role });
        }
        return issue(req, res, current, { remember: body.remember, secure });
      });
    },
    async register(req, res, body, context, secure) {
      fields(body, ["name", "email", "password", "role"]);
      requireCondition(["student", "coach"].includes(body.role), 400, "invalid-role", "只能注册学生或申请教练账户。");
      throttle(req, "register");
      const email = normalizeEmail(body.email);
      const passwordHash = await hashPassword(body.password);
      try {
        return store.transaction(() => {
          const user = store.createUser({ email, name: body.name, passwordHash, role: body.role, status: body.role === "coach" ? "pending" : "active", coachId: body.role === "coach" ? `coach-${randomUUID()}` : null });
          store.appendAudit({ actorId: user.id, action: "register", details: { role: user.role }, at: clock() });
          return issue(req, res, user, { secure });
        });
      } catch (error) {
        if (error.code === "duplicate") throw new ProductError(409, "registration-unavailable", "无法使用该邮箱注册，请登录或选择其他邮箱。");
        throw error;
      }
    },
    logout(req, res, context, secure) {
      if (context.session) store.deleteSession(context.session.tokenHash);
      clearCookie(res, secure);
      return { service: true, user: null, csrfToken: null };
    },
    async changePassword(req, res, body, context, secure) {
      fields(body, ["currentPassword", "newPassword"]);
      requireCondition(context.user, 401, "authentication-required", "请先登录。");
      throttle(req, "password", context.user.id);
      // Wrong current password is a field error, not a lost session: 401 would make clients drop the live session.
      requireCondition(await verifyPassword(body.currentPassword, context.user.passwordHash), 403, "invalid-current-password", "当前密码不正确。");
      const passwordHash = await hashPassword(body.newPassword);
      return store.transaction(() => {
        const current = resolve(req);
        requireCondition(current.user && current.user.passwordVersion === context.user.passwordVersion, 401, "authentication-required", "登录状态已失效。");
        const user = store.updateUser(context.user.id, { passwordHash });
        store.appendAudit({ actorId: user.id, action: "change-password", details: {}, at: clock() });
        return issue(req, res, user, { secure });
      });
    },
  };
}

import { dispatchRequest } from './fixtures/native-http.mjs';
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import path from "node:path";
import os from "node:os";
import http from "node:http";
import vm from "node:vm";
import { createRequire } from "node:module";
import { Readable } from "node:stream";
import { createHash, randomBytes } from "node:crypto";
import { build } from "esbuild";
import { hashPassword } from "../server/product/auth.mjs";

const temporary = await fs.mkdtemp(path.join(os.tmpdir(), "product-static-missing-"));
const root = path.join(temporary, ".operator", "site");
const databasePath = path.join(temporary, "owned.sqlite");
const dispatch = process.env.PRODUCT_FOUNDATION_TEST_TRANSPORT === "dispatch";
const results = [], failures = [];
const script = "export const publicValue = true;\n";
const html = "<!doctype html><title>Public fixture</title>\n";
const now = new Date("2035-01-08T12:00:00Z");
let fault = null;
let server;
let canonicalRoot;

async function check(name, fn) {
  try { await fn(); results.push({ name, ok: true }); }
  catch (error) { results.push({ name, ok: false }); failures.push({ name, message: error.message }); }
  finally { fault = null; }
}
async function write(relative, value) {
  const file = path.join(root, relative);
  await fs.mkdir(path.dirname(file), { recursive: true });
  await fs.writeFile(file, value);
}
function injectedError(code) { return Object.assign(new Error("synthetic-private-io-details"), { code }); }
// Only this bundle's static module sees the proxy. Normal requests still execute
// actual FS operations; targeted faults model resource races and OS failures.
const staticFs = new Proxy(fs, {
  get(target, operation) {
    if (!["stat", "realpath", "readFile"].includes(operation)) return target[operation];
    return async (...args) => {
      if (fault && operation === fault.operation && path.resolve(String(args[0])) === fault.file) {
        fault.seen++;
        if (fault.seen === fault.at) {
          fault.triggered++;
          if (fault.action) await fault.action();
          if (fault.code) throw injectedError(fault.code);
        }
      }
      return target[operation](...args);
    };
  },
});
function arm(operation, file, { code, at = 1, action } = {}) {
  fault = { operation, file: path.resolve(file), code, at, action, seen: 0, triggered: 0 };
}
function request(route, { method = "GET", cookie } = {}) {
  const port = server.address()?.port || 4174;
  const headers = { host: `127.0.0.1:${port}`, ...(cookie ? { cookie } : {}) };
  if (dispatch) return new Promise((resolve, reject) => {
    const req = Readable.from([]);
    Object.assign(req, { method, url: route, headers, socket: { localPort: port, remoteAddress: "127.0.0.1" } });
    req.on("error", reject);
    const responseHeaders = {};
    const res = {
      headersSent: false,
      setHeader(key, value) { responseHeaders[key.toLowerCase()] = value; },
      writeHead(status, entries = {}) { this.status = status; this.headersSent = true; for (const [key, value] of Object.entries(entries)) this.setHeader(key, value); },
      end(value = "") {
        const payload = Buffer.from(value).toString();
        const text = method === "HEAD" ? "" : payload; // Node HTTP wire semantics
        let json; try { json = JSON.parse(text); } catch {}
        resolve({ status: this.status, headers: responseHeaders, text, json, payloadBytes: Buffer.byteLength(payload) });
      },
    };
    dispatchRequest(server, req, res);
  });
  return new Promise((resolve, reject) => {
    const req = http.request({ host: "127.0.0.1", port, path: route, method, headers }, res => {
      let text = ""; res.setEncoding("utf8");
      res.on("data", chunk => { text += chunk; });
      res.on("end", () => { let json; try { json = JSON.parse(text); } catch {} resolve({ status: res.statusCode, headers: res.headers, text, json }); });
    });
    req.on("error", reject); req.end();
  });
}
function missing(response) {
  assert.equal(response.status, 404);
  assert.equal(response.text, "");
  assert.equal(response.headers["content-type"], undefined);
  if (dispatch) assert.equal(response.payloadBytes, 0, "404 must not send a body, including HEAD");
}
function serviceError(response, method) {
  assert.equal(response.status, 500);
  assert.equal(response.headers["cache-control"], "no-store");
  if (method === "HEAD") assert.equal(response.text, "");
  else assert.deepEqual(response.json, { ok: false, code: "internal", message: "请求未完成，请稍后重试。" });
  assert(!response.text.includes(temporary));
  assert(!response.text.includes("synthetic-private-io-details"));
}

try {
  await write("js/app.js", script);
  await write("index.html", html);
  await write("admin/index.html", "SYNTHETIC_ADMIN");
  await write("admin/login/index.html", "PUBLIC_LOGIN");
  await fs.mkdir(path.join(root, "no-index"));
  await fs.symlink(path.join(root, "absent-target.js"), path.join(root, "dangling.js"));
  await fs.symlink(path.join(root, "loop-b.js"), path.join(root, "loop-a.js"));
  await fs.symlink(path.join(root, "loop-a.js"), path.join(root, "loop-b.js"));
  canonicalRoot = await fs.realpath(root);
  const code = (await build({
    entryPoints: ["server/product/http.mjs"], bundle: true, write: false, platform: "node", format: "cjs", logLevel: "silent",
    plugins: [{ name: "owned-root-and-static-io", setup(builder) {
      builder.onLoad({ filter: /[/\\]server[/\\]product[/\\]database-path\.mjs$/ }, async ({ path: file }) => ({
        contents: (await fs.readFile(file, "utf8")).replace(/export const staticRoot = [^;]+;/, `export const staticRoot = ${JSON.stringify(root)};`), loader: "js",
      }));
      builder.onResolve({ filter: /^node:fs\/promises$/ }, args => args.importer.endsWith("/server/product/static.mjs") ? { path: "static-test-fs", external: true } : undefined);
    } }],
  })).outputFiles[0].text;
  const module = { exports: {} }, nativeRequire = createRequire(import.meta.url);
  vm.compileFunction(code, ["require", "module", "exports"], { filename: "test-static-http-bundle.cjs" })(
    id => id === "static-test-fs" ? staticFs : nativeRequire(id), module, module.exports,
  );
  server = module.exports.createProductServer({ databasePath, clock: () => new Date(now) });
  if (!dispatch) await new Promise((resolve, reject) => { server.once("error", reject); server.listen(0, "127.0.0.1", resolve); });
  const passwordHash = await hashPassword("SyntheticStaticPassword2026!");
  const cookie = {};
  for (const role of ["student", "admin"]) {
    const user = server.productStore.createUser({ email: `${role}@fixture.test`, name: "Synthetic", role, passwordHash });
    const token = randomBytes(32).toString("base64url");
    server.productStore.createSession({ tokenHash: createHash("sha256").update(token).digest("hex"), userId: user.id, passwordVersion: user.passwordVersion, createdAt: now.toISOString(), expiresAt: "2035-01-09T12:00:00Z" });
    cookie[role] = `icecoach_session=${token}`;
  }
  for (const method of ["GET", "HEAD"]) {
    for (const route of ["/js/coach/date-picker.js", "/missing.js", "/missing.html", "/no-index/", "/no-index/index.html", "/js/app.js/child.js", "/dangling.js"]) {
      await check(`${method} actual absent resource ${route}`, async () => missing(await request(route, { method })));
    }
    for (const [route, expected, type] of [["/js/app.js", script, "text/javascript; charset=utf-8"], ["/", html, "text/html; charset=utf-8"]]) {
      await check(`${method} public200 ${route}`, async () => {
        const response = await request(route, { method }); assert.equal(response.status, 200);
        assert.equal(response.text, method === "HEAD" ? "" : expected);
        assert.equal(response.headers["content-type"], type); assert.equal(response.headers["cache-control"], "no-cache"); assert.equal(response.headers["x-content-type-options"], "nosniff");
      });
    }
    for (const [operation, at] of [["realpath", 1], ["stat", 2], ["readFile", 1]]) {
      await check(`${method} deletion at resource ${operation}/${at}`, async () => {
        await write("race.js", script);
        arm(operation, path.join(canonicalRoot, "race.js"), { at, action: () => fs.unlink(path.join(root, "race.js")) });
        missing(await request("/race.js", { method })); assert.equal(fault.triggered, 1);
      });
    }
    await check(`${method} resource directory replaced before read ENOTDIR`, async () => {
      await write("replace-parent/file.js", script);
      arm("readFile", path.join(canonicalRoot, "replace-parent/file.js"), { action: async () => {
        await fs.rm(path.join(root, "replace-parent"), { recursive: true });
        await fs.writeFile(path.join(root, "replace-parent"), "plain file");
      } });
      try { missing(await request("/replace-parent/file.js", { method })); assert.equal(fault.triggered, 1); }
      finally { await fs.rm(path.join(root, "replace-parent"), { recursive: true, force: true }); }
    });
    for (const operation of ["stat", "realpath", "readFile"]) for (const code of ["EACCES", "EPERM", "EIO", "ELOOP"]) {
      await check(`${method} resource ${operation} ${code} remains500`, async () => {
        arm(operation, path.join(canonicalRoot, "js/app.js"), { code });
        serviceError(await request("/js/app.js", { method }), method); assert.equal(fault.triggered, 1);
      });
    }
    await check(`${method} actual symlink loop remains500`, async () => serviceError(await request("/loop-a.js", { method }), method));
    for (const code of ["ENOENT", "ENOTDIR", "EACCES", "EPERM", "EIO", "ELOOP"]) {
      await check(`${method} configured root realpath ${code} remains500`, async () => {
        arm("realpath", root, { code }); serviceError(await request("/js/app.js", { method }), method); assert.equal(fault.triggered, 1);
      });
    }
    for (const kind of ["absent", "ordinary-file"]) {
      await check(`${method} actual configured root ${kind} remains500`, async () => {
        const backup = root + "-owned-backup";
        await fs.rename(root, backup);
        try {
          if (kind === "ordinary-file") await fs.writeFile(root, "not a directory");
          serviceError(await request("/js/app.js", { method }), method);
        } finally {
          if (kind === "ordinary-file") await fs.unlink(root);
          await fs.rename(backup, root);
        }
      });
    }
    for (const [actor, expected] of [[null, 401], ["student", 403], ["admin", 200]]) {
      await check(`${method} admin page ${actor || "anonymous"} stays${expected}`, async () => {
        const response = await request("/admin/index.html", { method, cookie: cookie[actor] });
        assert.equal(response.status, expected); assert.equal(response.headers["cache-control"], "no-store");
        if (method === "HEAD") assert.equal(response.text, "");
      });
    }
  }
  await check("non-GET405 unchanged", async () => { const response = await request("/missing.js", { method: "POST" }); assert.equal(response.status, 405); assert.equal(response.text, ""); });
  assert.deepEqual(failures, [], "Only request-resource ENOENT/ENOTDIR becomes404; configuration and true IO failures stay500");
  console.log(`Product static missing PASS: ${results.length} checks, ${dispatch ? "actual listener dispatch NO TCP" : "actual loopback HTTP"}; real missing/index/ENOTDIR/dangling/deletion, normal200/role/method, root config and non-missing IO500 with no disclosure.`);
} finally {
  if (server?.listening) { server.closeIdleConnections(); await new Promise((resolve, reject) => server.close(error => error ? reject(error) : resolve())); }
  else server?.closeProductStore();
  if (process.env.PRODUCT_STATIC_MISSING_REPORT) await fs.writeFile(process.env.PRODUCT_STATIC_MISSING_REPORT, JSON.stringify({ transport: dispatch ? "dispatch NO TCP" : "loopback HTTP", results, failedNames: failures.map(row => row.name) }, null, 2) + "\n");
  await fs.rm(temporary, { recursive: true, force: true });
}

import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import http from "node:http";
import { build } from "esbuild";

// Only the imported static root is substituted. The real handler and real FS
// perform every resolution/read; no production root setter or export is added.
const temporary = await fs.mkdtemp(path.join(os.tmpdir(), "product-static-canonical-"));
const root = path.join(temporary, ".operator-parent", "site");
const rootAlias = path.join(temporary, ".site-link");
const dispatch = process.env.PRODUCT_FOUNDATION_TEST_TRANSPORT === "dispatch";
const privateBody = "SYNTHETIC_PRIVATE_CANARY";
const publicScript = "export const publicValue = 'synthetic';\n";
const publicHtml = "<!doctype html><title>Public fixture</title>\n";
const cases = [];
const results = [];
const handlerErrors = [];
let server;
let port;
let caseInsensitive;

async function write(relative, contents) {
  const file = path.join(root, relative);
  await fs.mkdir(path.dirname(file), { recursive: true });
  await fs.writeFile(file, contents);
}
async function alias(relative, target) {
  const link = path.join(root, relative);
  await fs.mkdir(path.dirname(link), { recursive: true });
  await fs.symlink(path.resolve(root, target), link);
}
function add(route, expected, body = "", contentType) {
  for (const method of ["GET", "HEAD"]) cases.push({ route, method, expected, body: method === "HEAD" ? "" : body, contentType });
}

try {
  await write("server/private.mjs", privateBody);
  await write("server/index.html", privateBody);
  await write("node_modules/pkg/client.js", privateBody);
  await write("node_modules/pkg/index.html", privateBody);
  await write(".private/secret.mjs", privateBody);
  await write(".private/index.html", privateBody);
  await write("assets/nested/.secret.js", privateBody);
  await write("js/app.js", publicScript);
  await write("js/MixedCase.js", publicScript);
  await write("pages/index.html", publicHtml);
  await write("index.html", publicHtml);
  await write("assets/not-public.txt", privateBody);
  await fs.symlink(root, rootAlias);
  await fs.writeFile(path.join(temporary, "outside.mjs"), privateBody);
  await fs.mkdir(path.join(temporary, "outside-directory"));
  await fs.writeFile(path.join(temporary, "outside-directory/index.html"), privateBody);
  await fs.mkdir(root + "-sibling");
  await fs.writeFile(path.join(root + "-sibling", "private.mjs"), privateBody);

  for (const [link, target] of [
    ["assets/private.mjs", "server/private.mjs"],
    ["assets/private-directory", "server"],
    ["assets/private-index/index.html", "server/index.html"],
    ["assets/package.js", "node_modules/pkg/client.js"],
    ["assets/package-directory", "node_modules/pkg"],
    ["assets/dot.mjs", ".private/secret.mjs"],
    ["assets/dot-directory", ".private"],
    ["assets/dot-file.js", "assets/nested/.secret.js"],
    ["assets/chained.mjs", "assets/private.mjs"],
    ["assets/PRIVATE-LINK.MJS", "server/private.mjs"],
    ["assets/public.js", "js/app.js"],
    ["assets/public-directory", "pages"],
    ["assets/public-chain.js", "assets/public.js"],
    ["assets/outside.mjs", path.join(temporary, "outside.mjs")],
    ["assets/outside-directory", path.join(temporary, "outside-directory")],
    ["assets/prefix-sibling.mjs", path.join(root + "-sibling", "private.mjs")],
  ]) await alias(link, target);

  const code = (await build({
    entryPoints: ["server/product/static.mjs"], bundle: true, write: false,
    platform: "node", format: "esm", plugins: [{
      name: "synthetic-static-root",
      setup(builder) {
        builder.onLoad({ filter: /[/\\]server[/\\]product[/\\]database-path\.mjs$/ }, () => ({
          contents: `export const staticRoot = ${JSON.stringify(rootAlias)};`, loader: "js",
        }));
      },
    }],
  })).outputFiles[0].text;
  const { serveProductStatic } = await import(`data:text/javascript;base64,${Buffer.from(code).toString("base64")}`);

  for (const route of [
    "/server/private.mjs", "/server/", "/node_modules/pkg/client.js", "/node_modules/pkg/",
    "/.private/secret.mjs", "/.private/", "/assets/nested/.secret.js",
    "/assets/private.mjs", "/assets/private-directory/", "/assets/private-directory/index.html",
    "/assets/private-index/", "/assets/private-index/index.html", "/assets/package.js",
    "/assets/package-directory/", "/assets/dot.mjs", "/assets/dot-directory/",
    "/assets/dot-file.js", "/assets/chained.mjs", "/assets/PRIVATE-LINK.MJS",
    "/assets/outside.mjs", "/assets/outside-directory/", "/assets/prefix-sibling.mjs",
    "/%73erver/private.mjs", "/node%5fmodules/pkg/client.js", "/%2eprivate/secret.mjs",
    "/assets/%70rivate.mjs", "/assets/%64ot-directory/",
    "/server%2fprivate.mjs", "/assets/private-directory%2findex.html",
  ]) add(route, 404);
  for (const route of ["/js/app.js", "/assets/public.js", "/assets/public-chain.js", "/assets/%70ublic.js", "/js/MixedCase.js"]) {
    add(route, 200, publicScript, "text/javascript; charset=utf-8");
  }
  for (const route of ["/", "/index.html", "/pages/", "/pages/index.html", "/assets/public-directory/", "/assets/public-directory/index.html", "/assets/public-directory%2findex.html"]) {
    add(route, 200, publicHtml, "text/html; charset=utf-8");
  }
  add("/assets/not-public.txt", 404, "", undefined);
  // Probe the actual filesystem rather than guessing its case sensitivity.
  try { await fs.stat(path.join(root, "JS/APP.JS")); caseInsensitive = true; }
  catch (error) { if (error.code !== "ENOENT") throw error; caseInsensitive = false; }
  if (caseInsensitive) {
    add("/JS/APP.js", 200, publicScript, "text/javascript; charset=utf-8");
    add("/ASSETS/PRIVATE.MJS", 404);
    add("/SERVER/private.mjs", 404);
    add("/NODE_MODULES/pkg/client.js", 404);
  }
  for (const method of ["POST", "PUT", "DELETE", "OPTIONS"]) {
    cases.push({ method, route: "/assets/public.js", expected: 405, body: "" });
    cases.push({ method, route: "/assets/private.mjs", expected: 405, body: "" });
  }

  async function request(test) {
    if (dispatch) {
      const headers = {};
      let status;
      let body;
      const res = {
        writeHead(value, values = {}) {
          status = value;
          for (const [key, value] of Object.entries(values)) headers[key.toLowerCase()] = value;
        },
        end(value = "") { body = Buffer.from(value).toString(); },
      };
      await serveProductStatic({ method: test.method }, res, new URL(test.route, "http://127.0.0.1"));
      assert.notEqual(body, undefined, "Actual handler must finish the response");
      return { status, headers, body };
    }
    return new Promise((resolve, reject) => {
      const req = http.request({ host: "127.0.0.1", port, path: test.route, method: test.method }, res => {
        let body = "";
        res.setEncoding("utf8");
        res.on("data", chunk => { body += chunk; });
        res.on("end", () => resolve({ status: res.statusCode, headers: res.headers, body }));
      });
      req.on("error", reject);
      req.end();
    });
  }
  if (!dispatch) {
    server = http.createServer((req, res) => {
      serveProductStatic(req, res, new URL(req.url, "http://127.0.0.1")).catch(error => {
        handlerErrors.push(error);
        res.writeHead(500); res.end("test-handler-error");
      });
    });
    await new Promise((resolve, reject) => { server.once("error", reject); server.listen(0, "127.0.0.1", resolve); });
    port = server.address().port;
  }
  for (const test of cases) {
    const response = await request(test);
    const { status, headers, body } = response;
    results.push({ method: test.method, route: test.route, expected: test.expected, status });
    if (status !== test.expected) continue; // Collect all status failures before the strong assertion below.
    assert.equal(body, test.body, `${test.method} ${test.route}: exact body / HEAD / denial`);
    assert.equal(headers["content-type"], test.contentType, `${test.method} ${test.route}: MIME`);
    if (test.expected === 200) {
      assert.equal(headers["cache-control"], "no-cache");
      assert.equal(headers["x-content-type-options"], "nosniff");
    }
  }
  assert.deepEqual(handlerErrors, [], "Fixture files must not cause unexpected handler exceptions");
  assert.deepEqual(results.filter(row => row.expected !== row.status), [], "Private URL and canonical targets must be denied without banning public symlinks");
  console.log(`Product static canonical PASS: ${results.length} GET/HEAD/method cases, ${dispatch ? "dispatch NO TCP" : "actual loopback HTTP"}, actual FS caseInsensitive=${caseInsensitive}; private file/dir/index/chains, encoded paths, outside/prefix roots and dot ancestors, public aliases and exact headers/body.`);
} finally {
  if (server?.listening) {
    server.closeIdleConnections();
    await new Promise((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
  }
  if (process.env.PRODUCT_STATIC_CANONICAL_REPORT) {
    await fs.writeFile(process.env.PRODUCT_STATIC_CANONICAL_REPORT, JSON.stringify({
      transport: dispatch ? "dispatch NO TCP" : "loopback HTTP", caseInsensitive, results,
    }, null, 2) + "\n");
  }
  await fs.rm(temporary, { recursive: true, force: true });
}

import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import http from "node:http";
import { Readable } from "node:stream";
import { createProductServer } from "../server/product/http.mjs";
import { createDevServer } from "../server/dev-server.mjs";
import { createSchedulingRouteHandler } from "../server/scheduling-routes.mjs";
import { hashPassword } from "../server/product/auth.mjs";
import { publicUser, userDto } from "../server/product/user-identity.mjs";

const temp = fs.mkdtempSync(path.join(os.tmpdir(), "infra-boundaries-"));
const instances = [];
let providerMode = "success", providerCalls = 0;
const fetchImpl = async () => {
  providerCalls++;
  if (providerMode === "throw") throw new Error("private provider credential");
  if (providerMode === "bad-json") return { ok: true, json: async () => { throw Error("private JSON"); } };
  if (providerMode === "upstream") return { ok: false };
  return { ok: true, json: async () => ({ routes: providerMode === "empty" ? [] : [{ duration: "60.1s" }] }) };
};
function dispatch(server, route, { method = "GET", body, raw, headers = {} } = {}) {
  return new Promise((resolve, reject) => {
    const req = Readable.from([raw ?? (body === undefined ? "" : JSON.stringify(body))]);
    Object.assign(req, { method, url: route, socket: { localPort: 4174, remoteAddress: "127.0.0.1" }, headers: {
      host: "127.0.0.1:4174", origin: "http://127.0.0.1:4174", "content-type": "application/json", ...headers,
    } });
    const responseHeaders = {};
    const res = { headersSent: false,
      setHeader(key, value) { responseHeaders[key.toLowerCase()] = value; },
      writeHead(status, values = {}) { this.status = status; this.headersSent = true; for (const [key,value] of Object.entries(values)) this.setHeader(key,value); return this; },
      end(value = "") { const text = String(value); resolve({ status: this.status, headers: responseHeaders, text, json: text ? JSON.parse(text) : null }); },
    };
    req.on("error", reject); server.emit("request", req, res);
  });
}
try {
  const handler = createSchedulingRouteHandler({ mapsApiKey: "test-key", fetchImpl });
  for (const [method, pathname] of [["GET", "/api/scheduling/route"], ["POST", "/api/scheduling/status"], ["GET", "/api/other"]]) {
    const untouched = new Proxy({}, { get() { assert.fail("Unmatched routes must not touch response"); } });
    assert.equal(await handler({ method }, untouched, pathname), false);
  }
  const createServer = http.createServer; let constructions = 0;
  http.createServer = (...args) => { constructions++; return createServer(...args); };
  let server;
  try {
    createSchedulingRouteHandler({ mapsApiKey: "test-key", fetchImpl });
    assert.equal(constructions, 0, "Route construction creates no HTTP server");
    server = createProductServer({ databasePath: path.join(temp, "product.sqlite"), mapsApiKey: "test-key", fetchImpl });
    instances.push(server);
    assert.equal(constructions, 1, "Product constructs exactly its own HTTP server, no dev-server adapter");
    const dev = createDevServer({ mapsApiKey: "test-key", fetchImpl });
    assert.equal(constructions, 2); assert.equal(dev.listening, false); assert.equal(server.listening, false);
  } finally { http.createServer = createServer; }
  server.productStore.createUser({ name: "User", email: "boundary@example.test", role: "student", passwordHash: await hashPassword("BoundaryPassword2026!") });
  const logged = await dispatch(server, "/api/auth/login", { method: "POST", body: { email: "boundary@example.test", password: "BoundaryPassword2026!" } });
  assert.equal(logged.status, 200);
  const headers = { cookie: logged.headers["set-cookie"].split(";")[0], "x-csrf-token": logged.json.csrfToken };
  const input = { from: "A Arena, Phoenix", to: "B Arena, Phoenix", departureTime: "2035-01-01T12:00:00Z" };
  const route = options => dispatch(server, "/api/scheduling/route", { method: "POST", body: input, headers, ...options });
  assert.deepEqual((await dispatch(server, "/api/scheduling/status")).json, { configured: true });
  assert.equal((await route({ headers: {} })).status, 401);
  assert.equal((await route({ headers: { cookie: headers.cookie } })).status, 403);
  assert.equal((await route({ headers: { ...headers, origin: "https://foreign.test" } })).status, 403);
  assert.equal((await route({ headers: { ...headers, host: "rebind.test:4174" } })).status, 421);
  assert.equal((await route({ headers: { ...headers, "content-type": "text/plain" } })).status, 415);
  assert.equal(providerCalls, 0, "Product security gates run before route/provider");
  const failed = await route({ body: null });
  assert.equal(failed.status, 400, "Null route input is invalid input, not a server failure");
  assert.deepEqual(failed.json, { error: "请填写准确的冰场地址及未来出发时间。" }, "Route errors keep the legacy route shape, not product typed-error shape");
  assert.equal(failed.headers["x-product-service"], "1");
  assert.equal(failed.headers["cache-control"], "no-store");
  assert.equal((await route({ raw: "{" })).status, 400);
  assert.equal((await route({ raw: "x".repeat(4097) })).status, 413);
  for (const [mode,status] of [["upstream",502],["empty",422],["bad-json",500],["throw",500]]) {
    providerMode = mode; const result = await route(); assert.equal(result.status,status);
    assert.equal(Object.hasOwn(result.json,"error"),true); assert.equal(Object.hasOwn(result.json,"ok"),false);
    assert(!result.text.includes("private"));
  }
  providerMode = "success";
  const result = await route(); assert.equal(result.status,200); assert.equal(result.json.drivingMinutes,2);
  assert.deepEqual(Object.keys(result.json),["drivingMinutes","departureTime","estimatedAt","source"]);
  assert.equal(result.json.source,"google"); assert(!result.text.includes("test-key"));
  assert.equal((await dispatch(server,"/api/scheduling/route")).status,501,"Product retains unhandled method501; dev retains its own404");
  const disabled = createProductServer({databasePath:path.join(temp,"disabled.sqlite"),mapsApiKey:""});instances.push(disabled);
  const disabledLogin = await dispatch(disabled,"/api/auth/register",{method:"POST",body:{name:"Disabled route",email:"disabled@example.test",password:"BoundaryPassword2026!",role:"student"}});
  assert.equal(disabledLogin.status,200);
  const disabledRoute = await dispatch(disabled,"/api/scheduling/route",{method:"POST",raw:"{",headers:{cookie:disabledLogin.headers["set-cookie"].split(";")[0],"x-csrf-token":disabledLogin.json.csrfToken}});
  assert.equal(disabledRoute.status,503,"Missing configuration still precedes route body parsing after auth gates");
  assert.deepEqual(disabledRoute.json,{error:"路线服务尚未配置。请先填写并保存总通勤时间。",code:"not-configured"});

  const user = { id:"u",name:"Name",email:"u@test",role:"coach",coachId:null,status:"pending",passwordHash:"must-not-leak",csrfToken:"secret",future:{private:true} };
  assert.deepEqual(Object.keys(publicUser(user)),["id","email","name","role","coachId","status"]);
  assert.deepEqual(Object.keys(userDto(user)),["id","name","email","role","coachId","status"]);
  for (const dto of [publicUser(user),userDto(user)]) { assert.equal(dto.coachId,null);assert(!JSON.stringify(dto).includes("must-not-leak"));assert(!Object.hasOwn(dto,"future"));assert(!Object.hasOwn(dto,"csrfToken")); }
  assert.equal(publicUser(null),null);assert.equal(userDto(null),null);
  assert.deepEqual(userDto({id:"partial"}),{id:"partial"});
  assert.equal(publicUser({id:"partial"}).coachId,null);assert.equal(Object.hasOwn(publicUser({id:"partial"}),"status"),true);
  assert.throws(()=>userDto({coachId:undefined}),SyntaxError,"Keep own-undefined business DTO contract distinct from auth null default");
  const jsonValue={id:{future:[1]}};const detached=userDto(jsonValue);detached.id.future.push(2);assert.deepEqual(jsonValue.id.future,[1]);
  console.log("Infra boundaries PASS (NO TCP): standalone route handled/false, no extra server construction, actual auth/Host/Origin/CSRF/body gates and route wire errors/provider fake; user DTO allowlist/order/null/missing/detachment.");
} finally { for (const server of instances) server.closeProductStore(); fs.rmSync(temp,{recursive:true,force:true}); }

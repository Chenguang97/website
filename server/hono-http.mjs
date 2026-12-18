import http from "node:http";
import { Hono } from "hono";
import { getRequestListener, RequestError } from "@hono/node-server";
import { ProductError, requireCondition } from "./product/errors.mjs";
function createHttpApp() {
  const app = new Hono({ getPath: (request, { env }) => {
    try {
      return new URL(env?.incoming?.url || request.url, "http://localhost").pathname;
    } catch {
      return "/";
    }
  } });
  app.use("*", async (c, next) => {
    await next();
    if (c.req.method !== "HEAD" && c.res.body) {
      c.header("Content-Length", void 0);
      c.header("Transfer-Encoding", "chunked");
    }
  });
  return app;
}
function nativeServer(app, rejectedHeaders = {}) {
  // Official adapter performs request validation and all response serialization.
  // Its supported error hook rejects encoded dot segments without forwarding.
  const rejectedListener = (status) => getRequestListener(app.fetch, {
    errorHandler(error) {
      if (error instanceof RequestError && error.message === "Encoded dot segment in request path") {
        return new Response(null, { status, headers: rejectedHeaders });
      }
      return new Response(null, { status: error instanceof RequestError ? 400 : 500 });
    }
  });
  const readListener = rejectedListener(404);
  const otherListener = rejectedListener(405);
  // Only adapter validation rejection differs by the original method. Both
  // official listeners use the same app.fetch; rejected paths are never replayed.
  const server = http.createServer((incoming, outgoing) => {
    const listener = ["GET", "HEAD"].includes(incoming.method) ? readListener : otherListener;
    return listener(incoming, outgoing);
  });
  Object.defineProperty(server, "honoApp", { value: app });
  return server;
}
function json(c, data, status = 200) {
  return c.json(data, status, { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" });
}
async function readBody(c, maxBytes = 2 * 1024 * 1024) {
  requireCondition(/^application\/json(?:\s*;\s*charset=utf-8)?$/i.test(c.req.header("content-type") || ""), 415, "content-type", "请使用 JSON 请求。");
  const chunks = [];
  let size = 0;
  try {
    if (c.req.raw.body) for await (const chunk of c.req.raw.body) {
      size += chunk.byteLength;
      if (size > maxBytes) throw new ProductError(413, "body-too-large", "请求内容过大。");
      chunks.push(Buffer.from(chunk));
    }
  } catch (error) {
    if (error instanceof ProductError) throw error;
    throw new ProductError(400, "invalid-body", "请求未完整接收。");
  }
  let value;
  try {
    value = JSON.parse(Buffer.concat(chunks).toString("utf8"));
  } catch {
    throw new ProductError(400, "invalid-json", "请求格式无效。");
  }
  requireCondition(value && typeof value === "object" && !Array.isArray(value), 400, "invalid-json", "请求必须是 JSON 对象。");
  return value;
}
function authRequest(c) {
  return { headers: Object.fromEntries(c.req.raw.headers), socket: c.env?.incoming?.socket };
}
export {
  authRequest,
  createHttpApp,
  json,
  nativeServer,
  readBody
};

import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import { spawn, spawnSync } from "node:child_process";
import { Readable } from "node:stream";
import { DatabaseSync } from "node:sqlite";
import { openProductStore } from "../server/product/store.mjs";
import { hashPassword, verifyPassword } from "../server/product/auth.mjs";
import { provisionFirstAdmin } from "../scripts/product-admin.mjs";
const temp = fs.mkdtempSync(path.join(os.tmpdir(), "product-admin-bootstrap-"));
const password = "AdminProvisionTest2026!";
const args = (databasePath, email = "first@example.test") => ["scripts/product-admin.mjs", "bootstrap", "--database", databasePath, "--name", "First Admin", "--email", email, "--password-stdin"];
const cli = (file, email, input = password + "\n") => spawnSync(process.execPath, args(file, email), { input, encoding: "utf8" });
function noSecrets(output, hashes = []) {
  for (const secret of [password, "scrypt$", "passwordHash", "csrfToken", ...hashes]) assert(!output.includes(secret), "CLI must never print passwords, hashes or tokens");
}
try {
  const file = path.join(temp, "new.sqlite");
  const first = cli(file);
  assert.equal(first.status, 0, first.stderr); noSecrets(first.stdout + first.stderr);
  const receipt = JSON.parse(first.stdout); assert.equal(receipt.user.role, "admin"); assert.equal(receipt.user.status, "active");
  let store = openProductStore({ databasePath: file });
  const user = store.findUserById(receipt.user.id); assert(await verifyPassword(password, user.passwordHash));
  const original = { users: store.listUsers(), workspace: store.readWorkspace(), audit: store.listAudit() };
  assert.equal(original.workspace.revision, 0); assert.equal(original.audit[0].action, "bootstrap-admin"); store.close();
  const again = cli(file, "another@example.test"); assert.equal(again.status, 1); assert(again.stderr.includes("admin-exists")); noSecrets(again.stdout + again.stderr, [user.passwordHash]);
  store = openProductStore({ databasePath: file });
  assert.deepEqual({ users: store.listUsers(), workspace: store.readWorkspace(), audit: store.listAudit() }, original);
  store.updateUser(user.id, { status: "suspended" }); const suspended = store.listUsers(); store.close();
  assert.equal(cli(file, "third@example.test").status, 1);
  store = openProductStore({ databasePath: file }); assert.deepEqual(store.listUsers(), suspended); store.close();
  const withBusiness = path.join(temp, "business.sqlite");
  store = openProductStore({ databasePath: withBusiness });
  const student = store.createUser({ email: "student@example.test", name: "Student", role: "student", passwordHash: await hashPassword(password) });
  const data = store.readWorkspace().data;
  data.slots.push({ id: "paid", booked: true, lessonPrice: 73, date: "2035-01-01", start: "09:00", end: "09:30", location: "Rink", extra: { keep: [1] } });
  data.future = { unknown: [2] }; store.transaction(() => store.writeWorkspace({ expectedRevision: 0, data }));
  const before = store.readWorkspace(); store.close();
  const conflict = cli(withBusiness, "STUDENT@example.test"); assert.equal(conflict.status, 1); assert(conflict.stderr.includes("email-exists"));
  store = openProductStore({ databasePath: withBusiness }); assert.deepEqual(store.readWorkspace(), before); assert.deepEqual(store.listUsers(), [student]); assert.deepEqual(store.listAudit(), []); store.close();
  const allowed = cli(withBusiness); assert.equal(allowed.status, 0, allowed.stderr);
  store = openProductStore({ databasePath: withBusiness }); assert.deepEqual(store.readWorkspace(), before); assert.deepEqual(store.findUserById(student.id), student); assert.equal(store.listUsers().length, 2); store.close();
  for (const [name, modified, input] of [
    ["relative", ["bootstrap", "--database", "relative.sqlite", "--name", "Name", "--email", "admin@example.test", "--password-stdin"], password],
    ["missing-flag", ["bootstrap", "--database", path.join(temp, "missing.sqlite"), "--name", "Name", "--email", "admin@example.test"], password],
    ["argument-password", [...args(path.join(temp, "args.sqlite")).slice(1), "--password", password], password],
    ["invalid-email", args(path.join(temp, "email.sqlite"), "invalid").slice(1), password],
    ["short", args(path.join(temp, "short.sqlite")).slice(1), "short"],
    ["multiline", args(path.join(temp, "multi.sqlite")).slice(1), password + "\nsecond line"],
  ]) {
    const bad = spawnSync(process.execPath, ["scripts/product-admin.mjs", ...modified], { input, encoding: "utf8" });
    assert.equal(bad.status, 1, name); noSecrets(bad.stdout + bad.stderr);
  }
  await assert.rejects(provisionFirstAdmin({ databasePath: path.join(temp, "bad-name.sqlite"), name: "\0", email: "admin@example.test" }, { passwordInput: Readable.from([password]) }), { code: "invalid-name" });
  const rollbackPath = path.join(temp, "rollback.sqlite");
  openProductStore({ databasePath: rollbackPath }).close();
  const db = new DatabaseSync(rollbackPath);
  db.exec("CREATE TRIGGER refuse_admin_audit BEFORE INSERT ON audit BEGIN SELECT RAISE(ABORT,'audit fixture failure'); END"); db.close();
  const rolledBack = cli(rollbackPath); assert.equal(rolledBack.status, 1); noSecrets(rolledBack.stdout + rolledBack.stderr);
  store = openProductStore({ databasePath: rollbackPath }); assert.deepEqual(store.listUsers(), []); assert.deepEqual(store.listAudit(), []); assert.equal(store.readWorkspace().revision, 0); store.close();
  const racePath = path.join(temp, "race.sqlite");
  const run = email => new Promise((resolve, reject) => {
    const child = spawn(process.execPath, args(racePath, email)); let stdout = "", stderr = "";
    child.stdout.on("data", chunk => stdout += chunk); child.stderr.on("data", chunk => stderr += chunk);
    child.on("error", reject); child.on("exit", code => resolve({ code, stdout, stderr })); child.stdin.end(password);
  });
  const results = await Promise.all([run("race-a@example.test"), run("race-b@example.test")]);
  assert.deepEqual(results.map(result => result.code).sort(), [0, 1]);
  for (const result of results) noSecrets(result.stdout + result.stderr);
  store = openProductStore({ databasePath: racePath }); assert.equal(store.listUsers().length, 1); assert.equal(store.listAudit().length, 1); assert.equal(store.readWorkspace().revision, 0); store.close();
  console.log("Admin provisioning PASS: explicit stdin-only first administrator, repeat/inactive/email guards, input validation, credential secrecy, business preservation and two-process atomic uniqueness.");
} finally { fs.rmSync(temp, { recursive: true, force: true }); }

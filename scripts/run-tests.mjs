import { readdirSync, unlinkSync } from "node:fs";
import { buildSync } from "esbuild";
import path from "node:path";
import { spawnSync } from "node:child_process";

// Separate processes prevent DOM globals/module caches leaking between groups.
// Browser suites are an explicit opt-in and retain their own setup contracts.
const root = path.resolve(import.meta.dirname, "..");
const browser = process.argv.includes("--browser");
const files = readdirSync(path.join(root, "tests"))
  .filter((file) => !file.startsWith(".") && /\.(mjs|js|jsx)$/.test(file) && /-browser\.(?:mjs|js|jsx)$/.test(file) === browser)
  .sort();
const freshness = spawnSync(process.execPath, [path.join(root, "scripts/build-site.mjs"), "--check"], { cwd: root, stdio: "inherit" });
if (freshness.status !== 0) process.exit(1);
const failed = [];
for (const file of files) {
  console.log(`\nRunning ${file}`);
  let entry = path.join(root, "tests", file);
  let temporary;
  if (file.endsWith('.jsx')) {
    temporary = path.join(root, 'tests', `.jsx-test-${process.pid}.mjs`);
    buildSync({ entryPoints: [entry], outfile: temporary, bundle: true, platform: 'node', format: 'esm', packages: 'external' });
    entry = temporary;
  }
  let result;
  try { result = spawnSync(process.execPath, [entry], { cwd: root, stdio: "inherit" }); }
  finally { if (temporary) unlinkSync(temporary); }
  if (result.error) console.error(result.error);
  if (result.error || result.status !== 0) failed.push(file);
}
console.log(`\n${files.length - failed.length}/${files.length} groups passed.${failed.length ? ` Failed: ${failed.join(", ")}` : ""}`);
process.exitCode = failed.length ? 1 : 0;

import { readdirSync } from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";

// Separate processes prevent DOM globals/module caches leaking between groups.
// Browser suites are an explicit opt-in and retain their own setup contracts.
const root = path.resolve(import.meta.dirname, "..");
const browser = process.argv.includes("--browser");
const files = readdirSync(path.join(root, "tests"))
  .filter((file) => /\.(mjs|js)$/.test(file) && file.endsWith("-browser.mjs") === browser)
  .sort();
const failed = [];
for (const file of files) {
  console.log(`\nRunning ${file}`);
  const result = spawnSync(process.execPath, [path.join(root, "tests", file)], { cwd: root, stdio: "inherit" });
  if (result.error) console.error(result.error);
  if (result.error || result.status !== 0) failed.push(file);
}
console.log(`\n${files.length - failed.length}/${files.length} groups passed.${failed.length ? ` Failed: ${failed.join(", ")}` : ""}`);
process.exitCode = failed.length ? 1 : 0;

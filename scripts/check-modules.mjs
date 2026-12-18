import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { build, transform } from "esbuild";

const root = path.resolve(import.meta.dirname, "..");
const walk = (directory) => fs.readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
  const file = path.join(directory, entry.name);
  return entry.isDirectory() ? walk(file) : /\.(?:js|mjs|jsx)$/.test(file) ? [file] : [];
});
const files = ["js", "server", "tests", "scripts"].flatMap((directory) => walk(path.join(root, directory)));
for (const file of files) {
  if (file.endsWith(".jsx")) await transform(fs.readFileSync(file, "utf8"), { loader: "jsx" });
  else execFileSync(process.execPath, ["--check", file], { stdio: "pipe" });
}
// Bundle the actual module entries referenced by every role/auth document.
// A fixed role list misses newly added login pages and their browser imports.
const htmlFiles = (directory) => fs.readdirSync(directory, { withFileTypes: true }).flatMap(entry => {
  if (entry.name.startsWith(".") || entry.name === "node_modules") return [];
  const file = path.join(directory, entry.name);
  return entry.isDirectory() ? htmlFiles(file) : entry.name.endsWith(".html") ? [file] : [];
});
const entries = [...new Set(htmlFiles(root).flatMap(file => {
  const source = fs.readFileSync(file, "utf8");
  return [...source.matchAll(/<script\b([^>]*)>/gi)].flatMap(([, attributes]) => {
    if (!/\btype\s*=\s*["']module["']/i.test(attributes)) return [];
    const src = attributes.match(/\bsrc\s*=\s*["']([^"']+)["']/i)?.[1];
    if (!src || /^(?:[a-z]+:|\/\/)/i.test(src)) return [];
    const pathname = src.split(/[?#]/)[0];
    return [pathname.startsWith("/") ? path.join(root, pathname) : path.resolve(path.dirname(file), pathname)];
  });
}))];
// One build shares parsing/resolution across entries; each still gets a complete
// independent bundle (no code splitting). write:false keeps checks artifact-free.
if (entries.length) await build({ entryPoints: entries, outdir: path.join(root, ".module-check"), outbase: root,
  bundle: true, write: false, platform: "browser", format: "esm", logLevel: "silent" });
console.log(`Syntax checks passed (${files.length} files); entry bundling passed (${entries.length} entries).`);

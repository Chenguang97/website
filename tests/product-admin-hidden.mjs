import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { JSDOM, VirtualConsole } from "jsdom";

// Load the actual page's styles in document order: attribute-only checks missed
// shared author display rules overriding the browser's hidden presentation.
const html = fs.readFileSync("admin/index.html", "utf8");
const styled = html.replace(/<link\b[^>]*href="([^"]+)"[^>]*>/g, (tag, href) => {
  if (!tag.includes('rel="stylesheet"')) return tag;
  const file = path.resolve("admin", href.split("?")[0]);
  return `<style>${fs.readFileSync(file, "utf8")}</style>`;
}).replace(/<script\b[^>]*>[\s\S]*?<\/script>/g, "");
const errors = [];
const virtualConsole = new VirtualConsole();
virtualConsole.on("jsdomError", error => errors.push(error.message));
const dom = new JSDOM(styled, { url: "https://admin.test/admin/", virtualConsole });
try {
  const doc = dom.window.document;
  const computed = element => dom.window.getComputedStyle(element).display;
  const targets = [
    doc.getElementById("resetDemo"), doc.getElementById("adminLocalNotice"),
    doc.getElementById("adminProduct"), doc.getElementById("adminIdentityRecovery"),
    ...["adminUserList", "adminPermissionList", "adminRinkList", "adminSessionList", "adminRecordList"].map(id => doc.getElementById(id)),
    ...doc.querySelectorAll("[data-admin-form], [data-private-records], [data-retry], [data-rebase], [data-result]"),
  ];
  const rules = [];
  function collect(ruleList) {
    for (const rule of ruleList) {
      if (rule.selectorText && rule.style?.getPropertyValue("display")) rules.push(rule);
      if (rule.cssRules) collect(rule.cssRules);
    }
  }
  for (const sheet of doc.styleSheets) collect(sheet.cssRules);
  assert(targets.length > 25, "Exercise real forms, records and receipt controls");
  for (const element of targets) {
    assert(element, "Real admin visibility target exists");
    const initial = element.hidden;
    element.hidden = false;
    const visibleDisplay = computed(element);
    assert.notEqual(visibleDisplay, "none", `${element.id || element.dataset.adminForm || element.tagName} is usable when shown`);
    element.hidden = true;
    // jsdom alone does not model the browser UA/author hidden conflict reliably.
    // Inspect real authored declarations too: important hiding must beat every
    // normal button/grid display declaration, independent of selector specificity.
    const matching = rules.filter(rule => element.matches(rule.selectorText));
    assert(matching.some(rule => rule.style.getPropertyValue("display") === "none" && rule.style.getPropertyPriority("display") === "important"), "Hidden admin target needs an authoritative author-level hiding declaration");
    assert(!matching.some(rule => rule.style.getPropertyValue("display") !== "none" && rule.style.getPropertyPriority("display") === "important"), "No competing important display rule may reveal hidden admin content");
    assert.equal(computed(element), "none", `${element.id || element.dataset.adminForm || element.tagName} must hide at computed layer`);
    element.hidden = false;
    assert.equal(computed(element), visibleDisplay, "Removing hidden restores authored layout without inline overrides");
    element.hidden = initial;
  }
  // The rule must cover dynamic private content too, while remaining role-local.
  const dynamic = doc.createElement("div");
  dynamic.className = "admin-form-grid"; dynamic.hidden = true;
  doc.body.append(dynamic); assert.equal(computed(dynamic), "none");
  const localRule = [...doc.styleSheets].flatMap(sheet => [...sheet.cssRules])
    .find(rule => rule.selectorText === 'body[data-page="admin"] [hidden]');
  assert(localRule, "Explicit role-scoped visibility rule exists");
  assert.equal(dynamic.matches(localRule.selectorText), true);
  doc.body.dataset.page = "other-role";
  assert.equal(dynamic.matches(localRule.selectorText), false, "Admin override never matches another role");
  assert.deepEqual(errors, []);
  console.log(`Admin hidden cascade PASS: actual stylesheet order, ${targets.length} controls/containers, dynamic content, hide/show layout and role isolation (jsdom computed CSS, not browser layout).`);
} finally { dom.window.close(); }

import assert from "node:assert/strict";
import { JSDOM } from "jsdom";
import { ConversationEntries } from "../js/ui/conversation-view.mjs";
import { renderToStaticMarkup } from 'react-dom/server';
import { createElement } from 'react';

const renderConversationEntries = (entries) => renderToStaticMarkup(createElement(ConversationEntries, { entries }));

const message = (own, name, text) => ({ kind: "message", own, name, text, at: "2026-12-17T05:00:00Z", timeLabel: "12月17日 13:00" });
const { document } = new JSDOM("<div></div>").window;
const root = document.querySelector("div");
root.innerHTML = renderConversationEntries([
  message(false, "王教练", "第一条"),
  message(false, "王教练", "<img src=x onerror=alert(1)>"),
  message(true, "我", "我的回复"),
  { kind: "system", text: "教练 · 确认方案", timeLabel: "12月17日 13:05", className: "student-request-system-event" },
  message(false, "王教练", "系统消息后重新显示头像"),
]);

const rows = [...root.querySelectorAll(".conversation-message")];
assert.deepEqual(rows.map(row => row.classList.contains("is-own")), [false, false, true, false], "Own messages sit on the right; the other party on the left.");
assert.deepEqual(rows.map(row => Boolean(row.querySelector(".conversation-avatar"))), [true, false, false, true], "Only the first message of a run from the other party repeats its avatar; own messages show none.");
assert.deepEqual(rows.map(row => row.querySelector(".conversation-sender")?.textContent ?? null), ["王教练", null, null, "王教练"], "The sender name is shown once per run and never as a visible 「我」.");
assert.equal(rows[2].querySelector(".visually-hidden").textContent, "我：", "Screen readers still hear who sent an own message.");
assert.equal(root.querySelector("img"), null, "Message text stays escaped.");
assert(rows[1].textContent.includes("<img src=x onerror=alert(1)>"));
assert(rows.every(row => row.querySelector("time.conversation-time")), "Each message keeps its timestamp.");
const system = root.querySelector(".conversation-system-event");
assert(system.classList.contains("student-request-system-event") && system.textContent.includes("教练 · 确认方案"), "System events render centred with the caller's role class.");
console.log("conversation-view PASS: own/other sides, run-based avatar and sender, hidden own label, escaped text, centred system events.");

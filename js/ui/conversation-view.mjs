import { escapeAttribute, escapeHtml } from "./safe-html.mjs";

// Shared chat markup for both roles' negotiation conversations: own messages
// on the right without a repeated name, the other party on the left with an
// avatar, and system events centred. Each role supplies its own labels/times.

function renderTime({ at, label, title }) {
  if (!label) return "";
  return `<time class="conversation-time" datetime="${escapeAttribute(at || "")}"${title ? ` title="${escapeAttribute(title)}"` : ""}>${escapeHtml(label)}</time>`;
}

// message: { own, name, text, at, timeLabel, timeTitle }
// A message from the same sender as the previous entry is a continuation and
// does not repeat the avatar or name.
export function renderConversationMessage(message, previous) {
  const continued = previous?.kind === "message" && previous.own === message.own && previous.name === message.name;
  const name = String(message.name || "");
  const header = message.own
    ? `<span class="visually-hidden">${escapeHtml(name || "我")}：</span>`
    : continued ? `<span class="visually-hidden">${escapeHtml(name)}：</span>` : `<span class="conversation-sender">${escapeHtml(name)}</span>`;
  const avatar = !message.own && !continued ? `<span class="conversation-avatar" aria-hidden="true">${escapeHtml(name.slice(0, 1))}</span>` : "";
  return `<div class="conversation-message ${message.own ? "is-own" : "is-other"}${continued ? " is-continued" : ""}">${avatar}<div class="conversation-message-body">${header}<p class="conversation-bubble">${escapeHtml(message.text)}</p>${renderTime({ at: message.at, label: message.timeLabel, title: message.timeTitle })}</div></div>`;
}

export function renderConversationSystemEvent({ text, at, timeLabel, timeTitle, className = "" }) {
  return `<p class="conversation-system-event${className ? ` ${escapeAttribute(className)}` : ""}"><span>${renderTime({ at, label: timeLabel, title: timeTitle })}<span>${escapeHtml(text)}</span></span></p>`;
}

// entries: [{ kind: "message", ... } | { kind: "system", ... } | { kind: "raw", html }]
export function renderConversationEntries(entries) {
  let previous;
  return entries.map((entry) => {
    const html = entry.kind === "message" ? renderConversationMessage(entry, previous)
      : entry.kind === "system" ? renderConversationSystemEvent(entry) : entry.html;
    previous = entry;
    return html;
  }).join("");
}

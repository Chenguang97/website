import { activateStudentPanel, activeStudentPanel, onStudentPanelChange } from "./navigation.js";
import { storageGetItem, writeStorageItem } from "../core/storage-adapter.js";
import { studentRequestSeenStorageKey as seenStorageKey } from "../core/config.js";
import { markStudentRequestsSeen, summarizeStudentRequestAttention } from "./request-attention.mjs";

// Owns the "我的请求" tab badge, the hint above the booking calendar, and the
// per-student record of what has been viewed (rules: request-attention.mjs).
export const studentRequestsPanelId = "studentRequestsPanel";

let current = null; // { root, actorId, requests } last shown in the request workspace

function readSeenRecords() {
  try { const parsed = JSON.parse(storageGetItem(seenStorageKey) || "{}"); return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? parsed : {}; }
  catch { return {}; }
}
const readSeen = actorId => readSeenRecords()[actorId] || {};

const viewing = root => activeStudentPanel() === studentRequestsPanelId && root.visibilityState !== "hidden";

function markViewed() {
  if (!current?.actorId) return;
  const records = readSeenRecords(), next = markStudentRequestsSeen(current.requests);
  if (JSON.stringify(records[current.actorId] || {}) !== JSON.stringify(next)) writeStorageItem(seenStorageKey, JSON.stringify({ ...records, [current.actorId]: next }));
}

function paint(root) {
  const summary = current ? summarizeStudentRequestAttention(current.requests, readSeen(current.actorId)) : { open: 0, awaitingStudent: 0, unread: 0 };
  const badge = root.querySelector("[data-request-badge]");
  if (badge) {
    badge.hidden = summary.unread === 0;
    badge.textContent = summary.unread > 99 ? "99+" : String(summary.unread);
  }
  const tab = root.querySelector(`[data-student-panel="${studentRequestsPanelId}"]`);
  tab?.setAttribute("aria-label", summary.unread ? `我的请求，${summary.unread} 项未读` : "我的请求");
  const hint = root.querySelector("#studentRequestHint");
  if (hint) {
    hint.hidden = summary.open === 0;
    const label = hint.querySelector("[data-request-hint-text]");
    if (label) label.textContent = `有 ${summary.open} 个进行中的商议${summary.awaitingStudent ? `，${summary.awaitingStudent} 个等你回应` : ""}`;
  }
}

// Called with every render of the request workspace.
export function updateStudentRequestNotices(root, { actorId, requests }) {
  current = { root, actorId: actorId || "", requests: requests || [] };
  if (viewing(root)) markViewed();
  paint(root);
}

export function showStudentRequestWorkspace(root = document) {
  activateStudentPanel(studentRequestsPanelId);
  const section = root.querySelector("#studentSpecialRequests");
  section?.scrollIntoView?.({ block: "start", behavior: "smooth" });
  (root.querySelector("[data-student-request-select].is-selected") || section)?.focus({ preventScroll: true });
}

export function mountStudentRequestNotices(scope, root = document) {
  const refresh = () => { if (current?.root === root && viewing(root)) { markViewed(); paint(root); } };
  scope.add(onStudentPanelChange(refresh));
  scope.listen(root, "visibilitychange", refresh);
  scope.listen(root, "click", event => {
    if (!event.target.closest("[data-request-workspace-link]")) return;
    event.preventDefault();
    showStudentRequestWorkspace(root);
  });
  scope.add(() => { if (current?.root === root) current = null; paint(root); });
}

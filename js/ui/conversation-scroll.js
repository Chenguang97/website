// Keeps the visible negotiation conversation on its newest message. A newly
// opened conversation starts at the end, also when it was rendered while
// hidden or grows after rendering. After the reader scrolls up it stays put,
// until the reader sends a message of their own.
let active = null;
const settleMs = 600;

const ownMessageCount = (log) => log.querySelectorAll(".conversation-message.is-own").length;
const isAtEnd = (log) => log.scrollHeight - log.clientHeight - log.scrollTop < 24;

function bind(log) {
  // Without overflow (or layout) there is nothing to follow; keep scrollTop.
  const scrollToEnd = () => {
    if (log.scrollHeight > log.clientHeight) log.scrollTop = log.scrollHeight;
    if (active?.log === log) active.pinnedTop = log.scrollTop;
  };
  // Scroll events arrive a frame late, after layout may have grown again, so
  // only the reader moving up from where we pinned stops the following.
  const onScroll = () => {
    if (!active || active.log !== log || !log.clientHeight) return;
    if (isAtEnd(log)) active.following = true;
    else if (performance.now() > (active.settleUntil ?? 0) && log.scrollTop < (active.pinnedTop ?? 0) - 1) active.following = false;
    active.top = log.scrollTop;
  };
  const resize = typeof ResizeObserver === "function" ? new ResizeObserver(() => {
    if (!log.isConnected) return releaseConversationEnd();
    if (active?.following) scrollToEnd();
  }) : null;
  const mutations = resize && typeof MutationObserver === "function" ? new MutationObserver(() => {
    for (const entry of log.children) resize.observe(entry);
    if (active?.following) scrollToEnd();
  }) : null;
  resize?.observe(log);
  if (log.parentElement) resize?.observe(log.parentElement);
  for (const entry of log.children) resize?.observe(entry);
  mutations?.observe(log, { childList: true });
  // The reader's own input ends the settling window at once.
  const onInput = () => { if (active?.log === log) active.settleUntil = 0; };
  const inputs = ["wheel", "touchstart", "pointerdown", "keydown"];
  log.addEventListener("scroll", onScroll, { passive: true });
  for (const type of inputs) log.addEventListener(type, onInput, { passive: true });
  return { scrollToEnd, disconnect() {
    resize?.disconnect();
    mutations?.disconnect();
    log.removeEventListener("scroll", onScroll);
    for (const type of inputs) log.removeEventListener(type, onInput);
  } };
}

// Page teardown must call this so no observer or listener outlives the page.
export function releaseConversationEnd() {
  active?.binding.disconnect();
  active = null;
}

// Call after every render of the conversation `log` showing conversation `id`.
export function followConversation(log, id) {
  if (!log) return releaseConversationEnd();
  const ownCount = ownMessageCount(log);
  const same = active?.id === id;
  const following = !same || active.following || ownCount > active.ownCount;
  const top = same ? active.top : 0;
  const replaced = active?.log !== log;
  if (replaced) {
    active?.binding.disconnect();
    active = { log, binding: bind(log) };
  }
  Object.assign(active, { id, ownCount, following, top });
  if (following) {
    active.binding.scrollToEnd();
    // Layout keeps settling for a moment after a render (wrapping, fonts, the
    // reply box clearing, mobile toolbars). Re-pin every frame for a short
    // window; the reader's own scroll is honoured again once it ends.
    active.settleUntil = performance.now() + settleMs;
    if (typeof requestAnimationFrame === "function") {
      const settle = () => {
        if (active?.log !== log || !active.following) return;
        active.binding.scrollToEnd();
        if (performance.now() < active.settleUntil) requestAnimationFrame(settle);
      };
      requestAnimationFrame(settle);
    }
  } else if (replaced) log.scrollTop = top;
}

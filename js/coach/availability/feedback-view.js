import { renderInto, unmountFrom } from '../../ui/react.js';

// Feedback containers also receive independent controller/receipt messages.
// Reconcile their actual text before a React repeat write: a cached identical
// virtual value cannot repair a native textContent replacement by itself.
export function renderFeedbackText(container, message) {
  const text = message == null ? '' : String(message);
  if (container.textContent !== text) unmountFrom(container);
  renderInto(container, message);
}

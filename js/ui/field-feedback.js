export function renderFieldMessage(messageNode, message = "") {
  if (!messageNode) return;
  messageNode.textContent = message;
  messageNode.hidden = !message;
}

export function setFieldFeedback(input, messageNode, message = "") {
  input.setCustomValidity(message);
  input.setAttribute("aria-invalid", String(Boolean(message)));
  renderFieldMessage(messageNode, message);
}

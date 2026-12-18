import { h } from './react.js';

function ConversationTime({ at, label, title }) {
  return label ? h('time', { className: 'conversation-time', dateTime: at || '', title: title || undefined }, label) : null;
}
export function ConversationMessage({ message, previous }) {
  const continued = previous?.kind === 'message' && previous.own === message.own && previous.name === message.name;
  const name = String(message.name || '');
  return h('div', { className: `conversation-message ${message.own ? 'is-own' : 'is-other'}${continued ? ' is-continued' : ''}` },
    !message.own && !continued ? h('span', { className: 'conversation-avatar', 'aria-hidden': 'true' }, name.slice(0, 1)) : null,
    h('div', { className: 'conversation-message-body' },
      message.own || continued ? h('span', { className: 'visually-hidden' }, `${name || (message.own ? '我' : '')}：`) : h('span', { className: 'conversation-sender' }, name),
      h('p', { className: 'conversation-bubble' }, message.text),
      h(ConversationTime, { at: message.at, label: message.timeLabel, title: message.timeTitle })));
}
export function ConversationSystemEvent({ text, at, timeLabel, timeTitle, className = '' }) {
  return h('p', { className: `conversation-system-event${className ? ` ${className}` : ''}` }, h('span', null,
    h(ConversationTime, { at, label: timeLabel, title: timeTitle }), h('span', null, text)));
}
// Raw legacy HTML deliberately has no element fallback: role owners pass an
// actual React element for grouped system events instead of reparsing markup.
export function ConversationEntries({ entries }) {
  return entries.map((entry, index) => entry.kind === 'message'
    ? h(ConversationMessage, { key: index, message: entry, previous: entries[index - 1] })
    : entry.kind === 'system' ? h(ConversationSystemEvent, { ...entry, key: index }) : entry.element);
}

import { escapeHtml as h } from './safe-html.mjs';
import { formatLocationLabel } from './display.js';
import { getRinkColor, getBookedRinkColor } from './location-colors.js';

export function bookingLocationStyle(location) {
  return `--booking-location-soft:${getRinkColor(location)};--booking-location-accent:${getBookedRinkColor(location)}`;
}
export function renderBookingListTime(slot, prefix = '') {
  return `<div class="booking-list-time ${prefix ? `${prefix}-time-block` : ''}"><time class="booking-list-start ${prefix ? `${prefix}-start-time` : ''}" datetime="${h(`${slot.date}T${slot.start}`)}">${h(slot.start)}</time> <span class="booking-list-end ${prefix ? `${prefix}-end-time` : ''}">至 <time datetime="${h(`${slot.date}T${slot.end}`)}">${h(slot.end)}</time></span></div>`;
}
export function renderBookingListLocation(location, prefix = '') {
  const video = String(location).trim().toLocaleLowerCase() === 'zoom';
  const icon = video
    ? '<rect x="3.5" y="6" width="11.5" height="12" rx="2.5" stroke="currentColor" stroke-width="1.8"/><path d="m15 10 5-2.5v9L15 14" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"/>'
    : '<path d="M12 21s6-5.1 6-11a6 6 0 1 0-12 0c0 5.9 6 11 6 11Z" stroke="currentColor" stroke-width="1.8"/><circle cx="12" cy="10" r="2.2" stroke="currentColor" stroke-width="1.8"/>';
  return `<svg class="booking-list-location-icon ${prefix ? `${prefix}-location-icon ${prefix}-location-icon--${video ? 'video' : 'pin'}` : ''} booking-list-location-icon--${video ? 'video' : 'pin'}" viewBox="0 0 24 24" fill="none" aria-hidden="true" focusable="false">${icon}</svg><span>${h(formatLocationLabel(location) || '地点暂未提供')}</span>`;
}
export function renderBookingListDate(date) {
  const day = new Date(`${date}T00:00:00`);
  const label = new Intl.DateTimeFormat('zh-CN', { year: 'numeric', month: 'long', day: 'numeric' }).format(day);
  const weekday = new Intl.DateTimeFormat('zh-CN', { weekday: 'short' }).format(day);
  return `<time datetime="${h(date)}">${h(label)} · ${h(weekday)}</time>`;
}

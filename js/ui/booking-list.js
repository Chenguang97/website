import { h as element, Fragment } from './react.js';
import { formatLocationLabel } from './display.js';
import { getRinkColor, getBookedRinkColor } from './location-colors.js';

// Element APIs for migrated role renderers; legacy string APIs above remain
// until their existing consumers switch in the coordinated role migration.
export function BookingListTime({ slot, prefix = '' }) {
  return element('div', { className: `booking-list-time ${prefix ? `${prefix}-time-block` : ''}` },
    element('time', { className: `booking-list-start ${prefix ? `${prefix}-start-time` : ''}`, dateTime: `${slot.date}T${slot.start}` }, slot.start), ' ',
    element('span', { className: `booking-list-end ${prefix ? `${prefix}-end-time` : ''}` }, '至 ', element('time', { dateTime: `${slot.date}T${slot.end}` }, slot.end)));
}
export function BookingListDate({ date }) {
  const day = new Date(`${date}T00:00:00`);
  return element('time', { dateTime: date }, `${new Intl.DateTimeFormat('zh-CN', { year: 'numeric', month: 'long', day: 'numeric' }).format(day)} · ${new Intl.DateTimeFormat('zh-CN', { weekday: 'short' }).format(day)}`);
}
export function BookingListLocation({ location, prefix = '' }) {
  const video = String(location).trim().toLocaleLowerCase() === 'zoom';
  return element(Fragment, null, element('svg', { className: `booking-list-location-icon ${prefix ? `${prefix}-location-icon ${prefix}-location-icon--${video ? 'video' : 'pin'}` : ''} booking-list-location-icon--${video ? 'video' : 'pin'}`, viewBox: '0 0 24 24', fill: 'none', 'aria-hidden': 'true', focusable: 'false' },
    video ? element(Fragment, null, element('rect', { x: 3.5, y: 6, width: 11.5, height: 12, rx: 2.5, stroke: 'currentColor', strokeWidth: 1.8 }), element('path', { d: 'm15 10 5-2.5v9L15 14', stroke: 'currentColor', strokeWidth: 1.8, strokeLinejoin: 'round' }))
      : element(Fragment, null, element('path', { d: 'M12 21s6-5.1 6-11a6 6 0 1 0-12 0c0 5.9 6 11 6 11Z', stroke: 'currentColor', strokeWidth: 1.8 }), element('circle', { cx: 12, cy: 10, r: 2.2, stroke: 'currentColor', strokeWidth: 1.8 }))), element('span', null, formatLocationLabel(location) || '地点暂未提供'));
}
export function bookingLocationProperties(location) {
  return { '--booking-location-soft': getRinkColor(location), '--booking-location-accent': getBookedRinkColor(location) };
}

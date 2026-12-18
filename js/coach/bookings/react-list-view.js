import { h } from '../../ui/react.js';
import {
  BookingListDate, BookingListTime, BookingListLocation, bookingLocationProperties,
} from '../../ui/booking-list.js';
import { lessonDisplayLabel } from '../../domain/lesson-catalog.mjs';
import { minutesFromTime } from '../../core/utils-data.js';

export function BookingGroups({ model }) {
  return model.groups.map(group => h('section', {
    key: group.date,
    className: 'coach-booking-date-group',
    'data-booking-date': group.date,
  },
  h('div', { className: 'coach-booking-date-heading booking-list-date-heading' },
    h(BookingListDate, { date: group.date }),
    h('span', null, `${group.slots.length} 节`)),
  ' ', h('div', { className: 'coach-booking-date-list' },
    group.slots.map(slot => h(BookingCard, { key: slot.id, slot, model }))), ' '));
}

function changeRequestLabel(slot, request) {
  const proposal = request.proposal;
  if (proposal.date !== slot.date || proposal.start !== slot.start || proposal.end !== slot.end) return '改期商议中';
  if (proposal.location !== slot.location) return '地点修改商议中';
  if (Number(proposal.price) !== Number(slot.lessonPrice)) return '价格商议中';
  return '修改商议中';
}

function BookingCard({ slot, model }) {
  const student = slot.student || {};
  const duration = Number(slot.lessonDuration) || minutesFromTime(slot.end) - minutesFromTime(slot.start);
  const facts = model.booking(slot);
  const cancellation = facts.cancellation;
  const change = model.activeChange(slot.id);
  const hasPrice = slot.lessonPrice !== null && slot.lessonPrice !== undefined
    && slot.lessonPrice !== '' && Number.isFinite(Number(slot.lessonPrice));
  const price = hasPrice
    ? `$${Number(slot.lessonPrice).toLocaleString('en-US', { maximumFractionDigits: 2 })}`
    : '价格暂未提供';
  const tone = facts.cancelled ? 'cancelled' : facts.past ? 'ended' : 'success';
  const action = (kind, label, className) => h('button', {
    className: `coach-booking-text-action ${className}`,
    type: 'button',
    'data-action': kind,
    'data-id': slot.id,
  }, label);

  return h('article', {
    className: `coach-booking-card booking-list-card ${facts.past ? 'is-past' : ''}`,
    'data-slot-id': slot.id,
    style: bookingLocationProperties(slot.location),
  },
  h(BookingListTime, { slot, prefix: 'coach-booking' }),
  ' ', h('div', { className: 'coach-booking-info booking-list-info' },
    h('div', { className: 'coach-booking-student-line booking-list-person' },
      h('h4', null, student.name || '学生（未填写姓名）'),
      ' ', h('span', {
        className: `coach-booking-status coach-booking-status--${tone} booking-list-status`,
        'data-status-tone': tone,
      }, facts.status),
      ' ', change && h('span', { className: 'coach-booking-request-status' }, changeRequestLabel(slot, change)),
      ' ', change?.waitingFor === 'coach' && h('span', { className: 'coach-booking-request-action' }, '等我回应')),
    ' ', h('p', { className: 'coach-booking-location booking-list-location' },
      h(BookingListLocation, { location: slot.location, prefix: 'coach-booking' })),
    ' ', h('p', { className: 'coach-booking-course coach-booking-meta booking-list-course' },
      h('span', null, '课程'), lessonDisplayLabel(slot.lessonName, duration)),
    ' ', student.note && h('p', { className: 'coach-booking-note booking-list-note' },
      h('span', null, '学生备注：'), student.note)),
  ' ', h('div', { className: 'coach-booking-side booking-list-actions' },
    h('span', { className: 'coach-booking-price booking-list-price' }, price),
    ' ', action('coach-booking-details', '查看详情', 'coach-booking-details-action'),
    ' ', cancellation.allowed && action('coach-cancel-booking', '取消预约', 'coach-booking-cancel-action'),
    ' ', cancellation.reason === 'inside-policy-window'
      && h('span', { className: 'coach-cancellation-contact-note' }, '取消请联系对方')), ' ');
}

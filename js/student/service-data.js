import { productClient } from '../service/runtime.js';
import { readConfirmedServiceProjection, readServiceOwnerState } from '../core/state.js';
import { readServiceContext, coaches } from '../core/config.js';

export const isStudentService = () => readServiceContext().service;
export const studentProjection = () => readConfirmedServiceProjection();
export const studentCoach = (id) => coaches.find((coach) => coach.id === id) || { id, name: '教练资料暂不可用', subject: '' };
export function offerRows(offers) {
  const rows = new Map();
  for (const offer of offers || []) {
    const sourceSlotId = offer.sourceSlotId || offer.id;
    const id = `view-${encodeURIComponent(JSON.stringify([sourceSlotId, offer.date, offer.start, offer.location]))}`;
    if (!rows.has(id)) rows.set(id, { id, sourceSlotId, coachId: offer.coachId, date: offer.date, start: offer.start, end: offer.end, location: offer.location, booked: false, offers: [] });
    const row = rows.get(id);
    row.end = row.end > offer.end ? row.end : offer.end;
    if (!row.offers.some((item) => item.lessonId === offer.lessonId)) row.offers.push(offer);
  }
  return [...rows.values()];
}

// Only a partial, actor-bound query view is held here; complete business facts
// remain in the shared owner. A fresh complete projection invalidates this view.
export function createStudentAvailability({ client, readProjection, identityCurrent = () => true }) {
  let mounted = false, generation = 0, serial = 0, notify = () => {}, wanted = '', pending = null, partial = null, status = '';
  const keyFor = (packet, from, until) => JSON.stringify([packet?.actorId, packet?.revision, packet?.sequence, from, until]);
  const covered = (packet, from, until) => packet?.data.availabilityWindow && from >= packet.data.availabilityWindow.start && until <= packet.data.availabilityWindow.end;
  const valid = (packet, session, epoch) => mounted && epoch === generation && identityCurrent() && client.readSession() === session && readProjection()?.actorId === packet?.actorId;
  // Pure read: no request, notification, cache write, counter or pending change.
  function readView(from, until) {
    const packet = readProjection(), key = keyFor(packet, from, until);
    if (!identityCurrent()) return { rows: [], loaded: false, status: '登录状态已变化，请重新载入。' };
    if (covered(packet, from, until)) return { rows: offerRows(packet.data.availability), loaded: true, status: '' };
    if (partial?.key === key) return { rows: partial.rows, loaded: true, status: '' };
    return { rows: [], loaded: false, status: wanted === key && status || '此日期尚未加载，请刷新查询。' };
  }
  function loadWindow(from, until) {
    const packet = readProjection(), session = client.readSession(), key = keyFor(packet, from, until);
    if (wanted !== key) { wanted = key; serial++; pending = null; status = ''; }
    if (covered(packet, from, until) || partial?.key === key) { status = ''; return Promise.resolve({ ok: true }); }
    if (!mounted || !session?.user || !identityCurrent()) { status = '请登录或重新载入页面。'; return Promise.resolve({ ok: false }); }
    if (pending) return pending;
    const order = serial, epoch = generation;
    status = '正在查询可预约时间…';
    pending = client.getAvailability({ start: from, end: until }).then((receipt) => {
      if (!valid(packet, session, epoch) || order !== serial || key !== wanted) return { ok: false, ignored: true };
      pending = null;
      if (!receipt.ok) status = receipt.message;
      else if (receipt.data.revision !== readProjection().revision || readProjection().sequence !== packet.sequence) status = '资料已有更新，请刷新此日期。';
      else { partial = { key, actorId: packet.actorId, revision: packet.revision, sequence: packet.sequence, rows: offerRows(receipt.data.slots) }; status = ''; }
      notify(); return receipt;
    }).catch(() => { if (valid(packet, session, epoch) && order === serial) { pending = null; status = '查询未完成，请刷新重试。'; notify(); } return { ok: false }; });
    return pending;
  }
  return {
    readView, loadWindow,
    find(id) {
      if (!identityCurrent()) return undefined;
      const packet = readProjection();
      const currentPartial = partial?.key === wanted && partial.actorId === packet?.actorId && partial.revision === packet?.revision && partial.sequence === packet?.sequence;
      return (currentPartial ? partial.rows : offerRows(packet?.data.availability)).find((row) => row.id === id);
    },
    mount(callback) { generation++; mounted = true; notify = callback; wanted = ''; status = ''; pending = null; return () => { mounted = false; generation++; serial++; notify = () => {}; pending = null; }; },
    invalidate() { wanted = ''; serial++; pending = null; status = ''; partial = null; },
  };
}
export const studentAvailability = createStudentAvailability({ client: productClient, readProjection: studentProjection, identityCurrent: () => readServiceOwnerState().identityCurrent });

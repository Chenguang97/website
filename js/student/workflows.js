import { selectStudentServiceElements } from "../dom/student-service-elements.js";
import { productClient } from '../service/runtime.js';
import { studentProjection, studentCoach } from './service-data.js';
import { studentCommands } from './remote-actions.js';
import { openStudentDialog, closeStudentDialog } from './dialogs.js';
import { getStudentSelectedDate } from './view-state.js';
import { escapeHtml as h, escapeAttribute as a } from '../ui/safe-html.mjs';

let messageDrafts = new Map(), draftActor = null, editing = null;
export function renderStudentRecords(root = document) {
  const data = studentProjection()?.data || {};
  const actor = studentProjection()?.actorId;
  if (draftActor !== actor) { messageDrafts.clear(); draftActor = actor; }
  for (const form of root.querySelectorAll('form[data-student-request-message]')) messageDrafts.set(form.dataset.studentRequestMessage, form.elements.message.value);
  const focused = root.activeElement?.closest?.('form[data-student-request-message]')?.dataset.studentRequestMessage;
  const selection = focused ? [root.activeElement.selectionStart, root.activeElement.selectionEnd] : null;
  const requests = data.bookingRequests || [];
  const zone = productClient.readBootstrap()?.capabilities.timeZone;
  const instantLabel = (iso) => iso ? new Intl.DateTimeFormat('zh-CN', { dateStyle: 'short', timeStyle: 'short', ...(zone ? { timeZone: zone } : {}) }).format(new Date(iso)) + (zone ? ` (${zone})` : '') : '未提供';
  root.querySelector('#studentRequests').innerHTML = requests.length ? requests.map((request) => {
    const proposal = request.proposal || {}, original = data.slots?.find((slot) => slot.id === request.bookingId);
    const expired = request.status === 'expired' || Date.parse(request.expiresAt) <= Date.now();
    const negotiating = request.status === 'negotiating' && !expired;
    return `<article data-student-request="${a(request.id)}"><h4>${h(studentCoach(request.coachId).name)} · ${h(expired ? 'expired' : request.status)}</h4>
      ${request.bookingId ? `<p>原预约：${original ? `${h(original.date)} ${h(original.start)}–${h(original.end)} · $${h(original.lessonPrice)}` : '请刷新核对原预约记录'}。双方确认前保留。</p>` : ''}
      <p>版本 ${h(proposal.version)} · ${h(proposal.date)} ${h(proposal.start)}–${h(proposal.end)} · ${h(proposal.location)} · 商议价 $${h(proposal.price)}</p>
      <p>等待：${h(request.waitingFor || '无')}；已确认：${h((request.acceptedBy || []).join(', '))}；到期：${h(instantLabel(request.expiresAt))}</p>
      <div class="student-request-events">${(request.events || []).map((event) => `<p>${h(event.actorRole || '')} · ${h(event.type)} ${h(event.message || '')}</p>`).join('')}</div>
      ${negotiating ? `<button class="ghost-button" type="button" data-action="student-request-propose" data-id="${a(request.id)}">提出新版本</button>
      <button class="primary-button" type="button" data-action="student-request-accept" data-id="${a(request.id)}" data-version="${a(proposal.version)}" ${request.acceptedBy?.includes('student') ? 'disabled data-version-accepted="true"' : ''}>同意此版本</button>
      <button class="ghost-button" type="button" data-action="student-request-extend" data-id="${a(request.id)}">申请延长</button>
      <button class="danger-button" type="button" data-action="student-request-end" data-id="${a(request.id)}">结束商议</button>
      <form method="post" data-student-request-message="${a(request.id)}"><label>给对方的消息 <textarea name="message" required maxlength="4000">${h(messageDrafts.get(request.id) || "")}</textarea></label><button type="submit" class="ghost-button">发送消息</button></form>` : `<p>此商议已结束或过期，不能接受旧版本。原预约请以预约记录为准。</p>${messageDrafts.get(request.id) ? `<p>未发送的草稿（未提交）：${h(messageDrafts.get(request.id))}</p>` : ''}`}
    </article>`;
  }).join('') : '<p>暂无商议。</p>';
  if (focused) {
    const form = [...root.querySelectorAll('form[data-student-request-message]')].find((form) => form.dataset.studentRequestMessage === focused);
    if (form) { form.elements.message.focus(); form.elements.message.setSelectionRange(...selection); }
  }
  root.querySelector('#studentWaitlists').innerHTML = (data.waitlist || []).map((row) => `<article>${h(studentCoach(row.coachId).name)} · ${h(row.date)} ${h(row.start)}–${h(row.end)} · ${h(row.location || '不限地点')} · ${h(row.status)}<button class="ghost-button" type="button" data-action="student-waitlist-remove" data-id="${a(row.id)}">取消候补</button></article>`).join('') || '<p>暂无候补。</p>';
}

export function mountStudentWorkflows(scope, root = document) {
  let active = true, querySerial = 0, changing = null, changeOffers = [], multiTargets = null, batchSuccess = new Set(), batchOperations = new Map();
  const session = productClient.readSession();
  if (editing?.session === session) ({ changing, changeOffers, multiTargets, batchSuccess, batchOperations } = editing);
  scope.add(() => { active = false; querySerial++; editing = { session, changing, changeOffers, multiTargets, batchSuccess, batchOperations }; });
  const elements = selectStudentServiceElements(root);
  const $ = (id) => elements[id];
  const data = () => studentProjection()?.data || {};
  function endTime(input, value) {
    const midnight = value === '24:00'; input.type = midnight ? 'text' : 'time'; input.readOnly = midnight; input.value = value;
  }
  scope.listen(root, 'click', event => {
    const button = event.target.closest('[data-student-end-day]');
    if (!button || !['studentRequestEnd', 'studentWaitlistEnd'].includes(button.dataset.studentEndDay)) return;
    const input = $(button.dataset.studentEndDay); endTime(input, input.value === '24:00' ? '' : '24:00'); input.focus();
  });
  const coachOptions = () => Object.entries(data().coachProfiles || {}).map(([id, profile]) => new Option(profile.name || '教练', id));
  function chooseCoach(select, coachId) { select.replaceChildren(...coachOptions()); if (coachId) select.value = coachId; }
  function requestDetails(proposal) {
    const profile = data().coachProfiles?.[$('studentRequestCoach').value];
    $('studentRequestLocation').replaceChildren(...[...new Set([...(profile?.servedRinks || []), 'Zoom'])].map((value) => new Option(value, value)));
    $('studentRequestLesson').replaceChildren(...(profile?.lessonOptions || []).map((lesson) => new Option(`${lesson.name || '课程'} · ${lesson.duration} 分钟 · $${lesson.price}`, lesson.id)));
    if (proposal) { $('studentRequestLocation').value = proposal.location; $('studentRequestLesson').value = proposal.lessonId; }
    const lesson = profile?.lessonOptions?.find((lesson) => lesson.id === $('studentRequestLesson').value);
    $('studentRequestPrice').value = proposal?.price ?? proposal?.lessonPrice ?? lesson?.price ?? '';
  }
  const signature = (form) => JSON.stringify([...form.elements].filter((field) => field.matches('input, select, textarea')).map((field) => [field.id, field.value, field.checked]));
  function closeSubmitted(dialog, snapshot) { if (signature(dialog.querySelector('form')) === snapshot) closeStudentDialog(dialog); }
  function openRequest({ booking, request, targets } = {}) {
    const form = $('studentRequestForm');
    form.reset(); multiTargets = targets || null; batchSuccess = new Set(); batchOperations = new Map();
    const proposal = request?.proposal || booking;
    $('studentRequestId').value = request?.id || '';
    $('studentRequestBookingId').value = booking?.id || request?.bookingId || '';
    chooseCoach($('studentRequestCoach'), request?.coachId || booking?.coachId || targets?.[0]);
    $('studentRequestCoach').disabled = !!booking || !!request || !!targets;
    requestDetails(proposal);
    for (const id of ['studentRequestLesson', 'studentRequestPrice', 'studentRequestLocation']) { $(id).disabled = !!targets; $(id).closest('label').hidden = !!targets; }
    const batch = $('studentBatchChoices'); batch.replaceChildren(); batch.hidden = !targets;
    for (const coachId of targets || []) {
      const profile = data().coachProfiles?.[coachId];
      const group = root.createElement('fieldset'); group.dataset.batchCoach = coachId;
      const legend = root.createElement('legend'); legend.textContent = studentCoach(coachId).name; group.append(legend);
      const add = (labelText, control, name) => { const label = root.createElement('label'); label.append(root.createTextNode(labelText), control); control.dataset.batchField = name; control.required = true; group.append(label); return control; };
      const lesson = add('课程', root.createElement('select'), 'lesson');
      for (const value of profile?.lessonOptions || []) lesson.add(new Option(`${value.name || '课程'} · ${value.duration} 分钟`, value.id));
      const place = add('地点', root.createElement('select'), 'location');
      for (const location of [...new Set([...(profile?.servedRinks || []), 'Zoom'])]) place.add(new Option(location, location));
      const price = add('此版本报价', root.createElement('input'), 'price'); price.type = 'number'; price.min = '0'; price.step = '0.01'; price.value = profile?.lessonOptions?.[0]?.price ?? '';
      batch.append(group);
    }
    $('studentRequestDate').value = proposal?.date || getStudentSelectedDate();
    $('studentRequestStart').value = proposal?.start || '';
    endTime($('studentRequestEnd'), proposal?.end || '');
    $('studentRequestTitle').textContent = request ? '提出商议新版本' : targets ? `分别向 ${targets.length} 位教练提出商议` : '发起商议';
    openStudentDialog($('studentRequestDialog'));
  }
  async function queryChanges() {
    const epoch = ++querySerial, packet = studentProjection(), original = changing;
    if (!original || !active) return;
    changeOffers = []; $('studentChangeOffer').replaceChildren();
    $('studentChangeMessage').textContent = '正在查询…';
    const receipt = await productClient.getAvailability({ coachId: original.coachId, date: $('studentChangeDate').value });
    if (!active || epoch !== querySerial || original !== changing || session !== productClient.readSession() || packet.actorId !== studentProjection()?.actorId) return;
    if (!receipt.ok || receipt.data.revision !== studentProjection().revision || packet.sequence !== studentProjection().sequence) { $('studentChangeMessage').textContent = receipt.message || '资料有更新，请重新查询。'; return; }
    changeOffers = receipt.data.slots;
    $('studentChangeOffer').replaceChildren(...changeOffers.map((offer, index) => new Option(`${offer.start}–${offer.end} · ${offer.location} · ${offer.lessonName} · $${offer.price}`, String(index))));
    $('studentChangeMessage').textContent = changeOffers.length ? '仅显示服务器确认的开放选项。当前预约占用期间不提供重叠选项。' : '没有符合条件的开放课程。可换日期查询，或发起商议。';
  }
  function openWaitlist() {
    $('studentWaitlistForm').reset(); endTime($('studentWaitlistEnd'), ''); chooseCoach($('studentWaitlistCoach'));
    $('studentWaitlistDate').value = getStudentSelectedDate();
    const locations = (data().rinks || []).map((rink) => rink.name).concat('Zoom');
    $('studentWaitlistLocation').replaceChildren(new Option('不限地点', ''), ...locations.map((name) => new Option(name, name)));
    openStudentDialog($('studentWaitlistDialog'));
  }
  scope.listen(root, 'click', (event) => {
    const button = event.target.closest('button[data-action]'); if (!button) return;
    const { action, id } = button.dataset;
    if (action === 'student-reschedule') {
      changing = data().slots?.find((slot) => slot.id === id && slot.student); if (!changing) return;
      $('studentChangeForm').reset(); changeOffers = []; $('studentChangeOffer').replaceChildren(); $('studentChangeDate').value = changing.date;
      openStudentDialog($('studentChangeDialog')); void queryChanges();
    } else if (action === 'new-student-request') openRequest();
    else if (action === 'student-negotiate') openRequest({ booking: data().slots?.find((slot) => slot.id === id) });
    else if (action === 'student-request-propose') openRequest({ request: data().bookingRequests?.find((request) => request.id === id) });
    else if (action === 'student-request-accept') void studentCommands.run('accept-request', { requestId: id, proposalVersion: Number(button.dataset.version) });
    else if (action === 'student-request-end' || action === 'student-request-extend') void studentCommands.run(action === 'student-request-end' ? 'end-request' : 'extend-request', { requestId: id });
    else if (action === 'subscribe-opening') openWaitlist();
    else if (action === 'student-waitlist-remove') void studentCommands.run('waitlist-unsubscribe', { id });
    else if (action === 'send-multi-coach-request') {
      const targets = [...root.querySelectorAll('#multiCoachRequestTargets option:checked')].map((option) => option.value);
      if (!targets.length) { $('studentServiceMessage').textContent = '请选择至少一位教练。'; return; }
      openRequest({ targets });
    }
  });
  scope.listen($('studentChangeDate'), 'change', () => { querySerial++; changeOffers = []; $('studentChangeOffer').replaceChildren(); $('studentChangeMessage').textContent = '日期已改变，请重新查询开放课程。'; });
  scope.listen($('studentChangeSearch'), 'click', () => { void queryChanges(); });
  scope.listen($('studentChangeForm'), 'submit', (event) => {
    event.preventDefault(); const offer = changeOffers[Number($('studentChangeOffer').value)];
    if (!offer || !changing || !$('studentChangeForm').reportValidity()) return;
    const submitted = signature($('studentChangeForm'));
    const payload = { bookingId: changing.id, slotId: offer.sourceSlotId || offer.id, lessonId: offer.lessonId, start: offer.start, location: offer.location };
    void studentCommands.run('modify-booking', payload, () => closeSubmitted($('studentChangeDialog'), submitted));
  });
  scope.listen($('studentRequestCoach'), 'change', () => requestDetails());
  scope.listen($('studentRequestLesson'), 'change', () => {
    const lesson = data().coachProfiles?.[$('studentRequestCoach').value]?.lessonOptions?.find((lesson) => lesson.id === $('studentRequestLesson').value);
    $('studentRequestPrice').value = lesson?.price ?? '';
  });
  scope.listen($('studentRequestForm'), 'submit', async (event) => {
    event.preventDefault(); if (!$('studentRequestForm').reportValidity() || studentCommands.read().blocked) return;
    const proposal = { date: $('studentRequestDate').value, start: $('studentRequestStart').value, end: $('studentRequestEnd').value, location: $('studentRequestLocation').value, lessonId: $('studentRequestLesson').value, price: Number($('studentRequestPrice').value) };
    const submitted = signature($('studentRequestForm'));
    const requestId = $('studentRequestId').value, bookingId = $('studentRequestBookingId').value, message = $('studentRequestMessage').value;
    if (requestId) { void studentCommands.run('propose-request', { requestId, proposal }, () => closeSubmitted($('studentRequestDialog'), submitted)); return; }
    const batch = multiTargets ? [...$('studentBatchChoices').querySelectorAll('[data-batch-coach]')].map((group) => ({ coachId: group.dataset.batchCoach, proposal: { ...proposal, lessonId: group.querySelector('[data-batch-field="lesson"]').value, location: group.querySelector('[data-batch-field="location"]').value, price: Number(group.querySelector('[data-batch-field="price"]').value) } })) : [{ coachId: $('studentRequestCoach').value, proposal }];
    // Capture every chosen coach/course/price before the first await. Each party
    // receives a separate explicit proposal; no catalog substitution or bulk claim.
    for (const item of batch) {
      const { coachId } = item;
      const confirmed = studentCommands.read().confirmed;
      const recordedCommandId = batchOperations.get(coachId);
      if (typeof recordedCommandId === 'string' && recordedCommandId.length > 0 && confirmed?.operation?.command.id === recordedCommandId) batchSuccess.add(coachId);
      if (batchSuccess.has(coachId)) continue;
      const receipt = await studentCommands.run('create-request', { coachId, ...(bookingId ? { bookingId } : {}), proposal: item.proposal, ...(message ? { message } : {}) });
      if (receipt?.operation) batchOperations.set(coachId, receipt.operation.command.id);
      if (receipt?.ok && receipt.applied) batchSuccess.add(coachId);
      if (!active) return;
      const line = root.createElement('p'); line.textContent = `${studentCoach(coachId).name}：${receipt?.ok ? '商议已保存' : '未确认，请处理上方操作结果'}`; $('studentBatchResults').append(line);
      if (!receipt?.ok || !receipt.applied) break;
    }
    if (!studentCommands.read().blocked) closeSubmitted($('studentRequestDialog'), submitted);
  });
  scope.listen(root, 'submit', (event) => {
    const form = event.target.closest('form[data-student-request-message]'); if (!form) return;
    event.preventDefault(); const input = form.elements.message, message = input.value;
    void studentCommands.run('message-request', { requestId: form.dataset.studentRequestMessage, message }, () => {
      const current = [...root.querySelectorAll('form[data-student-request-message]')].find((item) => item.dataset.studentRequestMessage === form.dataset.studentRequestMessage)?.elements.message;
      if (current?.value === message) { current.value = ''; messageDrafts.delete(form.dataset.studentRequestMessage); }
    });
  });
  scope.listen($('studentWaitlistForm'), 'submit', (event) => {
    event.preventDefault(); if (!$('studentWaitlistForm').reportValidity()) return;
    const submitted = signature($('studentWaitlistForm'));
    const payload = { coachId: $('studentWaitlistCoach').value, date: $('studentWaitlistDate').value, start: $('studentWaitlistStart').value, end: $('studentWaitlistEnd').value };
    if ($('studentWaitlistLocation').value) payload.location = $('studentWaitlistLocation').value;
    void studentCommands.run('waitlist-subscribe', payload, () => closeSubmitted($('studentWaitlistDialog'), submitted));
  });
  renderStudentRecords(root);
  return { render: () => renderStudentRecords(root) };
}

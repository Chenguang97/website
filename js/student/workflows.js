import { lessonDisplayLabel, lessonDisplayName } from '../domain/lesson-catalog.mjs';
import { canAcceptBookingRequest } from "../domain/booking-requests.mjs";
import { requestReceiptMessage } from "./workflow-view.mjs";
import { confirmEndNegotiation } from '../ui/confirm-dialog.js';
import { orderStudentRequests, renderStudentRequestWorkspace, renderStudentRequestFeedback } from './request-workspace-view.mjs';
import { selectStudentServiceElements } from "../dom/student-service-elements.js";
import { productClient } from '../service/runtime.js';
import { studentProjection, studentCoach, studentAvailability } from './service-data.js';
import { findDirectBookingOffer, bookingNoteMaxLength } from './direct-booking-match.mjs';
import { openDirectBookingDialog } from './booking-actions.js';
import { studentCommands } from './remote-actions.js';
import { openStudentDialog, closeStudentDialog } from './dialogs.js';
import { activateStudentPanel } from "./navigation.js";
import { readAppliedStudentFilters, readDraftStudentFilters } from "./filter-controls.js";
import { getStudentSelectedDate } from './view-state.js';
import { todayIso } from '../core/utils-data.js';
import { escapeHtml as h, escapeAttribute as a } from '../ui/safe-html.mjs';
import { renderEndTimeSelect } from '../ui/end-time-select.js';
import { followConversation, releaseConversationEnd } from '../ui/conversation-scroll.js';

let messageDrafts = new Map(), draftActor = null, editing = null, selectedRequestId = null;
export function renderStudentRecords(root = document, { packet = studentProjection(), commandState = studentCommands.read() } = {}) {
  const data = packet?.data || {};
  const focused = root.activeElement?.closest?.('form[data-student-request-message]')?.dataset.studentRequestMessage;
  const selection = focused ? [root.activeElement.selectionStart, root.activeElement.selectionEnd] : null;
  const requests = data.bookingRequests || [];
  const zone = productClient.readBootstrap()?.capabilities.timeZone;
  const instantLabel = (iso, compact = false) => iso ? new Intl.DateTimeFormat('zh-CN', { ...(compact ? { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' } : { dateStyle: 'short', timeStyle: 'short' }), ...(zone ? { timeZone: zone } : {}) }).format(new Date(iso)) + (!compact && zone ? ` (${zone})` : '') : '未提供';
  if (!requests.some(request => request.id === selectedRequestId)) {
    const { open, history } = orderStudentRequests(requests);
    selectedRequestId = (open[0] || history[0])?.id || null;
  }
  // The history disclosure's open state lives in the DOM; carry it across
  // re-renders. It also opens when the selected request newly enters history.
  const previousHistory = root.querySelector('[data-student-request-history]');
  const historyOpen = Boolean(previousHistory?.open);
  const selectedWasInHistory = previousHistory?.querySelector('.is-selected')?.dataset.studentRequestSelect === selectedRequestId;
  root.querySelector('#studentRequests').innerHTML = renderStudentRequestWorkspace({ requests, selectedId: selectedRequestId, data, coachName: id => studentCoach(id).name, instantLabel, drafts: messageDrafts, blocked: commandState.blocked, historyOpen, selectedWasInHistory });
  root.querySelector('#studentRequestFeedback').innerHTML = renderStudentRequestFeedback(commandState);
  followConversation(root.querySelector('.student-request-events'), selectedRequestId);
  if (focused) {
    const form = [...root.querySelectorAll('form[data-student-request-message]')].find((form) => form.dataset.studentRequestMessage === focused);
    if (form) { form.elements.message.focus(); form.elements.message.setSelectionRange(...selection); }
  }
  root.querySelector('#studentWaitlists').innerHTML = (data.waitlist || []).map((row) => `<article>${h(studentCoach(row.coachId).name)} · ${h(row.date)} ${h(row.start)}–${h(row.end)} · ${h(row.location || '不限地点')} · ${h(({ waiting: '候补中', active: '候补中', subscribed: '候补中', cancelled: '已取消', ended: '已结束' })[row.status] || '候补记录')}<button class="ghost-button" type="button" data-action="student-waitlist-remove" data-id="${a(row.id)}">取消候补</button></article>`).join('') || '<p>暂无候补。</p>';
}

export function mountStudentWorkflows(scope, root = document, { commands = studentCommands, projection = studentProjection, demo = false } = {}) {
  let active = true, querySerial = 0, changing = null, changeOffers = [], multiTargets = null, batchSuccess = new Set(), batchOperations = new Map(), batchReceipts = new Map(), formBaselines = new Map();
  const session = productClient.readSession(), actor = projection()?.actorId;
  const syncDraftActor = () => { const actor = projection()?.actorId; if (draftActor !== actor) { messageDrafts.clear(); selectedRequestId = null; draftActor = actor; } };
  syncDraftActor();
  if (editing?.session === session) ({ changing, changeOffers, multiTargets, batchSuccess, batchOperations, batchReceipts, formBaselines } = editing);
  scope.add(releaseConversationEnd);
  scope.add(() => { active = false; querySerial++; editing = { session, changing, changeOffers, multiTargets, batchSuccess, batchOperations, batchReceipts, formBaselines }; });
  const elements = selectStudentServiceElements(root);
  const $ = (id) => elements[id];
  const data = () => projection()?.data || {};
  const requestEntry = root.querySelector('#studentRequestEntry');
  const requestStart = requestEntry?.querySelector('[data-action="new-student-request"]');
  if (requestStart) { requestStart.hidden = false; scope.add(() => { requestStart.hidden = true; }); }
  function showRequestResults() {
    activateStudentPanel('studentBookPanel');
    const section = root.querySelector('#studentSpecialRequests');
    section?.scrollIntoView({ block: 'start', behavior: 'smooth' });
    (root.querySelector('[data-student-request-select].is-selected') || section)?.focus({ preventScroll: true });
  }
  function finishRequestSubmission(snapshot) {
    if (!active || signature($('studentRequestForm')) !== snapshot) return;
    closeStudentDialog($('studentRequestDialog'));
    showRequestResults();
  }
  const endFields = { studentRequestStart: 'studentRequestEnd', studentWaitlistStart: 'studentWaitlistEnd' };
  const endTime = (startId, value) => renderEndTimeSelect($(endFields[startId]), $(startId).value, value);
  scope.listen(root, 'change', event => { if (endFields[event.target.id]) endTime(event.target.id); });
  const coachOptions = () => Object.entries(data().coachProfiles || {}).map(([id, profile]) => new Option(profile.name || '教练', id));
  function chooseCoach(select, coachId, { placeholder = false } = {}) {
    select.replaceChildren(...(placeholder ? [new Option('请选择教练', '', true, true)] : []), ...coachOptions());
    if (coachId) select.value = coachId;
  }
  function requestDetails(proposal) {
    const profile = data().coachProfiles?.[$('studentRequestCoach').value];
    $('studentRequestLocation').replaceChildren(...[...new Set([...(profile?.servedRinks || []), 'Zoom'])].map((value) => new Option(value, value)));
    $('studentRequestLesson').replaceChildren(...(profile?.lessonOptions || []).map((lesson) => new Option(`${lessonDisplayLabel(lesson.name, lesson.duration, '课程')} · $${lesson.price}`, lesson.id)));
    if (proposal) { $('studentRequestLocation').value = proposal.location; $('studentRequestLesson').value = proposal.lessonId; }
    const lesson = profile?.lessonOptions?.find((lesson) => lesson.id === $('studentRequestLesson').value);
    $('studentRequestPrice').value = proposal?.price ?? proposal?.lessonPrice ?? lesson?.price ?? '';
  }
  const signature = (form) => JSON.stringify([...form.elements].filter((field) => field.matches('input, select, textarea')).map((field) => [field.id, field.value, field.checked]));
  function closeSubmitted(dialog, snapshot) { if (signature(dialog.querySelector('form')) === snapshot) closeStudentDialog(dialog); }
  function openRequest({ booking, request, targets } = {}) {
    if (commands.read().blocked) {
      $('studentServiceMessage').textContent = '请先刷新或重试原请求，核对上一笔操作后再发起新的商议。';
      if (batchOperations.size) openStudentDialog($('studentRequestDialog'));
      return;
    }
    const form = $('studentRequestForm');
    form.reset(); multiTargets = targets || null; batchSuccess = new Set(); batchOperations = new Map(); batchReceipts = new Map();
    $('studentBatchResults').replaceChildren();
    const proposal = request?.proposal || booking;
    $('studentRequestId').value = request?.id || '';
    $('studentRequestBookingId').value = booking?.id || request?.bookingId || '';
    const selectedCoaches = (readAppliedStudentFilters() || readDraftStudentFilters()).coaches;
    const filteredCoach = selectedCoaches.size === 1 ? [...selectedCoaches][0] : '';
    chooseCoach($('studentRequestCoach'), request?.coachId || booking?.coachId || targets?.[0] || filteredCoach, { placeholder: !booking && !request && !targets && !filteredCoach });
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
      for (const value of profile?.lessonOptions || []) lesson.add(new Option(lessonDisplayLabel(value.name, value.duration, '课程'), value.id));
      const place = add('地点', root.createElement('select'), 'location');
      for (const location of [...new Set([...(profile?.servedRinks || []), 'Zoom'])]) place.add(new Option(location, location));
      const price = add('此版本报价', root.createElement('input'), 'price'); price.type = 'number'; price.min = '0'; price.step = '0.01'; price.value = profile?.lessonOptions?.[0]?.price ?? '';
      batch.append(group);
    }
    $('studentRequestDate').value = proposal?.date || getStudentSelectedDate();
    $('studentRequestStart').value = proposal?.start || '';
    endTime('studentRequestStart', proposal?.end || '');
    $('studentRequestMessage').disabled = !!request;
    $('studentRequestMessage').closest('label').hidden = !!request;
    $('studentRequestTitle').textContent = request ? '提出商议新版本' : targets ? `分别向 ${targets.length} 位教练提出商议` : booking ? '申请调整预约' : '申请特殊约课';
    formBaselines.set('studentRequestForm', signature(form));
    openStudentDialog($('studentRequestDialog'));
  }
  async function queryChanges() {
    const epoch = ++querySerial, packet = projection(), original = changing;
    if (!original || !active) return;
    changeOffers = []; $('studentChangeOffer').replaceChildren();
    $('studentChangeMessage').textContent = '正在查询…';
    const receipt = await productClient.getAvailability({ coachId: original.coachId, date: $('studentChangeDate').value });
    if (!active || epoch !== querySerial || original !== changing || session !== productClient.readSession() || packet.actorId !== projection()?.actorId) return;
    if (!receipt.ok || receipt.data.revision !== projection().revision || packet.sequence !== projection().sequence) { $('studentChangeMessage').textContent = receipt.message || '资料有更新，请重新查询。'; return; }
    const pristine = formBaselines.get('studentChangeForm') === signature($('studentChangeForm'));
    changeOffers = receipt.data.slots;
    $('studentChangeOffer').replaceChildren(...changeOffers.map((offer, index) => new Option(`${offer.start}–${offer.end} · ${offer.location} · ${lessonDisplayName(offer.lessonName, '课程')} · $${offer.price}`, String(index))));
    if (pristine) formBaselines.set('studentChangeForm', signature($('studentChangeForm')));
    $('studentChangeMessage').textContent = changeOffers.length ? '仅显示服务器确认的开放选项。当前预约占用期间不提供重叠选项。' : '没有符合条件的开放课程。可换日期查询，或发起商议。';
  }
  function openWaitlist() {
    $('studentWaitlistForm').reset(); endTime('studentWaitlistStart', ''); chooseCoach($('studentWaitlistCoach'));
    // Past dates are rejected by the server; never offer them.
    $('studentWaitlistDate').min = todayIso();
    $('studentWaitlistDate').value = getStudentSelectedDate() < todayIso() ? todayIso() : getStudentSelectedDate();
    const locations = (data().rinks || []).map((rink) => rink.name).concat('Zoom');
    $('studentWaitlistLocation').replaceChildren(new Option('不限地点', ''), ...locations.map((name) => new Option(name, name)));
    formBaselines.set('studentWaitlistForm', signature($('studentWaitlistForm')));
    openStudentDialog($('studentWaitlistDialog'));
  }
  scope.listen(root, 'click', (event) => {
    const record = event.target.closest('[data-student-request-select]');
    if (record) {
      captureDrafts(); selectedRequestId = record.dataset.studentRequestSelect;
      renderStudentRecords(root, { packet: projection(), commandState: commands.read() });
      [...root.querySelectorAll('[data-student-request-select]')].find(item => item.dataset.studentRequestSelect === selectedRequestId)?.focus({ preventScroll: true });
      return;
    }
    const button = event.target.closest('button[data-action]'); if (!button) return;
    const { action, id } = button.dataset;
    if (demo && ['student-reschedule', 'subscribe-opening', 'student-waitlist-remove', 'send-multi-coach-request'].includes(action)) return;
    if (action === 'student-reschedule') {
      changing = data().slots?.find((slot) => slot.id === id && slot.student); if (!changing) return;
      $('studentChangeForm').reset(); changeOffers = []; $('studentChangeOffer').replaceChildren(); $('studentChangeDate').value = changing.date; $('studentChangeDate').min = todayIso();
      formBaselines.set('studentChangeForm', signature($('studentChangeForm')));
      openStudentDialog($('studentChangeDialog')); void queryChanges();
    } else if (action === 'new-student-request') openRequest();
    else if (action === 'student-request-results') showRequestResults();
    else if (action === 'student-negotiate') {
      const booking = data().slots?.find(slot => slot.id === id && slot.booked && slot.student && !['Cancelled', 'Canceled'].includes(slot.status));
      if (booking) openRequest({ booking });
    }
    else if (action === 'student-request-propose') openRequest({ request: data().bookingRequests?.find((request) => request.id === id) });
    else if (action === 'student-request-accept') {
      const request = data().bookingRequests?.find(request => request.id === id);
      if (request && canAcceptBookingRequest(request, 'student')) void commands.run('accept-request', { requestId: id, proposalVersion: Number(button.dataset.version) });
    }
    else if (action === 'student-request-end') void confirmEndNegotiation({ doc: root.ownerDocument || root }).then(confirmed => { if (confirmed && active) void commands.run('end-request', { requestId: id }); });
    else if (action === 'student-request-extend') void commands.run('extend-request', { requestId: id });
    else if (action === 'subscribe-opening') openWaitlist();
    else if (action === 'student-waitlist-remove') void commands.run('waitlist-unsubscribe', { id });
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
    void commands.run('modify-booking', payload, () => closeSubmitted($('studentChangeDialog'), submitted));
  });
  scope.listen($('studentRequestCoach'), 'change', () => requestDetails());
  scope.listen($('studentRequestLesson'), 'change', () => {
    const lesson = data().coachProfiles?.[$('studentRequestCoach').value]?.lessonOptions?.find((lesson) => lesson.id === $('studentRequestLesson').value);
    $('studentRequestPrice').value = lesson?.price ?? '';
  });
  // Special-request intelligence: before a new single-coach special request is
  // sent, an identical open offer (same price) is offered for direct booking.
  let directOffer = null, directCheck = 0;
  function readRequestProposal() {
    return { date: $('studentRequestDate').value, start: $('studentRequestStart').value, end: $('studentRequestEnd').value, location: $('studentRequestLocation').value, lessonId: $('studentRequestLesson').value, price: Number($('studentRequestPrice').value) };
  }
  // Loaded availability answers synchronously; only an unloaded date asks the server.
  function localDirectOffer(proposal) {
    const coachId = $('studentRequestCoach').value, view = studentAvailability.readView(proposal.date, proposal.date);
    return view.loaded ? { offer: findDirectBookingOffer(view.rows.filter(row => row.coachId === coachId).flatMap(row => row.offers), { ...proposal, coachId }) } : null;
  }
  async function remoteDirectOffer(proposal) {
    const coachId = $('studentRequestCoach').value, wanted = { ...proposal, coachId };
    try {
      const receipt = await productClient.getAvailability({ coachId, date: proposal.date, lessonId: proposal.lessonId, location: proposal.location });
      return receipt?.ok ? findDirectBookingOffer(receipt.data?.slots, wanted) : null;
    } catch { return null; }
  }
  function showDirectBooking(offer, snapshot) {
    directOffer = { offer, snapshot };
    $('studentDirectBookingSummary').textContent = `${studentCoach(offer.coachId).name} · ${lessonDisplayName(offer.lessonName, '课程')} · ${offer.date} ${offer.start}–${offer.end} · ${offer.location} · $${offer.price}`;
    const note = $('studentRequestMessage').value.trim(), tooLong = note.length > bookingNoteMaxLength;
    $('studentDirectBookingNote').hidden = !note;
    $('studentDirectBookingNote').textContent = tooLong
      ? `需求说明有 ${note.length} 字，预约备注最多 ${bookingNoteMaxLength} 字。请先关闭此窗口缩短需求说明，再直接预约；也可以继续提交特殊请求。`
      : '已填写的需求说明会作为预约备注一起带入。';
    $('studentDirectBookingNote').classList.toggle('error', tooLong);
    $('studentDirectBookingConfirm').disabled = tooLong;
    openStudentDialog($('studentDirectBookingDialog'));
  }
  scope.listen($('studentDirectBookingDialog'), 'close', () => { directOffer = null; });
  scope.listen($('studentDirectBookingConfirm'), 'click', () => {
    const current = directOffer; if (!current) return;
    const note = $('studentRequestMessage').value.trim();
    if (note.length > bookingNoteMaxLength) return;
    closeStudentDialog($('studentDirectBookingDialog'));
    closeStudentDialog($('studentRequestDialog'));
    openDirectBookingDialog(current.offer, { note, onCancel: () => { if (active) openStudentDialog($('studentRequestDialog')); } });
  });
  scope.listen($('studentDirectBookingContinue'), 'click', () => {
    const current = directOffer; if (!current) return;
    closeStudentDialog($('studentDirectBookingDialog'));
    if (active && signature($('studentRequestForm')) === current.snapshot && !commands.read().blocked) void submitRequest(readRequestProposal());
  });
  scope.listen($('studentRequestForm'), 'submit', async (event) => {
    event.preventDefault(); if (!$('studentRequestForm').reportValidity() || commands.read().blocked) return;
    const proposal = readRequestProposal();
    if (!demo && !multiTargets && !$('studentRequestId').value && !$('studentRequestBookingId').value) {
      const snapshot = signature($('studentRequestForm')), check = ++directCheck, local = localDirectOffer(proposal);
      const offer = local ? local.offer : await remoteDirectOffer(proposal);
      if (!active || check !== directCheck || signature($('studentRequestForm')) !== snapshot || !$('studentRequestDialog').open) return;
      if (offer) { showDirectBooking(offer, snapshot); return; }
    }
    await submitRequest(proposal);
  });
  async function submitRequest(proposal) {
    const submitted = signature($('studentRequestForm'));
    const requestId = $('studentRequestId').value, bookingId = $('studentRequestBookingId').value, message = $('studentRequestMessage').value;
    if (requestId) { void commands.run('propose-request', { requestId, proposal }, () => finishRequestSubmission(submitted)); return; }
    const batch = multiTargets ? [...$('studentBatchChoices').querySelectorAll('[data-batch-coach]')].map((group) => ({ coachId: group.dataset.batchCoach, proposal: { ...proposal, lessonId: group.querySelector('[data-batch-field="lesson"]').value, location: group.querySelector('[data-batch-field="location"]').value, price: Number(group.querySelector('[data-batch-field="price"]').value) } })) : [{ coachId: $('studentRequestCoach').value, proposal }];
    // Capture every chosen coach/course/price before the first await. Each party
    // receives a separate explicit proposal; no catalog substitution or bulk claim.
    for (const item of batch) {
      const { coachId } = item;
      const confirmed = commands.read().confirmed;
      const recordedCommandId = batchOperations.get(coachId);
      if (typeof recordedCommandId === 'string' && recordedCommandId.length > 0 && confirmed?.operation?.command.id === recordedCommandId) batchSuccess.add(coachId);
      if (batchSuccess.has(coachId)) continue;
      const receipt = await commands.run('create-request', { coachId, ...(bookingId ? { bookingId } : {}), proposal: item.proposal, ...(message ? { message } : {}) }, () => {
        const createdId = commands.read().confirmed?.data?.result?.requestId;
        if (!data().bookingRequests?.some(request => request.id === createdId)) return;
        captureDrafts(); selectedRequestId = createdId;
        renderStudentRecords(root, { packet: projection(), commandState: commands.read() });
        if (!multiTargets) finishRequestSubmission(submitted);
      });
      if (receipt?.operation) batchOperations.set(coachId, receipt.operation.command.id);
      if (receipt?.ok && receipt.applied) batchSuccess.add(coachId);
      batchReceipts.set(coachId, receipt);
      if (!active) return;
      renderBatchResults();
      if (!receipt?.ok || !receipt.applied) break;
    }
    if (!commands.read().blocked) closeSubmitted($('studentRequestDialog'), submitted);
  }
  scope.listen(root, 'input', event => {
    const form = event.target.closest('form[data-student-request-message]');
    if (form && event.target.name === 'message') messageDrafts.set(form.dataset.studentRequestMessage, event.target.value);
  });
  scope.listen(root, 'submit', (event) => {
    const form = event.target.closest('form[data-student-request-message]'); if (!form) return;
    event.preventDefault(); const input = form.elements.message, message = input.value, requestId = form.dataset.studentRequestMessage;
    void commands.run('message-request', { requestId, message }, () => {
      const current = [...root.querySelectorAll('form[data-student-request-message]')].find((item) => item.dataset.studentRequestMessage === form.dataset.studentRequestMessage)?.elements.message;
      if (current?.value === message) current.value = '';
      if (messageDrafts.get(requestId) === message) messageDrafts.delete(requestId);
    });
  });
  scope.listen($('studentWaitlistForm'), 'submit', (event) => {
    event.preventDefault(); if (!$('studentWaitlistForm').reportValidity()) return;
    const submitted = signature($('studentWaitlistForm'));
    const payload = { coachId: $('studentWaitlistCoach').value, date: $('studentWaitlistDate').value, start: $('studentWaitlistStart').value, end: $('studentWaitlistEnd').value };
    if ($('studentWaitlistLocation').value) payload.location = $('studentWaitlistLocation').value;
    void commands.run('waitlist-subscribe', payload, () => closeSubmitted($('studentWaitlistDialog'), submitted));
  });
  function renderBatchResults() {
    const current = commands.read();
    const targets = multiTargets || [...batchReceipts.keys()];
    $('studentBatchResults').replaceChildren(...targets.map(coachId => {
      const id = batchOperations.get(coachId);
      const receipt = id && current.confirmed?.operation?.command.id === id ? current.confirmed : id && current.last?.operation?.command.id === id ? current.last : batchReceipts.get(coachId);
      const line = root.createElement('p'); line.dataset.batchCoachResult = coachId;
      line.textContent = `${studentCoach(coachId).name}：${requestReceiptMessage(receipt)}`; return line;
    }));
  }
  function renderTargets() {
    const control = root.querySelector('#multiCoachRequestTargets'); if (!control) return;
    const choices = Object.entries(data().coachProfiles || {}).map(([id, profile]) => [id, profile.name || '教练']);
    if (JSON.stringify([...control.options].map(option => [option.value, option.textContent])) === JSON.stringify(choices)) return;
    const selected = new Set([...control.selectedOptions].map(option => option.value));
    control.replaceChildren(...choices.map(([id, name]) => { const option = new Option(name, id); option.selected = selected.has(id); return option; }));
    const picker = root.querySelector('#studentRequestTargetChoices');
    if (picker) picker.replaceChildren(...[...control.options].map(option => {
      const label = root.createElement('label'), input = root.createElement('input');
      input.type = 'checkbox'; input.value = option.value; input.checked = option.selected; input.dataset.requestTarget = '';
      label.append(input, root.createTextNode(option.textContent)); return label;
    }));
  }
  scope.listen(root.querySelector('#studentRequestTargetChoices'), 'change', event => {
    const input = event.target.closest('[data-request-target]'); if (!input) return;
    const option = [...root.querySelector('#multiCoachRequestTargets').options].find(option => option.value === input.value);
    if (option) option.selected = input.checked;
  });
  // Explicit projection boundary: capture native edits (including writes that
  // did not dispatch input) before the controller replaces record DOM.
  function captureDrafts() {
    if (!active || productClient.readSession() !== session) return;
    if (actor !== projection()?.actorId) {
      if (draftActor === actor) messageDrafts.clear();
      return;
    }
    if (draftActor !== actor) return;
    for (const form of root.querySelectorAll('form[data-student-request-message]')) messageDrafts.set(form.dataset.studentRequestMessage, form.elements.message.value);
  }
  const render = () => { syncDraftActor(); renderStudentRecords(root, { packet: projection(), commandState: commands.read() }); renderBatchResults(); renderTargets(); };
  render();
  return { render, captureDrafts, hasUnsavedChanges() {
    if (productClient.readSession() !== session) return false;
    if ([...messageDrafts.values()].some(value => value.trim())) return true;
    if ([...root.querySelectorAll('form[data-student-request-message] textarea')].some(input => input.value.trim())) return true;
    return [...formBaselines].some(([id, base]) => $(id)?.closest('dialog')?.open && signature($(id)) !== base);
  } };
}

import { renderAdminView, releaseAdminViews } from './react-view.js';
import { h, unmountFrom } from '../ui/react.js';
import { initializeTimePickers } from "../ui/time-picker.js";
import { decodeSchedule } from "../domain/schedule-codec.mjs";
const hooks = new WeakMap();
const clone = value => JSON.parse(JSON.stringify(value));
export function applyEditorValue(form, name, value) { hooks.get(form)?.get(name)?.(value); }
export function parseImport(text) {
  if (!text.trim()) throw new Error("请选择旧资料文件，或粘贴已有导出内容。");
  let packet;
  try { packet = JSON.parse(text); } catch { throw new Error("所选资料无法读取，请确认是完整的导出文件。"); }
  if (packet?.format === "icecoach-local-backup" && packet.readyForImport === false) throw new Error("此备份含无法读取的原始记录，请先保留备份并核对，暂不能追加。");
  const source = packet?.format === "icecoach-local-backup" ? packet.source : packet;
  let view = source;
  if (Array.isArray(source) || source?.version !== undefined) {
    const decoded = decodeSchedule(JSON.stringify(source));
    if (!decoded.readable) throw new Error("旧排期资料无法读取，请检查导出文件。");
    view = { ...decoded.envelope, slots: decoded.slots };
  }
  if (!view || typeof view !== "object" || Array.isArray(view)) throw new Error("文件不是可识别的旧资料。");
  return { source, view, displayNames: packet?.displayNames?.coaches || {} };
}
export function installAdminEditors({ root, scope, readProjection, onImportReadState = () => {} }) {
  const doc = root.ownerDocument, win = doc.defaultView;
  const form = key => root.querySelector(`[data-admin-form="${key}"]`);
  const value = (node, name) => node.querySelector(`[data-field="${name}"]`);
  const models = new WeakMap(); let alive = true, fileEpoch = 0;
  const readers = new Set();
  const roots = new Set(), rowViews = new Map();
  function paint(host, element) { roots.add(host); renderAdminView(host, element); }
  function input(label, field, type, val = "", attrs = {}) {
    return h('label', { key: field }, label, h('input', { type, ...attrs, 'data-field': field,
      ...(type === 'checkbox' ? { defaultChecked: Boolean(val) } : { defaultValue: val ?? '' }) }));
  }
  function appendRow(host, kind, original, fields, label) {
    const model = clone(original), key = win.crypto.randomUUID();
    const entry = { key, model, fields, kind, label };
    if (!rowViews.has(host)) rowViews.set(host, []);
    rowViews.get(host).push(entry); paintRows(host);
  }
  function paintRows(host) {
    paint(host, rowViews.get(host).map(entry => h('div', { key: entry.key, className: 'admin-editor-row',
      'data-list-row': entry.kind, ref: el => { if (el) models.set(el, entry.model); } }, ...entry.fields,
      h('button', { type: 'button', 'data-remove-editor-row': '', onClick: () => {
        rowViews.set(host, rowViews.get(host).filter(row => row !== entry)); paintRows(host);
        if (entry.kind === 'lesson') syncCatalog(); else syncClosures();
      } }, entry.label))));
  }
  function clearRows(host) { rowViews.set(host, []); paintRows(host); }
  function canonical(target, name, val, notify = true) {
    const field = target.elements.namedItem(name);
    field.value = typeof val === "string" && name === "servedRinks" ? val : JSON.stringify(val);
    if (notify) field.dispatchEvent(new win.Event("input", { bubbles: true }));
  }
  function hook(target, name, callback) { if (!hooks.has(target)) hooks.set(target, new Map()); hooks.get(target).set(name, callback); }
  function list(host) { return [...host.querySelectorAll(":scope > [data-list-row]")]; }
  const catalogForm = form("profile"), catalogHost = catalogForm.querySelector('[data-editor="lessonOptions"]');
  hook(catalogForm, "basePriceUnitMinutes", minutes => {
    renderAdminView(catalogForm.querySelector("[data-rate-label]"), `每 ${minutes} 分钟基础价格`);
  });
  function catalogRow(original = {}) {
    const model = original.id ? original : { ...original, id: `lesson-${win.crypto.randomUUID()}`, custom: true };
    appendRow(catalogHost, 'lesson', model, [input("课程名称", "name", "text", original.name || "", { required: true }), input("时长（分钟）", "duration", "number", original.duration ?? 30, { required: true, min: "1", max: "1440", step: "1" }), input("课程价格", "price", "number", original.price ?? "", { required: true, min: "0", step: "0.01" })], '移除此课程');
  }

  function syncCatalog() {
    canonical(catalogForm, "lessonOptions", list(catalogHost).map(row => ({ ...models.get(row), name: value(row,"name").value, duration: Number(value(row,"duration").value), price: Number(value(row,"price").value) })));
  }
  hook(catalogForm, "lessonOptions", encoded => {
    const rows = JSON.parse(encoded || "[]"); clearRows(catalogHost);
    for (const row of rows) catalogRow(row);
  });
  scope.listen(catalogForm.querySelector("[data-add-lesson]"), "click", () => { catalogRow(); syncCatalog(); catalogHost.lastElementChild.querySelector("input").focus(); });
  let wantedHome = "";
  function physicalChoices() {
    const selected = catalogForm.elements.servedRinks.value.split("\n").filter(Boolean);
    const rinks = readProjection().data.rinks || [], host = catalogForm.querySelector('[data-editor="servedRinks"]');
    const options = [...new Set([...rinks.map(rink => rink.name), ...selected])];
    const signature = JSON.stringify([options, selected]);
    if (host.dataset.signature !== signature) {
      host.dataset.signature = signature;
      paint(host, options.map(name => h('label', { key: name }, name + (rinks.some(rink => rink.name === name) ? '' : '（已保存的其它地点）'), h('input', { type: 'checkbox', 'data-field': 'served', value: name, defaultChecked: selected.includes(name), key: `${name}:${selected.includes(name)}` }))));
    }
    const home = catalogForm.elements.homeRink, chosen = wantedHome || home.value || selected[0] || "";
    paint(home, selected.map(name => h('option', { key: name, value: name }, name)));
    home.value = selected.includes(chosen) ? chosen : selected[0] || ""; wantedHome = home.value;
  }
  hook(catalogForm, "servedRinks", physicalChoices);
  hook(catalogForm, "homeRink", next => { wantedHome = next; physicalChoices(); });
  function syncPhysical() {
    const selected = [...catalogForm.querySelectorAll('[data-field="served"]:checked')].map(field => field.value);
    if (selected.includes(wantedHome)) selected.sort((a,b) => a === wantedHome ? -1 : b === wantedHome ? 1 : 0);
    canonical(catalogForm, "servedRinks", selected.join("\n")); physicalChoices();
  }
  scope.listen(catalogForm.elements.homeRink, "change", () => { wantedHome = catalogForm.elements.homeRink.value; syncPhysical(); });
  const rinkForm = form("rink"), closuresHost = rinkForm.querySelector('[data-editor="closures"]');
  function closureRow(original = {}) {
    appendRow(closuresHost, 'closure', original, [input("停场日期", "date", "date", original.date, { required: true }), input("开始", "start", "time", original.start, { required: true, step: "60" }), input("结束", "end", "time", original.end === "24:00" ? "" : original.end, { required: true, step: "60", disabled: original.end === "24:00" }), input("至当日结束（24:00）", "dayEnd", "checkbox", original.end === "24:00")], '移除此停场');
  }

  function syncClosures() {
    canonical(rinkForm, "closures", list(closuresHost).map(row => {
      value(row,"end").disabled = value(row,"dayEnd").checked;
      return { ...models.get(row), date: value(row,"date").value, start: value(row,"start").value, end: value(row,"dayEnd").checked ? "24:00" : value(row,"end").value };
    }));
  }
  hook(rinkForm, "closures", encoded => { clearRows(closuresHost); for (const row of JSON.parse(encoded || "[]")) closureRow(row); });
  scope.listen(rinkForm.querySelector("[data-add-closure]"), "click", () => { closureRow(); syncClosures(); closuresHost.lastElementChild.querySelector("input").focus(); });
  const sessions = form("sessions");
  function sessionOptions() {
    const select = sessions.elements.sessionRinkId, previous = select.value;
    paint(select, readProjection().data.rinks.map(rink => h('option', { key: rink.id, value: rink.id }, rink.name)));
    if (previous) select.value = previous;
  }
  function syncSession() {
    const id = sessions.elements.sessionId.value;
    const row = { ...(id ? { id } : {}), rinkId: sessions.elements.sessionRinkId.value, date: sessions.elements.sessionDate.value,
      start: sessions.elements.sessionStart.value, end: sessions.elements.sessionDayEnd.checked ? "24:00" : sessions.elements.sessionEnd.value,
      name: sessions.elements.sessionName.value, active: sessions.elements.sessionActive.checked };
    sessions.elements.sessionEnd.disabled = sessions.elements.sessionDayEnd.checked;
    for (const [key, field] of [["price","sessionPrice"],["capacity","sessionCapacity"]]) if (sessions.elements[field].value !== "") row[key] = Number(sessions.elements[field].value);
    canonical(sessions,"sessions",[row]);
  }
  hook(sessions,"sessions", encoded => {
    const row = JSON.parse(encoded || "[]")[0] || {};
    sessions.elements.sessions.value = JSON.stringify(Object.keys(row).length ? [Object.fromEntries(Object.entries(row).filter(([key]) => ["id","rinkId","date","start","end","name","title","price","capacity","active"].includes(key)))] : []);
    sessionOptions();
    for (const [field,key] of [["sessionRinkId","rinkId"],["sessionDate","date"],["sessionStart","start"],["sessionEnd","end"],["sessionName","name"],["sessionPrice","price"],["sessionCapacity","capacity"]]) sessions.elements[field].value = row[key] === "24:00" ? "" : row[key] ?? (field === "sessionRinkId" ? sessions.elements[field].options[0]?.value || "" : "");
    sessions.elements.sessionActive.checked = row.active !== false; sessions.elements.sessionDayEnd.checked = row.end === "24:00"; sessions.elements.sessionEnd.disabled = row.end === "24:00";
  });
  const legacy = form("legacy"), source = legacy.elements.source;
  function renderMappings() {
    const summary = root.querySelector("#adminLegacySummary");
    try {
      const packet = parseImport(source.value), old = packet.view;
      const coaches = new Set(Object.keys(old.coachProfiles || {}));
      for (const rows of [old.slots,old.blockedExceptions,old.bookingRequests]) for (const row of rows || []) if (row.coachId) coaches.add(row.coachId);
      for (const key of ["configs","generatedConfigFingerprints"]) for (const id of Object.keys(old.scheduling?.[key] || {})) coaches.add(id);
      for (const rows of Object.values(old.scheduling || {})) if (Array.isArray(rows)) for (const row of rows) if (row?.coachId) coaches.add(row.coachId);
      const records = [...(old.slots || []).filter(row => row.booked).map(row => ({ ...row, kind: "预约" })), ...(old.bookingRequests || []).map(row => ({ ...row, kind: "请求", date: row.proposal?.date, start: row.proposal?.start }))];
      renderAdminView(summary, `已读取 ${coaches.size} 位旧教练、${(old.slots || []).length} 条时段／预约、${records.length} 条历史预约与请求。请逐项选择对应关系。`);
      const data = readProjection().data;
      const existingCoach = JSON.parse(legacy.elements.coachMapping.value || "{}"), existingStudent = JSON.parse(legacy.elements.studentMapping.value || "{}");
      function mapping(hostName, rows, options, prior, label, empty) {
        const host = legacy.querySelector(`[data-editor="${hostName}"]`);
        paint(host, rows.map((row,index) => {
          const previous = Object.hasOwn(prior,row.id) ? prior[row.id] : '';
          const choices = options.map(user => [hostName === 'coachMapping' ? user.coachId : user.id, `${user.name}（${user.email}）`]);
          if (previous && !choices.some(([id]) => id === previous)) choices.push([previous, '原选择已不可用，请重新选择']);
          return h('label', { key: row.id }, label(row,index), h('select', { 'data-mapping': hostName, 'data-source-key': row.id, defaultValue: previous, key: `${row.id}:${previous}` },
            h('option', { value: '' }, empty), ...choices.map(([id,text]) => h('option', { key: id, value: id }, text))));
        }));
      }

      mapping("coachMapping", [...coaches].map(id => ({ id })), data.users.filter(user => user.role === "coach" && user.status === "active"), existingCoach,
        (row,index) => {
          const profile = Object.hasOwn(old.coachProfiles || {},row.id) ? old.coachProfiles[row.id] : null;
          const savedName = Object.hasOwn(packet.displayNames,row.id) ? packet.displayNames[row.id] : null;
          return profile?.name || (typeof savedName === "string" ? savedName : null) || `旧教练 ${index+1}（${profile?.homeRink || "来源未记录姓名"}）`;
        }, "请选择真实教练");
      mapping("studentMapping", records, data.users.filter(user => user.role === "student" && user.status === "active"), existingStudent,
        row => `${row.kind} · ${row.student?.name || "历史联系人"} ${row.student?.email || ""} · ${row.date || ""} ${row.start || ""}`, "不关联（保留历史联系人）");
      for (const name of ["coachMapping","studentMapping"]) canonical(legacy,name,Object.fromEntries([...legacy.querySelectorAll(`[data-mapping="${name}"]`)].filter(select=>select.value).map(select=>[select.dataset.sourceKey,select.value])),false);
    } catch (error) {
      renderAdminView(summary, error.message);
      for (const name of ["coachMapping","studentMapping"]) paint(legacy.querySelector(`[data-editor="${name}"]`), null);
    }
  }
  hook(legacy,"source", () => { fileEpoch++; onImportReadState(false); renderMappings(); });
  for (const name of ["coachMapping","studentMapping"]) hook(legacy,name,renderMappings);
  scope.listen(root,"input",event => {
    if (!alive) return;
    const target = event.target;
    if (target.type === "hidden") return;
    if (target === source) { fileEpoch++; onImportReadState(false); renderMappings(); return; }
    const row = target.closest("[data-list-row]");
    if (row?.dataset.listRow === "lesson") syncCatalog();
    else if (row?.dataset.listRow === "closure") syncClosures();
    else if (target.dataset.field === "served") syncPhysical();
    else if (target.form === sessions && target.name !== "sessionId") syncSession();
  });
  scope.listen(root,"change",event => {
    if (!alive) return;
    const target = event.target;
    if (target.dataset.mapping) canonical(legacy,target.dataset.mapping,Object.fromEntries([...legacy.querySelectorAll(`[data-mapping="${target.dataset.mapping}"]`)].filter(select=>select.value).map(select=>[select.dataset.sourceKey,select.value])));
    else if (target.dataset.field === "served") syncPhysical();
    else if (target.dataset.field === "dayEnd") syncClosures();
    else if (target.form === sessions && target.name !== "sessionId") syncSession();
  });
  scope.listen(root.querySelector("#adminLegacyFile"),"change",async event => {
    if (!alive) return;
    const file = event.target.files?.[0], status = root.querySelector("#adminLegacyFileStatus");
    if (!file) return;
    const epoch = ++fileEpoch;
    onImportReadState(true);
    if (file.size > 20 * 1024 * 1024) { renderAdminView(status, "文件超过 20 MB，请先保管原备份，勿重复上传。"); onImportReadState(false); return; }
    renderAdminView(status, "正在读取所选文件…");
    try {
      const text = typeof file.text === "function" ? await file.text() : await new Promise((resolve,reject) => {
        const reader = new win.FileReader(); readers.add(reader);
        reader.onload = () => { readers.delete(reader); resolve(reader.result); };
        reader.onerror = reader.onabort = () => { readers.delete(reader); reject(new Error("read")); }; reader.readAsText(file);
      });
      if (!alive || epoch !== fileEpoch) return;
      source.value = text; source.dispatchEvent(new win.Event("input",{bubbles:true}));
      renderAdminView(status, `已读取 ${file.name}。检查前请核对对应关系；尚未发送或追加资料。`);
    } catch {
      if (alive && epoch === fileEpoch) { renderAdminView(status, "文件读取失败，原输入保留；请重新选择，未发送资料。"); onImportReadState(false); }
    }
  });
  const picker = initializeTimePickers(doc);
  function disable() {
    if (!alive) return;
    alive = false; fileEpoch++;
    for (const reader of readers) reader.abort();
    picker.destroy();
    for (const host of roots) unmountFrom(host);
    roots.clear(); rowViews.clear(); releaseAdminViews(root);
    for (const target of root.querySelectorAll("[data-admin-form]")) hooks.delete(target);
  }
  scope.add(disable);
  return { disable, refreshChoices() { if (!alive) return; physicalChoices(); sessionOptions(); if (source.value) renderMappings(); } };
}

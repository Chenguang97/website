import { currentCoachId, readServiceContext, readServiceBootstrap } from '../../core/config.js';
import { readProfileState } from '../../core/state.js';

export function renderCoachRinkDirectory({ preserveInputs = false } = {}) {
  if (!readServiceContext().service) return;
  const root = document.getElementById('servedRinks');
  if (!root) return;
  const data = readServiceBootstrap()?.data;
  if (!data) return;
  const profile = readProfileState(currentCoachId).effective;
  const selected = new Set(preserveInputs ? [...root.querySelectorAll('input:checked')].map(node => node.value) : profile.servedRinks || []);
  const focused = root.contains(document.activeElement) ? document.activeElement.value : null;
  const directory = new Map((data.rinks || []).map(row => [row.name, row]));
  for (const name of selected) if (!directory.has(name)) directory.set(name, { name, active: false });
  root.replaceChildren(...[...directory.values()].map(rink => {
    const label = document.createElement('label'), input = document.createElement('input');
    input.type = 'checkbox'; input.name = 'servedRinks'; input.value = rink.name;
    input.checked = selected.has(rink.name);
    const permission = data.rinkPermissions?.find(row => row.coachId === currentCoachId && row.rinkId === rink.id);
    const status = document.createElement('span'); status.className = 'coach-rink-permission';
    status.textContent = rink.active === false ? '场馆停用' : permission?.status === 'approved' ? '已授权' : '尚未获得授课授权';
    label.append(input, document.createTextNode(rink.name), status);
    return label;
  }));
  if (focused !== null) [...root.querySelectorAll('input')].find(node => node.value === focused)?.focus({ preventScroll: true });
  if (!directory.size) root.textContent = '尚无可选择的场馆，请联系管理员维护场馆目录。';
}

export function coachAuthorizedRinks(servedRinks) {
  if (!readServiceContext().service) return servedRinks;
  const data = readServiceBootstrap()?.data;
  return servedRinks.filter(name => {
    const rink = data?.rinks?.find(row => row.name === name && row.active !== false);
    return rink && data.rinkPermissions?.some(row => row.coachId === currentCoachId && row.rinkId === rink.id && row.status === 'approved');
  });
}

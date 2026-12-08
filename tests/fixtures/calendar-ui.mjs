// Event/DOM drivers only; all eligibility, clipboard and history use production commands.
export function calendarUI(win) {
  const doc = win.document;
  const calendar = doc.getElementById('dragCalendar');
  return {
    calendar,
    action(name) { return doc.querySelector(`#coachOpenContextMenu [data-calendar-action="${name}"]`); },
    context(node) {
      node.dispatchEvent(new win.MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 300, clientY: 250 }));
      return doc.getElementById('coachOpenContextMenu');
    },
    key(key, node = calendar, extra = {}) {
      const event = new win.KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...extra });
      node.dispatchEvent(event); return event;
    },
    selectTool(value = '') {
      [...doc.querySelectorAll('#calendarRinkOptions [data-rink]')].find(node => node.dataset.rink === value)?.click();
    },
    confirmDelete(mode = 'once') {
      const dialog = doc.getElementById('coachCalendarDeleteDialog');
      if (!dialog.open) throw new Error('Deletion must open the shared confirmation dialog first.');
      doc.querySelector(`[name="calendarDeleteMode"][value="${mode}"]`).click();
      doc.getElementById('coachCalendarDeleteForm').dispatchEvent(new win.Event('submit', { bubbles: true, cancelable: true }));
    },
  };
}

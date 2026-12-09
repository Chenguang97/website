// Date-only control state uses the shared civil-date compatibility primitives.
import { addDaysIso, todayIso } from '../core/utils-data.js';
import { datesInRange } from "../domain/calendar-primitives.mjs";
const isoDate = (year, month, day) => {
  const date = new Date(year, month, day);
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
};
const parts = value => { const [year, month, day] = value.split('-').map(Number); return { year, month: month - 1, day }; };
const shiftMonth = (year, month, offset) => { const date = new Date(year, month + offset, 1); return { year: date.getFullYear(), month: date.getMonth() }; };
export function createDatePickerModel({ getValue, getMin = () => '', getMax = () => '', isValueCurrent = (selected, value) => selected === value, resetOnOpen = false }) {
  let selected = '', active = '', year = 0, month = 0;
  const clamp = date => getMin() && date < getMin() ? getMin() : getMax() && date > getMax() ? getMax() : date;
  const monthAllowed = (y, m) => (!getMin() || isoDate(y, m + 1, 0) >= getMin()) && (!getMax() || isoDate(y, m, 1) <= getMax());
  function boundView() { ({ year, month } = parts(active)); }
  return {
    get active() { return active; },
    open() {
      const value = getValue();
      if (resetOnOpen || !selected || !isValueCurrent(selected, value)) selected = datesInRange(value, value).length ? value : '';
      active = clamp(selected || todayIso()); boundView();
    },
    select(date) { if (clamp(date) !== date) return false; selected = active = date; return true; },
    shiftView(offset) { ({ year, month } = shiftMonth(year, month, offset)); active = clamp(isoDate(year, month, 1)); },
    changeMonth(value) { month = value; active = clamp(isoDate(year, month, 1)); },
    changeYear(value) { year = value; active = clamp(isoDate(year, month, 1)); boundView(); },
    moveKey(key, date) {
      active = date;
      const weekDay = (new Date(`${active}T00:00:00`).getDay() + 6) % 7;
      const moves = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7, Home: -weekDay, End: 6 - weekDay };
      if (key in moves) active = clamp(addDaysIso(active, moves[key]));
      else if (key === 'PageUp' || key === 'PageDown') {
        const p = parts(active), next = shiftMonth(p.year, p.month, key === 'PageUp' ? -1 : 1);
        active = clamp(isoDate(next.year, next.month, Math.min(p.day, new Date(next.year, next.month + 1, 0).getDate())));
      } else return false;
      boundView(); return true;
    },
    snapshot() {
      const offset = (new Date(year, month, 1).getDay() + 6) % 7;
      const start = isoDate(year, month, 1 - offset), today = todayIso();
      const days = Array.from({ length: 42 }, (_, index) => {
        const date = addDaysIso(start, index), p = parts(date), disabled = clamp(date) !== date;
        return { date, day: p.day, disabled, outside: p.month !== month, today: date === today, selected: date === selected && !disabled, active: date === active && !disabled };
      });
      const years = Array.from({ length: Math.max(new Date().getFullYear() + 20, year + 10) - Math.min(1900, year - 10) + 1 }, (_, index) => {
        const value = Math.min(1900, year - 10) + index;
        return { value, disabled: Boolean((getMin() && `${value}-12-31` < getMin()) || (getMax() && `${value}-01-01` > getMax())) };
      });
      const previous = shiftMonth(year, month, -1), next = shiftMonth(year, month, 1);
      return { year, month, active, selected, canConfirm: Boolean(selected && clamp(selected) === selected), days, years, months: Array.from({ length: 12 }, (_, value) => ({ value, disabled: !monthAllowed(year, value) })), previousAllowed: monthAllowed(previous.year, previous.month), nextAllowed: monthAllowed(next.year, next.month) };
    },
  };
}

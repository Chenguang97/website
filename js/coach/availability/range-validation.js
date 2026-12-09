import { datesInRange } from "../../domain/calendar-primitives.mjs";

export function validateEditingRange({ start, end, badStart = false, badEnd = false, openEnded = false }) {
  const validStart = !badStart && datesInRange(start, start).length === 1;
  const validEnd = !badEnd && datesInRange(end, end).length === 1;
  const startError = validStart ? "" : "请选择有效的开始日期";
  const endError = openEnded ? "" : !validEnd ? "请选择有效的结束日期" : validStart && end < start ? "结束日期不能早于开始日期" : "";
  return { valid: !startError && !endError, startError, endError, minimumEnd: validStart ? start : "" };
}

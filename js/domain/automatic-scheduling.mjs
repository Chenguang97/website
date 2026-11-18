import { buildDayConstraints } from "./day-constraints.mjs";
import { solveDayConstraints } from "./day-solver.mjs";
import { createDayResult } from "./day-result.mjs";

export function generateDaySchedule(input) {
  const result = buildDayConstraints(input);
  return result.constraints ? createDayResult(result.constraints, solveDayConstraints(result.constraints)) : result;
}

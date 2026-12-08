/**
 * Split one machine / pair's pieces into submitted runs + the run in progress (+ cycles with no run logged).
 * byId: digital-twin machines by id. Shared by the goal and "Pieces today" pop-ups so both add up the same way.
 */
export function unitMadeParts(unit, byId) {
  const primary = byId[unit.id];
  const runs = (unit.together ? primary?.pair?.completedRuns : primary?.completedRuns) || [];
  const active = unit.ids
    .map((id) => ({ machine: id, run: byId[id]?.activeRun }))
    .filter((a) => a.run && ((a.run.pieces || 0) > 0 || a.run.sebanggo));
  const submitted = runs.reduce((s, r) => s + (Number(r.pieces) || 0), 0);
  const live = active.reduce((s, a) => s + (Number(a.run.pieces) || 0), 0);
  const total = Number(unit.pieces) || 0;
  const other = Math.max(0, total - submitted - live);
  return { runs, active, submitted, live, other, total };
}

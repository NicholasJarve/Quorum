// decision.js — decision under uncertainty: the IP pick vs. the two highest-expected-attendance alternatives.
// Alternatives may break the required threshold; the penalty term prices that risk instead of forbidding it.
//
// Payoff(slot, scenario) = V · E[attendees] − Penalty · P(at least one required attendee missing)
//   with the scenario's adjusted probabilities q'_i, E[attendees] = Σ_i q'_i,
//   P(any required missing) = 1 − Π_{r required} q'_r  (attendance treated as independent across people).

export const SOFT_FACTOR = 0.5;
export const PESSIMISTIC_CUTOFF = 0.8;

export const SCENARIOS = [
  { id: "pred", name: "As predicted", desc: "Everyone shows up with the chance the model predicts." },
  { id: "soft", name: "Soft conflicts win",
    desc: `People stick with their gym, study, social and club plans more than predicted. Anyone with one of those plans at that time (who hasn't said "Yes") has their chance multiplied by ${SOFT_FACTOR}, i.e. cut in half.` },
  { id: "pess", name: "Pessimistic",
    desc: `Anyone with less than a ${PESSIMISTIC_CUTOFF * 100}% chance doesn't come at all. Everyone else behaves as predicted.` },
];

export function scenarioQ(c, scenarioId) {
  const out = {};
  for (const [id, q] of Object.entries(c.q)) {
    if (scenarioId === "soft") out[id] = c.softConflict[id] ? q * SOFT_FACTOR : q;
    else if (scenarioId === "pess") out[id] = q < PESSIMISTIC_CUTOFF ? 0 : q;
    else out[id] = q;
  }
  return out;
}

export function payoff(c, scenarioId, requiredIds, value, penalty) {
  const q = scenarioQ(c, scenarioId);
  const attendees = Object.values(q).reduce((a, b) => a + b, 0);
  const pAllReq = requiredIds.reduce((p, r) => p * q[r], 1);
  return { attendees, pMissing: 1 - pAllReq, payoff: value * attendees - penalty * (1 - pAllReq) };
}

export function decisionTable(top, requiredIds, { value, penalty, probs }) {
  const total = probs.reduce((a, b) => a + b, 0) || 1;
  const w = probs.map(p => p / total);
  const rows = top.map(c => {
    const cells = SCENARIOS.map(s => payoff(c, s.id, requiredIds, value, penalty));
    const pays = cells.map(x => x.payoff);
    return { c, cells, emv: pays.reduce((s, p, j) => s + p * w[j], 0), best: Math.max(...pays), worst: Math.min(...pays) };
  });
  // Regret = best payoff in that scenario minus this slot's payoff.
  const colBest = SCENARIOS.map((_, j) => Math.max(...rows.map(r => r.cells[j].payoff)));
  rows.forEach(r => { r.maxRegret = Math.max(...r.cells.map((x, j) => colBest[j] - x.payoff)); });
  const argBy = (f, dir = 1) => rows.reduce((bi, r, i) => (dir * f(r) > dir * f(rows[bi]) + 1e-9 ? i : bi), 0);
  return {
    rows, weights: w,
    picks: rows.length ? {
      emv: argBy(r => r.emv), maximax: argBy(r => r.best), maximin: argBy(r => r.worst), minimaxRegret: argBy(r => r.maxRegret, -1),
    } : {},
  };
}

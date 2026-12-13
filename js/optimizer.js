// optimizer.js — integer program that picks the meeting start time(s) from predicted attendance.
//
//   max  Σ_s c_s · x_s              where c_s = Σ_i q_is  (expected attendance if the meeting starts at s)
//   s.t. Σ_s x_s = k                (k = 1 for a single meeting, k sessions in recurring mode)
//        (q_rs − τ) · x_s ≥ 0       for every required attendee r and start s  (r must have q_rs ≥ τ if s is chosen)
//        Σ_{s on day d} x_s ≤ 1     for every day d (recurring mode only)
//        x_s ∈ {0, 1}
//
//   q_is = min (or product) of person i's per-slot P(attend) over the 30-min slots the meeting covers.
import { SLOT_MIN } from "./data.js?v=202612131518";

const AGG = {
  min: ps => Math.min(...ps),
  product: ps => ps.reduce((a, b) => a * b, 1),
};

// Every feasible start time (meeting fits inside the daily window), with q_is and c_s.
export function buildCandidates(ev, slots, pred, agg = "min") {
  const bySlot = new Map(slots.map((s, i) => [s.key, i]));
  const n = ev.duration / SLOT_MIN;
  const out = [];
  for (const s of slots) {
    if (s.min + ev.duration > ev.dayEnd) continue;
    const i0 = bySlot.get(s.key);
    const covered = slots.slice(i0, i0 + n).map(c => c.key);
    const q = {}, worst = {}, softConflict = {};
    for (const a of ev.attendees) {
      const rs = covered.map(k => pred[a.id][k]);
      q[a.id] = AGG[agg](rs.map(r => r.p));
      worst[a.id] = rs.reduce((w, r) => (r.p < w.p ? r : w));
      softConflict[a.id] = rs.some(r => r.conflict && !r.conflict.hard && r.answer !== "yes");
    }
    const value = Object.values(q).reduce((x, y) => x + y, 0);
    out.push({ id: `x${out.length}`, key: s.key, date: s.date, dow: s.dow, min: s.min, end: s.min + ev.duration,
      covered, q, worst, softConflict, value });
  }
  return out;
}

const requiredIds = ev => ev.attendees.filter(a => a.required).map(a => a.id);
export const failsRequired = (c, ev, tau) => requiredIds(ev).filter(r => c.q[r] < tau);

export function buildModel(cands, ev, { threshold: tau, mode, k }) {
  const model = { optimize: "attendance", opType: "max", constraints: { pick: { equal: mode === "recurring" ? k : 1 } },
    variables: {}, binaries: {} };
  const req = requiredIds(ev);
  for (const c of cands) {
    const v = { attendance: c.value, pick: 1 };
    if (mode === "recurring") {
      v["day_" + c.date] = 1;
      model.constraints["day_" + c.date] = { max: 1 };
    }
    for (const r of req) {
      const name = `req_${r}_${c.id}`;
      model.constraints[name] = { min: 0 };
      v[name] = c.q[r] - tau;
    }
    model.variables[c.id] = v;
    model.binaries[c.id] = 1;
  }
  return model;
}

export function solveIP(cands, ev, controls) {
  if (!cands.length) return { feasible: false, objective: 0, chosen: [], k: 1, ms: 0, nVars: 0, nConstraints: 0, excluded: 0 };
  const lp = globalThis.solver;
  if (!lp) throw new Error("javascript-lp-solver did not load");
  const nDays = new Set(cands.map(c => c.date)).size;
  const k = controls.mode === "recurring" ? Math.max(1, Math.min(controls.k, nDays)) : 1;
  const model = buildModel(cands, ev, { ...controls, k });
  const t0 = performance.now();
  const res = lp.Solve(model);
  const ms = performance.now() - t0;
  const chosen = res.feasible ? cands.filter(c => (res[c.id] ?? 0) > 0.5).sort((a, b) => a.key < b.key ? -1 : 1) : [];
  return {
    feasible: !!res.feasible && chosen.length === k,
    objective: chosen.reduce((s, c) => s + c.value, 0),
    chosen, k, ms,
    nVars: cands.length, nConstraints: Object.keys(model.constraints).length,
    excluded: cands.filter(c => failsRequired(c, ev, controls.threshold).length).length,
  };
}

// Plain enumeration, used to rank alternatives and (dev check) to verify the IP.
export function feasibleRanked(cands, ev, tau) {
  return cands.filter(c => failsRequired(c, ev, tau).length === 0).sort((a, b) => b.value - a.value || (a.key < b.key ? -1 : 1));
}

export function bruteForce(cands, ev, { threshold, mode, k }) {
  const ok = feasibleRanked(cands, ev, threshold);
  if (mode !== "recurring") return ok.length ? { objective: ok[0].value, chosen: [ok[0]] } : { objective: -Infinity, chosen: [] };
  let best = { objective: -Infinity, chosen: [] };
  const pick = (start, chosen, days, total) => {
    if (chosen.length === k) { if (total > best.objective + 1e-9) best = { objective: total, chosen: [...chosen] }; return; }
    for (let i = start; i < ok.length; i++) {
      if (days.has(ok[i].date)) continue;
      chosen.push(ok[i]); days.add(ok[i].date);
      pick(i + 1, chosen, days, total + ok[i].value);
      chosen.pop(); days.delete(ok[i].date);
    }
  };
  pick(0, [], new Set(), 0);
  return best;
}

// devcheck.js — dev-only verification (open the site with ?dev=1).
// Confirms the IP solution matches brute-force enumeration on the demo event, across several settings.
import { buildSlots } from "./data.js?v=202612131757";
import { predictAll } from "./predict.js?v=202612131757";
import { buildCandidates, solveIP, bruteForce } from "./optimizer.js?v=202612131757";
import { defaultState } from "./state.js?v=202612131757";

export function runDevCheck(D) {
  const st = defaultState(D);
  st.imported.p1 = true;
  const slots = buildSlots(st.event);
  const pred = predictAll(D, st, slots);
  const settings = [];
  for (const agg of ["min", "product"])
    for (const threshold of [0.5, 0.8, 0.85])
      for (const [mode, k] of [["single", 1], ["recurring", 2], ["recurring", 3]])
        settings.push({ agg, threshold, mode, k });
  const results = settings.map(s => {
    const cands = buildCandidates(st.event, slots, pred, s.agg);
    const ip = solveIP(cands, st.event, s);
    const bf = bruteForce(cands, st.event, s);
    const pass = ip.feasible ? Math.abs(ip.objective - bf.objective) < 1e-6 : bf.chosen.length === 0;
    return { ...s, ip: ip.feasible ? +ip.objective.toFixed(4) : "infeasible",
      brute: bf.chosen.length ? +bf.objective.toFixed(4) : "infeasible",
      ipSlots: ip.chosen.map(c => c.key).join(" "), bruteSlots: bf.chosen.map(c => c.key).join(" "), pass };
  });
  console.table(results);
  const allPass = results.every(r => r.pass);
  console.log(allPass ? `DEV CHECK PASSED: IP = brute force in ${results.length}/${results.length} settings`
                      : "DEV CHECK FAILED", results.filter(r => !r.pass));
  return { allPass, results };
}

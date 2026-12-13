// guide.js — plain-English walkthrough of how Quorum's numbers are made. Every number is computed live
// from model.json and the current event, so the guide always matches what the other pages show.
import { YES_BOOST, reason } from "./predict.js?v=202612131757";
import { failsRequired } from "./optimizer.js?v=202612131757";
import { SCENARIOS } from "./decision.js?v=202612131757";
import { esc, pct, an, ofN, share, slotLabel } from "./ui.js?v=202612131757";

const sig = z => 1 / (1 + Math.exp(-z));
const SIM = `<span class="badge-sim">Simulated data</span>`;
const SECTIONS = [
  ["idea", "The idea in 30 seconds"],
  ["calendar", "Step 1: What kind of busy?"],
  ["timing", "Step 2: Time of day matters too"],
  ["answers", "Step 3: Your Yes and No answers"],
  ["expected", "Step 4: Adding up the group"],
  ["optimizer", "Step 5: Picking the time"],
  ["controls", "What the controls do"],
  ["stress", "Step 6: What if people flake?"],
  ["accuracy", "How accurate is it?"],
  ["limits", "What this prototype doesn't do"],
  ["glossary", "Glossary"],
];

function freqRow(label, p, note = "") {
  return `<li><div class="row" style="justify-content:space-between;gap:12px"><span>${label}${note ? ` <span class="muted">${note}</span>` : ""}</span>
    <b class="num">${Math.round(p * 100)} of 100</b></div><div class="bar"><i style="width:${p * 100}%"></i></div></li>`;
}

export function renderGuide(D, state, ctx) {
  const m = D.model, mt = m.metrics, b0 = m.intercept, k = D.coef;
  const N = state.event.attendees.length;
  const base = sig(b0);
  const cats = [
    ["Free (nothing on the calendar)", base, ""],
    ["Study block", sig(b0 + k.conflict_study), "soft"],
    ["Gym", sig(b0 + k.conflict_gym), "soft"],
    ["Club meeting", sig(b0 + k.conflict_club_meeting), "soft"],
    ["Social plans", sig(b0 + k.conflict_social), "soft"],
    ["Appointment", sig(b0 + k.conflict_appointment), "hard"],
    ["Work shift", sig(b0 + k.conflict_work), "hard"],
    ["Class", sig(b0 + k.conflict_class), "hard"],
  ].sort((a, b) => b[1] - a[1]);
  const timing = [
    ["Midday weekday, free", base],
    ["Evening (5–8pm)", sig(b0 + k.evening)],
    ["Right after another commitment", sig(b0 + k.back_to_back)],
    ["Weekend", sig(b0 + k.is_weekend)],
    ["Late evening (after 8pm)", sig(b0 + k.late_evening)],
    ["Early morning (before 9am)", sig(b0 + k.early_morning)],
  ];
  const gym = sig(b0 + k.conflict_gym);
  const tau = state.controls.threshold;

  // Worked example: the recommended slot (or the closest option if nothing works).
  const ex = ctx.ip.chosen[0] || ctx.bestUnconstrained;
  const exRows = ex ? [...state.event.attendees].sort((a, b) => ex.q[b.id] - ex.q[a.id]) : [];
  const ub = ctx.bestUnconstrained;
  const ubFails = ub && ex && ub.key !== ex.key ? failsRequired(ub, state.event, tau) : [];

  const toc = SECTIONS.map(([id, t]) => `<li><a href="#/guide/${id}">${t}</a></li>`).join("");
  const sec = (id, body) => `<section class="card guide" id="g-${id}"><h2>${SECTIONS.find(s => s[0] === id)[1]}</h2>${body}</section>`;

  return `
  <div class="card-head"><h1>How Quorum works</h1>${SIM}</div>
  <p class="muted">A plain-English guide to every number in the app. The examples use the live demo, so they match what you see on the other tabs. (The technical version is on the <a href="#/method">Method</a> tab.)</p>
  <nav class="card toc" aria-label="Guide contents"><ol>${toc}</ol></nav>

  ${sec("idea", `
    <p>Most scheduling tools ask "who is free?" and show you a grid. But <b>free isn't the same as will show up</b>, and <b>busy isn't always busy</b>. People skip the gym for a meeting all the time. They don't skip a lecture.</p>
    <p>Quorum does three things:</p>
    <ol class="steps">
      <li><b>Estimates a chance</b> that each person will actually come at each time, based on what's on their calendar.</li>
      <li><b>Adds those chances up</b> to estimate how many people will come to a meeting at each time.</li>
      <li><b>Picks the time with the most expected people</b>, while making sure the must-attend people are very likely to be there. Then it checks that the pick still holds up if people flake.</li>
    </ol>`)}

  ${sec("calendar", `
    <p>Quorum looks at what's on each person's calendar during the meeting and asks: <b>out of 100 people in that situation, how many usually show up anyway?</b></p>
    <ul class="freq">${cats.map(([l, p, kind]) => freqRow(l, p, kind ? `(${kind})` : "")).join("")}</ul>
    <p style="margin-top:12px"><b>Hard conflicts</b> (class, work, appointments) almost never get skipped, so Quorum treats them as busy. <b>Soft conflicts</b> (gym, study, social, clubs) often do get skipped. A When2Meet grid would mark both as plain "busy".</p>
    <details><summary>Where do these numbers come from?</summary>
      <p>From a statistical model (a <b>logistic regression</b>) that learned from ${(mt.n_train + mt.n_holdout).toLocaleString()} past meeting invitations: who was invited, what was on their calendar, and whether they came. The model finds how much each kind of conflict lowers the odds of showing up. In this prototype those past invitations are <b>simulated</b>. A real version would learn from its own users' history (see <a href="#/method">Method</a>).</p>
    </details>`)}

  ${sec("timing", `
    <p>Even with nothing on the calendar, some times are worse than others. For a free slot, out of 100 people:</p>
    <ul class="freq">${timing.map(([l, p]) => freqRow(l, p)).join("")}</ul>
    <p class="muted" style="margin-top:10px">These effects stack. A gym session late in the evening is less likely than either one alone. The evening effect is small and the model isn't sure it's real (see <a href="#/method">Method</a>).</p>`)}

  ${sec("answers", `
    <p>People can also tap <b>Yes</b> or <b>No</b> on any half hour. Their answer overrides the model:</p>
    <ul>
      <li><b>No</b> → 0% chance. They told us they can't come.</li>
      <li><b>Yes</b> → the chance goes up a lot, but not all the way to 100%. People who say yes days ahead still sometimes flake. Quorum closes ${YES_BOOST * 100}% of the gap to 100%. Example: someone with gym at that time starts at ${pct(gym)}. If they say Yes, that becomes ${pct(gym + YES_BOOST * (1 - gym))}.</li>
      <li><b>No answer</b> → Quorum uses the model's estimate from their calendar.</li>
      <li><b>Free on your calendar</b> → shows as Yes automatically. The chance stays at the model's estimate, because the model already knows you're free. If you confirm it yourself (tap <b>Select all</b>), it gets the Yes boost. Tap a time if you actually can't make it.</li>
      <li><b>Class, work or appointment on the calendar</b> → counts as No (busy) unless you tap it to say Yes, for a class you'd skip.</li>
    </ul>
    <p class="muted">The ${YES_BOOST * 100}% figure is a design choice, not something learned from data. A real version would measure how often "yes" people actually show up.</p>`)}

  ${sec("expected", ex ? `
    <p>To estimate how many people come to a meeting, Quorum simply <b>adds up everyone's chances</b>. For the recommended time, <b>${slotLabel(ex)}</b>:</p>
    <ul class="risk">${exRows.map(a => `<li><span class="p">${pct(ex.q[a.id])}</span><span><b>${esc(D.byId[a.id].name)}</b> <span class="muted">${esc(reason(D, ex.worst[a.id]))}</span></span></li>`).join("")}</ul>
    <div class="callout" style="margin-top:10px">${exRows.map(a => pct(ex.q[a.id])).join(" + ")} = <b>${ofN(ex.value, N)} people expected</b>, which is <b>${share(ex.value, N)} of the group</b>.</div>
    <p style="margin-top:12px"><b>Why a decimal like ${ex.value.toFixed(1)}?</b> It's an average, not a headcount. If you held this exact meeting many times, about ${ex.value.toFixed(1)} of ${N} people would come on average. On any one day it could be ${Math.floor(ex.value)} or ${Math.min(N, Math.ceil(ex.value))}, occasionally fewer.</p>
    <p><b>Longer meetings:</b> a ${state.event.duration}-minute meeting spans ${state.event.duration / 30} half hour${state.event.duration > 30 ? "s" : ""}. By default, each person's chance is their chance in their <b>worst</b> half hour, because they need to make the whole meeting.</p>` : `<p>No meeting times fit the current settings.</p>`)}

  ${sec("optimizer", `
    <p>Quorum checks <b>every possible start time</b>: ${ctx.ip.nVars} of them for this event. It picks the one with the <b>most expected people</b>, with one rule: every <b>must-attend</b> person needs at least ${an(tau)} <b>${pct(tau)} chance</b> of making it.</p>
    ${ubFails.length ? `<div class="why"><b>Example from this demo:</b> ${slotLabel(ub)} would have the most people (${ofN(ub.value, N)}, ${share(ub.value, N)}). But ${ubFails.map(r => `${esc(D.byId[r].name)} must attend and only has ${an(ub.q[r])} ${pct(ub.q[r])} chance (${esc(reason(D, ub.worst[r]))})`).join("; ")}. So Quorum recommends <b>${slotLabel(ex)}</b> instead (${ofN(ex.value, N)}, ${share(ex.value, N)}). Slide the minimum on Results down to ${pct(Math.floor(Math.min(...ubFails.map(r => ub.q[r])) * 20) / 20)} and the answer switches.</div>` : ""}
    <p style="margin-top:10px">For <b>recurring</b> meetings it picks the best set of weekly sessions, at most one per day.</p>
    <details><summary>Why call it an "optimizer"?</summary>
      <p>This is a classic <b>integer program</b>: a yes/no choice for each start time, a goal (most expected people), and rules (must-attend people above the minimum; one meeting, or one per day). With only ${ctx.ip.nVars} options you could check them by hand. The same setup still works when there are thousands of options, many rooms, or many recurring sessions. We also confirmed it gives exactly the same answer as checking every option one by one (see <a href="#/method">Method</a>).</p>
    </details>`)}

  ${sec("controls", `
    <ul>
      <li><b>Minimum chance for must-attend people</b> (${pct(tau)} now): raise it to be stricter about key people. Lower it to allow more times. If nothing works, Results offers to lower it for you.</li>
      <li><b>Duration</b>: longer meetings are harder to fit, because each person has to make every half hour.</li>
      <li><b>Single / Recurring weekly</b>: one meeting, or several sessions a week (at most one per day).</li>
      <li><b>Worst half-hour / Every half-hour</b>: how to judge someone's chance for a longer meeting. "Worst half-hour" uses their weakest half hour. "Every half-hour" multiplies the chances together, which is stricter.</li>
      <li><b>Must attend</b> (Event tab): mark who the meeting can't happen without.</li>
    </ul>`)}

  ${sec("stress", `
    <p>The chances are estimates, and real people can be less reliable than predicted. So Quorum compares the recommended time with the next 2 most popular times under three "what if" scenarios:</p>
    <ul>${SCENARIOS.map(s => `<li><b>${s.name}</b>: ${esc(s.desc)}</li>`).join("")}</ul>
    <p>Each option gets a <b>score</b>: ${state.controls.value} points for every person expected to come, minus ${state.controls.penalty} points × the chance that a must-attend person misses it. You can change both numbers on Results.</p>
    <p>Then there are four common ways to choose when you're unsure what will happen:</p>
    <ul>
      <li><b>Average</b> (EMV): weight each scenario by how likely you think it is, and pick the best average score.</li>
      <li><b>Optimist</b> (maximax): pick the option with the best score if things go well.</li>
      <li><b>Pessimist</b> (maximin): pick the option whose worst score is the least bad.</li>
      <li><b>Least regret</b> (minimax regret): pick the option you'd regret least, the one that is never far behind whatever turns out best.</li>
    </ul>
    <p>When all four agree, you can be confident in the pick. When they disagree, it comes down to how much risk you're willing to take.</p>`)}

  ${sec("accuracy", `
    <p>We tested the model on <b>${mt.n_holdout} past invitations it never saw</b> while learning:</p>
    <ul>
      <li>It correctly predicted whether the person came <b>${pct(mt.holdout_accuracy)} of the time</b>. Just guessing the most common outcome every time would be right ${pct(mt.holdout_majority_baseline_accuracy)} of the time.</li>
      <li>Shown one person who came and one who didn't, it gave the one who came a higher chance <b>about ${Math.round(mt.holdout_auc * 100)}% of the time</b> (a score called AUC, ${mt.holdout_auc.toFixed(2)}).</li>
    </ul>
    <p class="callout callout-sim"><b>Caveat:</b> this test used <b>simulated</b> data, made with rules the model was built to find. Real-world accuracy would be lower and would need to be measured once real users exist.</p>`)}

  ${sec("limits", `
    <ul>
      <li>All people, calendars, answers and attendance history are <b>simulated</b>. "Import from Google Calendar" loads a demo file. Nothing connects to Google.</li>
      <li>There are no accounts or sharing yet. Each browser only sees its own copy of the demo.</li>
      <li>The model treats everyone the same. In reality some people are just more reliable, and a real version would learn that over time.</li>
      <li>The stress test assumes people decide independently of each other. In real life, friends often skip together.</li>
    </ul>`)}

  ${sec("glossary", `
    <dl class="gloss">
      <dt>Chance / probability</dt><dd>How likely something is, from 0% (never) to 100% (certain). "79% chance" means about 79 out of 100 similar people would come.</dd>
      <dt>Expected number of people</dt><dd>The sum of everyone's chances: the average turnout if the meeting happened many times.</dd>
      <dt>Hard vs. soft conflict</dt><dd>Hard conflicts (class, work, appointments) almost always win. Soft ones (gym, study, social, clubs) are often skipped for a meeting.</dd>
      <dt>Logistic regression</dt><dd>The statistical model that turns calendar and timing facts into a chance between 0% and 100%, learned from past examples.</dd>
      <dt>Integer program (optimizer)</dt><dd>A method for making the best yes/no choices under rules. Here: which start time to pick so the most people come, keeping must-attend people above the minimum.</dd>
      <dt>Minimum chance (τ, "threshold")</dt><dd>The lowest chance Quorum will accept for each must-attend person.</dd>
      <dt>EMV (expected monetary value)</dt><dd>The average score across scenarios, weighted by how likely each one is.</dd>
      <dt>Maximax / Maximin</dt><dd>Choose the best best case (optimist) / the best worst case (pessimist).</dd>
      <dt>Minimax regret</dt><dd>Choose the option whose biggest shortfall, compared with the best option in any scenario, is smallest.</dd>
      <dt>Holdout test</dt><dd>Checking the model on examples it didn't learn from, to see how well it predicts new cases.</dd>
    </dl>`)}

  <a class="btn btn-primary btn-block" href="#/results">See the results →</a>`;
}

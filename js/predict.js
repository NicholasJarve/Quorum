// predict.js — P(attend) for every person × 30-minute slot, from model.json + calendar + explicit answers.
import { SLOT_MIN } from "./data.js?v=202612131757";

// Override rule (documented on the Methodology page):
//   answered "no"  -> P = 0
//   answered "yes" -> P' = P + YES_BOOST · (1 − P)   (closes 75% of the gap to certainty; a "yes" is not a guarantee)
//   no answer      -> P = model prediction
//   imported calendar, no explicit answer -> a default answer (auto = true):
//     free slot -> "yes" (shown as Yes, but P stays at the model value: no new information);  hard conflict (class/work/appointment) -> "no";  soft conflict -> model decides
//   tapping a row replaces the default, so a hard conflict can be switched to "yes" ("I'd skip it")
export const YES_BOOST = 0.75;

const sigmoid = z => 1 / (1 + Math.exp(-z));
const coefKey = cat => "conflict_" + cat.replace(/ /g, "_");

// Model features for one person in one slot. If the person has not connected a calendar,
// we know nothing about conflicts, so only the timing features are used.
export function slotFeatures(D, person, slot, imported) {
  const enc = D.model.encoding;
  const hour = slot.min / 60;
  const f = {
    early_morning: hour < enc.early_morning_before_hour ? 1 : 0,
    evening: hour >= enc.evening_from_hour && hour < enc.late_evening_from_hour ? 1 : 0,
    late_evening: hour >= enc.late_evening_from_hour ? 1 : 0,
    back_to_back: 0,
    is_weekend: enc.weekend_days.includes(slot.dow) ? 1 : 0,
  };
  let conflict = null, minutesSince = null;
  if (imported) {
    const dayEvents = person.events.filter(e => e.dow === slot.dow);
    const overlapping = dayEvents.filter(e => e.start < slot.min + SLOT_MIN && e.end > slot.min);
    // Several overlapping events: use the one with the most negative coefficient (most restrictive).
    for (const e of overlapping) {
      if (!conflict || D.coef[coefKey(e.category)] < D.coef[coefKey(conflict.category)]) conflict = e;
    }
    if (conflict) f[coefKey(conflict.category)] = 1;
    const prevEnd = Math.max(-Infinity, ...dayEvents.filter(e => e.end <= slot.min).map(e => e.end));
    if (prevEnd > -Infinity) {
      minutesSince = slot.min - prevEnd;
      f.back_to_back = minutesSince <= enc.back_to_back_max_minutes ? 1 : 0;
    }
  }
  return { f, conflict, minutesSince };
}

export function modelProbability(D, f) {
  let z = D.model.intercept;
  for (const [k, v] of Object.entries(f)) if (v) z += (D.coef[k] ?? 0) * v;
  return sigmoid(z);
}

// Full prediction for one person × slot, with everything the UI needs to explain it.
export function predictSlot(D, state, personId, slot) {
  const person = D.byId[personId];
  const imported = !!state.imported[personId];
  const { f, conflict, minutesSince } = slotFeatures(D, person, slot, imported);
  const pModel = modelProbability(D, f);
  const stored = state.avail[personId]?.[slot.key] ?? null;
  const auto = !stored && imported ? (!conflict ? "yes" : conflict.hard ? "no" : null) : null;
  const answer = stored ?? auto;
  let p = pModel;
  if (answer === "no") p = 0;
  // An automatic Yes (free on the calendar) adds no new information: the model already knows the slot is free.
  // Only a Yes the person actually gives (a tap or "Select all") gets the boost.
  else if (answer === "yes" && !auto) p = pModel + YES_BOOST * (1 - pModel);
  return { p, pModel, answer, auto: !!auto, conflict, minutesSince, features: f, imported };
}

// Matrix of predictions: pred[personId][slotKey]
export function predictAll(D, state, slots) {
  const pred = {};
  for (const a of state.event.attendees) {
    pred[a.id] = {};
    for (const s of slots) pred[a.id][s.key] = predictSlot(D, state, a.id, s);
  }
  return pred;
}

// Plain-English reason behind a person's chance in a slot.
export function reason(D, r) {
  if (r.answer === "no") return r.auto ? `has ${r.conflict.title} (${r.conflict.category})` : "said No to this time";
  const yes = r.answer === "yes" ? (r.auto ? "free on their calendar" : "said Yes") : "";
  const why = r.conflict ? `has ${r.conflict.title} (${r.conflict.category})`
    : !r.imported ? "hasn't connected a calendar, so this is based on time of day only"
    : r.features.late_evening ? "late in the evening"
    : r.features.early_morning ? "early in the morning"
    : r.features.back_to_back ? (r.minutesSince ? `only ${r.minutesSince} min after another commitment` : "coming straight from another commitment")
    : r.features.is_weekend ? "it's the weekend"
    : r.features.evening ? "evening"
    : "";
  if (yes) return why ? `${yes}, though ${why}` : yes;
  return why || "free, nothing on the calendar";
}

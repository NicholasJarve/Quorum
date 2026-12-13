// state.js — app state lives in memory; localStorage is only a convenience and may fail silently.

const KEY = "quorum.v1";

export const DEMO_EVENT = {
  title: "TO 301 final project meeting",
  startDate: "2026-12-14",
  endDate: "2026-12-18",
  dayStart: 8 * 60,
  dayEnd: 21 * 60,
  duration: 60,
  attendees: [
    { id: "p1", required: true }, { id: "p2", required: true }, { id: "p3", required: true },
    { id: "p4", required: false }, { id: "p5", required: false }, { id: "p6", required: false },
    { id: "p7", required: false }, { id: "p8", required: false },
  ],
};

export function defaultState(D) {
  return {
    event: structuredClone(DEMO_EVENT),
    // Simulated: classmates have already connected their (simulated) calendars; "Me" has not yet.
    imported: { p1: false, p2: true, p3: true, p4: true, p5: true, p6: true, p7: true, p8: true },
    // Explicit answers: avail[personId][slotKey] = "yes" | "no". Missing = no answer (model decides).
    // Classmates start with their simulated answers from data/responses.json; "Me" starts blank.
    avail: structuredClone(D.responses),
    viewer: "p1",
    controls: {
      threshold: 0.8, mode: "single", k: 2, agg: "min",
      value: 10, penalty: 30, probs: [0.6, 0.25, 0.15],
    },
  };
}

export function loadState(D) {
  const base = defaultState(D);
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return base;
    const saved = JSON.parse(raw);
    return { ...base, ...saved, controls: { ...base.controls, ...(saved.controls || {}) } };
  } catch {
    return base;
  }
}

export function saveState(state) {
  try { localStorage.setItem(KEY, JSON.stringify(state)); } catch { /* storage unavailable: keep going in memory */ }
}

export function clearState() {
  try { localStorage.removeItem(KEY); } catch { /* ignore */ }
}

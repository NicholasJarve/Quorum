// data.js — load the exported model and simulated calendars, plus time/slot helpers.

export const SLOT_MIN = 30;
export const DAY_NAMES = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
export const DAY_LONG = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];

// Cache-busting version stamped onto this file's URL by tools/bump_version.py; reused for the JSON data.
const VERSION = new URL(import.meta.url).searchParams.get("v");

export async function loadData(base = "data/") {
  const get = f => fetch(base + f + (VERSION ? `?v=${VERSION}` : "")).then(r => { if (!r.ok) throw new Error(`${f}: HTTP ${r.status}`); return r.json(); });
  const [model, calendars, responses] = await Promise.all([get("model.json"), get("calendars.json"), get("responses.json")]);
  return prepare(model, calendars, responses);
}

// Turn raw JSON into lookup-friendly structures. Calendar events become minutes-of-day by weekday.
export function prepare(model, calendars, responses) {
  const hard = new Set(calendars.hard_categories);
  const people = calendars.people.map(p => ({
    id: p.id,
    name: p.name,
    events: p.events.map(e => ({
      title: e.title,
      category: e.category,
      hard: hard.has(e.category),
      dow: e.day,
      start: toMin(e.start.slice(11)),
      end: toMin(e.end.slice(11)),
      startISO: e.start,
      endISO: e.end,
    })),
  }));
  const coef = Object.fromEntries(model.features.map(f => [f.name, f.coef]));
  return { model, coef, calendars, responses: responses.answers, people, byId: Object.fromEntries(people.map(p => [p.id, p])), hard };
}

export const toMin = hhmm => { const [h, m] = hhmm.split(":").map(Number); return h * 60 + m; };
export const pad = n => String(n).padStart(2, "0");
export const minToHHMM = m => `${pad(Math.floor(m / 60))}:${pad(m % 60)}`;
export function fmtTime(m) {
  const h = Math.floor(m / 60), mm = m % 60, h12 = ((h + 11) % 12) + 1;
  return `${h12}${mm ? ":" + pad(mm) : ""}${h < 12 ? "am" : "pm"}`;
}

// Dates are handled as plain "YYYY-MM-DD" strings in local time (no time zones needed for a floating schedule).
export function parseDate(s) { const [y, m, d] = s.split("-").map(Number); return new Date(y, m - 1, d); }
export function isoDate(d) { return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; }
export const dowOf = s => (parseDate(s).getDay() + 6) % 7; // 0 = Monday
export function fmtDate(s) {
  const d = parseDate(s);
  return `${DAY_NAMES[dowOf(s)]} ${d.toLocaleString("en-US", { month: "short" })} ${d.getDate()}`;
}

export function datesInRange(start, end) {
  const out = [];
  const d = parseDate(start), last = parseDate(end);
  for (let i = 0; d <= last && i < 14; i++) { out.push(isoDate(d)); d.setDate(d.getDate() + 1); }
  return out;
}

// Every 30-minute slot inside the event's daily window, for every date in range.
export function buildSlots(ev) {
  const slots = [];
  for (const date of datesInRange(ev.startDate, ev.endDate)) {
    for (let m = ev.dayStart; m + SLOT_MIN <= ev.dayEnd; m += SLOT_MIN) {
      slots.push({ key: `${date}T${minToHHMM(m)}`, date, dow: dowOf(date), min: m });
    }
  }
  return slots;
}

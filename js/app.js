// app.js — bootstrap, routing, state changes and event handling.
import { loadData, buildSlots, datesInRange, fmtDate, fmtTime } from "./data.js?v=202612131757";
import { predictAll, predictSlot } from "./predict.js?v=202612131757";
import { buildCandidates, solveIP, feasibleRanked } from "./optimizer.js?v=202612131757";
import { decisionTable } from "./decision.js?v=202612131757";
import { loadState, saveState, clearState, defaultState } from "./state.js?v=202612131757";
import { buildICS, downloadICS } from "./ics.js?v=202612131757";
import * as UI from "./ui.js?v=202612131757";
import { renderGuide } from "./guide.js?v=202612131757";

const PAGES = ["home", "create", "availability", "results", "guide", "method"];
let D, state, ctx, devResult = null;
const ui = { day: 0, compare: false, errors: [] };
const $ = sel => document.querySelector(sel);
// Routes look like #/results or #/guide/expected (page, then an optional section to scroll to).
const route = () => (location.hash.replace(/^#\/?/, "") || "home").split("?")[0].split("/");
const page = () => route()[0];

// ------------------------------------------------------------------ derived state
function compute() {
  const ev = state.event, c = state.controls;
  const slots = buildSlots(ev);
  const pred = predictAll(D, state, slots);
  const cands = buildCandidates(ev, slots, pred, c.agg);
  const requiredIds = ev.attendees.filter(a => a.required).map(a => a.id);
  let ip;
  try { ip = solveIP(cands, ev, c); }
  catch (e) { console.error(e); ip = { feasible: false, chosen: [], objective: 0, k: 1, ms: 0, nVars: cands.length, nConstraints: 0, excluded: 0, error: e.message }; }
  const ranked = feasibleRanked(cands, ev, c.threshold);
  const bestUnconstrained = [...cands].sort((a, b) => b.value - a.value)[0];
  // Highest τ (on the slider's 5% grid) that would make the problem feasible, for the "lower threshold" button.
  const minReq = x => (requiredIds.length ? Math.min(...requiredIds.map(r => x.q[r])) : 1);
  const perDay = Object.values(cands.reduce((m, x) => ((m[x.date] = Math.max(m[x.date] ?? 0, minReq(x))), m), {})).sort((a, b) => b - a);
  const need = c.mode === "recurring" ? ip.k : 1;
  const tauMax = perDay.length >= need ? perDay[need - 1] : null;
  const floored = tauMax == null ? null : Math.floor(tauMax * 20 + 1e-9) / 20;
  // Payoff table: the IP pick plus the next two highest expected-attendance start times (feasible or not).
  const byValue = [...cands].sort((a, b) => b.value - a.value);
  const anchor = ip.chosen[0];
  const top3 = anchor ? [anchor, ...byValue.filter(x => x.key !== anchor.key)].slice(0, 3) : byValue.slice(0, 3);
  const dt = decisionTable(top3, requiredIds, c);
  ctx = { slots, pred, cands, ip, ranked, bestUnconstrained, requiredIds, dt, maxFeasibleTau: floored >= 0.5 ? floored : null };
  return ctx;
}

function commit({ rerender = true } = {}) {
  saveState(state);
  compute();
  if (rerender) render();
}

// ------------------------------------------------------------------ rendering
function render() {
  const p = PAGES.includes(page()) ? page() : "home";
  document.querySelectorAll("[data-nav]").forEach(a => (a.dataset.nav === p ? a.setAttribute("aria-current", "page") : a.removeAttribute("aria-current")));
  const el = $("#page");
  el.className = p === "results" ? "" : "narrow";
  const html = {
    home: () => UI.renderHome(D, state, ctx),
    create: () => UI.renderCreate(D, state, ui.errors),
    availability: () => UI.renderAvailability(D, state, ctx, ui),
    results: () => UI.renderResults(D, state, ctx),
    guide: () => renderGuide(D, state, ctx),
    method: () => UI.renderMethod(D, state, ctx),
  }[p]();
  el.innerHTML = devBanner() + html;
  if (p === "availability") syncDayScroll(false);
  const section = route()[1] && document.getElementById("g-" + route()[1]);
  if (section) section.scrollIntoView();
}

function devBanner() {
  if (!devResult) return "";
  return `<div class="dev-banner ${devResult.allPass ? "" : "fail"}">DEV CHECK ${devResult.allPass ? "PASSED" : "FAILED"}: IP vs brute force on the demo event, ${devResult.results.filter(r => r.pass).length}/${devResult.results.length} settings match (details in console).</div>`;
}

function updateResults() {
  for (const [id, fn] of [["rec", UI.renderRec], ["heat", UI.renderHeat], ["top", UI.renderTop], ["dt", UI.renderDecisionTable]]) {
    const el = document.getElementById(id);
    if (el) el.innerHTML = fn(D, state, ctx);
  }
}

function updateSlotRow(key) {
  const li = document.getElementById("li-" + key.replace(/[:]/g, ""));
  const slot = ctx.slots.find(s => s.key === key);
  if (li && slot) li.innerHTML = UI.renderSlot(D, ctx.pred[state.viewer][key], slot);
  updateCounts();
}

function updateCounts() {
  for (const d of datesInRange(state.event.startDate, state.event.endDate)) {
    const el = document.getElementById("cnt-" + d);
    if (el) el.textContent = `${ctx.slots.filter(s => s.date === d && ctx.pred[state.viewer][s.key].answer === "yes").length} yes`;
  }
  const w = document.getElementById("w2m");
  if (w && ui.compare) w.innerHTML = UI.renderW2M(D, state, ctx, state.viewer);
}

function syncDayScroll(smooth) {
  const days = $("#days");
  if (!days) return;
  const panel = days.children[ui.day];
  if (panel) days.scrollTo({ left: panel.offsetLeft - days.offsetLeft, behavior: smooth ? "smooth" : "instant" });
  document.querySelectorAll(".daytabs button").forEach((b, i) => b.setAttribute("aria-selected", String(i === ui.day)));
  document.querySelector(`.daytabs button[data-i="${ui.day}"]`)?.scrollIntoView({ block: "nearest", inline: "nearest" });
}

// ------------------------------------------------------------------ sheet & toast
function openSheet(title, body) {
  $("#sheet-title").textContent = title;
  $("#sheet-body").innerHTML = body;
  const d = $("#sheet");
  if (typeof d.showModal === "function") { if (!d.open) d.showModal(); } else d.setAttribute("open", "");
}
function closeSheet() { const d = $("#sheet"); if (d.close) d.close(); else d.removeAttribute("open"); }
let toastTimer;
function toast(msg) {
  const t = $("#toast");
  t.textContent = msg;
  t.classList.add("show");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.remove("show"), 2600);
}

function showSlotDetail(key) {
  const slot = ctx.slots.find(s => s.key === key);
  const r = predictSlot(D, state, state.viewer, slot);
  openSheet(`${fmtDate(slot.date)} · ${fmtTime(slot.min)}`, UI.renderSlotDetail(D, state, state.viewer, slot, r));
}

// ------------------------------------------------------------------ actions
function setAnswer(personId, key, value) {
  state.avail[personId] ??= {};
  if (value) state.avail[personId][key] = value;
  else delete state.avail[personId][key];
}

const actions = {
  "close-sheet": closeSheet,
  toggle(el) {
    const key = el.dataset.key;
    const r = ctx.pred[state.viewer][key];
    const stored = state.avail[state.viewer]?.[key] ?? null;
    // Free (calendar) slots default to Yes and hard conflicts to No, so those rows flip between the two;
    // null means "back to the calendar default". Other rows cycle Yes -> No -> no answer.
    let next;
    if (r.imported && !r.conflict) next = r.answer === "yes" ? "no" : null;
    else if (r.imported && r.conflict.hard) next = r.answer === "no" ? "yes" : null;
    else next = { null: "yes", yes: "no", no: null }[stored];
    setAnswer(state.viewer, key, next);
    if (r.imported && r.conflict?.hard && next === "yes") toast(`Marked Yes: you'd skip ${r.conflict.title} for this`);
    commit({ rerender: false });
    updateSlotRow(key);
  },
  detail(el) { showSlotDetail(el.dataset.key); },
  day(el) { ui.day = +el.dataset.i; syncDayScroll(true); },
  import() {
    state.imported[state.viewer] = true;
    commit();
    const n = D.byId[state.viewer].events.length;
    toast(`Imported ${n} events from ${D.byId[state.viewer].name}'s simulated calendar`);
  },
  disconnect() { state.imported[state.viewer] = false; commit(); toast("Calendar disconnected"); },
  "day-yes"(el) {
    // Select all: every time is Yes except hard conflicts, which need their own tap.
    let n = 0, hard = 0;
    for (const s of ctx.slots.filter(s => s.date === el.dataset.date)) {
      const r = ctx.pred[state.viewer][s.key];
      if (r.imported && r.conflict?.hard) { hard++; continue; }
      setAnswer(state.viewer, s.key, "yes"); n++;
    }
    commit();
    toast(`Marked ${n} times Yes` + (hard ? `. ${hard} hard-conflict times left as Busy: tap one to say Yes` : ""));
  },
  "day-clear"(el) {
    for (const s of ctx.slots.filter(s => s.date === el.dataset.date)) setAnswer(state.viewer, s.key, null);
    commit();
  },
  cell(el) {
    const c = ctx.cands.find(x => x.key === el.dataset.key);
    if (c) openSheet(UI.slotLabel(c), UI.renderCellDetail(D, state, ctx, c));
  },
  "set-duration"(el) { state.event.duration = +el.dataset.value; commit(); },
  "set-mode"(el) { state.controls.mode = el.dataset.value; commit(); },
  "set-k"(el) { state.controls.k = +el.dataset.value; commit(); },
  "set-agg"(el) { state.controls.agg = el.dataset.value; commit(); },
  "set-threshold"(el) { state.controls.threshold = +el.dataset.value; commit(); toast(`Threshold lowered to ${Math.round(state.controls.threshold * 100)}%`); },
  ics() {
    if (!ctx.ip.feasible) return;
    const N = state.event.attendees.length;
    const desc = `Recommended by Quorum (TO 301 prototype, simulated data). Expected attendance: ${ctx.ip.chosen.map(c => `${UI.slotLabel(c)}: ${c.value.toFixed(1)} of ${N}`).join("; ")}.`;
    const file = state.event.title.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "meeting";
    downloadICS(`${file}.ics`, buildICS(state.event.title, ctx.ip.chosen, desc));
    toast("Downloaded .ics. Open it to add to your calendar");
  },
  "reset-demo"() {
    clearState();
    state = defaultState(D);
    ui.errors = []; ui.day = 0;
    commit();
    toast("Demo reset");
  },
  "att-required"(el) {
    const a = state.event.attendees.find(x => x.id === el.dataset.id);
    if (a) { a.required = el.dataset.value === "1"; commit(); }
  },
};

// Form fields bound to state. LIVE fields update on every keystroke/drag without re-rendering the page;
// the rest update on "change" and re-render.
const LIVE = ["title", "threshold", "prob", "value", "penalty"];
function bind(el) {
  const k = el.dataset.bind, ev = state.event, c = state.controls;
  switch (k) {
    case "title": ev.title = el.value || "Untitled meeting"; commit({ rerender: false }); return;
    case "startDate": case "endDate": case "dayStart": case "dayEnd": case "duration": {
      const next = { ...ev, [k]: k.endsWith("Date") ? el.value : +el.value };
      const errs = [];
      if (!next.startDate || !next.endDate) errs.push("Pick both dates.");
      else if (next.endDate < next.startDate) errs.push("The end date is before the start date.");
      else if (datesInRange(next.startDate, next.endDate).length > 7 || datesInRange(next.startDate, next.endDate).at(-1) !== next.endDate) errs.push("Keep the range to 7 days or fewer.");
      if (next.dayEnd - next.dayStart < next.duration) errs.push("The daily window is shorter than the meeting.");
      ui.errors = errs;
      if (!errs.length) { Object.assign(ev, next); ui.day = 0; }
      commit();
      return;
    }
    case "att-include": {
      const id = el.dataset.id;
      if (el.checked) ev.attendees.push({ id, required: false });
      else if (ev.attendees.length > 1) ev.attendees = ev.attendees.filter(a => a.id !== id);
      else { toast("Invite at least one person"); el.checked = true; return; }
      const order = D.people.map(p => p.id);
      ev.attendees.sort((a, b) => order.indexOf(a.id) - order.indexOf(b.id));
      if (!ev.attendees.some(a => a.id === state.viewer)) state.viewer = ev.attendees[0].id;
      commit();
      return;
    }
    case "viewer": state.viewer = el.value; commit(); return;
    case "compare": ui.compare = el.checked; { const w = $("#w2m"); if (w) w.innerHTML = ui.compare ? UI.renderW2M(D, state, ctx, state.viewer) : ""; } return;
    case "threshold":
      c.threshold = +el.value;
      $("#thr-out").textContent = UI.pct(c.threshold);
      commit({ rerender: false }); updateResults(); return;
    case "prob": {
      c.probs[+el.dataset.j] = +el.value;
      const tot = c.probs.reduce((a, b) => a + b, 0) || 1;
      c.probs.forEach((p, j) => { const o = document.getElementById("pr-out-" + j); if (o) o.textContent = UI.pct(p / tot); });
      commit({ rerender: false }); updateResults(); return;
    }
    case "value": case "penalty": {
      const v = Number(el.value);
      if (!Number.isFinite(v) || v < 0) return;
      c[k] = v; commit({ rerender: false }); updateResults(); return;
    }
  }
}

// ------------------------------------------------------------------ wiring
function wire() {
  document.addEventListener("click", e => {
    const d = $("#sheet");
    if (e.target === d) { closeSheet(); return; } // backdrop
    const el = e.target.closest("[data-action]");
    if (!el) return;
    if (el.dataset.action === "toggle" && longPressed) { longPressed = false; return; }
    actions[el.dataset.action]?.(el, e);
  });
  document.addEventListener("keydown", e => {
    const el = e.target.closest?.('[role="button"][data-action]');
    if (el && (e.key === "Enter" || e.key === " ")) { e.preventDefault(); actions[el.dataset.action]?.(el, e); }
  });
  document.addEventListener("input", e => { const b = e.target.dataset?.bind; if (b && LIVE.includes(b)) bind(e.target); });
  document.addEventListener("change", e => { const b = e.target.dataset?.bind; if (b && !LIVE.includes(b)) bind(e.target); });

  // Long-press a slot row for details (no drag needed anywhere).
  let timer = null, start = null, longPressed = false;
  document.addEventListener("pointerdown", e => {
    const row = e.target.closest('.slot[data-action="toggle"]');
    if (!row || e.target.closest(".evbtn")) return;
    start = [e.clientX, e.clientY];
    longPressed = false;
    timer = setTimeout(() => { longPressed = true; showSlotDetail(row.dataset.key); }, 500);
  });
  const cancel = () => { clearTimeout(timer); timer = null; };
  document.addEventListener("pointerup", cancel);
  document.addEventListener("pointercancel", cancel);
  document.addEventListener("pointermove", e => { if (timer && start && Math.hypot(e.clientX - start[0], e.clientY - start[1]) > 10) cancel(); });
  document.addEventListener("contextmenu", e => { if (e.target.closest(".slot")) e.preventDefault(); });

  // Swiping the day carousel updates the selected tab.
  document.addEventListener("scroll", e => {
    if (e.target.id !== "days") return;
    const days = e.target;
    const i = Math.round(days.scrollLeft / days.clientWidth);
    if (i !== ui.day && i >= 0 && i < days.children.length) {
      ui.day = i;
      document.querySelectorAll(".daytabs button").forEach((b, j) => b.setAttribute("aria-selected", String(j === i)));
      document.querySelector(`.daytabs button[data-i="${i}"]`)?.scrollIntoView({ block: "nearest", inline: "nearest" });
    }
  }, true);

  window.addEventListener("hashchange", () => { closeSheet(); window.scrollTo(0, 0); render(); });
}

async function init() {
  try {
    D = await loadData();
  } catch (e) {
    console.error(e);
    $("#page").innerHTML = `<div class="card"><h2>Couldn't load the data</h2><p>${UI.esc(e.message)}</p>
      <p class="muted">If you opened <code>index.html</code> straight from disk, browsers block loading the JSON files. Run <code>python -m http.server</code> in the project folder and open <code>http://localhost:8000</code>.</p></div>`;
    return;
  }
  state = loadState(D);
  if (!state.event.attendees.some(a => a.id === state.viewer)) state.viewer = state.event.attendees[0].id;
  wire();
  compute();
  if (new URLSearchParams(location.search).get("dev") === "1") {
    const { runDevCheck } = await import("./devcheck.js?v=202612131757");
    devResult = runDevCheck(D);
  }
  render();
}

init();

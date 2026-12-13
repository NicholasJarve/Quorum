# Quorum: technical notes (draft)

*Prototype for TO 301. All data described here is simulated. Numbers below come from `data/model.json` (seed 301).*

## 1. Inputs → model → outputs

**Inputs.**
- For each invitee, a week of calendar events with a start time, end time and category: class, work, appointment, club meeting, gym, study or social.
- The event definition: dates, daily window, duration, and which attendees are required.
- Any explicit Yes/No availability answers.

**Model.** A logistic regression (statsmodels `Logit`) predicts whether a person attends a meeting slot. Features, all binary, relative to a baseline of a free weekday slot between 9:00 and 16:59 that is not back-to-back:
- the category of the calendar event overlapping the slot (7 dummies)
- early morning (< 9:00), evening (17:00–19:59), late evening (≥ 20:00)
- back-to-back (previous commitment ended ≤ 15 min before)
- weekend

Training data is 2,000 simulated past invitations generated from a known logistic process (`model/simulate.py`), with a 75/25 train/holdout split.

| | Value |
|---|---|
| Holdout accuracy | 74.9% (majority-class baseline 56.8%) |
| Holdout AUC | 0.803 |
| McFadden pseudo-R² | 0.221 |
| Intercept | 1.93 → baseline P(attend) ≈ 87% |

All 12 fitted coefficients have the same sign as the true simulation parameters. Hard conflicts dominate: class −4.30, work −2.92, appointment −2.23. Soft conflicts are moderate: social −1.29, club −1.10, study −0.71, gym −0.60. Early morning (−1.05), late evening (−0.98), weekend (−0.66) and back-to-back (−0.33) all lower attendance. The evening effect (−0.15) is not statistically significant in this sample (p = 0.36). Plain-English interpretations are in `data/model_notes.md`.

**Outputs.** In the browser, the exported coefficients give P(attend) for every person × 30-minute slot. Explicit answers then override the model through a stated rule:
- **No** → P = 0
- **Yes** → P′ = P + 0.75(1 − P)
- **no answer, imported calendar** → free slot is shown as Yes but keeps the model P (the calendar is already in the model, so an automatic Yes adds no information; only a Yes the person gives gets the boost); hard conflict defaults to No; soft conflict → model P
- **no answer, no calendar** → model P

A person can tap a hard conflict to Yes ("I'd skip this class"). "Select all" marks free and soft-conflict times Yes and leaves hard conflicts for an explicit tap.

The 0.75 factor is a design assumption, not an estimate.

## 2. Prediction → decision

**Aggregation.** A meeting of length L covers L/30 consecutive slots. Person i's probability for a meeting starting at s, q_is, is the **minimum** of their slot probabilities (default: they must make the whole meeting) or optionally the **product**.

**Integer program** (javascript-lp-solver, in the browser). Binary x_s for each feasible start time s:

- maximize Σ_s (Σ_i q_is) x_s, i.e. expected attendance
- subject to:
  - Σ_s x_s = k (k = 1, or k sessions in recurring mode)
  - (q_rs − τ) x_s ≥ 0 for every required attendee r and every s (default τ = 0.8)
  - Σ_{s on day d} x_s ≤ 1 for every day d (recurring mode only)

The prediction feeds the decision directly: the q_is are the objective coefficients and the constraint data. The demo event has 125 candidate start times. A dev-only check (`?dev=1`) compares the IP solution with brute-force enumeration across 18 settings (min/product, τ ∈ {0.5, 0.8, 0.85}, k ∈ {1, 2, 3}) and they match in all 18.

In the demo, the slot with the highest expected attendance is Tue 12:00 (7.5 of 8). Required attendee Jordan has a gym session then, though, and is predicted at 79%, below τ. The IP therefore picks Mon 1:00pm (7.3 of 8), and the app explains this trade-off on the recommendation card. Lowering τ to 0.75 switches the answer to Tue 12:00.

**Decision under uncertainty.** The IP pick and the two other highest-expected-attendance start times (which may violate τ) are scored under three scenarios:
- as predicted
- "soft conflicts win": P halved for anyone with an unanswered gym/study/social/club conflict
- pessimistic: anyone below 80% drops out

Payoff = V·E[attendees] − Penalty·P(any required attendee missing), assuming independent attendance. The organizer can adjust V, Penalty and the scenario probabilities. The app reports the EMV, maximax, maximin and minimax-regret choices. At the defaults (V = 10, Penalty = 30, probabilities 60/25/15) all four criteria pick the IP's slot. At lower penalties, maximax can switch to the higher-variance Tue 12:00.

## 3. Implemented vs. simulated vs. missing

| Implemented | Simulated | Not yet built |
|---|---|---|
| Logistic regression (fit in Python, scored in the browser) | 8 people and their calendars | Real Google OAuth / Calendar API |
| Integer program, verified against brute force | Classmates' availability answers | Multi-user sync, shareable links |
| Payoff table: EMV, maximax, maximin, minimax regret | 2,000-row attendance history | Backend storage, accounts |
| Mobile availability UI, heatmap, live controls, .ics export | "Import from Google Calendar" | Attendance logging and retraining |

Known limitations:
- The model is correctly specified by construction, because the data was simulated from a logistic process with these features. Real data will be noisier.
- The simulation includes person-level reliability that the model omits.
- Independence across attendees is assumed in the payoff penalty.
- Simulated calendars are a single template week applied by weekday.

## 4. Data feasibility

- **Calendars.** Google Calendar's `freeBusy.query` returns busy intervals but not event titles. That is enough for free/busy, but not for the conflict categories this model uses. Classifying events requires `events.list` with a read-only scope (`calendar.readonly` or `calendar.events.readonly`), followed by keyword classification and a one-tap user correction.
- **Access constraint.** These scopes are "sensitive" scopes. Until an app completes Google's OAuth verification it stays in testing mode, where only test users explicitly listed in the Google Cloud console can authorize it. That works for a class pilot, not for a public launch.
- **Attendance history.** No public dataset links meeting invitations to attendance. The app would have to log its own: the features at invite time plus a post-meeting "Did you make it?" check-in or organizer roll call. The simulated population model would serve as the starting prior until enough real history exists to refit it and add person-level effects.
- **Privacy.** Store derived features (category, timing) rather than raw event titles, request minimal scopes, and never show one attendee's calendar to another.

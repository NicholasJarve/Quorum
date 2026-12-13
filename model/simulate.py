"""
simulate.py — generate all simulated data used by Quorum.

Outputs (written to ../data/):
  calendars.json  one template week of calendar events for 8 simulated people
  history.csv     ~2,000 simulated past meeting invitations with attended (0/1)

Everything here is SIMULATED. No real people, calendars, or attendance records.
Seeded, so running it again reproduces the exact same files.

----------------------------------------------------------------------------
TRUE DATA-GENERATING PROCESS for `attended` (what train.py should recover)
----------------------------------------------------------------------------
  logit P(attend) = INTERCEPT
                  + CONFLICT_EFFECT[conflict_category]
                  + 1[slot_hour < 9]          * EARLY_MORNING
                  + 1[17 <= slot_hour < 20]   * EVENING
                  + 1[slot_hour >= 20]        * LATE_EVENING
                  + 1[minutes_since_previous_commitment <= 15] * BACK_TO_BACK
                  + is_weekend                * WEEKEND
                  + person_effect[person_id]   (random, sd = PERSON_SD; NOT modeled)

The person effect is deliberately left out of the fitted model: it stands in for
individual reliability the app would not know about a new user, and it adds
realistic noise the regression has to live with.
"""
from pathlib import Path
import json

import numpy as np
import pandas as pd

SEED = 301
rng = np.random.default_rng(SEED)
OUT = Path(__file__).resolve().parent.parent / "data"
OUT.mkdir(exist_ok=True)

# ---------------------------------------------------------------- true parameters
INTERCEPT = 2.0  # free, midday, weekday, not back-to-back -> P ~ 0.88
CONFLICT_EFFECT = {
    "none": 0.0,
    "class": -5.0,          # hard: attendance near 0
    "work": -3.0,           # hard
    "appointment": -2.5,    # hard
    "club meeting": -1.2,   # soft
    "social": -1.0,         # soft
    "gym": -0.8,            # soft: only a moderate drop
    "study": -0.6,          # soft: only a moderate drop
}
EARLY_MORNING = -1.0  # slot starts before 9:00
EVENING = -0.3        # 17:00-19:59
LATE_EVENING = -1.2   # 20:00 or later
BACK_TO_BACK = -0.4   # previous commitment ended <= 15 min before
WEEKEND = -0.5
PERSON_SD = 0.3

CATEGORIES = [c for c in CONFLICT_EFFECT if c != "none"]
HARD = {"class", "work", "appointment"}

PEOPLE = [
    ("p1", "Me"), ("p2", "Jordan"), ("p3", "Priya"), ("p4", "Marcus"),
    ("p5", "Sofia"), ("p6", "Ethan"), ("p7", "Aisha"), ("p8", "Liam"),
]

# ---------------------------------------------------------------- calendars.json
# Template week Mon 2026-12-14 .. Sun 2026-12-20. The app applies it by weekday.
WEEK_START = pd.Timestamp("2026-12-14")
MWF, TR = [0, 2, 4], [1, 3]

COURSES = [  # (title, days, start hour, duration hours)
    ("ECON 101 Lecture", MWF, 9.0, 1.0),
    ("STATS 250 Lecture", TR, 13.0, 1.5),
    ("STATS 250 Lab", [2], 15.0, 1.0),
    ("ENVIRON 139 Lecture", MWF, 11.0, 1.0),
    ("ACC 271 Lecture", TR, 8.5, 1.5),
    ("BCOM 250 Section", MWF, 13.0, 1.0),
    ("CLCIV 101 Lecture", TR, 14.5, 1.5),
    ("MATH 115 Lecture", MWF, 10.0, 1.0),
    ("PSYCH 111 Lecture", MWF, 14.0, 1.0),
    ("SPANISH 232", MWF, 12.0, 1.0),
    ("EECS 183 Lab", [3], 16.0, 2.0),
    ("STRATEGY 290 Section", TR, 11.5, 1.5),
]
TO301 = ("TO 301 Lecture", TR, 10.0, 1.5)  # the whole study group shares this class
JOBS = [
    "Shift — Michigan Union front desk", "Shift — Ross café",
    "Research assistant hours", "Shift — Rec center desk", "Tutoring (paid)",
]
CLUBS = [
    ("180DC team meeting", 19.0, 1.0), ("Finance club GBM", 19.5, 1.0),
    ("Intramural soccer", 21.0, 1.0), ("Sustainability club meeting", 18.0, 1.0),
    ("Case comp prep", 18.5, 1.5), ("A cappella rehearsal", 20.0, 2.0),
]
GYM = ["Gym — lifting", "Run on the Diag", "Climbing wall", "Gym — legs day", "Yoga class"]
STUDY = ["Library study block", "Problem set grind (Shapiro)", "Group study — ACC 271",
         "Reading for CLCIV", "Office hours prep"]
SOCIAL = ["Dinner with friends", "Movie night", "Game night", "Hockey game at Yost",
          "Coffee catch-up", "Party on State St"]
APPTS = ["Advising appointment", "Dentist", "Career coaching (Ross OCM)", "Doctor's appointment"]


def ev(day, start, dur, title, category):
    s = WEEK_START + pd.Timedelta(days=day) + pd.Timedelta(hours=start)
    e = s + pd.Timedelta(hours=dur)
    return {"title": title, "category": category, "day": int(day),
            "start": s.strftime("%Y-%m-%dT%H:%M"), "end": e.strftime("%Y-%m-%dT%H:%M")}


def overlaps(events, day, start, dur):
    for e in events:
        if e["day"] != day:
            continue
        es = pd.Timestamp(e["start"]); ee = pd.Timestamp(e["end"])
        s = WEEK_START + pd.Timedelta(days=day) + pd.Timedelta(hours=start)
        if s < ee and s + pd.Timedelta(hours=dur) > es:
            return True
    return False


def add(events, day, start, dur, title, category):
    if not overlaps(events, day, start, dur):
        events.append(ev(day, start, dur, title, category))
        return True
    return False


def person_calendar(idx):
    events = []
    # Classes: TO 301 for everyone, plus 3 other courses
    for d in TO301[1]:
        add(events, d, TO301[2], TO301[3], TO301[0], "class")
    for ci in rng.choice(len(COURSES), size=3, replace=False):
        title, days, start, dur = COURSES[ci]
        for d in days:
            add(events, d, start, dur, title, "class")
    # Work: about half the group has a part-time job (2-3 shifts)
    if rng.random() < 0.55:
        job = JOBS[rng.integers(len(JOBS))]
        for d in rng.choice(6, size=rng.integers(2, 4), replace=False):
            add(events, int(d), float(rng.choice([12, 15, 16, 17])), float(rng.choice([2, 3, 3.5])), job, "work")
    # Club meetings: 1-2 weekly, evenings
    for ci in rng.choice(len(CLUBS), size=rng.integers(1, 3), replace=False):
        title, start, dur = CLUBS[ci]
        add(events, int(rng.integers(0, 4)), start, dur, title, "club meeting")
    # Gym: 3-5 sessions, morning or late afternoon habit
    morning = rng.random() < 0.4
    for d in rng.choice(7, size=rng.integers(3, 6), replace=False):
        start = float(rng.choice([7.0, 7.5])) if morning else float(rng.choice([16.5, 17.0, 17.5, 18.0]))
        add(events, int(d), start, float(rng.choice([1.0, 1.5])), GYM[rng.integers(len(GYM))], "gym")
    # Study: 3-4 blocks
    for _ in range(rng.integers(3, 5)):
        d = int(rng.integers(0, 7))
        add(events, d, float(rng.choice([14, 15, 16, 19, 20])), 2.0, STUDY[rng.integers(len(STUDY))], "study")
    # Social: Thu-Sun evenings, plus maybe a weekday dinner
    for d in rng.choice([3, 4, 5, 6], size=rng.integers(2, 4), replace=False):
        add(events, int(d), float(rng.choice([18.0, 19.0, 20.0, 21.0])), float(rng.choice([1.5, 2.0, 3.0])),
            SOCIAL[rng.integers(len(SOCIAL))], "social")
    if rng.random() < 0.5:
        add(events, int(rng.integers(0, 3)), 18.0, 1.0, "Dinner with friends", "social")
    # Appointment: 0-1
    if rng.random() < 0.7:
        add(events, int(rng.integers(0, 5)), float(rng.choice([9.5, 11.0, 13.5, 15.5])), 1.0,
            APPTS[rng.integers(len(APPTS))], "appointment")
    return sorted(events, key=lambda e: e["start"])


people_events = [person_calendar(i) for i in range(len(PEOPLE))]

# Demo storyline (deliberate, not random): Jordan, a required attendee, lifts on Tuesday at noon,
# the slot the rest of the group says yes to (see responses below). A soft conflict like this is
# exactly what a binary free/busy grid gets wrong. It lets the "required ≥ threshold" constraint bind.
STORY_PERSON, STORY_DAY, STORY_START, STORY_DUR = 1, 1, 12.0, 1.0
add(people_events[STORY_PERSON], STORY_DAY, STORY_START, STORY_DUR, "Gym — lifting", "gym")
people_events[STORY_PERSON].sort(key=lambda e: e["start"])

calendars = {
    "simulated": True,
    "note": "SIMULATED template week (Mon 2026-12-14 to Sun 2026-12-20). The app applies it by weekday.",
    "week_start": WEEK_START.strftime("%Y-%m-%d"),
    "seed": SEED,
    "hard_categories": sorted(HARD),
    "soft_categories": sorted(set(CATEGORIES) - HARD),
    "people": [{"id": pid, "name": name, "events": people_events[i]} for i, (pid, name) in enumerate(PEOPLE)],
}
(OUT / "calendars.json").write_text(json.dumps(calendars, indent=1), encoding="utf-8", newline="\n")

# ---------------------------------------------------------------- history.csv
N = 2000
person_ids = [p for p, _ in PEOPLE]
person_effect = dict(zip(person_ids, rng.normal(0, PERSON_SD, len(person_ids))))

conflict_probs = {"none": 0.50, "class": 0.08, "work": 0.06, "appointment": 0.04,
                  "club meeting": 0.07, "social": 0.07, "gym": 0.09, "study": 0.09}
rows = pd.DataFrame({
    "person_id": rng.choice(person_ids, N),
    "slot_hour": rng.choice(np.arange(8.0, 22.0, 0.5), N),
    "day_of_week": rng.integers(0, 7, N),  # 0 = Monday
    "conflict_category": rng.choice(list(conflict_probs), N, p=list(conflict_probs.values())),
})
# minutes since the previous commitment ended; 240 = "4h+ or nothing earlier that day"
back = rng.random(N) < 0.25
rows["minutes_since_previous_commitment"] = np.where(
    back, rng.integers(0, 16, N), rng.integers(16, 241, N))
rows["is_weekend"] = (rows["day_of_week"] >= 5).astype(int)

h = rows["slot_hour"]
logit = (INTERCEPT
         + rows["conflict_category"].map(CONFLICT_EFFECT)
         + EARLY_MORNING * (h < 9)
         + EVENING * ((h >= 17) & (h < 20))
         + LATE_EVENING * (h >= 20)
         + BACK_TO_BACK * (rows["minutes_since_previous_commitment"] <= 15)
         + WEEKEND * rows["is_weekend"]
         + rows["person_id"].map(person_effect))
rows["attended"] = (rng.random(N) < 1 / (1 + np.exp(-logit))).astype(int)
rows.to_csv(OUT / "history.csv", index=False, lineterminator="\n")

# true parameters, saved so train.py / the site can show recovered vs. true
true_params = {
    "intercept": INTERCEPT,
    **{f"conflict_{k.replace(' ', '_')}": v for k, v in CONFLICT_EFFECT.items() if k != "none"},
    "early_morning": EARLY_MORNING, "evening": EVENING, "late_evening": LATE_EVENING,
    "back_to_back": BACK_TO_BACK, "is_weekend": WEEKEND, "person_sd_not_modeled": PERSON_SD,
}
(OUT / "true_params.json").write_text(json.dumps(true_params, indent=1), encoding="utf-8", newline="\n")

# ---------------------------------------------------------------- responses.json
# Simulated answers from the 7 classmates for the demo event (Mon-Fri 2026-12-14..18, 8:00-21:00).
# "Me" (p1) has not answered; that is the grader's job in the demo. Hard conflicts need no answer
# (the app locks them). Answer rates:
#   free slot:          45% "yes", 8% "no" (plans not on the calendar), rest unanswered
#   soft-conflict slot: 15% "yes", 30% "no", rest unanswered
# Answers are drawn per hour block (both half-hours get the same answer), the way people actually fill these in.
# Storyline: every classmate except Jordan answers "yes" for Tuesday 12:00-13:00.
RESP = {"free": (0.45, 0.08), "soft": (0.15, 0.30)}
responses = {}
for i, (pid, _) in enumerate(PEOPLE):
    if pid == "p1":
        continue
    ans = {}
    for day in range(5):
        date = (WEEK_START + pd.Timedelta(days=day)).strftime("%Y-%m-%d")
        for hour in range(8, 21):
            u = rng.random()
            for half in (0.0, 0.5):
                t = hour + half
                cats = [e["category"] for e in people_events[i]
                        if e["day"] == day and overlaps([e], day, t, 0.5)]
                if any(c in HARD for c in cats):
                    continue
                p_yes, p_no = RESP["soft" if cats else "free"]
                key = f"{date}T{int(t):02d}:{int(half * 60):02d}"
                if u < p_yes:
                    ans[key] = "yes"
                elif u < p_yes + p_no:
                    ans[key] = "no"
            if day == STORY_DAY and hour == int(STORY_START) and pid != PEOPLE[STORY_PERSON][0]:
                for half in ("00", "30"):
                    ans[f"{date}T12:{half}"] = "yes"
    responses[pid] = ans
(OUT / "responses.json").write_text(json.dumps({
    "simulated": True,
    "note": "SIMULATED availability answers from the 7 classmates for the demo event. Keys are 30-minute slot starts.",
    "answers": responses}, indent=1), encoding="utf-8", newline="\n")

print(f"calendars.json: {sum(len(p['events']) for p in calendars['people'])} events for {len(PEOPLE)} people")
print(f"responses.json: {sum(len(a) for a in responses.values())} simulated answers from {len(responses)} classmates")
print(f"history.csv: {len(rows)} rows, attendance rate {rows['attended'].mean():.3f}")

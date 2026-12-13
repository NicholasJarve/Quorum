"""
train.py — fit the attendance model and export it for the browser.

Reads  ../data/history.csv   (from simulate.py)
Writes ../data/model.json     coefficients, encoding, holdout metrics
       ../data/model_notes.md plain-English interpretation of each coefficient

Model: logistic regression (statsmodels Logit), 75/25 train/holdout split.
"""
from pathlib import Path
import json

import numpy as np
import pandas as pd
import statsmodels.api as sm

SEED = 301
DATA = Path(__file__).resolve().parent.parent / "data"
df = pd.read_csv(DATA / "history.csv")
true_params = json.loads((DATA / "true_params.json").read_text(encoding="utf-8"))

# ---------------------------------------------------------------- feature encoding
# Baseline (all zeros): no conflict, 9:00-16:59, weekday, >15 min since last commitment.
CONFLICTS = ["class", "work", "appointment", "club meeting", "social", "gym", "study"]
FEATURES = {
    **{f"conflict_{c.replace(' ', '_')}": f"Slot overlaps a '{c}' calendar event" for c in CONFLICTS},
    "early_morning": "Slot starts before 9:00",
    "evening": "Slot starts 17:00-19:59",
    "late_evening": "Slot starts 20:00 or later",
    "back_to_back": "Previous commitment ended 15 minutes or less before the slot",
    "is_weekend": "Saturday or Sunday",
}


def encode(d):
    X = pd.DataFrame(index=d.index)
    for c in CONFLICTS:
        X[f"conflict_{c.replace(' ', '_')}"] = (d["conflict_category"] == c).astype(int)
    h = d["slot_hour"]
    X["early_morning"] = (h < 9).astype(int)
    X["evening"] = ((h >= 17) & (h < 20)).astype(int)
    X["late_evening"] = (h >= 20).astype(int)
    X["back_to_back"] = (d["minutes_since_previous_commitment"] <= 15).astype(int)
    X["is_weekend"] = d["is_weekend"].astype(int)
    return X[list(FEATURES)]


def auc(y, p):
    """ROC AUC via the Mann-Whitney rank formula (ties get average rank)."""
    ranks = pd.Series(p).rank().to_numpy()
    y = np.asarray(y)
    n1, n0 = y.sum(), len(y) - y.sum()
    return float((ranks[y == 1].sum() - n1 * (n1 + 1) / 2) / (n1 * n0))


rng = np.random.default_rng(SEED)
test_mask = rng.random(len(df)) < 0.25
train, test = df[~test_mask], df[test_mask]

X_train = sm.add_constant(encode(train))
fit = sm.Logit(train["attended"], X_train).fit(disp=False)
print(fit.summary())

p_test = fit.predict(sm.add_constant(encode(test), has_constant="add"))
y_test = test["attended"].to_numpy()
accuracy = float(((p_test >= 0.5).astype(int) == y_test).mean())
test_auc = auc(y_test, p_test.to_numpy())
majority = float(max(y_test.mean(), 1 - y_test.mean()))
print(f"\nHoldout n={len(test)}  accuracy={accuracy:.3f}  AUC={test_auc:.3f}  "
      f"(always-predict-majority accuracy={majority:.3f})")

# ---------------------------------------------------------------- sign check vs. truth
print("\nSign check (fitted vs. true):")
ok = True
for name in FEATURES:
    est, tru = fit.params[name], true_params[name]
    same = np.sign(est) == np.sign(tru)
    ok &= bool(same)
    print(f"  {name:24s} fitted {est:+.2f}   true {tru:+.2f}   {'OK' if same else 'SIGN MISMATCH'}")
print("All signs match." if ok else "WARNING: at least one sign does not match.")

# ---------------------------------------------------------------- export model.json
ci = fit.conf_int()
model = {
    "simulated": True,
    "model": "logistic regression (statsmodels Logit)",
    "target": "attended (1 = person attended the meeting slot they were invited to)",
    "intercept": float(fit.params["const"]),
    "baseline": "no conflict, slot starts 9:00-16:59, weekday, more than 15 min since previous commitment",
    "features": [
        {"name": n, "description": FEATURES[n], "coef": float(fit.params[n]),
         "std_err": float(fit.bse[n]), "p_value": float(fit.pvalues[n]),
         "ci_low": float(ci.loc[n, 0]), "ci_high": float(ci.loc[n, 1]),
         "odds_ratio": float(np.exp(fit.params[n])), "true_coef": true_params[n]}
        for n in FEATURES
    ],
    "encoding": {
        "conflict_categories": CONFLICTS,
        "hard_categories": ["class", "work", "appointment"],
        "early_morning_before_hour": 9, "evening_from_hour": 17, "late_evening_from_hour": 20,
        "back_to_back_max_minutes": 15, "weekend_days": [5, 6], "day_of_week": "0 = Monday",
        "multiple_conflicts": "if a slot overlaps several events, use the one with the most negative coefficient",
    },
    "true_intercept": true_params["intercept"],
    "metrics": {
        "n_train": int(len(train)), "n_holdout": int(len(test)),
        "holdout_accuracy": accuracy, "holdout_auc": test_auc,
        "holdout_majority_baseline_accuracy": majority,
        "pseudo_r2_mcfadden": float(fit.prsquared),
        "train_attendance_rate": float(train["attended"].mean()),
    },
}
(DATA / "model.json").write_text(json.dumps(model, indent=1), encoding="utf-8", newline="\n")

# ---------------------------------------------------------------- model_notes.md
def sigmoid(z):
    return 1 / (1 + np.exp(-z))


b0 = model["intercept"]
lines = [
    "# Attendance model: plain-English interpretation",
    "",
    "_Generated by `model/train.py` from SIMULATED data (`data/history.csv`). Do not read these as real-world estimates._",
    "",
    f"**Model:** logistic regression of `attended` (0/1) on calendar-conflict and timing features. "
    f"Trained on {model['metrics']['n_train']} simulated invitations, evaluated on a {model['metrics']['n_holdout']}-row holdout.",
    "",
    f"**Holdout performance:** accuracy {accuracy:.1%} (vs. {majority:.1%} from always predicting the majority class), "
    f"AUC {test_auc:.3f}, McFadden pseudo-R² {fit.prsquared:.3f}.",
    "",
    f"**Baseline:** {model['baseline']}. "
    f"Intercept = {b0:+.2f} on the log-odds scale, i.e. a predicted attendance probability of **{sigmoid(b0):.0%}**.",
    "",
    "Each coefficient below is the change in log-odds when that feature is switched on, holding the others at baseline. "
    "The odds ratio is exp(coefficient). The last column converts it into a probability for an otherwise-baseline slot.",
    "",
    "| Feature | Coef. | Odds ratio | 95% CI (coef.) | P(attend) at baseline → with feature | True value used in simulation |",
    "|---|---|---|---|---|---|",
]
for f in model["features"]:
    lines.append(
        f"| {f['description']} | {f['coef']:+.2f} | {f['odds_ratio']:.2f} | [{f['ci_low']:+.2f}, {f['ci_high']:+.2f}] "
        f"| {sigmoid(b0):.0%} → {sigmoid(b0 + f['coef']):.0%} | {f['true_coef']:+.2f} |")
lines += ["", "## What each effect means", ""]
for f in model["features"]:
    pct = (f["odds_ratio"] - 1) * 100
    direction = "lower" if pct < 0 else "higher"
    lines.append(
        f"- **{f['description']}** ({f['name']}): the odds of attending are {abs(pct):.0f}% {direction} "
        f"(odds ratio {f['odds_ratio']:.2f}). For an otherwise-baseline slot, predicted attendance moves from "
        f"{sigmoid(b0):.0%} to {sigmoid(b0 + f['coef']):.0%}."
        + (" The coefficient is not statistically distinguishable from zero at the 5% level." if f["p_value"] > 0.05 else ""))
lines += [
    "",
    "## Takeaways for the scheduler",
    "",
    "- Hard conflicts (class, work, appointments) push attendance close to zero. These slots are effectively unavailable.",
    "- Soft conflicts (gym, study, social, club) only lower attendance moderately. A \"busy\" gym block is still often a workable slot, "
    "which a binary free/busy grid like When2Meet cannot express.",
    "- Time of day matters even with no conflict. Early mornings and late evenings are less reliable.",
    "- Back-to-back scheduling gives a small but real drop.",
    "",
    "## Caveats",
    "",
    "- The data is simulated from a known logistic process (see `model/simulate.py`), so the model is correctly specified by construction. "
    "Real attendance data would be messier.",
    "- The simulation includes a per-person reliability effect that the model deliberately omits, so some individual variation is unexplained.",
    "- The model predicts attendance for one 30-minute slot. The app combines slots for longer meetings (see Methodology).",
]
(DATA / "model_notes.md").write_text("\n".join(lines) + "\n", encoding="utf-8", newline="\n")
print("\nWrote data/model.json and data/model_notes.md")

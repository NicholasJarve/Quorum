# Design decisions and iterations

_A retrospective summary written after the build session, to make the reasoning easy to follow. The full, unedited conversation is in `01_claude_code_build_session.md`. Each entry notes where it happens there._

## 1. Classmate answers added to the simulated data
- **First version:** P(attend) came only from calendars. Nobody had answered Yes/No.
- **Problem found in testing:** the probabilities were nearly flat. Every free midday slot scored about 87% for everyone. At the default threshold (τ = 0.8), the "required attendee" constraint never changed the answer: τ = 0.5 and τ = 0.8 picked the same slot.
- **Change:** `simulate.py` now also generates seeded availability answers for the 7 classmates (`data/responses.json`), with documented answer rates for free and soft-conflict slots.
- **Why:** real groups have partial answers, and the override rule only matters if someone has answered. _(Log: Prompt 1, after the first "top slots" test.)_

## 2. One deliberate demo storyline
- **Change:** required attendee Jordan has a gym session Tue 12:00–13:00, the slot every other classmate said yes to. It is documented in `simulate.py` as intentional, not random.
- **Why:** it demonstrates the core idea in one example. Tue noon has the highest expected attendance (7.5 of 8), but Jordan is only 79% likely, so the IP picks Mon 1pm (7.3). Lowering τ to 0.75 flips it back. It shows a soft conflict is not the same as busy, and that the constraint binds. _(Log: Prompt 1.)_

## 3. Stress-test table redesigned
- **First version:** EMV / maximax / maximin over the top 3 *feasible* slots.
- **Problem:** all three slots scored identically in every scenario. Nobody in them had a soft conflict or a probability under 60%, so the criteria could never disagree and the table showed nothing.
- **Change:** compare the IP's pick against the two highest-expected-attendance alternatives, **even ones that break τ**. The penalty term then prices the risk of a required person missing instead of forbidding it.
- **Why:** the IP and the payoff table are different decision tools. The IP enforces a hard rule; the payoff table asks whether that rule is worth it under uncertainty. _(Log: Prompt 1, after the 375px screenshots.)_

## 4. Pessimistic scenario cutoff: 60% → 80%
- **Why:** at 60%, no attendee in the compared slots ever dropped, so "pessimistic" was identical to "as predicted." At 80%, Tue noon falls to 36.8 in that scenario, because Jordan drops and the required-missing penalty applies. _(Log: Prompt 1.)_

## 5. Defaults kept honest instead of tuned
- **Observation:** at the default payoff settings (value 10, penalty 30), all four criteria pick Mon 1pm.
- **Decision:** keep those defaults rather than pick numbers that force a disagreement. The page says the pick is robust and notes that maximax switches to Tue noon at Penalty ≤ 10. This was verified by running the numbers, not assumed. _(Log: Prompt 1, final checks.)_

## 6. Smaller engineering choices
- **Solver version:** javascript-lp-solver 1.0.3 (January 2026) instead of the newest 1.2.0, which was only about 2 weeks old.
- **Duration rule:** a person's probability for a 60-minute meeting = the **minimum** across its half-hours by default (they must make the whole meeting). The **product** is offered as a stricter alternative.
- **"Yes" override:** P′ = P + 0.75(1 − P), not 100%, because a yes given days ahead isn't a guarantee. This is labeled as an assumption, not an estimate.
- **Line endings:** Python on Windows was writing CRLF and producing noisy diffs. Fixed with explicit `newline="\n"` and `.gitattributes`.
- **Test harness:** the desktop test failed because state saved by the mobile test carried over. Fixed by clearing storage and reloading. It was not an app bug.

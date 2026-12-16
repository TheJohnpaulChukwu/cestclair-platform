# Engineering playbook · Preserve intent across conflicts

Use this checklist for a payment, reservation, permission grant or any action whose target can change in another session.

## Before writing code

Write the invariant and the smallest counterexample. Example: two operators try to reserve the same seat. After one wins, editing the other operator’s name must never create an unassigned booking. Count durable bookings and audit events. A disabled button alone proves only what was visible at one instant.

- List the states: undecided, selected with ID and version, conflicted, explicitly cancelled, explicitly independent, submitting, outcome unknown and acknowledged.
- Name the user gesture allowed to change each decision. Editing a description, reformatting a number and refreshing results cannot authorize a different action.
- Decide what can survive navigation and restart. Preserve unresolved operations by key until reconciled. Keep sensitive drafts out of unapproved storage.

## Review the boundaries

1. Render the relationship from typed state. Browser form serialization can omit disabled options, unchecked boxes and unmounted fields. Treat missing, blank, zero and explicit removal separately.
2. Recheck the command on submit, including Enter. Reject contradictory combinations. Show what changed and give the user an explicit way to cancel or reselect.
3. On the server, validate owner, current versions and exclusive use in the same transaction as the write. For exact retries return the original receipt. Reject key reuse with different intent. Never convert a failed link into a standalone effect.
4. Verify both sides of the rule. An explicit second independent operation with the same value must remain possible when permitted.

## Required regression for a consequential state transition

Capture a failing test on the old revision. Use two isolated sessions on one synthetic data set. Save a durable snapshot after the winner commits. Continue interacting in the losing session.

| Exercise                                                                    | Evidence                                                                     |
| --------------------------------------------------------------------------- | ---------------------------------------------------------------------------- |
| Refresh twice, change one unrelated field at a time, navigate away and back | Target and version retained or fresh explicit choice required                |
| Press Enter, invoke submit, replay stale request                            | No extra operation, unchanged relationships, totals and history after reload |
| Cancel, reselect, reverse session order                                     | Only the user-selected action succeeds                                       |
| Lose the response after commit, retry the same key                          | Same receipt, one effect                                                     |
| Deliberately create an independent operation of equal value                 | Distinct key and expected additional effect                                  |

Run service tests and real browser journeys in the repository verification command and require that command in CI. A local hook can run a fast subset. Record revision, fixture, failing assertion, corrected result and untested cases in the engineering log. Keep private evidence outside published code.

## Copy into another project's AGENTS.md

> For consequential writes, follow the intent-preservation playbook. Before fixing a conflict, reproduce it through the next user action and a durable read. Test cancellation, retry and legitimate independent actions. Include persisted effects and audit counts in the regression gate. Document the limits of verification.

## Check every mutable dependency

List each referenced record, the version the user saw, what may change it and the point that validates it under lock. In two sessions, change the dependency between selection and submission. Test both with and without refresh, including a change that leaves the displayed amount identical. Check missing versions independently from stale ones. Exercise both commit orders, compare durable state immediately after rejection and isolate deliberate side effects of later navigation. Replay an old receipt after changing the dependency again.

## Effective dates and first use

Test the same operation from another reporting period. Compare stable IDs, unassigned state, revisions and downstream forecasts after a rename, retirement and same-label replacement. Require an explicit action for a different identity. Include unchanged Save, whitespace and case-only changes. Race initialization against the first write and a default change, then reverse the order. Opening a screen must never be the sole path that protects an effective snapshot.

## Separate editing from consent

After a conflict, keep the unresolved choice in the draft independently of its text. Typing, pasting, clearing, editing and reversing an edit can change a suggestion. Only an explicit resolution action can accept the new identity. Test the case where a perfectly valid request would carry the wrong user decision. Check that no second request leaves the browser before resolution, then verify the exact chosen ID and one persisted effect after a lost reply.

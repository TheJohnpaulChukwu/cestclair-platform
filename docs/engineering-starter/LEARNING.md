# Learning procedure

Use a short record when a correction, escaped defect, review finding or repeated instruction exposes a gap. A routine task with no lesson needs no new document.

1. **Describe the failure.** Capture a minimal synthetic example and the consequence. Remove private identifiers and credentials.
2. **Choose the narrowest fix.** A defect needs a regression test. A project decision belongs in its local record. A recurring engineering problem may warrant a portable rule. A preference needs a stated scope.
3. **Challenge the rule.** Give a counterexample where it would create needless work or weaken safety. Compare options against correctness, readability, operational cost and reversibility. Recommend a change when evidence warrants it.
4. **Apply and verify.** Update the owning document, template or automated check. Show that the check catches the original failure and accepts a legitimate case. Capture the evidence. Avoid duplicating the same rule in several documents.
5. **Carry it forward.** When the portable starter changes, increment its version and summarize the reason below. Review existing projects against the change during related work. Adopt explicitly, preserve stricter local rules and remove obsolete guidance. Never silently rewrite another repository.

## Example decisions

| Observation                                                     | Portable lesson                                           | Keep local                                  |
| --------------------------------------------------------------- | --------------------------------------------------------- | ------------------------------------------- |
| Reviewers had to open generic files to locate a database write. | Name the domain and role in the path.                     | Exact folder names and language conventions |
| Splitting route files exposed untested behavior.                | Verify each critical path and add the missing regression. | Coverage percentages and test runner        |
| Two applications need different database concurrency.           | Centralize ownership and budget connections by workload.  | Pool size, driver and timing values         |
| A retry arrived after another attempt had completed.            | Reject stale authority and publish one durable result.    | Queue provider and retry schedule           |

## Change history

- 1.0 · 17 December 2026. Initial portable workflow, project record and learning procedure.

<!-- Replace prompts with evidence for this exact change. Remove inapplicable prompts. Never include private records, identifiers, logs or machine paths. -->

<!-- Lead with the problem, resulting behavior and a concrete example. Say whether anything is visible to try. -->

## What changed

<!-- Explain the decision and affected contracts, data, permissions, concurrency, recovery and documentation. Identify any stack dependency. -->

## Verification

<!-- Include the failing behavior before the fix, commands and results on the final candidate, relevant coverage, migration and browser evidence. Distinguish local, hosted and independent review. State blocked or unrun checks. For docs, describe accuracy and link checks. -->

## Review focus

<!-- Identify the invariant most likely to break, how to challenge it, known limitations and rollback implications. -->

### Design and documentation

<!-- For code changes cite affected symbols, one product guarantee and the test protecting it. Explain inapplicable checks. For prose-only changes replace this checklist with a brief scope note. -->

- [ ] Readability and simplicity reviewed. Success and failure paths, safety checks and writes are easy to trace. Any extra complexity has a concrete reason.
- [ ] Names convey domain meaning, units and effects at the point of use. A reviewer can explain each changed identifier without opening its implementation.
- [ ] Paths identify the domain and responsibility, tests mirror the feature and dependencies remain acyclic.
- [ ] Every touched class has `@author Johnpaul Chukwu` and its original writing date as `@Date YYYY-MM-DD`.
- [ ] Class and method TSDoc explains responsibility, technical behavior and product consequences.
- [ ] OOP and SOLID reviewed for state ownership, responsibility, extension, substitution, interface size and dependency direction.
- [ ] DRY and KISS reviewed for a single authoritative rule and the simplest safe implementation.

## Scope and trying it

<!-- Give reproducible synthetic steps and expected outcomes, deferred work and deployment status. Link to reviewer-accessible guidance with full URLs. Include safe implemented UI images for visual changes or state capture limitations. Label prototype references. -->

- [ ] Python changes meet the same documentation and attribution rules and pass locked Ruff, mypy, pytest and coverage checks.

# Project record

Complete the relevant sections during setup. Replace prompts with verified facts. Mark unknowns explicitly. Link existing sources of truth instead of copying them.

## Outcome and boundaries

- Who uses the product, what should they accomplish and how will we demonstrate it?
- Which data, user decisions or permissions must remain protected?
- What is authorized now, what is deferred and which decisions need the owner?

## Architecture and setup

- Identify each deployable app, its responsibilities, entry point, configuration, tests and allowed dependencies.
- Record runtime versions, lockfiles, setup commands, external dependencies and safe local fixtures.
- Record where secrets come from without recording their values. Identify who owns connection budgets, transactions, retries and shutdown.
- Record project-specific naming, documentation, branch and review requirements. Explain exceptions and when to revisit them.

## Verification and release

| Check         | Actual command or procedure | Expected evidence                                         |
| ------------- | --------------------------- | --------------------------------------------------------- |
| Clean setup   | To establish                | Reproducible installation                                 |
| Focused tests | To establish                | Red case followed by green                                |
| Full gate     | To establish                | Formatting, lint, types, tests and build where applicable |
| Recovery      | To establish                | Restart, restore or rollback under realistic failure      |
| Release       | Only when authorized        | Approved artifact, running version and smoke result       |

## Reusable work log entry

- Date, task and tested revision
- Observable result and protected behavior
- Decision, trade-off and rejected alternative if consequential
- Initial failing example or characterization
- Final checks, actual outcomes and blocked checks
- Remaining risks, rollback and next action
- Lesson, regression test or standard changed

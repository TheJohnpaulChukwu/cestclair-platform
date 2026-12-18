# Mandatory engineering standard

Applies to contributors and coding agents on every change. Use this live amendment alongside the [frozen planning baseline](baseline/docs/engineering.md) and [intent-preservation playbook](intent-preservation.md). This governs new work and touched behavior. Preserve stronger existing controls and applied migrations. Keep unrelated cleanup separate.

A change is ready only when its applicable checks have evidence. Mark missing checks **blocked** or **unrun**. Explain why a check is inapplicable. Never silently waive a requirement. Record any authorized exception, scope, residual risk, owner and revisit point. No procedure here grants permission to publish, access real data or change infrastructure.

## Carry lessons between projects

Use the [portable engineering starter](engineering-starter/AGENTS.md) when establishing a new project. Copy its three files to the new repository root, preserving existing instructions and merging deliberately where names overlap. Fill the [project record](engineering-starter/PROJECT.md) from actual requirements and verified commands. The new project must run independently of this checkout.

At handoff, apply the [learning procedure](engineering-starter/LEARNING.md) to repeated corrections and consequential review findings. Record the failure, rule, counterexample and evidence. Update the portable starter only when the lesson transfers. Version changes and review adoption in related projects explicitly. Existing project standards remain authoritative.

Exercise independent judgment. If the proposed approach adds avoidable complexity or risk, explain the consequence, compare a concrete alternative and recommend the stronger option. Reconsider when new evidence arrives. Record material disagreements and the final decision without treating an owner preference as a technical fact.

## 1. Start with a contract

- Read the applicable decision, roadmap slice and acceptance examples. Inspect current behavior, nearby conventions, dependency versions, branch ancestry and local edits. Preserve other work. Identify one reviewable result and what remains out of scope.
- Write the expected behavior and smallest counterexample before coding. Specify inputs, outputs, ownership, failure behavior, affected records, allowed financial changes and what must remain unchanged. For an API change include example success, denial, invalid input, conflict and recovery. For financial work compute expected cents independently.
- Classify risk by effect. A documentation change that alters an engineering rule deserves review of the rule itself. For feature and API changes identify the reviewer and integration evidence. For financial policy, permissions, migrations, architecture or release changes document trade-offs, compatibility, failure containment, rollback and required independent assessment. Escalate material unresolved decisions before implementing them.
- Work in small vertical slices. One tested behavior, adapter, migration or user journey at a time. Stop at the boundary, review it and correct course before building dependent work. A large milestone is never a reason to review everything only at the end.

## 2. Test first, then simplify

| Stage    | Mandatory evidence                                                                                                                                                                                      |
| -------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Red      | Run a new or strengthened test on the unchanged implementation. Record the command, fixture, expected invariant, failing assertion and actual outcome. Reproduce a defect through its real entry point. |
| Green    | Make the smallest clear change that meets the contract. Rerun the same test unchanged. Prove legitimate neighboring cases still work.                                                                   |
| Refactor | Simplify while tests stay green. Review the complete stable diff, rerun affected checks and finish the full gate on the final candidate.                                                                |

A broken harness, missing database or unrelated failure proves nothing about behavior. A new missing API can establish a missing contract, but must also gain meaningful behavioral assertions. If a regression passes before the fix, investigate the fixture or premise. Never relax an assertion, skip a case, lower thresholds or blindly refresh snapshots to obtain green. If an expectation was wrong, correct it against the specification and repeat red.

For a behavior-preserving refactor, establish characterization tests first and compare outcomes. For documentation alone check claims, commands, formatting, links, baseline integrity and diff scope. Do not manufacture red evidence. After three unsuccessful repair rounds on one blocker, document attempts and results, reassess the hypothesis and report the obstacle before further repetition.

## 3. Design and coding style

- Follow local naming, Prettier and ESLint. Use domain names and units such as `amountCents`, `durationMs`, `effectiveMonth` and `expectedRevision`. Prefer guard clauses, named intermediate values, explicit comparisons and ordinary loops. Avoid nested ternaries, implicit coercion, surprising mutation and side effects hidden inside expressions.
- Prefer pure functions, plain data and composition. A class must own a cohesive responsibility such as a resource lifecycle or save queue. Introduce interfaces at real boundaries. Avoid generic repository hierarchies, speculative providers, global service locators and an interface per helper. Share financial rules and authorization checks. Accept harmless duplication when abstraction obscures intent.
- Keep UI, use cases, domain and adapters separate. UI renders results and collects decisions. Domain logic must run without React, a browser, a database or a model. Wire dependencies at startup. Inject clocks, schedulers and external adapters when behavior depends on them. Keep server modules and privileged configuration out of browser and shared imports.
- Keep strict TypeScript, `noUncheckedIndexedAccess` and `exactOptionalPropertyTypes`. Treat external data as unknown until parsed. Validate input and output at trust boundaries, including database values, files and model results. Keep transport, persistence and view types distinct when their meanings differ. Use explicit union states and narrowing. No unchecked cast, assertion, suppression or `any` as a substitute for validation.
- Give each async task a lifetime. Await work or supervise it with cancellation, deadlines and cleanup. Guard against late responses with session and generation identity. No import-time work, unhandled promises, swallowed failures or reliance on page unload for durability. Return distinguishable conflict, denied, invalid, expired, unavailable and unknown-outcome states.
- Keep dependencies explicit, minimal and pinned under the root npm lockfile and the intelligence uv lockfile. Record purpose, alternatives, compatibility, provenance, relevant advisories and removal path for additions. Review lockfile and generated diffs. Reproduce outputs from canonical sources. No private parent dependency or machine-specific build path.

### Python and application boundaries

Apply the same test-first, review, documentation, attribution and safety rules to Python. Use docstrings for classes, methods and consequential functions. Preserve the original author and date tags. Run `sh intelligence/verify.sh` with locked uv dependencies. Ruff checks formatting, imports, documentation and unsafe patterns. Strict mypy complements runtime validation of unknown input. pytest runs synthetic examples with branch coverage and a 90% combined floor. Use `npm run format:python` to format.

Keep each application's tests with its source. Only integration checks may exercise multiple applications. Use shared TypeScript contracts and versioned schemas for compatibility. Run the affected workspace gate and the full gate. Unit coverage excludes browser journeys.

### Readability and simplicity are acceptance criteria

Treat readability and simplicity as high-priority requirements in every project, including tests, SQL, configuration and automation. A passing suite alone is insufficient. Before approval, another engineer should be able to follow a normal request and a failure from entry point to outcome, identify state changes and explain the safety checks without the author narrating the code.

- Choose the simplest implementation that preserves correctness, security, performance requirements and recovery. Show the concrete constraint when complexity is necessary. Remove unused options, speculative abstractions, forwarding wrappers and clever shortcuts that obscure intent.
- Name values in the language of the domain. Include units when ambiguity matters. Use clear intermediate values for compound conditions. Prefer direct control flow, early exits and short cohesive functions. Keep transaction boundaries, lock order, retries and side effects visible.
- Use comments for the reason behind a decision, a non-obvious invariant or a failure mode. Keep required API documentation current. Avoid narrating syntax. Group code that changes for the same reason and avoid splitting a readable sequence merely to meet a line count.
- During self-review, read the diff as a newcomer. Trace a success and a failure, remove unnecessary indirection and simplify confusing sections before committing. Treat unresolved ambiguity in consequential code as a review blocker.

### Naming in context

**Names must communicate intent in context.** Apply this to every identifier, folder, file, test, configuration key and database object. Name values by what they represent, booleans as predicates, methods by action and effect, classes by responsibility and paths by capability and role. Use consistent domain terms and explicit units where relevant. Choose the shortest unambiguous name at the point of use. During review, flag names that force readers to inspect the implementation to discover their purpose. Respect established external contracts.

Read the path, signature and call site first. For example, `financial-planning` identifies the business capability, `reserveUploadCapacity` describes a state change and `maxFilesPerBatch` identifies both the quantity and its scope. Use `hasUploadPermission` when checking authorization alone. A broader name like `canUpload` implies a decision about all relevant conditions. A short name like `slot` is clear inside a loop over `batch.slots`.

### Application configuration and database ownership

- Each deployable application owns one discoverable configuration entry point with named, typed settings and explicit units. Keep secrets in trusted runtime inputs. Frontend configuration is public. Validate externally supplied settings before use. Keep authoritative business policy in one place.
- Startup owns connection resources and shutdown. Inject a bounded pool per database identity for concurrent requests or one dedicated connection for a serial worker. A repository can query an injected handle. Services and repositories must never open, release or close connections. Keep privileged migrations isolated.
- Database infrastructure owns checkout, timeouts, release, rollback and disposal of uncertain connections. A use case selects its transaction policy. Preserve isolation, owner checks, lock order and unknown commit outcomes. Retry only confirmed transient failures where replay is safe.
- Budget connections across replicas and roles, including workers, migrations and operational headroom. Verify saturation, cleanup after failure, reconnect, shutdown and lost replies with disposable resources. Do not log credentials or raw connection errors.

### Organize by domain and name each responsibility

Apply this rule across the backend, frontend, intelligence, shared packages and future projects. A reviewer scanning a diff should be able to identify the business capability, the role of each changed file and where to find its tests.

- Start with a specific capability such as `document-intake`, `job-processing` or `plans`. Keep related roles together. Split subfolders when they aid navigation. Reserve the source root for entry points and dependency wiring.
- Name TypeScript modules `subject.role.ts`. Routes translate HTTP, services coordinate use cases, repositories own persistence, policies express rules, contracts describe data, codecs encode and validate frames, parsers interpret input, ports describe external capabilities and adapters implement them. Keep authorization and transaction ordering visible. Routes must not contain SQL or business rules.
- Follow native conventions. React uses feature folders with named PascalCase components and `use…` hooks. Python uses snake_case packages and descriptive modules such as `job_processing/postgres_queue.py`. Shared contracts name the capability they describe. Preserve framework-required filenames.
- Give each hand-written source file one primary responsibility and at most one primary class. Keep supporting private functions and local types beside the code they serve. Introduce a role only for real work. Avoid empty folders, forwarding layers, catch-all utilities and names such as `repository.ts` that lose meaning outside their directory.
- Keep dependencies acyclic. Move a genuinely shared rule to its narrowest common owner. Infrastructure implements domain ports. Wire implementations at startup. Keep unrelated application internals private.
- Mirror domain paths under each application's own tests. Keep fixtures with their consumers, reusable test infrastructure in scoped test support and cross-application journeys in integration. Check conventions automatically where practical. When moving files, verify importers, executable paths, documentation, migration bytes and coverage. Migrate existing projects incrementally with related work.

### 3.1 TypeScript documentation contract

Every new or modified hand-written TypeScript class, including a local class, requires a TSDoc-compatible `/** ... */` block immediately above its declaration. Changing a member counts as touching its class. Document each new or changed method, including private and static methods, constructors and accessors. Keep existing comments accurate when callers or guarantees change. Apply the same contract to exported functions and interfaces and to internal functions that make consequential decisions. Generated files stay reproducible. Document their source contract.

- **Class attribution** — Every hand-written class block must include exactly one `@author Johnpaul Chukwu` and one `@Date YYYY-MM-DD` on separate lines. Use the original writing date and preserve it through edits, moves and merges. For backfills use the earliest verified introduction in project history unless better evidence exists. Flag unknown dates instead of guessing. The capitalized `@Date` is a project-specific tag.
- **Class summary** — State the single responsibility and the product outcome it protects. In `@remarks` explain owned state, collaborators, lifecycle, boundaries and invariants where relevant. Name the operations that form a critical sequence. Keep individual method details beside their declarations.
- **Method summary** — State the caller's intent and observable consequence. Describe relevant preconditions, side effects, persistence, units, ordering, concurrency, errors, retries and whether outcomes can be uncertain. For a private helper, explain the guarantee it provides to its caller. A simple member may cover both purpose and effect in one sentence.
- **Tags** — Use `@param name - meaning` for inputs whose semantics need explanation, `@returns` for meaningful outcomes and `@throws` for relevant exceptions or rejected promises. Use `@example` for easily misused contracts. Leave TypeScript types in the signature. Add short inline comments beside subtle constraints.
- **Review** — Reject placeholders, name repetition, stale claims and descriptions that omit a material product consequence. Compare the stated contract to the implementation and a test that would fail if the guarantee disappeared. Reject missing required blocks even when automated checks pass.

Illustrative excerpt based on the existing ledger. This shows why an absent receipt and a cancelled operation require different treatment.

```ts
/**
 * Handles one owner's ledger commands so an interrupted save can be
 * reconciled without recording the same purchase twice.
 *
 * @remarks
 * Uses the owner-bound database pool supplied at startup. A receipt lookup
 * only observes a result. Calling resolve can prevent a later write.
 *
 * @author Johnpaul Chukwu
 * @Date 2026-12-14
 */
class Ledger {
  /**
   * Settles an uncertain transaction save before the user tries again.
   *
   * @remarks
   * Under the owner lock, check for a committed receipt. Otherwise reserve
   * the unused key as cancelled so a delayed request cannot post later.
   * If the reply is lost, keep the draft and resolve the same key again.
   *
   * @param key - Original transaction operation ID, retained across retries.
   * @returns Whether the transaction committed. A false result means this
   * key cannot post the transaction later.
   * @throws Refusal if the key is invalid or belongs to an incompatible command.
   */
  async resolve(key: string) {
    // Implementation omitted from this documentation example.
  }
}
```

### 3.2 Mandatory design principles

Apply these questions to changed classes, functions and module boundaries. A design can satisfy these checks with ordinary functions and data. Do not create classes or interfaces just to fill out a checklist.

| Principle                         | Review question and evidence                                                                                                                                                                |
| --------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Object-oriented programming (OOP) | Who owns mutable state and controls its transitions? Encapsulate it behind meaningful operations. A UI component cannot set a saved revision directly. Prefer composition over inheritance. |
| SOLID · Single responsibility     | What single reason should change this unit? A statement reader extracts evidence. A separate approval operation commits money.                                                              |
| SOLID · Open/closed               | Can a second supported input format reuse the reviewed observation contract without changing financial arithmetic? Extend at a proven variation point.                                      |
| SOLID · Liskov substitution       | Can callers safely swap implementations? Run the same contract cases for units, ordering, errors and unsupported inputs. A partial reader cannot claim complete coverage.                   |
| SOLID · Interface segregation     | Does each consumer receive only the operations it needs? A preview needs a reader, never a writer with unused mutation methods.                                                             |
| SOLID · Dependency inversion      | Does policy depend on a narrow contract rather than an SDK? Supply the clock or extraction adapter at composition time. Test domain rules without the provider.                             |
| DRY · Don't repeat yourself       | Where is the single authoritative rule for this decision? Reuse the financial calculation across views. Keep independent expected test values out of that calculation.                      |
| KISS · Keep it simple             | Can a reviewer trace the normal and failed paths? Remove unjustified layers. Preserve controls such as permission checks, locks and retry protection.                                       |

Before commit, record affected symbols, the product guarantee, a relevant test and any design trade-off in the review evidence. Correct missing or misleading documentation and unjustified design violations before marking the slice ready. Reviewers must explain genuinely inapplicable checks. The current automated verification command checks formatting and behavior but cannot judge these contracts.

## 4. Financial and persistence rules

- Use exact integer cents with explicit currency and direction. Check bounds before conversion and after arithmetic. Preserve exact database integers outside JavaScript's safe range or fail safely. Specify rounding, effective dates, posting dates, time zone and missing coverage. Unknown is distinct from zero. Components and model output cannot recompute or authorize financial effects.
- Authenticate at the server and bind ownership there. Check permissions on reads, writes and replay. Protect related records with owner-bound constraints, appropriate grants and row policies. Test with ordinary principals. Privileged setup does not prove access control.
- Specify idempotency for every mutation. Bind consequential commands to an owner-scoped operation key and canonical intent. Use explicit revision checks for mutable targets. Under the agreed lock order resolve an identical committed retry before checking current revisions. Reject changed intent or route reuse. Never silently retry a stale decision against newer data.
- Revalidate every mutable dependency at the authoritative write boundary, including matched records, active links, plans and stable category IDs. Use one consistent read for related figures. Commit selected effects, links, revisions, audit and receipts atomically. Keep external work outside locks. Bound retries and backoff for safe transient failures only. Resolve lost acknowledgements before allowing a replacement command.
- Parameterize queries. Make SQL columns, joins, predicates, grants and lock order visible. Use two-space indentation and lowercase keywords in new SQL where consistent with the surrounding code. Keep each migration narrowly scoped. Append versioned steps in the existing native migration runner. Never edit a historical digest or split an atomic upgrade for formatting. Test empty install, populated upgrade, interrupted recovery and old receipt replay. Check constraints, defaults, indexes, lock impact and rollback or forward repair.

## 5. Regression cases that catch convincing but wrong results

For consequential writes use the [full playbook](intent-preservation.md). Select applicable cases before writing the fix and keep them in the normal regression suite.

| Trap                                                  | Required proof                                                                                                                                                                                               |
| ----------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| A disabled control disappears from form serialization | After a conflict edit an unrelated field, reformat the amount, refresh twice, switch screens and use Enter. No implicit fallback, unintended request or durable effect. Explicit reselection still succeeds. |
| A response for edit A arrives after edit B            | B stays dirty. An older response cannot clear the newer draft or populate the next signed-in session. Test interruption, logout, back navigation and restart.                                                |
| Display names stay identical as identities change     | Rename, retire and reuse a label across months. Verify the exact selected ID or deliberate unassigned state. Exercise first posting before and after opening the month.                                      |
| A dependency changes after preview                    | Race separate sessions in both commit orders. Cover missing, stale and inconsistent revisions. Rejection preserves the draft and produces zero unintended financial or audit changes.                        |
| A save succeeds but its reply disappears              | Retry after restart and later unrelated edits. Assert one immutable receipt, one intended economic effect and correct current totals. A distinct intentional identical purchase still works.                 |
| Two bugs cancel out in totals                         | Compare statement rows, relationships, event counts, ledger and review revisions, audit entries, forecasts and coverage against independent expectations after reload.                                       |
| A cancelled worker finishes late                      | Invalidate the job lease, reject late output, clean temporary data and verify restart behavior. Never turn incomplete evidence into verified coverage.                                                       |
| A local visual change hides controls elsewhere        | Check neighboring screens, keyboard access, focus restoration, narrow widths, text zoom and both themes through the real workflow.                                                                           |

## 6. Verification and evidence

1. Test behavior through public boundaries. Give every changed public operation a meaningful test and every changed endpoint an integration test. Include valid, denied, malformed, missing, boundary and recovery cases as applicable. Use a deterministic fixture and independent expected result. Avoid tests that only assert truthiness, call counts or output generated by the code under test.
2. Unit tests may isolate collaborators. Integration tests must run owned components for real, including native PostgreSQL, constraints and concurrency. Use a fresh disposable cluster, private Unix socket, no TCP and no ambient credentials. Never target a shared or live database. Stubs for unavailable hardware or external providers prove only adapter behavior. Record the real-platform gap.
3. For UI changes exercise the running application, browser behavior, refresh, keyboard, focus, error recovery, both themes, phone, tablet and desktop. Include breakpoint edges, 200% text, reduced motion and accessible names. Record actual screen-reader, physical touch and keyboard verification separately from emulation. Capture only safe synthetic evidence.
4. For risky jobs, imports and expensive queries measure bounded worst cases, duration, peak resources, saturation, cleanup and failure recovery. Check redacted diagnostics and safe error messages. Never log private data, credentials, payloads, source documents or raw model text. Review build artifacts, browser bundles and traces before sharing.
5. From the repository root use the pinned runtime and lockfile. Use `npm ci --ignore-scripts` for a clean reproduction. Run `npm run verify` before committing behavior, schema, tooling or runtime changes. It checks format, lint, strict types, coverage tests, documentation, production build and browser journeys. Rerun after fixes. Documentation-only changes require `npm run format:check`, `npm run docs`, review of new links and `git diff --check`. Include new files in review.
6. Use the per-file thresholds for backend source and shared contracts in the [Vitest configuration](../vitest.config.ts). Run `npm run verify --workspace frontend` for [frontend coverage](../frontend/vitest.config.ts). Keep both the full source floor and the production floor, which excludes only the prototype directory. Use component tests for decisions and recovery. Verify native dialogs, focus and concurrent tabs in Chrome. Check changed branches explicitly. SQL permissions, UI journeys and real devices need their own evidence. A passing percentage never excuses an untested invariant. A flaky result remains unexplained until isolated and reproduced.

## 7. Review, commit and handoff

- Review the complete candidate against its base, including new files, staged changes, migrations, generated artifacts, access boundaries, failure paths and tests. Ask whether a simpler implementation would preserve every guarantee. Search adjacent paths for the same defect. Keep separate implementation, testing and self-review passes. Report actual independent reviewers and outstanding decisions separately.
- Work on `feature/`, `fix/` or `chore/` branches from the correct base. No agent prefix. Use focused conventional messages such as `fix(review): preserve the selected payment after refresh`. Keep incidental files and unrelated refactors out. For stacked changes state the parent, dependency order and evidence for each head.
- Update the build log and applicable planning record. Record scope, decisions, red and green evidence, final commands and outcomes, fixture and environment, limitations and next step. Identify the tested candidate by revision or tree and relevant artifact digests. Never invent a self-referential commit hash or reuse another candidate's evidence.
- Use the [PR template](../.github/pull_request_template.md). Write for someone who never saw the chat. Lead with what is observable, give a realistic example and state what remains unavailable. Use reviewer-accessible links. Label prototypes and blocked captures. Separate local checks, CI, independent review, merge and actual deployment.
- Before release verify authorization, rollback, restoration rehearsal and the actual running artifact separately. For a material incident stop affected promotion, preserve sanitized evidence, assess impact, notify the responsible owner privately and require a regression and recovery check. Convert recurring failures into permanent tests and update the playbook.

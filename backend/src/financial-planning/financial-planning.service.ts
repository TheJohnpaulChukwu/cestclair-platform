import type pg from "pg";
import { readOwnerState } from "../access/owner.repository.js";
import { claimOperation } from "../common/operation-key.repository.js";
import { Refusal } from "../common/refusal.error.js";
import {
  financialPlanCommandSchema,
  resolveMonthlyPlan,
} from "../../../shared/contracts/financial-planning.js";
import {
  readPlans,
  appendPlan,
  previousPlan,
  assignmentEvent,
  advanceRevision,
} from "./financial-planning.repository.js";

/** Resolve retries before validating the current workspace and changing a plan. */
export async function savePlan(
  db: pg.PoolClient,
  owner: string,
  input: unknown,
) {
  const parsed = financialPlanCommandSchema.safeParse(input);
  if (!parsed.success) throw new Refusal("invalid");
  const command = parsed.data,
    { month, key } = command,
    intent = JSON.stringify(command);
  const { closed, l, r } = await readOwnerState(db, owner, true);
  const savedPlan = await previousPlan(db, owner, key);
  if (savedPlan) {
    if (savedPlan.intent !== intent) throw new Refusal("conflict");
    return { rev: Number(savedPlan.rev) };
  }
  // Keep replay of receipts from the pre-basis protocol above this gate.
  if (command.action === "apply" || command.action === "assign") {
    if (!command.basis) throw new Refusal("invalid");
    if (command.basis.l !== l || command.basis.r !== r)
      throw new Refusal("conflict");
  }
  const plans = await readPlans(db, owner);
  const replay = await claimOperation(
    db,
    owner,
    key,
    "plan",
    intent,
    command.action === "open" && plans.months[month] ? plans.rev : undefined,
  );
  if (replay) return replay;
  if (plans.rev !== command.rev) throw new Refusal("conflict");
  if (closed.includes(month)) throw new Refusal("closed");
  if (command.action === "goal") {
    const goal = command.goal;
    if (
      Object.values(plans.assignments ?? {}).some(
        (assignment) =>
          assignment.date <= goal.start &&
          assignment.parts.some((part) => part.goal === goal.id),
      )
    )
      throw new Refusal("invalid");
    plans.goals = [
      ...(plans.goals ?? []).filter((v) => v.id !== goal.id),
      goal,
    ];
  } else if (command.action === "assign") {
    const row = await assignmentEvent(db, owner, command.event);
    if (
      !row ||
      !["contribution", "withdrawal"].includes(row.kind) ||
      !row.date.startsWith(month) ||
      command.parts.reduce((sum, x) => sum + x.cents, 0) > Number(row.cents) ||
      command.parts.some(
        (x) =>
          !plans.goals?.some(
            (goal) =>
              goal.id === x.goal && goal.start < row.date && !goal.archived,
          ),
      )
    )
      throw new Refusal("invalid");
    const before = plans.assignments?.[command.event]?.parts ?? [];
    const removed = before.filter(
      (part) => !command.parts.some((next) => part.goal === next.goal),
    );
    const release = command.release ?? [];
    if (
      removed.length !== release.length ||
      removed.some(
        (part) =>
          !release.includes(part.goal) ||
          !plans.goals?.some((goal) => goal.id === part.goal && !goal.archived),
      )
    )
      throw new Refusal("invalid");
    plans.assignments ??= {};
    plans.assignments[command.event] = {
      date: row.date,
      sign: row.kind === "withdrawal" ? -1 : 1,
      parts: command.parts,
    };
  } else if (command.action === "open") {
    if (plans.months[month]) return { rev: plans.rev };
    plans.months[month] = resolveMonthlyPlan(plans, month);
  } else if (command.action === "apply") plans.months[month] = command.next;
  else {
    const value =
      command.action === "save"
        ? command.profile
        : plans.profiles.find((v) => v.id === command.id);
    if (!value) throw new Refusal("invalid");
    const { kind, id } = value;
    const rest = plans.profiles.filter((v) => v.id !== id);
    if (command.action === "retire") {
      if (
        resolveMonthlyPlan({ ...plans, months: {} }, "9999-12")[kind].id === id
      )
        throw new Refusal("invalid");
      plans.profiles = rest;
    } else {
      if (command.action === "save") {
        if (
          rest.some(
            (v) =>
              v.kind === kind &&
              v.name.toLowerCase() === value.name.toLowerCase(),
          ) ||
          plans.profiles.some((v) => v.id === id && v.kind !== kind)
        )
          throw new Refusal("invalid");
        plans.profiles = [...rest, value];
      }
      const prior = plans.defaults.filter((entry) => entry.value.kind === kind);
      if (
        command.action === "default" ||
        !prior.length ||
        resolveMonthlyPlan({ ...plans, months: {} }, month)[kind].id === id
      ) {
        plans.defaults = plans.defaults.filter(
          (entry) => entry.month !== month || entry.value.kind !== kind,
        );
        plans.defaults.push({ month, value });
      }
    }
  }
  await appendPlan(db, owner, plans, key, intent);
  await advanceRevision(db, owner);
  return { rev: plans.rev };
}

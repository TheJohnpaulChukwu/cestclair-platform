import type pg from "pg";
import { readOwnerState } from "../access/owner.repository.js";
import { claimOperation } from "../common/operation-key.repository.js";
import { OperationRejectedError } from "../common/operation-rejected.error.js";
import {
  financialPlanCommandSchema,
  resolveMonthlyPlan,
} from "../../../shared/contracts/financial-planning.js";
import {
  readPlans,
  appendPlan,
  previousPlan,
  assignmentEvent,
  advanceWorkspaceRevision,
} from "./financial-planning.repository.js";

/** Resolve retries before validating the current workspace and changing a plan. */
export async function savePlan(
  db: pg.PoolClient,
  owner: string,
  input: unknown,
) {
  const parsed = financialPlanCommandSchema.safeParse(input);
  if (!parsed.success) throw new OperationRejectedError("invalid");
  const command = parsed.data,
    { month, key } = command,
    intent = JSON.stringify(command);
  const { closedMonths, ledgerRevision, workspaceRevision } =
    await readOwnerState(db, owner, true);
  const savedPlan = await previousPlan(db, owner, key);
  if (savedPlan) {
    if (savedPlan.intent !== intent)
      throw new OperationRejectedError("conflict");
    return { rev: Number(savedPlan.rev) };
  }
  // Keep replay of receipts from the pre-basis protocol above this gate.
  if (command.action === "apply" || command.action === "assign") {
    if (!command.basis) throw new OperationRejectedError("invalid");
    if (
      command.basis.l !== ledgerRevision ||
      command.basis.r !== workspaceRevision
    )
      throw new OperationRejectedError("conflict");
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
  if (plans.rev !== command.rev) throw new OperationRejectedError("conflict");
  if (closedMonths.includes(month)) throw new OperationRejectedError("closed");
  if (command.action === "goal") {
    const goal = command.goal;
    if (
      Object.values(plans.assignments ?? {}).some(
        (assignment) =>
          assignment.date <= goal.start &&
          assignment.parts.some((part) => part.goal === goal.id),
      )
    )
      throw new OperationRejectedError("invalid");
    plans.goals = [
      ...(plans.goals ?? []).filter((v) => v.id !== goal.id),
      goal,
    ];
  } else if (command.action === "assign") {
    const assignedEvent = await assignmentEvent(db, owner, command.event);
    if (
      !assignedEvent ||
      !["contribution", "withdrawal"].includes(assignedEvent.kind) ||
      !assignedEvent.date.startsWith(month) ||
      command.parts.reduce((sum, x) => sum + x.cents, 0) >
        Number(assignedEvent.cents) ||
      command.parts.some(
        (x) =>
          !plans.goals?.some(
            (goal) =>
              goal.id === x.goal &&
              goal.start < assignedEvent.date &&
              !goal.archived,
          ),
      )
    )
      throw new OperationRejectedError("invalid");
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
      throw new OperationRejectedError("invalid");
    plans.assignments ??= {};
    plans.assignments[command.event] = {
      date: assignedEvent.date,
      sign: assignedEvent.kind === "withdrawal" ? -1 : 1,
      parts: command.parts,
    };
  } else if (command.action === "open") {
    if (plans.months[month]) return { rev: plans.rev };
    plans.months[month] = resolveMonthlyPlan(plans, month);
  } else if (command.action === "apply") plans.months[month] = command.next;
  else {
    const profile =
      command.action === "save"
        ? command.profile
        : plans.profiles.find((v) => v.id === command.id);
    if (!profile) throw new OperationRejectedError("invalid");
    const { kind, id } = profile;
    const otherProfiles = plans.profiles.filter((v) => v.id !== id);
    if (command.action === "retire") {
      if (
        resolveMonthlyPlan({ ...plans, months: {} }, "9999-12")[kind].id === id
      )
        throw new OperationRejectedError("invalid");
      plans.profiles = otherProfiles;
    } else {
      if (command.action === "save") {
        if (
          otherProfiles.some(
            (v) =>
              v.kind === kind &&
              v.name.toLowerCase() === profile.name.toLowerCase(),
          ) ||
          plans.profiles.some((v) => v.id === id && v.kind !== kind)
        )
          throw new OperationRejectedError("invalid");
        plans.profiles = [...otherProfiles, profile];
      }
      const previousDefaults = plans.defaults.filter(
        (entry) => entry.value.kind === kind,
      );
      if (
        command.action === "default" ||
        !previousDefaults.length ||
        resolveMonthlyPlan({ ...plans, months: {} }, month)[kind].id === id
      ) {
        plans.defaults = plans.defaults.filter(
          (entry) => entry.month !== month || entry.value.kind !== kind,
        );
        plans.defaults.push({ month, value: profile });
      }
    }
  }
  await appendPlan(db, owner, plans, key, intent);
  await advanceWorkspaceRevision(db, owner);
  return { rev: plans.rev };
}

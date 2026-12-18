import type pg from "pg";
import { readOwnerState } from "../access/owner.repository.js";
import { claimOperation } from "../common/operation-key.repository.js";
import { OperationRejectedError } from "../common/operation-rejected.error.js";
import { safeInteger } from "../infrastructure/database/integer.parser.js";
import {
  findAllowanceId,
  resolveMonthlyPlan,
} from "../../../shared/contracts/financial-planning.js";
import {
  appendPlan,
  readPlans,
} from "../financial-planning/financial-planning.repository.js";
import { createHash, randomUUID } from "node:crypto";
import type {
  ManualTransactionCommand,
  TransactionReceipt,
} from "../../../shared/contracts/manual-transactions.js";
import {
  previousPosting,
  counterpartExists,
  purchaseExists,
  currentEvent,
  originalEdit,
  pairedRepayment,
  persistPosting,
} from "./posting.repository.js";

/** Resolve replay under the owner lock before validating links, edits and plan eligibility. */
export async function postTransaction(
  db: pg.PoolClient,
  owner: string,
  command: ManualTransactionCommand,
  locked?: () => Promise<void>,
): Promise<TransactionReceipt> {
  const basis = await readOwnerState(db, owner, true);
  await locked?.();
  // Parsed schema fixes field order. Action binds the operation and target.
  const intent = createHash("sha256")
    .update(JSON.stringify(command))
    .digest("hex");
  const savedPosting = await previousPosting(db, owner, command.key);
  if (savedPosting) {
    if (savedPosting.intent !== intent)
      throw new OperationRejectedError("conflict");
    return savedPosting.result;
  }
  await claimOperation(db, owner, command.key, "transaction");
  let pending: boolean,
    wasPending = false,
    previousPostedDate: string | null = null,
    posted: string | null = null;
  let id: string, month: string, cents: number, rev: number;
  let previousCategoryId: string | null = null,
    categoryId: string | null = null;
  let category: string,
    oldCategory: string | null = null;
  let previous: number | null = null;
  if (command.action === "add") {
    pending = command.pending ?? false;
    if (pending && command.kind && command.kind !== "purchase")
      throw new OperationRejectedError("invalid");
    if (command.kind === "repayment") {
      if (command.payment === "independent") {
        if (command.related || command.relatedRev)
          throw new OperationRejectedError("invalid");
      } else {
        if (
          command.payment !== "counterpart" ||
          !command.related ||
          !command.relatedRev
        )
          throw new OperationRejectedError("invalid");
        // The owner lock serializes link checks with competing adds and edits.
        const matches = await counterpartExists(
          db,
          owner,
          command.related,
          command.cents,
          command.account,
          command.relatedRev,
        );
        if (!matches) throw new OperationRejectedError("conflict");
      }
    } else if (command.payment) {
      throw new OperationRejectedError("invalid");
    } else if (command.related) {
      // Bind the reviewed purchase under the same owner lock as its edits.
      // Exact historical retries have already returned above.
      if (command.kind !== "refund" || !command.relatedRev)
        throw new OperationRejectedError("invalid");
      if (
        !(await purchaseExists(db, owner, command.related, command.relatedRev))
      )
        throw new OperationRejectedError("conflict");
    } else if (command.relatedRev) {
      throw new OperationRejectedError("invalid");
    }
    id = randomUUID();
    category = command.category;
    month = command.date.slice(0, 7);
    cents = command.cents;
    rev = 1;
  } else {
    id = command.id;
    const event = await currentEvent(db, owner, id);
    if (!event) throw new OperationRejectedError("missing");
    if (safeInteger(event.rev) !== command.rev)
      throw new OperationRejectedError("conflict");
    month = event.day.slice(0, 7);
    previous = safeInteger(event.cents);
    wasPending = pending = event.pending;
    previousPostedDate = posted = event.posted;
    rev = safeInteger(BigInt(event.rev) + 1n);
    oldCategory = event.category;
    previousCategoryId = categoryId = event.category_id;
    if (command.action === "edit") {
      if (
        (command.cents !== undefined && !command.reason) ||
        (command.cents === undefined && !command.category)
      )
        throw new OperationRejectedError("invalid");
      if (command.posted) {
        if (
          !pending ||
          !command.reason ||
          command.posted < event.day ||
          basis.closedMonths.includes(command.posted.slice(0, 7))
        )
          throw new OperationRejectedError("invalid");
        pending = false;
        posted = command.posted;
      }
      category = command.category ?? event.category;
      cents = command.cents ?? previous;
    } else {
      const source = await originalEdit(
        db,
        owner,
        id,
        command.operation,
        command.rev,
      );
      if (!source) throw new OperationRejectedError("conflict");
      cents = safeInteger(source.previous);
      pending = source.was_pending ?? false;
      posted = source.prior_posted;
      category = source.old_category ?? event.category;
      categoryId = source.old_category_id;
    }
  }
  if (command.action !== "add") {
    if (previous !== cents && (await pairedRepayment(db, owner, id)))
      throw new OperationRejectedError("paired");
    const allocatedCents =
      (await readPlans(db, owner)).assignments?.[id]?.parts.reduce(
        (sum, x) => sum + x.cents,
        0,
      ) ?? 0;
    if (allocatedCents > cents) throw new OperationRejectedError("invalid");
  }
  if (basis.closedMonths.includes(month))
    throw new OperationRejectedError("closed");
  if (
    command.action === "add" ||
    (command.action === "edit" && command.category !== undefined)
  ) {
    const financialPlans = await readPlans(db, owner);
    const hasDefaultProfile = financialPlans.defaults.some(
      (d) => d.month <= month,
    );
    const hasMonthlyPlan = !!financialPlans.months[month] || hasDefaultProfile;
    if (command.planRev !== undefined && command.planRev !== financialPlans.rev)
      throw new OperationRejectedError("conflict");
    const hasPlanAttribution =
      command.planRev !== undefined ||
      command.planMonth !== undefined ||
      command.categoryId !== undefined;
    if (hasMonthlyPlan || hasPlanAttribution) {
      if (
        command.planRev === undefined ||
        command.planMonth === undefined ||
        command.categoryId === undefined
      )
        throw new OperationRejectedError("invalid");
      const monthlyPlan = resolveMonthlyPlan(financialPlans, month);
      if (
        command.planMonth !== month ||
        findAllowanceId(monthlyPlan, category) !== command.categoryId
      )
        throw new OperationRejectedError("conflict");
      categoryId = command.categoryId;
      if (hasDefaultProfile && !financialPlans.months[month]) {
        financialPlans.months[month] = monthlyPlan;
        await appendPlan(
          db,
          owner,
          financialPlans,
          command.key,
          JSON.stringify({ firstUse: month, posting: intent }),
        );
      }
    } else categoryId = null;
  } else if (
    command.action === "edit" &&
    (command.categoryId !== undefined ||
      command.planMonth !== undefined ||
      command.planRev !== undefined)
  ) {
    throw new OperationRejectedError("invalid");
  }
  return persistPosting(db, owner, command, {
    id,
    month,
    cents,
    rev,
    category,
    categoryId,
    previous,
    oldCategory,
    previousCategoryId,
    wasPending,
    previousPostedDate,
    pending,
    posted,
    intent,
  });
}

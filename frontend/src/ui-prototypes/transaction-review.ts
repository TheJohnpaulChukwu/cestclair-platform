import {
  categories,
  debit,
  pairStatus,
  pairChange,
  postScenarioBatch,
  createDecemberScenario,
  type DecemberLedgerScenario,
  type ScenarioTransaction,
} from "./december.js";
export const debitClassifications = [
  "Expense",
  "Transfer",
  "Separate repayment",
  "Unresolved",
] as const;
export type DebitClassification = (typeof debitClassifications)[number];
export function reviewExample() {
  const detached = pairChange(
    postScenarioBatch(createDecemberScenario()),
    "detach",
    "Wrong funding account",
    undefined,
    true,
  );
  return pairChange(detached, "relink", "Matching reference · CC71", 12, true);
}
export function reviewCount(state: DecemberLedgerScenario) {
  const { held, detached } = pairStatus(state);
  return Number(held) + detached.length;
}
export function debtEffect(state: DecemberLedgerScenario) {
  const effect = pairStatus(state).debtEffect;
  return effect === null
    ? null
    : effect -
        state.rows.reduce(
          (n, transaction) =>
            n +
            (transaction.kind === "Separate repayment"
              ? transaction.amount
              : 0),
          0,
        );
}
export function findClassificationTargets(
  state: DecemberLedgerScenario,
  kind: DebitClassification,
) {
  if (kind === "Expense") return categories;
  if (kind === "Transfer")
    return [
      "Savings",
      "Everyday chequing",
      "Reserve chequing",
      "Joint chequing",
    ];
  if (
    kind === "Separate repayment" &&
    !state.rows.some((transaction) => transaction.kind === "Separate repayment")
  )
    return ["DK42"];
  return [];
}
export function classifyDebit(
  state: DecemberLedgerScenario,
  id: number,
  kind: DebitClassification,
  target: string,
  reason: string,
): DecemberLedgerScenario {
  const { row, detached } = pairStatus(state);
  const d = debit(id);
  if (
    !row ||
    !d ||
    !detached.includes(id) ||
    !reason.trim() ||
    !findClassificationTargets(state, kind).includes(target) ||
    target === d.account ||
    state.rows.some((transaction) => transaction.id === id)
  )
    return state;
  const after: ScenarioTransaction = {
    id,
    day: d.day,
    amount: d.amount,
    merchant: d.account,
    category: target,
    kind,
  };
  const parent = { ...row, detached: detached.filter((v) => v !== id) };
  return {
    ...state,
    rows: [
      ...state.rows.map((transaction) =>
        transaction === row ? parent : transaction,
      ),
      after,
    ],
    events: [
      ...state.events,
      { id, reason: reason.trim(), before: undefined, after },
    ],
  };
}
export function reopenDebit(
  state: DecemberLedgerScenario,
  id: number,
): DecemberLedgerScenario {
  const { row, detached } = pairStatus(state);
  const before = state.rows.find((transaction) => transaction.id === id);
  if (!row || !before || !debit(id) || detached.includes(id)) return state;
  const parent = { ...row, detached: [...detached, id] };
  const after = { ...before, kind: "Unresolved", category: "Review" };
  return {
    ...state,
    rows: state.rows
      .filter((transaction) => transaction !== before)
      .map((transaction) => (transaction === row ? parent : transaction)),
    events: [
      ...state.events,
      { id, reason: "Reopened for review", before, after },
    ],
  };
}

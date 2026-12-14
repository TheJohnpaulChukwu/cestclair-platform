import {
  categories,
  debit,
  pairStatus,
  pairChange,
  post,
  winter,
  type Winter,
  type Item,
} from "./december.js";
export const choices = [
  "Expense",
  "Transfer",
  "Separate repayment",
  "Unresolved",
] as const;
export type Choice = (typeof choices)[number];
export function reviewExample() {
  const detached = pairChange(
    post(winter()),
    "detach",
    "Wrong funding account",
    undefined,
    true,
  );
  return pairChange(detached, "relink", "Matching reference · CC71", 12, true);
}
export function reviewCount(state: Winter) {
  const { held, detached } = pairStatus(state);
  return Number(held) + detached.length;
}
export function debtEffect(state: Winter) {
  const effect = pairStatus(state).debtEffect;
  return effect === null
    ? null
    : effect -
        state.rows.reduce(
          (n, r) => n + (r.kind === "Separate repayment" ? r.amount : 0),
          0,
        );
}
export function targets(state: Winter, kind: Choice) {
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
    !state.rows.some((r) => r.kind === "Separate repayment")
  )
    return ["DK42"];
  return [];
}
export function classify(
  state: Winter,
  id: number,
  kind: Choice,
  target: string,
  reason: string,
): Winter {
  const { row, detached } = pairStatus(state);
  const d = debit(id);
  if (
    !row ||
    !d ||
    !detached.includes(id) ||
    !reason.trim() ||
    !targets(state, kind).includes(target) ||
    target === d.account ||
    state.rows.some((r) => r.id === id)
  )
    return state;
  const after: Item = {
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
    rows: [...state.rows.map((r) => (r === row ? parent : r)), after],
    events: [
      ...state.events,
      { id, reason: reason.trim(), before: undefined, after },
    ],
  };
}
export function reopenDebit(state: Winter, id: number): Winter {
  const { row, detached } = pairStatus(state);
  const before = state.rows.find((r) => r.id === id);
  if (!row || !before || !debit(id) || detached.includes(id)) return state;
  const parent = { ...row, detached: [...detached, id] };
  const after = { ...before, kind: "Unresolved", category: "Review" };
  return {
    ...state,
    rows: state.rows
      .filter((r) => r !== before)
      .map((r) => (r === row ? parent : r)),
    events: [
      ...state.events,
      { id, reason: "Reopened for review", before, after },
    ],
  };
}

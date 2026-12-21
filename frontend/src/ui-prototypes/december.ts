export type ScenarioTransaction = {
  funding?: number;
  detached?: number[];
  id: number;
  day: number;
  merchant: string;
  amount: number;
  category: string;
  kind: string;
};
export const categories = ["Tech", "Subscriptions", "Household", "Other"];
export const incoming: ScenarioTransaction[] = [
  {
    id: 5,
    day: 4,
    merchant: "Apple",
    amount: 8499,
    category: "Tech",
    kind: "Posted",
  },
  {
    id: 6,
    day: 5,
    merchant: "North Tech",
    amount: 24900,
    category: "Tech",
    kind: "Posted",
  },
  {
    id: 7,
    day: 7,
    merchant: "Card payment",
    funding: 8,
    detached: [],
    amount: 50000,
    category: "Transfer",
    kind: "Repayment",
  },
  {
    id: 9,
    day: 8,
    merchant: "North Tech",
    amount: -4900,
    category: "Tech",
    kind: "Refund",
  },
  {
    id: 10,
    day: 9,
    merchant: "Music plan",
    amount: 1200,
    category: "Subscriptions",
    kind: "Recurring",
  },
  {
    id: 11,
    day: 5,
    merchant: "North Tech",
    amount: 24900,
    category: "Tech",
    kind: "Posted",
  },
];
export function createDecemberScenario() {
  const rows: ScenarioTransaction[] = [
    {
      id: 0,
      day: 3,
      merchant: "Apple",
      amount: 8000,
      category: "Tech",
      kind: "Pending",
    },
  ];
  return {
    rows,
    posted: false,
    receipt: null as null | {
      before: number;
      after: number;
      excluded: number;
      approved: number;
    },
    events: [] as {
      id: number;
      reason: string;
      before: ScenarioTransaction | undefined;
      after: ScenarioTransaction;
    }[],
  };
}
export type DecemberLedgerScenario = ReturnType<typeof createDecemberScenario>;
export function calculateScenarioTotalCents(rows: ScenarioTransaction[]) {
  return rows.reduce(
    (n, transaction) =>
      n +
      (isPair(transaction) ||
      transaction.kind === "Transfer" ||
      transaction.kind === "Separate repayment"
        ? 0
        : transaction.amount),
    0,
  );
}
export function postScenarioBatch(
  state: DecemberLedgerScenario,
  replace = true,
  skip = true,
) {
  if (state.posted) return state;
  const approved = incoming.filter(
    (transaction) => !skip || transaction.id !== 11,
  );
  const prior = state.rows.find((transaction) => transaction.id === 0);
  const rows = [
    ...state.rows.filter((transaction) => !replace || transaction.id !== 0),
    ...approved,
  ];
  return {
    posted: true,
    rows,
    receipt: {
      before: calculateScenarioTotalCents(state.rows),
      after: calculateScenarioTotalCents(rows),
      excluded: Number(skip),
      approved: approved.length,
    },
    events: [
      ...state.events,
      ...approved.map((after) => ({
        id: after.id,
        before: after.id === 5 && replace ? prior : undefined,
        after,
        reason:
          after.id === 5
            ? replace
              ? "Replaced pending authorization"
              : "Separate purchase"
            : after.id === 7
              ? "Linked card and chequing · no spending"
              : after.id === 6
                ? skip
                  ? "Excluded matching capture 2 row"
                  : "Kept both purchases"
                : "Approved from sample",
      })),
    ],
  };
}
export function parseScenarioAmountCents(text: string) {
  if (!/^\d{1,6}(\.\d{1,2})?$/.test(text)) return;
  const [units, cents = ""] = text.split(".");
  const amount = Number(units) * 100 + Number(cents.padEnd(2, "0"));
  return amount > 0 ? amount : undefined;
}
export function previewAmount(
  state: DecemberLedgerScenario,
  row: ScenarioTransaction,
  value: number,
) {
  return calculateScenarioTotalCents(
    state.rows.map((transaction) =>
      transaction.id === row.id
        ? { ...transaction, amount: Math.sign(transaction.amount) * value }
        : transaction,
    ),
  );
}
export function correctScenarioTransaction(
  state: DecemberLedgerScenario,
  id: number,
  amount: number,
  category: string,
  reason: string,
) {
  const before = state.rows.find((transaction) => transaction.id === id);
  if (
    !before ||
    isPair(before) ||
    debit(before.id) !== undefined ||
    !Number.isSafeInteger(amount) ||
    amount <= 0 ||
    !categories.includes(category) ||
    (amount !== Math.abs(before.amount) && !reason.trim())
  )
    return state;
  const after = {
    ...before,
    category,
    amount: before.amount < 0 ? -amount : amount,
  };
  if (after.amount === before.amount && after.category === before.category)
    return state;
  return {
    ...state,
    rows: state.rows.map((transaction) =>
      transaction.id === id ? after : transaction,
    ),
    events: [
      ...state.events,
      { id, reason: reason.trim() || "Category changed", before, after },
    ],
  };
}

// One review case carries two source observations. Neither is an expense.
export function isPair(row: ScenarioTransaction) {
  return (
    row.kind === "Repayment" ||
    row.kind === "Unlinked" ||
    row.kind === "Verified credit"
  );
}
export function correctionReason(preset: string, note: string) {
  if (!preset || (preset === "Other" && !note.trim())) return "";
  return [preset, note.trim()].filter(Boolean).join(" · ");
}
// Independent synthetic statement observations, outside the original import.
export const cardReference = "CC71";
export const debits = [
  {
    id: 8,
    account: "Everyday chequing",
    day: 7,
    amount: 50000,
    reference: "",
    used: false,
  },
  {
    id: 12,
    account: "Reserve chequing",
    day: 6,
    amount: 50000,
    reference: "CC71",
    used: false,
  },
  {
    id: 13,
    account: "Joint chequing",
    day: 7,
    amount: 50000,
    reference: "",
    used: false,
  },
  {
    id: 14,
    account: "Savings",
    day: 7,
    amount: 50000,
    reference: "CC71",
    used: true,
  },
  {
    id: 15,
    account: "Joint chequing",
    day: 7,
    amount: 50500,
    reference: "",
    used: false,
  },
];
export function debit(id: number | undefined) {
  return debits.find((d) => d.id === id);
}
export function pairStatus(state: DecemberLedgerScenario) {
  const row = state.rows.find(isPair);
  const held = !!row && row.kind !== "Repayment";
  const detached = row?.detached ?? [];
  const uncertain = row?.kind === "Unlinked";
  return {
    row,
    held,
    uncertain,
    detached,
    funding: row?.funding,
    outstanding: detached.length + Number(uncertain),
    debtEffect: row && !uncertain ? -row.amount : null,
  };
}
export function eligible(state: DecemberLedgerScenario) {
  const { row, held } = pairStatus(state);
  if (!row || !held) return [];
  return debits.filter(
    (d) =>
      !d.used &&
      !state.rows.some((transaction) => transaction.id === d.id) &&
      d.amount === row.amount &&
      Math.abs(d.day - row.day) <= 2 &&
      (!d.reference || d.reference === cardReference),
  );
}
export function suggestions(state: DecemberLedgerScenario) {
  const { detached } = pairStatus(state);
  return eligible(state)
    .filter((d) => !detached.includes(d.id))
    .sort(
      (a, b) =>
        Number(b.reference === cardReference) -
        Number(a.reference === cardReference),
    );
}
export function pairChange(
  state: DecemberLedgerScenario,
  action: "unlink" | "detach" | "relink",
  reason: string,
  source?: number,
  confirmed = false,
): DecemberLedgerScenario {
  const { row, held, uncertain, detached } = pairStatus(state);
  if (!state.posted || !row || !reason.trim()) return state;
  let after: ScenarioTransaction;
  if (action === "relink") {
    if (
      !confirmed ||
      !held ||
      !eligible(state).some((d) => d.id === source) ||
      source === undefined
    )
      return state;
    after = {
      ...row,
      kind: "Repayment",
      category: "Transfer",
      funding: source,
      detached: detached.filter((id) => id !== source),
    };
  } else {
    if (action === "detach" && (!confirmed || (held && !uncertain)))
      return state;
    if (action === "unlink" && uncertain) return state;
    const { funding, ...rest } = row;
    after = {
      ...rest,
      kind: action === "detach" ? "Verified credit" : "Unlinked",
      category: "Review",
      detached: funding === undefined ? detached : [...detached, funding],
    };
  }
  return {
    ...state,
    rows: state.rows.map((transaction) =>
      transaction === row ? after : transaction,
    ),
    events: [
      ...state.events,
      { id: row.id, before: row, after, reason: reason.trim() },
    ],
  };
}

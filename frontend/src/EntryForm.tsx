import { useEffect } from "react";
import {
  findAllowanceId,
  resolveMonthlyPlan,
} from "../../shared/contracts/financial-planning.js";
import {
  transactionKinds,
  type LedgerSnapshot,
} from "../../shared/contracts/manual-transactions.js";
import { parseCadToCents, formatCadFromCents } from "./currency.js";
type TransactionLink =
  | { type: "selected"; id: string; rev: number }
  | { type: "independent" }
  | { type: "none" };
export type EntryDraft = {
  kind: string;
  account: string;
  pending: boolean;
  link: TransactionLink;
  date: string;
  merchant: string;
  category: string;
  selected: string | null;
  reviewed: string;
  needsReview: boolean;
  value: string;
};
export function blankEntry(month: string): EntryDraft {
  return {
    kind: "purchase",
    account: "unknown",
    pending: false,
    link: { type: "none" },
    date: month + "-01",
    merchant: "",
    category: "",
    selected: null,
    reviewed: "",
    needsReview: false,
    value: "",
  };
}
type EntryFormProps = {
  draft: EntryDraft;
  update: (fields: Partial<EntryDraft>) => void;
  view: LedgerSnapshot;

  submit: (command: object) => Promise<void>;
  fail: (error: unknown) => void;
};
export function EntryForm({
  draft,
  update,
  view,

  submit,
  fail,
}: EntryFormProps) {
  const { kind, account, link, merchant, date, category, value } = draft;
  const repayment = kind === "repayment";
  const selected = link.type === "selected" ? link : null;
  const matchedRepaymentIds = new Set(
    view.rows
      .filter(
        (transaction) =>
          transaction.kind === "repayment" && transaction.related,
      )
      .map((transaction) => transaction.related),
  );
  const linkCandidates = view.rows.filter((transaction) =>
    repayment
      ? transaction.kind === "repayment" &&
        !transaction.related &&
        !matchedRepaymentIds.has(transaction.id)
      : transaction.kind === "purchase",
  );
  const linkedTransaction = selected
    ? linkCandidates.find((transaction) => transaction.id === selected.id)
    : undefined;
  const isLinkStale =
    selected && (!linkedTransaction || linkedTransaction.rev !== selected.rev);
  const contested =
    selected && repayment && matchedRepaymentIds.has(selected.id);
  // The screen month owns the draft. Only the event date determines its plan.
  const planMonth = date.slice(0, 7);
  const monthlyPlan =
    view.plans && planMonth
      ? resolveMonthlyPlan(view.plans, planMonth)
      : undefined;
  const reviewedPlanJson = JSON.stringify(monthlyPlan) ?? "";
  const resolveCategoryId = (name: string) =>
    monthlyPlan ? findAllowanceId(monthlyPlan, name) : null;
  const destinationCategoryId = resolveCategoryId(category);
  // Once a conflict is visible, keep it with the month draft. Typing proposes
  // a destination but only a review button can replace the reviewed identity.
  const needsCategoryReview =
    draft.needsReview ||
    (!!category &&
      !!monthlyPlan &&
      (draft.selected !== destinationCategoryId ||
        draft.reviewed !== reviewedPlanJson));
  useEffect(() => {
    if (needsCategoryReview && !draft.needsReview)
      update({ needsReview: true });
  }, [needsCategoryReview, draft.needsReview, update]);
  function confirmCategory(name: string) {
    if (!monthlyPlan || !name.trim()) return;
    update({
      category: name,
      selected: resolveCategoryId(name),
      reviewed: reviewedPlanJson,
      needsReview: false,
    });
  }
  const previous = monthlyPlan?.budget.lines.find(
    (line) => line.id === draft.selected,
  );
  const target = monthlyPlan?.budget.lines.find(
    (line) => line.id === destinationCategoryId,
  );

  const incompatible =
    repayment &&
    linkedTransaction &&
    !(linkedTransaction.account === "card"
      ? ["chequing", "savings"].includes(account)
      : ["chequing", "savings"].includes(linkedTransaction.account) &&
        account === "card");
  const missing = repayment && link.type === "none";
  const blocked = !!(
    isLinkStale ||
    needsCategoryReview ||
    incompatible ||
    missing
  );
  // A relationship is a decision. Neither form serialization nor changing an
  // ordinary field may infer a replacement. Revalidate on keyboard submit too.
  return (
    <form
      className="add"
      onSubmit={async (e) => {
        e.preventDefault();
        if (blocked) return;
        try {
          const cents = parseCadToCents(value);
          if (
            repayment &&
            linkedTransaction &&
            linkedTransaction.cents !== cents
          )
            throw Error("Check the amount");
          await submit({
            action: "add",
            currency: "CAD",
            planRev: view.plans?.rev ?? 0,
            planMonth,
            categoryId: category ? draft.selected : resolveCategoryId(kind),
            kind,
            account,
            pending: draft.pending,
            merchant,
            date,
            category: category || kind,
            cents,
            ...(selected
              ? { related: selected.id, relatedRev: selected.rev }
              : {}),
            ...(repayment && selected ? { payment: "counterpart" } : {}),
            ...(repayment && link.type === "independent"
              ? { payment: "independent" }
              : {}),
          });
        } catch (err) {
          fail(err);
        }
      }}
    >
      <label>
        Type
        <select
          name="kind"
          disabled={!!selected}
          value={kind}
          onChange={(e) => {
            if (!selected)
              update({
                kind: e.target.value,
                pending: false,
                link: { type: "none" },
              });
          }}
        >
          {transactionKinds.map((transactionKind) => (
            <option key={transactionKind}>{transactionKind}</option>
          ))}
        </select>
      </label>
      <label>
        Account
        <select
          name="account"
          value={account}
          onChange={(e) => update({ account: e.target.value })}
        >
          {["unknown", "chequing", "savings", "card"].map((accountType) => (
            <option key={accountType}>{accountType}</option>
          ))}
        </select>
      </label>
      {kind === "purchase" && (
        <label>
          Pending
          <input
            name="pending"
            type="checkbox"
            checked={draft.pending}
            onChange={(e) => update({ pending: e.target.checked })}
          />
        </label>
      )}
      {(repayment || kind === "refund") && (
        <label>
          {repayment ? "Same payment on other account" : "Purchase"}
          <select
            name="related"
            value={
              selected?.id ?? (link.type === "independent" ? "independent" : "")
            }
            disabled={!!isLinkStale}
            onChange={(e) => {
              const id = e.target.value;
              if (isLinkStale) return;
              const row = linkCandidates.find(
                (transaction) => transaction.id === id,
              );
              if (row)
                update({
                  link: { type: "selected", id: row.id, rev: row.rev },
                });
              else if (!selected && repayment && id === "independent")
                update({ link: { type: "independent" } });
              else if (!selected && !id) update({ link: { type: "none" } });
            }}
          >
            <option value="" disabled={!!selected}>
              {repayment ? "Choose payment" : "Unlinked"}
            </option>
            {selected && isLinkStale && (
              <option value={selected.id}>
                {contested ? "Already matched" : "Record changed"}
              </option>
            )}
            {linkCandidates
              .filter(
                (transaction) =>
                  !isLinkStale || transaction.id !== selected?.id,
              )
              .map((transaction) => (
                <option key={transaction.id} value={transaction.id}>
                  {transaction.date} · {transaction.account} ·{" "}
                  {transaction.merchant} {formatCadFromCents(transaction.cents)}
                </option>
              ))}
            {repayment && !selected && (
              <option value="independent">Separate payment</option>
            )}
          </select>
        </label>
      )}
      {selected && (
        <button
          type="button"
          onClick={() => update({ link: { type: "none" } })}
        >
          Cancel selection
        </button>
      )}
      <label>
        Date
        <input
          type="date"
          name="date"
          required
          value={date}
          onChange={(e) => update({ date: e.target.value })}
        />
      </label>
      <label>
        Merchant
        <input
          required
          maxLength={160}
          name="merchant"
          value={merchant}
          onChange={(e) => update({ merchant: e.target.value })}
        />
      </label>
      <label>
        Category
        <input
          required={kind === "purchase" || kind === "refund"}
          name="category"
          list="entry-allowances"
          maxLength={160}
          value={category}
          onChange={(e) =>
            update({
              category: e.target.value,
              ...(needsCategoryReview
                ? { needsReview: true }
                : {
                    selected: resolveCategoryId(e.target.value),
                    reviewed: reviewedPlanJson,
                  }),
            })
          }
        />
      </label>
      <datalist id="entry-allowances">
        {monthlyPlan?.budget.lines.map((line) => (
          <option key={line.id} value={line.name} />
        ))}
      </datalist>
      <label>
        CAD
        <input
          required
          name="amount"
          inputMode="decimal"
          value={value}
          onChange={(e) => update({ value: e.target.value })}
          placeholder="0.00"
        />
      </label>
      {isLinkStale ? (
        <p role="alert">
          {contested
            ? "Another entry already matched this payment."
            : "The selected record changed."}{" "}
          Check the ledger. Cancel the selection to choose again.
        </p>
      ) : incompatible ? (
        <p role="alert">
          Choose the account on the other side of this payment.
        </p>
      ) : null}
      {link.type === "independent" && (
        <p>This will reduce debt again. Use only for a separate payment.</p>
      )}
      {needsCategoryReview && (
        <p role="alert">
          Review {planMonth} · {monthlyPlan?.budget.name}.{" "}
          {previous && previous.id !== destinationCategoryId && (
            <button
              type="button"
              onClick={() => confirmCategory(previous.name)}
            >
              Keep {previous.name}
            </button>
          )}{" "}
          <button
            type="button"
            disabled={!monthlyPlan || !category.trim()}
            onClick={() => confirmCategory(target?.name ?? category.trim())}
          >
            {target
              ? "Use " + target.name + " · " + formatCadFromCents(target.cents)
              : "Keep unassigned"}
          </button>
        </p>
      )}
      <button disabled={blocked} className="primary">
        Add entry
      </button>
    </form>
  );
}

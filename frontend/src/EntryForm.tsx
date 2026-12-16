import { kinds, type View } from "../../shared/contracts/manual";
import { amount, money } from "./amount";
type Link =
  | { type: "selected"; id: string; rev: number }
  | { type: "independent" }
  | { type: "none" };
export type EntryDraft = {
  kind: string;
  account: string;
  pending: boolean;
  link: Link;
  date: string;
  merchant: string;
  category: string;
  selected: string;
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
    selected: "",
    value: "",
  };
}
type Props = {
  draft: EntryDraft;
  update: (fields: Partial<EntryDraft>) => void;
  view: View;
  categoryId: (name: string) => string;
  submit: (command: object) => Promise<void>;
  fail: (error: unknown) => void;
};
export function EntryForm({
  draft,
  update,
  view,
  categoryId,
  submit,
  fail,
}: Props) {
  const { kind, account, link, merchant, date, category, value } = draft;
  const repayment = kind === "repayment";
  const selected = link.type === "selected" ? link : null;
  const used = new Set(
    view.rows
      .filter((r) => r.kind === "repayment" && r.related)
      .map((r) => r.related),
  );
  const choices = view.rows.filter((r) =>
    repayment
      ? r.kind === "repayment" && !r.related && !used.has(r.id)
      : r.kind === "purchase",
  );
  const source = selected
    ? choices.find((r) => r.id === selected.id)
    : undefined;
  const stale = selected && (!source || source.rev !== selected.rev);
  const contested = selected && repayment && used.has(selected.id);
  const changed = category && draft.selected !== categoryId(category);
  const incompatible =
    repayment &&
    source &&
    !(source.account === "card"
      ? ["chequing", "savings"].includes(account)
      : ["chequing", "savings"].includes(source.account) && account === "card");
  const missing = repayment && link.type === "none";
  const blocked = !!(stale || changed || incompatible || missing);
  // A relationship is a decision. Neither form serialization nor changing an
  // ordinary field may infer a replacement. Revalidate on keyboard submit too.
  return (
    <form
      className="add"
      onSubmit={async (e) => {
        e.preventDefault();
        if (blocked) return;
        try {
          const cents = amount(value);
          if (repayment && source && source.cents !== cents)
            throw Error("Check the amount");
          await submit({
            action: "add",
            currency: "CAD",
            planRev: view.plans?.rev,
            kind,
            account,
            pending: draft.pending,
            merchant,
            date,
            category: category || kind,
            cents,
            ...(selected ? { related: selected.id } : {}),
            ...(repayment && selected
              ? { payment: "counterpart", relatedRev: selected.rev }
              : {}),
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
          {kinds.map((k) => (
            <option key={k}>{k}</option>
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
          {["unknown", "chequing", "savings", "card"].map((a) => (
            <option key={a}>{a}</option>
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
            disabled={!!stale}
            onChange={(e) => {
              const id = e.target.value;
              if (stale) return;
              const row = choices.find((r) => r.id === id);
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
            {selected && stale && (
              <option value={selected.id}>
                {contested ? "Already matched" : "Record changed"}
              </option>
            )}
            {choices
              .filter((r) => !stale || r.id !== selected?.id)
              .map((r) => (
                <option key={r.id} value={r.id}>
                  {r.date} · {r.account} · {r.merchant} {money(r.cents)}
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
          list="allowances"
          maxLength={160}
          value={category}
          onChange={(e) =>
            update({
              category: e.target.value,
              selected: categoryId(e.target.value),
            })
          }
        />
      </label>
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
      {stale ? (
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
      {changed && (
        <p role="alert">
          This category changed. Check the current allowances.{" "}
          <button
            type="button"
            onClick={() => update({ selected: categoryId(category) })}
          >
            Use current category
          </button>
        </p>
      )}
      <button disabled={blocked} className="primary">
        Add entry
      </button>
    </form>
  );
}

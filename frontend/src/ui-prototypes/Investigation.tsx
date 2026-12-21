import { useEffect, useRef } from "react";
import {
  debit,
  isPair,
  type ScenarioTransaction,
  type DecemberLedgerScenario,
} from "./december.js";
import { formatScenarioCurrency } from "./Analytics.js";
import { Evidence } from "./Evidence.js";
import { PaymentReview } from "./PaymentReview.js";
import { Icon } from "./Icons.js";

export function describe(transaction: ScenarioTransaction) {
  return [
    transaction.kind,
    formatScenarioCurrency(transaction.amount),
    debit(transaction.funding)?.account ?? transaction.category,
  ].join(" · ");
}
export function Investigation({
  id,
  state,
  save,
  close,
}: {
  id: number;
  state: DecemberLedgerScenario;
  save: (s: DecemberLedgerScenario) => void;
  close: () => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const row = state.rows.find((transaction) => transaction.id === id);
  useEffect(() => {
    const dialog = ref.current;
    dialog?.showModal();
    return () => dialog?.close();
  }, []);
  if (!row) return null;
  return (
    <dialog
      className="panel investigation"
      ref={ref}
      aria-labelledby="caseTitle"
      onCancel={(e) => {
        e.stopPropagation();
        e.preventDefault();
        // Let the dialog restore its opener before React removes it.
        e.currentTarget.close();
        close();
      }}
    >
      <header>
        <span>Dec {row.day} · CAD</span>
        <button
          aria-label="Close investigation"
          onClick={() => {
            ref.current?.close();
            close();
          }}
        >
          <Icon name="close" />
        </button>
      </header>
      <h2 id="caseTitle">{row.merchant}</h2>
      {isPair(row) ? (
        <PaymentReview state={state} save={save} />
      ) : (
        <>
          {" "}
          <p>{describe(row)}</p>
          <Evidence index={id} />
          {row.kind === "Separate repayment" && <Evidence index={16} />}
        </>
      )}
      <h3>History</h3>
      {id === 0 && <p>Pending authorization · $80</p>}
      {state.events
        .filter((e) => e.id === id)
        .reverse()
        .map((e, i) => (
          <p key={i}>
            {e.reason}
            <small>
              {e.before ? describe(e.before) + " → " : ""}
              {describe(e.after)}
            </small>
          </p>
        ))}
    </dialog>
  );
}

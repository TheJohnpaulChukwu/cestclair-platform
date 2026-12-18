import { useState } from "react";
import { formatScenarioCurrency, type FinancialSummary } from "./Analytics.js";
import {
  debitClassifications,
  classifyDebit,
  findClassificationTargets,
  debtEffect,
  reopenDebit,
  reviewCount,
  type DebitClassification,
} from "./transaction-review.js";
import {
  pairStatus,
  calculateScenarioTotalCents,
  debit,
  type DecemberLedgerScenario,
} from "./december.js";
import { Evidence } from "./Evidence.js";
import { matchEvidence } from "./ledger.js";
import { Icon } from "./Icons.js";
import { Investigation } from "./Investigation.js";

type Props = {
  state: DecemberLedgerScenario;
  save: (s: DecemberLedgerScenario) => void;
};
function Displaced({
  state,
  save,
  id,
  defer,
  investigate,
  restoreChoice,
}: Props & {
  id: number;
  defer: () => void;
  investigate: () => void;
  restoreChoice: string | undefined;
}) {
  const [kind, setClassification] = useState<DebitClassification>();
  const [target, setTarget] = useState("");
  const [note, setNote] = useState("");
  const [verified, setVerified] = useState(false);
  const selectedDebit = debit(id);
  if (!selectedDebit) return null;
  const repayment = kind === "Separate repayment";
  const reason = [
    kind === "Expense"
      ? "Purchase confirmed"
      : kind === "Transfer"
        ? "Own accounts confirmed"
        : "Separate settled credit verified",
    note.trim(),
  ]
    .filter(Boolean)
    .join(" · ");
  const preview = kind ? classifyDebit(state, id, kind, target, reason) : state;
  const options = kind
    ? findClassificationTargets(state, kind).filter(
        (v) => v !== selectedDebit.account,
      )
    : [];
  return (
    <section className="displaced">
      <div className="line">
        <b>{selectedDebit.account}</b>
        <b>−{formatScenarioCurrency(selectedDebit.amount)}</b>
      </div>
      <small>Dec {selectedDebit.day} · Excluded from spending</small>
      <p>What was this unmatched debit for?</p>
      <div className="formats">
        {debitClassifications.map((v) => (
          <button
            key={v}
            autoFocus={restoreChoice === v}
            aria-pressed={kind === v}
            onClick={() => {
              if (v === "Unresolved") {
                defer();
                setClassification(undefined);
                return;
              }
              setClassification(v);
              setTarget(v === "Separate repayment" ? "DK42" : "");
              setVerified(false);
              setNote("");
            }}
          >
            {v === "Separate repayment"
              ? "Repayment"
              : v === "Unresolved"
                ? "Decide later"
                : v}
          </button>
        ))}
      </div>
      {kind && (
        <>
          {repayment ? (
            options.length ? (
              <>
                <p>Different credit · Dec 8 · +$500 · DK42</p>
                <Evidence index={16} />
                <label className="attest">
                  <input
                    type="checkbox"
                    checked={verified}
                    onChange={(e) => setVerified(e.target.checked)}
                  />
                  I verified this separate settled credit.
                </label>
              </>
            ) : (
              <p>No unused credit found. Leave this open.</p>
            )
          ) : (
            <select
              aria-label={
                kind === "Expense" ? "Expense category" : "Destination account"
              }
              value={target}
              onChange={(e) => setTarget(e.target.value)}
            >
              <option value="">
                {kind === "Expense"
                  ? "Choose category"
                  : "Choose your other account"}
              </option>
              {options.map((x) => (
                <option key={x}>{x}</option>
              ))}
            </select>
          )}
          {preview !== state && (
            <>
              <p className="impact">
                December spending ·{" "}
                {formatScenarioCurrency(
                  calculateScenarioTotalCents(state.rows),
                )}{" "}
                →{" "}
                {formatScenarioCurrency(
                  calculateScenarioTotalCents(preview.rows),
                )}
              </p>
              {repayment && (
                <p>
                  {debtEffect(state) === null
                    ? "Separate debt reduction −$500. Card coverage remains incomplete."
                    : "Card debt effect · " +
                      formatScenarioCurrency(Number(debtEffect(state))) +
                      " → " +
                      formatScenarioCurrency(Number(debtEffect(preview)))}
                </p>
              )}
              <details>
                <summary>Reason · {reason.split(" · ")[0]}</summary>
                <input
                  aria-label="Optional note"
                  value={note}
                  onChange={(e) => setNote(e.target.value)}
                  maxLength={180}
                  placeholder="Add a note (optional)"
                />
              </details>
              <button
                className="primary"
                disabled={repayment && !verified}
                onClick={() => save(preview)}
              >
                Confirm {kind.toLowerCase()}
              </button>
            </>
          )}
        </>
      )}
      <Evidence index={id} />
      <button onClick={investigate}>
        Payment history <Icon name="next" />
      </button>
    </section>
  );
}
export function ReviewCentre({
  state,
  save,
  summary,
  review,
  staged,
  resume,
  ledger,
  later,
  park,
}: Props & {
  summary: FinancialSummary;
  review: (i: number) => void;
  staged: boolean;
  resume: () => void;
  ledger: () => void;
  later: number[];
  park: (ids: number[]) => void;
}) {
  const [inspect, show] = useState(false);
  const [recent, record] = useState<number>();
  const [reopened, setReopened] = useState<{ id: number; kind: string }>();
  const decision = state.rows.find((row) => row.id === recent);
  const pair = pairStatus(state);
  const queue = pair.detached.filter((id) => !later.includes(id));
  const deferred = pair.detached.filter((id) => later.includes(id));
  const pending = summary.readyCount + summary.draftExcluded;
  const count =
    reviewCount(state) +
    summary.held.length +
    Number(pending > 0) +
    Number(staged);
  return (
    <div className="centre">
      <p role="status">
        {count
          ? count + " " + (count === 1 ? "decision" : "decisions") + " left"
          : "All caught up. No outstanding decisions."}
      </p>
      {recent !== undefined && (
        <div className="line" role="status">
          <span>
            {debit(recent)?.account} · {decision?.kind}
          </span>
          <button
            key={recent}
            autoFocus
            onClick={() => {
              if (decision) setReopened({ id: recent, kind: decision.kind });
              save(reopenDebit(state, recent));
              record(undefined);
            }}
          >
            Undo
          </button>
        </div>
      )}
      {(queue.length > 0 || pair.held || recent !== undefined || staged) && (
        <>
          <h3>December</h3>
          {staged && (
            <button className="task" onClick={resume}>
              Resume import · 7 rows <Icon name="next" />
            </button>
          )}
          {pair.held && (
            <button className="task" onClick={() => show(true)}>
              {pair.uncertain ? "Check card settlement" : "Find funding debit"}{" "}
              · $500 <Icon name="next" />
            </button>
          )}
          {queue.map((id) => (
            <Displaced
              key={id}
              restoreChoice={reopened?.id === id ? reopened.kind : undefined}
              id={id}
              state={state}
              save={(s) => {
                save(s);
                setReopened(undefined);
                record(id);
              }}

              defer={() => {
                setReopened(undefined);
                park([...later, id]);
              }}
              investigate={() => show(true)}
            />
          ))}
          {recent !== undefined && (
            <button onClick={ledger}>
              View December ledger <Icon name="next" />
            </button>
          )}
        </>
      )}
      {(summary.held.length > 0 || pending > 0) && (
        <>
          <h3>April</h3>
          {summary.held.map(({ i, row }) => (
            <button className="task" key={i} onClick={() => review(i)}>
              <span>
                {row.merchant}
                <small>
                  {matchEvidence(i) ? "Possible duplicate" : "Date to confirm"}
                </small>
              </span>
              <b>{formatScenarioCurrency(row.amount)}</b>
              <Icon name="next" />
            </button>
          ))}
          {pending > 0 && (
            <button className="task" onClick={() => review(0)}>
              Preview {pending} for approval <Icon name="next" />
            </button>
          )}
        </>
      )}
      {deferred.length > 0 && (
        <>
          <h3>Saved for later</h3>
          {deferred.map((id) => (
            <button
              className="task"
              key={id}
              onClick={() => park(later.filter((v) => v !== id))}
            >
              <span>
                {debit(id)?.account}
                <small>December · Excluded from spending</small>
              </span>
              Resume <Icon name="next" />
            </button>
          ))}
        </>
      )}
      {inspect && pair.row && (
        <Investigation
          id={pair.row.id}
          state={state}
          save={save}
          close={() => show(false)}
        />
      )}
    </div>
  );
}

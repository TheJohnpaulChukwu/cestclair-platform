import { useState } from "react";
import { cash, type Numbers } from "./Analytics";
import {
  choices,
  classify,
  targets,
  debtEffect,
  reopenDebit,
  reviewCount,
  type Choice,
} from "./centre";
import { pairStatus, total, debit, type Winter } from "./december";
import { Evidence } from "./Evidence";
import { matchEvidence } from "./ledger";
import { Icon } from "./Icons";
import { Investigation } from "./Investigation";

type Props = { state: Winter; save: (s: Winter) => void };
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
  const [kind, select] = useState<Choice>();
  const [target, set] = useState("");
  const [note, write] = useState("");
  const [verified, check] = useState(false);
  const d = debit(id);
  if (!d) return null;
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
  const preview = kind ? classify(state, id, kind, target, reason) : state;
  const options = kind
    ? targets(state, kind).filter((v) => v !== d.account)
    : [];
  return (
    <section className="displaced">
      <div className="line">
        <b>{d.account}</b>
        <b>−{cash(d.amount)}</b>
      </div>
      <small>Dec {d.day} · Excluded from spending</small>
      <p>What was this unmatched debit for?</p>
      <div className="formats">
        {choices.map((v) => (
          <button
            key={v}
            autoFocus={restoreChoice === v}
            aria-pressed={kind === v}
            onClick={() => {
              if (v === "Unresolved") {
                defer();
                select(undefined);
                return;
              }
              select(v);
              set(v === "Separate repayment" ? "DK42" : "");
              check(false);
              write("");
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
                    onChange={(e) => check(e.target.checked)}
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
              onChange={(e) => set(e.target.value)}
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
                December spending · {cash(total(state.rows))} →{" "}
                {cash(total(preview.rows))}
              </p>
              {repayment && (
                <p>
                  {debtEffect(state) === null
                    ? "Separate debt reduction −$500. Card coverage remains incomplete."
                    : "Card debt effect · " +
                      cash(Number(debtEffect(state))) +
                      " → " +
                      cash(Number(debtEffect(preview)))}
                </p>
              )}
              <details>
                <summary>Reason · {reason.split(" · ")[0]}</summary>
                <input
                  aria-label="Optional note"
                  value={note}
                  onChange={(e) => write(e.target.value)}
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
  m,
  review,
  staged,
  resume,
  ledger,
  later,
  park,
}: Props & {
  m: Numbers;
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
  const pending = m.readyCount + m.draftExcluded;
  const count =
    reviewCount(state) + m.held.length + Number(pending > 0) + Number(staged);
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
      {(m.held.length > 0 || pending > 0) && (
        <>
          <h3>April</h3>
          {m.held.map(({ i, row }) => (
            <button className="task" key={i} onClick={() => review(i)}>
              <span>
                {row.merchant}
                <small>
                  {matchEvidence(i) ? "Possible duplicate" : "Date to confirm"}
                </small>
              </span>
              <b>{cash(row.amount)}</b>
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

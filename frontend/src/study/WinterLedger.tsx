import { reviewCount, reopenDebit } from "./centre";
import { Reason } from "./Reason";
import { Investigation, describe } from "./Investigation";
import { useState } from "react";
import {
  categories,
  isPair,
  pairStatus,
  correctionReason,
  debit,
  correct,
  post,
  total,
  parseAmount,
  previewAmount,
  type Winter,
  type Item,
} from "./december";
import { Evidence } from "./Evidence";
import { cash, signed } from "./Analytics";
import { Icon } from "./Icons";
function Editor({
  row,
  inspect,
  state,
  save,
}: {
  row: Item;
  inspect: (id: number) => void;
  state: Winter;
  save: (v: Winter) => void;
}) {
  const [amount, setAmount] = useState((Math.abs(row.amount) / 100).toFixed(2));
  const [category, choose] = useState(row.category);
  const [preset, chooseReason] = useState("");
  const [note, write] = useState("");
  const reason = correctionReason(preset, note);
  const value = parseAmount(amount);
  const updated = correct(state, row.id, value ?? 0, category, reason);
  return (
    <details className="record">
      <summary>
        <span>Dec {row.day}</span>
        <div>
          {row.merchant}
          <small>
            {row.kind} · {row.category}
          </small>
        </div>
        <b>{cash(row.amount)}</b>
        <Icon name="down" />
      </summary>
      <div className="inset">
        {debit(row.id) ? (
          <>
            <p>
              Reopen to change classification. December spending{" "}
              {cash(total(state.rows))} →{" "}
              {cash(total(reopenDebit(state, row.id).rows))}.
            </p>
            {row.kind === "Separate repayment" && (
              <p>
                Returning to review also removes the separate $500 debt
                reduction.
              </p>
            )}
            <button onClick={() => save(reopenDebit(state, row.id))}>
              Return to review
            </button>
          </>
        ) : isPair(row) ? (
          <p>
            {row.kind !== "Repayment"
              ? "Funding unresolved · $0 spending"
              : "Linked payment · $0 spending"}
          </p>
        ) : (
          <>
            <div className="fields">
              <label>
                Category
                <select
                  aria-label="Category"
                  value={category}
                  onChange={(e) => choose(e.target.value)}
                >
                  {categories.map((c) => (
                    <option key={c}>{c}</option>
                  ))}
                </select>
              </label>
              <label>
                {row.amount < 0 ? "Refund" : "Amount"} · CAD
                <input
                  value={amount}
                  inputMode="decimal"
                  onChange={(e) => setAmount(e.target.value)}
                />
              </label>
            </div>
            <Reason
              options={[
                "Receipt checked",
                "Statement correction",
                "Wrong category",
              ]}
              required={!!value && value !== Math.abs(row.amount)}
              preset={preset}
              choose={chooseReason}
              note={note}
              write={write}
            />
            {!value ? (
              <p role="alert">
                Enter a positive amount with up to two decimals.
              </p>
            ) : (
              value !== Math.abs(row.amount) && (
                <p>
                  Net spending {cash(total(state.rows))} →{" "}
                  {cash(previewAmount(state, row, value))}
                </p>
              )
            )}
            <button
              className="primary"
              disabled={updated === state || (!!preset && !reason)}
              onClick={() => save(updated)}
            >
              Save correction
            </button>
          </>
        )}
        <button onClick={() => inspect(row.id)}>
          {isPair(row) ? "Investigate repayment" : "Source & history"}
          <Icon name="next" />
        </button>
      </div>
    </details>
  );
}
export function December({
  mark,
  state,
  save,
  review,
  centre,
  stage,
  show,
  initialPayment,
}: {
  mark: string;
  state: Winter;
  save: (s: Winter) => void;
  review: () => void;
  centre: () => void;
  stage: boolean;
  show: (v: boolean) => void;
  initialPayment: boolean;
}) {
  const [caseId, inspect] = useState<number | undefined>(
    initialPayment ? 7 : undefined,
  );
  const pair = pairStatus(state);
  const [query, search] = useState(""),
    [filter, select] = useState("All");
  const [apple, decide] = useState(""),
    [overlap, resolve] = useState(""),
    [linked, link] = useState(false);
  const { receipt } = state;
  const rows = state.rows
    .filter(
      (r) =>
        [
          r.merchant,
          r.category,
          r.kind,
          "Dec " + r.day,
          isPair(r)
            ? "Credit card " + (debit(r.funding)?.account ?? "")
            : (debit(r.id)?.account ?? "Credit card"),
        ]
          .join(" ")
          .toLowerCase()
          .includes(query.trim().toLowerCase()) &&
        (filter === "All" ||
          filter === r.kind ||
          (filter === "Repayment" && isPair(r)) ||
          filter === r.category),
    )
    .sort((a, b) => b.day - a.day);
  const preview = post(state, apple === "replace", overlap === "skip");
  const ready = apple && overlap && linked;
  return (
    <main className="winter">
      <header>
        <img src={mark} width="160" alt="cestclair." />
        <button onClick={review}>
          Overview <Icon name="next" />
        </button>
      </header>
      <div className="line">
        <h1>December 2026</h1>
        <small>Dec 1–9 · CAD</small>
      </div>
      <div className="workspace">
        <section id="decLedger">
          <div className="line">
            <div>
              Net spending<strong>{cash(total(state.rows))}</strong>
            </div>
            <small>
              {state.rows.length} entries
              <br />
              {reviewCount(state) > 0
                ? reviewCount(state) + " to review this month"
                : state.rows.some((r) => r.kind === "Pending")
                  ? "Pending included"
                  : "All posted"}
            </small>
          </div>
          {reviewCount(state) > 0 && pair.row && (
            <button className="warning" onClick={centre}>
              Review Centre <Icon name="next" />
            </button>
          )}
          <div className="fields">
            <input
              aria-label="Search ledger"
              type="search"
              value={query}
              placeholder="Search ledger"
              onChange={(e) => search(e.target.value)}
            />
            <select
              aria-label="Filter ledger"
              value={filter}
              onChange={(e) => select(e.target.value)}
            >
              {[
                "All",
                "Pending",
                "Posted",
                "Recurring",
                "Refund",
                "Repayment",
                "Transfer",
                "Expense",
                "Separate repayment",
                ...categories,
              ].map((c) => (
                <option key={c}>{c}</option>
              ))}
            </select>
          </div>
          {(filter !== "All" || query) && (
            <p>
              {rows.length} results · {cash(total(rows))} spending{" "}
              <button
                onClick={() => {
                  select("All");
                  search("");
                }}
              >
                Clear filters
              </button>
            </p>
          )}
          {rows.map((row) => (
            <Editor
              key={
                row.id +
                "-" +
                state.events.filter((e) => e.id === row.id).length
              }
              inspect={inspect}
              row={row}
              state={state}
              save={save}
            />
          ))}
          <details>
            <summary>Activity · {state.events.length}</summary>
            {state.events.map((e, i) => (
              <p key={i}>
                {e.after.merchant} · {e.reason}
                <small>
                  {e.before ? describe(e.before) + " → " : ""}
                  {describe(e.after)}
                </small>
              </p>
            ))}
          </details>
        </section>
        <section id="decUpload">
          <h2>{state.posted ? "Import receipt" : "Upload"}</h2>
          <p>3 synthetic captures · 7 source rows</p>
          {receipt ? (
            <>
              {pair.row && (
                <button onClick={() => inspect(pair.row?.id)}>
                  {pair.held
                    ? "Review held observations"
                    : "Investigate payment"}{" "}
                  <Icon name="next" />
                </button>
              )}
              <p className="imported" role="status">
                7 received · {receipt.excluded} excluded · 1 linked pair ·{" "}
                {receipt.approved} approved entries · 0 outstanding at approval.
                Spending {signed(receipt.after - receipt.before)}. At approval{" "}
                {cash(receipt.before)} → {cash(receipt.after)}.
              </p>
              <p>
                Receipt fixed at approval. Open a row for its source and
                history.
              </p>
            </>
          ) : !stage ? (
            <>
              <p>
                Two overlapping credit card screens and one chequing screen.
                Check the amounts before approving.
              </p>
              <button className="primary" onClick={() => show(true)}>
                <Icon name="Upload" />
                Stage captures
              </button>
            </>
          ) : (
            <>
              <h3>Apple · $84.99 posted</h3>
              <p>
                Dec 3 pending · {cash(state.rows[0]?.amount ?? 0)} → Dec 4
                posted
              </p>
              <Evidence index={5} />
              <select
                aria-label="Apple resolution"
                value={apple}
                onChange={(e) => decide(e.target.value)}
              >
                <option value="">Check authorization</option>
                <option value="replace">Replace pending</option>
                <option value="keep">Separate purchase</option>
              </select>
              <h3>North Tech · $249 twice</h3>
              <p>Dec 5 · same card and merchant</p>
              <Evidence index={6} />
              <Evidence index={11} />
              <select
                aria-label="Overlap resolution"
                value={overlap}
                onChange={(e) => resolve(e.target.value)}
              >
                <option value="">Check overlap</option>
                <option value="skip">Exclude second copy</option>
                <option value="both">Keep both purchases</option>
              </select>
              <h3>Card repayment · $500</h3>
              <Evidence index={7} />
              <Evidence index={8} />
              <label className="line">
                <input
                  type="checkbox"
                  checked={linked}
                  onChange={(e) => link(e.target.checked)}
                />
                Link both sides · $0 spending
              </label>
              <h3>Other activity</h3>
              <p>Dec 8 · North Tech refund −$49</p>
              <Evidence index={9} />
              <p>Dec 9 · Music plan recurring $12</p>
              <Evidence index={10} />
              {ready ? (
                <p>
                  Spending {cash(total(state.rows))} →{" "}
                  {cash(total(preview.rows))}
                </p>
              ) : (
                <p>
                  Resolve all three checks for a preview. Close this exercise
                  without approval to leave totals unchanged.
                </p>
              )}
              <button
                className="primary"
                disabled={!ready}
                onClick={() => {
                  save(preview);
                  search("");
                  select("All");
                  window.scrollTo(0, 0);
                }}
              >
                Approve import
              </button>
            </>
          )}
        </section>
      </div>
      {caseId !== undefined && (
        <Investigation
          id={caseId}
          state={state}
          save={save}
          close={() => inspect(undefined)}
        />
      )}
    </main>
  );
}

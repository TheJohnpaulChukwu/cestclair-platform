import { useState, useRef, useEffect } from "react";
import {
  cardReference,
  correctionReason,
  debit,
  pairStatus,
  pairChange,
  suggestions,
  calculateScenarioTotalCents,
  type DecemberLedgerScenario,
} from "./december.js";
import { Evidence } from "./Evidence.js";
import { CorrectionReason } from "./CorrectionReason.js";
import { formatScenarioCurrency } from "./Analytics.js";

const reasons = {
  detach: [
    "Wrong funding account",
    "Different payment reference",
    "Issuer confirmed settlement",
  ],
  unlink: ["Settlement unclear", "Payment disputed", "Missing statement"],
  relink: ["Matching reference", "Bank confirmation", "Statements checked"],
};
type Action = keyof typeof reasons;
function effect(n: number | null) {
  return n === null ? "On hold" : formatScenarioCurrency(n);
}
export function PaymentReview({
  state,
  save,
}: {
  state: DecemberLedgerScenario;
  save: (s: DecemberLedgerScenario) => void;
}) {
  const [action, setAction] = useState<Action>();
  const [source, pick] = useState<number>();
  const [confirmed, verify] = useState(false);
  const [preset, choose] = useState("");
  const [note, write] = useState("");
  const [message, report] = useState("");
  const heading = useRef<HTMLHeadingElement>(null);
  const status = useRef<HTMLParagraphElement>(null);
  const pair = pairStatus(state);
  const { row, uncertain, held, detached, debtEffect } = pair;
  const linked = debit(pair.funding);
  const candidate = debit(source);
  const matches = suggestions(state);
  const reason = correctionReason(preset, note);
  const draft = action
    ? pairChange(state, action, reason, source, confirmed)
    : state;
  const next = action
    ? pairStatus(pairChange(state, action, "Preview", source, true))
    : pair;
  const title =
    action === "unlink"
      ? "Hold payment"
      : action === "detach"
        ? "Keep verified credit"
        : "Confirm match";
  function begin(a?: Action, id?: number) {
    setAction(a);
    pick(id);
    choose("");
    write("");
    verify(false);
    report("");
  }
  useEffect(() => {
    const target = action ? heading.current : message ? status.current : null;
    target?.focus();
    target?.scrollIntoView({ block: "start" });
  }, [action, message, source]);
  if (!row) return null;
  return (
    <div className="payment">
      <p ref={status} tabIndex={-1} role="status">
        {message ||
          (uncertain
            ? "Payment uncertain · Card coverage incomplete"
            : held
              ? "Credit verified · Funding unresolved"
              : "Linked · One settled repayment")}
      </p>
      <div className="pair">
        <div>
          <small>Card credit · Dec 7</small>
          <strong>+{formatScenarioCurrency(row.amount)}</strong>Ref{" "}
          {cardReference}
        </div>
        <div>
          <small>Card debt effect</small>
          <strong>{effect(debtEffect)}</strong>
          {uncertain ? "Awaiting review" : "Counted once"}
        </div>
      </div>
      <Evidence index={7} />
      {linked && (
        <>
          <h3>Linked debit</h3>
          <p>
            {linked.account} · Dec {linked.day} · −
            {formatScenarioCurrency(linked.amount)}
          </p>
          <Evidence index={linked.id} />
        </>
      )}
      {action ? (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (state === draft) return;
            save(draft);
            begin();
            report(
              action === "relink"
                ? "Matched to " + candidate?.account + ". Credit counted once."
                : action === "detach"
                  ? "Credit verified. Funding unresolved."
                  : "Payment held. Card coverage incomplete.",
            );
          }}
        >
          <h3 ref={heading} tabIndex={-1}>
            {title}
          </h3>
          {candidate ? (
            <>
              <div className="pair">
                <div>
                  <small>
                    Card
                    <br />
                    Dec 7
                  </small>
                  <strong>+{formatScenarioCurrency(row.amount)}</strong>Ref{" "}
                  {cardReference}
                </div>
                <div>
                  <small>
                    {candidate.account}
                    <br />
                    Dec {candidate.day}
                  </small>
                  <strong>−{formatScenarioCurrency(candidate.amount)}</strong>
                  {candidate.reference
                    ? "Ref " + candidate.reference
                    : "No reference"}
                </div>
              </div>
              <p>
                {candidate.reference
                  ? "The references match. Check both statement entries."
                  : "Date and amount alone cannot confirm this match. Check independent evidence."}
              </p>
              <Evidence index={candidate.id} />
            </>
          ) : (
            <p>
              {action === "detach"
                ? "Verify that the card issuer received this payment independently of the proposed debit."
                : "Hold the credit outside confirmed card totals until settlement is verified."}
            </p>
          )}
          <div className="amount">
            Card debt effect{" "}
            <b>
              {effect(debtEffect)} → {effect(next.debtEffect)}
            </b>
          </div>
          <div className="amount">
            Spending stays at{" "}
            <b>
              {formatScenarioCurrency(calculateScenarioTotalCents(state.rows))}
            </b>
          </div>
          <div className="amount">
            Income change <b>$0</b>
          </div>
          <div className="amount">
            Observations to review{" "}
            <b>
              {pair.outstanding} → {next.outstanding}
            </b>
          </div>
          {next.detached.length > 0 && (
            <p>
              Still to check ·{" "}
              {next.detached.map((id) => debit(id)?.account).join(", ")}. These
              debits remain outside spending.
            </p>
          )}
          {action !== "unlink" && (
            <label className="attest">
              <input
                type="checkbox"
                checked={confirmed}
                onChange={(e) => verify(e.target.checked)}
              />
              {action === "relink"
                ? "I verified that this debit funded the settled credit."
                : "I verified settlement on the card statement."}
            </label>
          )}
          <CorrectionReason
            required
            options={
              action === "relink" && !candidate?.reference
                ? reasons.relink.slice(1)
                : reasons[action]
            }
            preset={preset}
            choose={choose}
            note={note}
            write={write}
          />
          <button className="primary" disabled={draft === state}>
            {title}
          </button>
          <button type="button" onClick={() => begin()}>
            Cancel
          </button>
        </form>
      ) : (
        <>
          {!held && <h3>What needs correcting?</h3>}
          {(!held || uncertain) && (
            <button className="decision" onClick={() => begin("detach")}>
              <b>{held ? "Verify credit only" : "Incorrect match"}</b>
              <small>The credit is settled. Find the correct debit.</small>
            </button>
          )}
          {!uncertain && (
            <button className="decision" onClick={() => begin("unlink")}>
              <b>Uncertain payment</b>
              <small>Hold the card credit until settlement is clear.</small>
            </button>
          )}
          {held && (
            <>
              <h3>Suggested debits</h3>
              <p>
                Additional statement activity · CAD. Check the sources before
                confirming.
              </p>
              {matches.map((d) => (
                <div key={d.id} className="candidate">
                  <b>{d.account}</b>
                  <small>
                    Dec {d.day} · −{formatScenarioCurrency(d.amount)} ·{" "}
                    {d.reference
                      ? "Reference " + d.reference + " matches"
                      : "Same date and amount only"}
                  </small>
                  <Evidence index={d.id} />
                  <button onClick={() => begin("relink", d.id)}>
                    Compare {d.account}
                  </button>
                </div>
              ))}
              {matches.length === 0 && (
                <p>No other eligible debits. Leave this open for review.</p>
              )}
            </>
          )}
          {detached.length > 0 && (
            <>
              <h3>Debits still under review</h3>
              {detached.map((id) => (
                <div key={id}>
                  <p>
                    {debit(id)?.account} · Dec {debit(id)?.day} · −
                    {formatScenarioCurrency(row.amount)}
                  </p>
                  <Evidence index={id} />
                  {held && (
                    <button onClick={() => begin("relink", id)}>
                      Recheck {debit(id)?.account}
                    </button>
                  )}
                </div>
              ))}
              <p>
                Excluded from spending pending investigation. Close to resume
                later.
              </p>
            </>
          )}
        </>
      )}
    </div>
  );
}

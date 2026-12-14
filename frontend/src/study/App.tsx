import { ReviewCentre } from "./ReviewCentre";
import { reviewExample, reviewCount } from "./centre";
import { December } from "./WinterLedger";
import { winter, post } from "./december";
import { useEffect, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import {
  start,
  change,
  scenarios,
  summarize,
  type Comparison,
  type Scenario,
} from "./ledger";
import { Analytics, cash, signed } from "./Analytics";
import { Icon } from "./Icons";
import { Content } from "./Panel";
import lake from "./lake.png";
import lightMark from "./Wordmark-light.svg";
import darkMark from "./Wordmark-dark.svg";
import inlet from "./Inlet-light.svg";
import "./study.css";
const compact = window.matchMedia("(max-width: 43.75em)");
const nav = ["Overview", "Transactions", "Upload", "Budget", "More"] as const;
const wide = window.matchMedia("(min-width: 1680px)");
const favicon = document.createElement("link");
favicon.rel = "icon";
favicon.href = inlet;
document.head.append(favicon);
const repaymentStudy =
  document.documentElement.dataset.study === "repayment" ||
  location.hash === "#repayment";
const centreStudy =
  document.documentElement.dataset.study === "centre" ||
  location.hash === "#centre";
const centre = "Review Centre";
function App() {
  const [later, park] = useState<number[]>([]);
  const [stage, setStage] = useState(false);
  const [cursor, jump] = useState(0);
  const [mode, setMode] = useState(compact.matches ? "Vertical" : "Horizontal"),
    [dark, setDark] = useState(false),
    [expanded, setExpanded] = useState(false);
  const [breakdown, show] = useState(false);
  const [comparison, compare] = useState<Comparison>("March");
  const [screen, setScreen] = useState(
    repaymentStudy || centreStudy ? "December" : "Overview",
  );
  const [revision, restart] = useState(0);
  const [dec, setDec] = useState(() =>
    centreStudy ? reviewExample() : repaymentStudy ? post(winter()) : winter(),
  );
  const screens = ["December", "Empty", "Loading", "Incomplete", "Error"];
  const [studies, setStudies] = useState({
    Review: start("Review"),
    Ordinary: start("Ordinary"),
    Repair: start("Repair"),
    Batch: start("Batch"),
  });
  const [scenario, setScenario] = useState<Scenario>("Review");
  const [stack, setStack] = useState<string[]>(centreStudy ? [centre] : []),
    [pinned, pin] = useState(false);
  useEffect(() => {
    const adapt = () => setMode(compact.matches ? "Vertical" : "Horizontal");
    compact.addEventListener("change", adapt);
    return () => compact.removeEventListener("change", adapt);
  }, []);
  const ref = useRef<HTMLDialogElement>(null);
  const origin = useRef<HTMLElement | null>(null);
  const name = stack.at(-1),
    exercise = scenario === "Batch" && studies.Batch.batch === "idle";
  const s = studies[scenario],
    m = summarize(s);
  const staged = stage && !dec.posted;
  const decemberCount = reviewCount(dec) + Number(staged);
  function showLedger(upload = false) {
    close();
    setScreen("December");
    requestAnimationFrame(() =>
      document
        .getElementById(upload ? "decUpload" : "decLedger")
        ?.scrollIntoView(),
    );
  }
  function act(
    a: Parameters<typeof change>[1],
    index?: number,
    reason?: string,
  ) {
    setStudies((prev) => ({
      ...prev,
      [scenario]: change(prev[scenario], a, index, reason),
    }));
  }
  function close() {
    if (pinned) origin.current?.focus();
    setStack([]);
    pin(false);
  }
  function open(view: string) {
    if (view === "Review") jump(0);
    if (view === centre && pinned) pin(false);
    if (!name && document.activeElement instanceof HTMLElement)
      origin.current = document.activeElement;
    if (view === "Overview") {
      close();
      window.scrollTo(0, 0);
    } else setStack((prev) => (pinned ? [view] : [...prev, view]));
  }
  useEffect(() => {
    const resize = () => {
      if (!wide.matches) pin(false);
    };
    wide.addEventListener("change", resize);
    return () => wide.removeEventListener("change", resize);
  }, []);
  useEffect(() => {
    if (pinned) {
      document.querySelector<HTMLElement>("aside.panel h2")?.focus();
      return;
    }
    const el = ref.current;
    if (!el) return;
    if (!name) {
      el.close();
      origin.current?.focus();
      origin.current = null;
    } else {
      if (!el.open) el.showModal();
      el.scrollTop = 0;
      el.querySelector("h2")?.focus();
    }
  }, [name, pinned]);
  const n = m.held.length + m.drafts.length,
    done = s.completed && m.delta === 0 && s.batch !== "ready";
  const current = s.completed ? 19 : 12;
  const exclude = n
    ? n + " excluded from totals"
    : s.batch === "ready"
      ? m.batchRows.length + " awaiting approval"
      : done
        ? "Review complete"
        : exercise
          ? "40 sample transactions"
          : "";
  const label =
    decemberCount && !exercise
      ? "Review Centre"
      : exercise
        ? "Try batch"
        : n
          ? "Review (" + n + ")"
          : s.batch === "ready"
            ? "Review batch"
            : done
              ? "Receipt"
              : "Finish review";
  const metrics = [
    ["Income", "Income", m.income],
    ["Spent", "Spent", m.spent],
    ["Forecast", "Forecast surplus", m.forecast],
  ] as const;
  const review = (
    <button
      className="primary"
      onClick={() =>
        open(
          decemberCount && !exercise
            ? centre
            : exercise || (!n && s.batch === "ready")
              ? "Upload"
              : "Review",
        )
      }
    >
      {label}
      <Icon name={done ? "check" : "next"} />
    </button>
  );
  const details = (
    <button className="details" onClick={() => open("Weekly brief")}>
      Details <Icon name="next" />
    </button>
  );
  const theme = (
    <button
      aria-label="Toggle theme"
      title="Toggle theme"
      onClick={() => setDark(!dark)}
    >
      <Icon name={dark ? "sun" : "moon"} />
      <span>{dark ? "Light" : "Dark"} mode</span>
    </button>
  );
  const panel = name && (
    <>
      <header>
        {stack.length > 1 ? (
          <button onClick={() => setStack(stack.slice(0, -1))}>Back</button>
        ) : (
          <span>{name === centre ? "All months" : "April 2026"} · CAD</span>
        )}
        {!stack.includes(centre) && (
          <button className="pin" onClick={() => pin(!pinned)}>
            {pinned ? "Unpin" : "Pin"}
          </button>
        )}
        <button aria-label="Close" onClick={close}>
          <Icon name="close" />
        </button>
      </header>
      <h2 tabIndex={-1}>{name}</h2>
      {stack.includes(centre) && (
        <div hidden={name !== centre}>
          <ReviewCentre
            later={later}
            park={park}
            state={dec}
            save={setDec}
            m={m}
            staged={staged}
            review={(i) => {
              open("Review");
              jump(i);
            }}
            resume={() => showLedger(true)}
            ledger={() => showLedger()}
          />
        </div>
      )}
      {name === centre ? null : name === "More" ? (
        <>
          <button onClick={() => open(centre)}>
            Review Centre <Icon name="next" />
          </button>
          {nav
            .filter((key) => key !== "More" && key !== "Upload")
            .map((key) => (
              <button key={key} onClick={() => open(key)}>
                <Icon name={key} />
                {key}
              </button>
            ))}
          {theme}
          <p>
            Synthetic April 2026 · Choose a scenario using the controls above
            the statement. Refresh to reset this session.
          </p>
        </>
      ) : (
        <Content
          initialCursor={cursor}
          comparison={comparison}
          key={name}
          name={name}
          m={m}
          s={s}
          open={open}
          act={act}
        />
      )}
    </>
  );
  return (
    <div
      className={
        "study E2 " + mode + (dark ? " dark" : "") + (pinned ? " pinned" : "")
      }
    >
      <div className="lab" role="region" aria-label="Synthetic comparison">
        <img src={inlet} alt="" />
        <span>Prototype · synthetic</span>
        <select
          aria-label="Scenario"
          value={screen === "Overview" ? scenario : screen}
          onChange={(e) => {
            close();
            const value = e.target.value;
            show(false);
            setExpanded(false);
            if (screens.includes(value)) setScreen(value);
            else {
              setScreen("Overview");
              setScenario(value as Scenario);
            }
          }}
        >
          {[...scenarios, ...screens].map((v) => (
            <option key={v}>{v}</option>
          ))}
        </select>
        <button
          aria-label="Reset scenario"
          title="Reset scenario"
          onClick={() => {
            close();
            if (screen === "December") {
              restart(revision + 1);
              park([]);
              setStage(false);
              setDec(winter());
              return;
            }
            setScreen("Overview");
            show(false);
            setExpanded(false);
            compare("March");
            setStudies({ ...studies, [scenario]: start(scenario) });
          }}
        >
          <Icon name="Adjustments" />
        </button>
        {theme}
      </div>
      <div hidden={screen !== "December"}>
        <December
          stage={stage}
          show={setStage}
          initialPayment={repaymentStudy && revision === 0}
          centre={() => open(centre)}
          key={revision}
          mark={dark ? darkMark : lightMark}
          state={dec}
          save={setDec}
          review={() => setScreen("Overview")}
        />
      </div>
      {screen === "December" ? null : screen !== "Overview" ? (
        <main className="fallback">
          <img width="160" src={dark ? darkMark : lightMark} alt="cestclair." />
          <h1>
            {screen === "Empty"
              ? "Your first statement"
              : screen === "Error"
                ? "April couldn’t load"
                : screen === "Loading"
                  ? "Loading April…"
                  : "April is incomplete"}
          </h1>
          <p role="status">
            {screen === "Empty"
              ? "Start with a sample statement to explore the review."
              : screen === "Loading"
                ? "Checking account coverage. Totals are hidden until the check finishes."
                : screen === "Error"
                  ? "Connection interrupted. Your review hasn’t changed."
                  : "Credit card activity ends Apr 12. Spending, forecasts and comparisons are hidden until Apr 19 is covered."}
          </p>
          <button
            className="primary"
            onClick={() => {
              setScreen("Overview");
              if (screen === "Empty") {
                setScenario("Batch");
                setStudies({ ...studies, Batch: start("Batch") });
                open("Upload");
              }
            }}
          >
            {screen === "Empty"
              ? "Try sample upload"
              : screen === "Error"
                ? "Retry"
                : screen === "Loading"
                  ? "Simulate loaded"
                  : "Simulate updated coverage"}
          </button>
        </main>
      ) : (
        <div className="shell">
          <div className="identity" role="banner">
            <button aria-label="Menu" onClick={() => open("More")}>
              <Icon name="menu" />
            </button>
            <img src={dark ? darkMark : lightMark} alt="cestclair." />
          </div>
          <nav>
            {nav.map((key) => (
              <button
                key={key}
                aria-current={key === "Overview" ? "page" : undefined}
                onClick={() => open(key)}
              >
                <Icon name={key} />
                {key}
              </button>
            ))}
          </nav>
          <main>
            <header className="line">
              <h1>April 2026</h1>
              <span>Apr 1–19 · CAD</span>
              <button className="primary upload" onClick={() => open("Upload")}>
                <Icon name="Upload" />
                Upload
              </button>
            </header>
            <div className="hero">
              <button
                className={"budget " + (m.left < 0 ? "warning" : "")}
                onClick={() => open("Budget")}
              >
                <span>
                  {m.left < 0 ? "Over budget" : "Budget left"}{" "}
                  <Icon name="next" />
                </span>
                <strong>{cash(Math.abs(m.left))}</strong>
                <progress
                  max={m.budget}
                  value={Math.min(m.budget, m.spent)}
                  aria-hidden="true"
                />
                <span className="line">
                  <span>
                    {cash(m.spent)} of {cash(m.budget)}
                  </span>
                  <b>
                    {Math.round((m.spent / m.budget) * 100)}%{" spent"}
                  </b>
                </span>
              </button>
              <img src={lake} alt="" />
            </div>
            <div className="stats">
              {metrics.map(([icon, short, value]) => (
                <button key={icon} onClick={() => open(short)}>
                  <span>
                    <Icon name={icon} />
                    {short}
                    <Icon name="next" />
                  </span>
                  <strong>{cash(value)}</strong>
                  {icon === "Spent" && (
                    <small>
                      <Icon name="time" />
                      {cash(m.pending)} pending included
                    </small>
                  )}
                </button>
              ))}
            </div>
            <section
              className={
                "brief " +
                (!n && !exercise && s.batch !== "ready" ? "quiet" : "")
              }
              aria-label="Changes since review"
            >
              <div className="change">
                <small>Since Apr {current}</small>
                <button onClick={() => open("Weekly brief")}>
                  <strong>{signed(m.delta)}</strong>
                  <span>
                    {m.delta < 0
                      ? "Less budget remaining"
                      : m.delta > 0
                        ? "More budget remaining"
                        : "Budget unchanged"}
                  </span>
                </button>
              </div>
              {m.delta !== 0 && (
                <button
                  className="disclose"
                  aria-expanded={breakdown}
                  onClick={() => show(!breakdown)}
                >
                  {breakdown ? "Hide changes" : "Show changes"}{" "}
                  <Icon name="down" />
                </button>
              )}
              {m.delta !== 0 && (
                <div className={"bridge " + (breakdown ? "visible" : "")}>
                  {(
                    [
                      ["Purchases", -m.purchases],
                      ["Refunds", m.refunds],
                      ["Adjustments", -m.adjustment],
                    ] as const
                  ).map(([k, v]) => (
                    <button
                      key={k}
                      onClick={() =>
                        open(k === "Adjustments" ? "Adjustment" : k)
                      }
                      disabled={!v}
                    >
                      <Icon name={k} />
                      {k}
                      <b>{signed(v)}</b>
                    </button>
                  ))}
                </div>
              )}
              <div className="actions">
                {exclude && (
                  <span className={n ? "warning" : ""}>
                    {!exercise && (
                      <Icon
                        name={n || s.batch === "ready" ? "flag" : "check"}
                      />
                    )}
                    {exclude}
                  </span>
                )}
                <div>
                  {details}
                  {review}
                </div>
              </div>
            </section>
            <section className="explore">
              <button
                className="expand"
                aria-expanded={expanded}
                onClick={() => setExpanded(!expanded)}
              >
                Spending insights <Icon name="down" />
              </button>
              <div className={expanded ? "shown" : "hidden"}>
                <Analytics
                  m={m}
                  open={open}
                  comparison={comparison}
                  compare={compare}
                />
              </div>
            </section>
          </main>
        </div>
      )}
      {pinned ? (
        <aside className="panel">{panel}</aside>
      ) : (
        <dialog
          className="panel"
          ref={ref}
          aria-label={name}
          onCancel={close}
          onClick={(e) => {
            if (
              e.target === e.currentTarget &&
              e.clientX < e.currentTarget.getBoundingClientRect().left
            )
              close();
          }}
        >
          {panel}
        </dialog>
      )}
    </div>
  );
}
createRoot(document.getElementById("root")!).render(<App />);

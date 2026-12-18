import { appConfig } from "./config/app.config";
import {
  resolveMonthlyPlan,
  findAllowanceId,
} from "../../shared/contracts/financial-planning";
import { Goals, Overview } from "./Overview";
import { blankEntry, EntryForm, type EntryDraft } from "./EntryForm";
import { createRoot } from "react-dom/client";
import { useState, useEffect, useRef } from "react";
import type { LedgerSnapshot } from "../../shared/contracts/manual-transactions";
import { selectLatestSnapshot } from "../../shared/contracts/manual-transactions";
import mark from "./study/Wordmark-light.svg";
import night from "./study/Wordmark-dark.svg";
import lake from "./study/lake.png";
import "./workspace.css";

import { money, amount } from "./amount";
import { FinancialPlanningSettings } from "./FinancialPlanningSettings";

/**
 * Carries an API rejection to the workspace for user-facing recovery.
 *
 * @remarks
 * The status guides session and conflict handling. The paired flag allows
 * the workspace to explain why a matched repayment cannot be edited alone.
 *
 * @author Johnpaul Chukwu
 * @Date 2026-12-16
 */
class Failure extends Error {
  constructor(
    public status: number,
    public paired = false,
  ) {
    super(String(status));
  }
}
export async function api<T>(
  path: string,
  body?: object,
  method = body ? "POST" : "GET",
): Promise<T> {
  const response = await fetch(appConfig.apiBasePath + path, {
    method,
    cache: "no-store",
    signal: AbortSignal.timeout(appConfig.requestTimeoutMs),
    ...(body
      ? {
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(body),
        }
      : {}),
  });
  if (!response.ok) {
    const error: unknown = await response.json().catch(() => null);
    throw new Failure(
      response.status,
      !!error &&
        typeof error === "object" &&
        "code" in error &&
        error.code === "paired",
    );
  }
  return response.status === 204 ? (undefined as T) : response.json();
}
const logoutKey = "cc.signout";
const blocked = () => localStorage.getItem(logoutKey) !== null;
const keyName = "cc.operation";
function Workspace() {
  const [revoking, revoke] = useState(
    () => localStorage.getItem(logoutKey) === "pending",
  );
  const [editing, hold] = useState<LedgerSnapshot>();
  const [page, go] = useState("Overview");
  const [entries, setEntries] = useState<Record<string, EntryDraft>>({});
  const [edits, setEdits] = useState<
    Record<
      string,
      {
        label: string;
        rev: number;
        plan: number;
        categoryId: string | null;
        confirmed: boolean;
      }
    >
  >({});
  const [investigation, inspect] = useState(0);
  const intent = useRef<{ key: string; done: () => void } | null>(null);

  const [dark, theme] = useState(false),
    [view, setView] = useState<LedgerSnapshot>(),
    [msg, note] = useState(""),
    [busy, lock] = useState(false),
    [search, find] = useState(""),
    [month, period] = useState("2026-12"),
    [active, select] = useState(""),
    [pending, setPending] = useState(localStorage.getItem(keyName));
  const draft = entries[month] ?? blankEntry(month);
  function discard(id: string) {
    setEdits((previous) => {
      const next = { ...previous };
      delete next[id];
      return next;
    });
  }
  function clearEntry() {
    setEntries((previous) => {
      const next = { ...previous };
      delete next[month];
      return next;
    });
  }
  const writing = useRef(false);
  const generation = useRef(0),
    dialog = useRef<HTMLDialogElement>(null);
  function clear() {
    generation.current++;
    setView(undefined);
    hold(undefined);
    setEntries({});
    setEdits({});
    intent.current = null;
    find("");
    select("");
    dialog.current?.close();
  }
  function fail(e: unknown) {
    if (e instanceof Failure) {
      if (e.status === 401) {
        clear();
        note("Please sign in.");
      } else if (e.paired)
        note(
          "Matched repayment amounts are locked together. Neither entry changed. Check both records. Paired correction is unavailable in this version.",
        );
      else if (e.status === 409)
        note("This entry changed. Check the latest version before editing.");
      else if (e.status === 429)
        note("Please wait a minute before trying again.");
      else
        note(
          e.status === 422
            ? "Check the date, amount and required fields."
            : "Request declined. Refresh and try again.",
        );
    } else
      note(
        e instanceof TypeError || e instanceof DOMException
          ? "Connection unavailable. Check your saved entries."
          : "Check the amount and try again.",
      );
  }
  async function finishLogout() {
    await navigator.locks.request(logoutKey, async () => {
      if (localStorage.getItem(logoutKey) !== "pending") return;
      try {
        await api("session", undefined, "DELETE");
      } catch (e) {
        if (!(e instanceof Failure && e.status === 401)) return;
      }
      localStorage.setItem(logoutKey, "signed-out");
      revoke(false);
      note("Signed out");
    });
  }
  function signOut() {
    clear();
    note("");
    revoke(true);
    localStorage.setItem(logoutKey, "pending");
    void finishLogout();
  }
  async function refresh() {
    if (blocked()) return;
    const g = generation.current;
    try {
      const data = await api<LedgerSnapshot>("transactions");
      if (g !== generation.current || blocked()) return;
      setView((old) => (old ? selectLatestSnapshot(old, data) : data));
      const k = intent.current?.key ?? localStorage.getItem(keyName);
      if (k && !writing.current) {
        try {
          await navigator.locks.request(keyName, async () => {
            if (
              g !== generation.current ||
              blocked() ||
              (intent.current?.key !== k && localStorage.getItem(keyName) !== k)
            )
              return;
            const result = await api<{ committed: boolean }>(
              "operations/" + encodeURIComponent(k) + "/resolve",
              {},
            );
            if (g !== generation.current || blocked()) return;
            if (intent.current?.key === k) {
              if (result.committed) intent.current.done();
              intent.current = null;
            }
            if (localStorage.getItem(keyName) === k)
              localStorage.removeItem(keyName);
            setPending(null);
            note(
              result.committed
                ? "Saved entry recovered."
                : "The entry was not saved. You can submit again.",
            );
            void refresh();
          });
        } catch {
          if (g === generation.current)
            note("Save unconfirmed. Refresh to check the receipt.");
        }
      }
    } catch (e) {
      if (g === generation.current) fail(e);
    }
  }
  useEffect(() => {
    const sync = () => {
      if (blocked()) {
        clear();
        note("");
        const pending = localStorage.getItem(logoutKey) === "pending";
        revoke(pending);
        if (pending) void finishLogout();
      } else void refresh();
    };
    function changed(e: StorageEvent) {
      if (e.key === logoutKey && e.newValue !== null) {
        clear();
        note("");
        revoke(e.newValue === "pending");
      }
    }
    sync();
    window.addEventListener("storage", changed);
    window.addEventListener("online", sync);
    window.addEventListener("focus", sync);
    window.addEventListener("pagehide", clear);
    window.addEventListener("pageshow", sync);
    const timer = setInterval(() => {
      if (document.visibilityState === "visible" && view && !blocked())
        void api("session").catch(fail);
    }, appConfig.sessionPollMs);
    return () => {
      clearInterval(timer);
      window.removeEventListener("storage", changed);
      window.removeEventListener("online", sync);
      window.removeEventListener("focus", sync);
      window.removeEventListener("pageshow", sync);
      window.removeEventListener("pagehide", clear);
    };
  }, [!!view]);
  async function save(
    data: object,
    done: () => void = () => dialog.current?.close(),
  ) {
    if (busy || writing.current || pending || blocked()) return;
    const g = generation.current;
    writing.current = true;
    lock(true);
    note("Saving…");
    try {
      await navigator.locks.request(keyName, async () => {
        if (g !== generation.current || blocked()) return;
        if (localStorage.getItem(keyName)) {
          note("Check the previous receipt before submitting again.");
          return;
        }
        const key = crypto.randomUUID();
        intent.current = { key, done };
        localStorage.setItem(keyName, key);
        setPending(key);
        try {
          await api("transactions", { ...data, key });
          if (g === generation.current && !blocked()) {
            done();
            note("Saved");
          }
        } catch (e) {
          if (!(e instanceof Failure) || e.status >= 500) {
            if (g === generation.current) note("Checking the save receipt…");
            return;
          }
          if (g === generation.current) fail(e);
        }
        intent.current = null;
        localStorage.removeItem(keyName);
        setPending(null);
      });
    } finally {
      writing.current = false;
      if (g === generation.current) await refresh();
      lock(false);
    }
  }
  const plans = view?.plans;
  const draftConflict =
    !!editing &&
    (editing.plans?.rev !== plans?.rev ||
      (page === "Goals" && editing.r !== view?.r));
  const editorPlans = draftConflict ? editing?.plans : plans;
  async function configure(data: object) {
    if (!plans || busy || draftConflict || blocked()) return;
    const g = generation.current;
    lock(true);
    try {
      await api("plans", {
        key: crypto.randomUUID(),
        month,
        rev: plans.rev,
        ...("action" in data && data.action === "assign" && view
          ? { basis: { l: view.l, r: view.r } }
          : {}),
        ...data,
      });
      if (g === generation.current) {
        hold(undefined);
        note("Saved.");
      }
    } catch (e) {
      if (g === generation.current) {
        if (e instanceof Failure && e.status === 409)
          note(
            "Financial inputs changed. Check the latest plan before approving.",
          );
        else fail(e);
      }
    } finally {
      lock(false);
      if (g === generation.current) await refresh();
    }
  }
  // Retry on explicit refresh, navigation or a new plan revision. Avoid an
  // automatic retry loop when the server cannot complete an open.
  const [retry, retryOpen] = useState(0);
  const attempted = useRef("");
  useEffect(() => {
    if (
      !plans ||
      !month ||
      plans.months[month] ||
      !plans.defaults.some((d) => d.month <= month)
    ) {
      attempted.current = "";
      return;
    }
    const target = [month, plans.rev, retry].join(":");
    if (busy || draftConflict || attempted.current === target) return;
    attempted.current = target;
    void configure({ action: "open" });
  }, [month, plans?.rev, busy, draftConflict, retry]);
  const pair = plans ? resolveMonthlyPlan(plans, month) : undefined;
  const budget = pair?.budget.lines ?? [];
  const selectedCategory = (name: string) =>
    pair ? findAllowanceId(pair, name) : null;
  const label = (r: LedgerSnapshot["rows"][number]) =>
    budget.find((line) => line.id === r.categoryId)?.name ?? r.category;
  function investigate(id: string) {
    const target = view?.rows.find((r) => r.id === id);
    if (!target) return;
    inspect(target.rev);
    select(id);
    dialog.current?.showModal();
  }
  const monthly = view?.rows.filter((r) => r.date.startsWith(month)) ?? [];
  const rows =
    view?.rows.filter(
      (r) =>
        r.date.startsWith(month) &&
        (r.merchant + " " + label(r))
          .toLowerCase()
          .includes(search.toLowerCase()),
    ) ?? [];
  const row = view?.rows.find((r) => r.id === active);
  return (
    <div className={dark ? "workspace dusk" : "workspace"}>
      <header>
        <img src={dark ? night : mark} alt="C’est Clair" />
        <button onClick={() => theme(!dark)}>{dark ? "Light" : "Dark"}</button>
        {view && <button onClick={signOut}>Sign out</button>}
      </header>
      <main>
        <p role="status">{msg}</p>
        {revoking ? (
          <section className="login">
            <h1>Sign-out pending</h1>
            <p>Your workspace is locked. Reconnect to finish signing out.</p>
            <button onClick={() => void finishLogout()}>Retry sign-out</button>
          </section>
        ) : !view ? (
          <section className="login">
            <img src={lake} alt="" />
            <h1>Welcome back</h1>
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                lock(true);
                try {
                  const g = generation.current;
                  const password = new FormData(e.currentTarget).get(
                    "password",
                  );
                  await navigator.locks.request(logoutKey, async () => {
                    if (
                      g !== generation.current ||
                      localStorage.getItem(logoutKey) === "pending"
                    )
                      return;
                    await api("session", { password });
                    if (
                      g === generation.current &&
                      localStorage.getItem(logoutKey) !== "pending"
                    )
                      localStorage.removeItem(logoutKey);
                  });
                  if (g !== generation.current || blocked()) return;
                  note("");
                  await refresh();
                } catch (err) {
                  fail(err);
                } finally {
                  lock(false);
                }
              }}
            >
              <label>
                Password
                <input
                  required
                  type="password"
                  name="password"
                  autoComplete="current-password"
                />
              </label>
              <button disabled={busy} className="primary">
                Sign in
              </button>
            </form>
          </section>
        ) : (
          <>
            <div className="line">
              <h1>{page}</h1>
              <input
                aria-label="Month"
                type="month"
                value={month}
                onChange={(e) => {
                  if (e.target.value && month !== e.target.value) {
                    hold(undefined);
                    period(e.target.value);
                  }
                }}
              />
              <button
                onClick={() => {
                  void refresh().then(() => retryOpen((n) => n + 1));
                }}
              >
                Refresh
              </button>
            </div>
            <nav>
              {["Overview", "Transactions", "Budget", "Goals"].map((n) => (
                <button
                  key={n}
                  aria-current={page === n ? "page" : undefined}
                  onClick={() => {
                    if (n !== page) {
                      hold(undefined);
                      go(n);
                    }
                  }}
                >
                  {n}
                </button>
              ))}
            </nav>
            {draftConflict && (
              <div role="alert">
                Your unsaved plan is shown below. The saved figures changed
                elsewhere. Copy your edits before loading the latest version.{" "}
                <button
                  onClick={() => {
                    hold(undefined);
                    note("");
                  }}
                >
                  Discard draft and reload
                </button>
              </div>
            )}
            {plans && page === "Overview" ? (
              <Overview
                p={plans}
                month={month}
                rows={monthly}
                submit={configure}
                inspect={investigate}
              />
            ) : editorPlans && page === "Goals" ? (
              <fieldset
                disabled={busy || draftConflict}
                onChangeCapture={() => hold(view)}
              >
                <Goals
                  key={month + ":" + (draftConflict ? editing!.r : view.r)}
                  p={editorPlans}
                  month={month}
                  rows={
                    draftConflict
                      ? editing!.rows.filter((r) => r.date.startsWith(month))
                      : monthly
                  }
                  submit={configure}
                />
              </fieldset>
            ) : editorPlans && page === "Budget" ? (
              <fieldset
                disabled={busy || draftConflict}
                onChangeCapture={() => hold(view)}
              >
                <FinancialPlanningSettings
                  basis={{ l: view.l, r: view.r }}
                  key={month + editorPlans.rev}
                  p={editorPlans}
                  month={month}
                  rows={
                    draftConflict
                      ? editing!.rows.filter((r) => r.date.startsWith(month))
                      : monthly
                  }
                  submit={configure}
                />
              </fieldset>
            ) : (
              <>
                <fieldset disabled={busy || !!pending}>
                  <EntryForm
                    draft={draft}
                    view={view}
                    fail={fail}
                    update={(fields) => {
                      setEntries((previous) => ({
                        ...previous,
                        [month]: {
                          ...(previous[month] ?? blankEntry(month)),
                          ...fields,
                        },
                      }));
                      note("");
                    }}
                    submit={(command) => save(command, clearEntry)}
                  />
                </fieldset>
                <input
                  aria-label="Search"
                  placeholder="Search merchant or category"
                  value={search}
                  onChange={(e) => find(e.target.value)}
                />
                <datalist id="allowances">
                  {budget.map((l) => (
                    <option value={l.name} key={l.id} />
                  ))}
                </datalist>
                {!rows.length && <p>No matching entries for this month.</p>}
                {rows.map((r) => {
                  const edit = edits[r.id],
                    plan = plans?.rev ?? 0;
                  const destination = selectedCategory(label(r));
                  const ambiguous =
                    destination !== null && destination !== r.categoryId;
                  const conflict =
                    edit && (edit.rev !== r.rev || edit.plan !== plan);
                  const unchanged =
                    !edit ||
                    (!edit.confirmed &&
                      edit.label.trim().toLowerCase() ===
                        label(r).trim().toLowerCase());
                  const revise = (value: string, confirmed = false) => {
                    setEdits((all) => ({
                      ...all,
                      [r.id]: {
                        label: value,
                        rev: r.rev,
                        plan,
                        categoryId: selectedCategory(value),
                        confirmed,
                      },
                    }));
                    note("");
                  };
                  return (
                    <article key={r.id}>
                      <button
                        className="detail"
                        onClick={() => investigate(r.id)}
                      >
                        {r.merchant}
                        <small>
                          {r.date} · {r.kind}
                          {r.kind === "repayment" && r.related
                            ? " · matched counterpart"
                            : ""}
                          {r.pending ? " · pending" : ""} · Details
                        </small>
                      </button>
                      <form
                        onSubmit={(e) => {
                          e.preventDefault();
                          if (edit && !unchanged && !conflict)
                            void save(
                              {
                                action: "edit",
                                id: r.id,
                                rev: r.rev,
                                category: edit.label,
                                categoryId: edit.categoryId,
                                planMonth: r.date.slice(0, 7),
                                planRev: plan,
                              },
                              () => discard(r.id),
                            );
                        }}
                      >
                        <input
                          aria-label={"Category for " + r.merchant}
                          name="category"
                          required
                          list="allowances"
                          disabled={busy || !!pending || !!conflict}
                          value={edit?.label ?? label(r)}
                          onChange={(e) => revise(e.target.value)}
                        />
                        <button
                          disabled={
                            unchanged || busy || !!pending || !!conflict
                          }
                        >
                          Save
                        </button>
                      </form>
                      {unchanged && ambiguous && !conflict && (
                        <div>
                          Unbudgeted · {label(r)}{" "}
                          <button
                            disabled={busy || !!pending}
                            onClick={() => revise(label(r), true)}
                          >
                            Assign to {label(r)} · {month}
                          </button>
                        </div>
                      )}
                      {conflict && (
                        <div role="alert">
                          Server · {label(r)} · {money(r.cents)}. Your draft ·{" "}
                          {edit.label}
                          <button onClick={() => revise(edit.label, true)}>
                            {edit.categoryId === selectedCategory(edit.label)
                              ? "Keep my draft"
                              : selectedCategory(edit.label)
                                ? "Use new allowance · " + edit.label
                                : "Keep unassigned · " + edit.label}
                          </button>
                          <button
                            onClick={() => {
                              discard(r.id);
                              note("");
                            }}
                          >
                            Use server value
                          </button>
                        </div>
                      )}
                      <strong>{money(r.cents)}</strong>
                    </article>
                  );
                })}
              </>
            )}
            <dialog ref={dialog} aria-label="Entry history">
              {row && (
                <>
                  <button onClick={() => dialog.current?.close()}>Close</button>
                  <h2>{row.merchant}</h2>
                  <p>
                    {row.account} · {row.posted ?? row.date} · {label(row)} ·{" "}
                    {money(row.cents)}
                  </p>
                  <form
                    key={row.id + ":" + investigation}
                    onSubmit={(e) => {
                      e.preventDefault();
                      if (row.rev !== investigation) return;
                      const d = new FormData(e.currentTarget);
                      try {
                        void save({
                          id: row.id,
                          rev: row.rev,
                          reason: d.get("reason"),
                          ...(d.get("mode") === "undo"
                            ? {
                                action: "undo",
                                operation: row.history[0]?.operation,
                              }
                            : {
                                action: "edit",
                                ...(d.get("posted")
                                  ? { posted: d.get("posted") }
                                  : {}),
                                cents: amount(String(d.get("amount"))),
                              }),
                        });
                      } catch (err) {
                        fail(err);
                      }
                    }}
                  >
                    <label>
                      Change
                      <select name="mode">
                        <option value="edit">Correct amount</option>
                        {row.history[0]?.action === "edit" && (
                          <option value="undo">Undo last edit</option>
                        )}
                      </select>
                    </label>
                    <label>
                      Amount
                      <input
                        name="amount"
                        defaultValue={(row.cents / 100).toFixed(2)}
                      />
                    </label>
                    {row.pending && (
                      <label>
                        Settlement date (optional)
                        <input type="date" name="posted" min={row.date} />
                      </label>
                    )}
                    <label>
                      Reason
                      <input name="reason" required />
                    </label>
                    {row.rev !== investigation && (
                      <p role="alert">
                        This entry changed during editing. Your draft is
                        retained here. Close and reopen to review the saved
                        version.
                      </p>
                    )}
                    <button
                      disabled={busy || !!pending || row.rev !== investigation}
                      className="primary"
                    >
                      Confirm
                    </button>
                  </form>
                  <p role="status">{msg}</p>
                  <h3>History</h3>
                  {row.history.map((h) => (
                    <p key={h.operation}>
                      {h.action} · {h.category} · {money(h.cents)} {h.reason}
                    </p>
                  ))}
                </>
              )}
            </dialog>
          </>
        )}
      </main>
    </div>
  );
}
createRoot(document.getElementById("root")!).render(<Workspace />);

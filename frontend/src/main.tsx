import { current } from "../../shared/contracts/plans";
import { Goals, Overview } from "./Overview";
import { kinds } from "../../shared/contracts/manual";
import { createRoot } from "react-dom/client";
import { useState, useEffect, useRef } from "react";
import type { View } from "../../shared/contracts/manual";
import { display } from "../../shared/contracts/manual";
import mark from "./study/Wordmark-light.svg";
import night from "./study/Wordmark-dark.svg";
import lake from "./study/lake.png";
import "./workspace.css";

import { money, amount } from "./amount";
import { Settings } from "./Plans";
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
  const response = await fetch("/api/v1/" + path, {
    method,
    cache: "no-store",
    signal: AbortSignal.timeout(9000),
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
  const [editing, hold] = useState<View>();
  const [page, go] = useState("Overview");
  const [entries, setEntries] = useState<
    Record<string, Record<string, string>>
  >({});
  const [edits, setEdits] = useState<
    Record<string, { label: string; rev: number; plan: number }>
  >({});
  const [investigation, inspect] = useState(0);
  const intent = useRef<{ key: string; done: () => void } | null>(null);
  const [reset, bump] = useState(0);

  const [dark, theme] = useState(false),
    [view, setView] = useState<View>(),
    [msg, note] = useState(""),
    [busy, lock] = useState(false),
    [search, find] = useState(""),
    [month, period] = useState("2026-12"),
    [active, select] = useState(""),
    [pending, setPending] = useState(localStorage.getItem(keyName));
  const draft = entries[month] ?? {};
  const kind = draft.kind ?? "purchase";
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
    bump((v) => v + 1);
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
      const data = await api<View>("transactions");
      if (g !== generation.current || blocked()) return;
      setView((old) => (old ? display(old, data) : data));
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
    }, 60000);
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
            if (g === generation.current)
              note("Save unconfirmed. Refresh to check the receipt.");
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
  useEffect(() => {
    if (
      plans &&
      month &&
      plans.defaults.some((d) => d.month <= month) &&
      !plans.months[month] &&
      !busy
    )
      void configure({ action: "open" });
  }, [month, plans?.rev]);
  const budget = plans ? current(plans, month).budget.lines : [];
  const selectionLost =
    kind === "repayment" &&
    !!draft.related &&
    view?.rows.some(
      (r) => r.kind === "repayment" && r.related === draft.related,
    );
  const selectedCategory = (value: string) =>
    budget.find((l) => l.name.toLowerCase() === value.trim().toLowerCase())
      ?.id ?? "";
  const categoryChanged =
    !!draft.category && draft.selected !== selectedCategory(draft.category);
  const label = (r: View["rows"][number]) =>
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
              <button onClick={() => void refresh()}>Refresh</button>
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
                <Settings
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
                  <form
                    className="add"
                    key={month + ":" + reset}
                    onChange={(e) => {
                      const form = e.currentTarget;
                      const values: Record<string, string> = {};
                      new FormData(form).forEach((v, k) => {
                        values[k] = String(v);
                      });
                      values.selected =
                        values.category === draft.category
                          ? (draft.selected ?? "")
                          : selectedCategory(values.category ?? "");
                      if (values.kind !== kind) {
                        delete values.pending;
                        delete values.related;
                      }
                      setEntries((all) => ({ ...all, [month]: values }));
                      note("");
                    }}
                    onSubmit={async (e) => {
                      e.preventDefault();
                      if (selectionLost || categoryChanged) return;
                      const f = e.currentTarget,
                        d = new FormData(f);
                      try {
                        await save(
                          {
                            action: "add",
                            currency: "CAD",
                            planRev: plans?.rev,
                            kind,
                            account: d.get("account"),
                            pending: d.has("pending"),
                            ...(d.get("related")
                              ? { related: d.get("related") }
                              : {}),
                            merchant: d.get("merchant"),
                            date: d.get("date"),
                            category: d.get("category") || kind,
                            cents: amount(String(d.get("amount"))),
                          },
                          clearEntry,
                        );
                      } catch (err) {
                        fail(err);
                      }
                    }}
                  >
                    <label>
                      Type
                      <select name="kind" defaultValue={kind}>
                        {kinds.map((k) => (
                          <option key={k}>{k}</option>
                        ))}
                      </select>
                    </label>
                    <label>
                      Account
                      <select name="account" defaultValue={draft.account}>
                        <option>unknown</option>
                        <option>chequing</option>
                        <option>savings</option>
                        <option>card</option>
                      </select>
                    </label>
                    {kind === "purchase" && (
                      <label>
                        Pending
                        <input
                          type="checkbox"
                          name="pending"
                          defaultChecked={!!draft.pending}
                        />
                      </label>
                    )}
                    {(kind === "refund" || kind === "repayment") && (
                      <label>
                        {kind === "refund"
                          ? "Purchase"
                          : "Same payment on other account"}
                        <select
                          key={kind}
                          name="related"
                          value={draft.related ?? ""}
                          onChange={(e) => {
                            const related = e.target.value;
                            setEntries((all) => ({
                              ...all,
                              [month]: { ...draft, related },
                            }));
                          }}
                        >
                          {selectionLost && (
                            <option value={draft.related} disabled>
                              Already matched
                            </option>
                          )}
                          <option value="">Unlinked</option>
                          {view.rows
                            .filter((x) =>
                              kind === "refund"
                                ? x.kind === "purchase"
                                : x.kind === "repayment" &&
                                  !x.related &&
                                  !view.rows.some((y) => y.related === x.id),
                            )
                            .map((x) => (
                              <option key={x.id} value={x.id}>
                                {x.date} · {x.account} · {x.merchant}{" "}
                                {money(x.cents)}
                              </option>
                            ))}
                        </select>
                      </label>
                    )}
                    <label>
                      Date
                      <input
                        key={month}
                        type="date"
                        name="date"
                        defaultValue={draft.date ?? month + "-01"}
                        required
                      />
                    </label>
                    <label>
                      Merchant
                      <input
                        required
                        maxLength={160}
                        name="merchant"
                        defaultValue={draft.merchant}
                      />
                    </label>
                    <label>
                      Category
                      <input
                        required={kind === "purchase" || kind === "refund"}
                        name="category"
                        list="allowances"
                        defaultValue={draft.category}
                        maxLength={160}
                      />
                    </label>
                    <label>
                      CAD
                      <input
                        required
                        name="amount"
                        inputMode="decimal"
                        defaultValue={draft.amount}
                        placeholder="0.00"
                      />
                    </label>
                    {selectionLost && (
                      <p role="alert">
                        Another entry already matched this payment. Check the
                        ledger before selecting a different payment. Choose
                        Unlinked only for a separate payment.
                      </p>
                    )}
                    {categoryChanged && (
                      <p role="alert">
                        This category changed. Check the current allowances.{" "}
                        <button
                          type="button"
                          onClick={() =>
                            setEntries((all) => ({
                              ...all,
                              [month]: {
                                ...draft,
                                selected: selectedCategory(
                                  draft.category ?? "",
                                ),
                              },
                            }))
                          }
                        >
                          Use current category
                        </button>
                      </p>
                    )}
                    <button
                      disabled={!!selectionLost || categoryChanged}
                      className="primary"
                    >
                      Add entry
                    </button>
                  </form>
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
                  const conflict =
                    edit && (edit.rev !== r.rev || edit.plan !== plan);
                  const revise = (value: string) => {
                    setEdits((all) => ({
                      ...all,
                      [r.id]: { label: value, rev: r.rev, plan },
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
                          if (!conflict)
                            void save(
                              {
                                action: "edit",
                                id: r.id,
                                rev: r.rev,
                                category: edit?.label ?? label(r),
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
                        <button disabled={busy || !!pending || !!conflict}>
                          Save
                        </button>
                      </form>
                      {conflict && (
                        <div role="alert">
                          Server · {label(r)} · {money(r.cents)}. Your draft ·{" "}
                          {edit.label}
                          <button onClick={() => revise(edit.label)}>
                            Keep my draft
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

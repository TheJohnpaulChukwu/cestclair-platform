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
  constructor(public status: number) {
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
  if (!response.ok) throw new Failure(response.status);
  return response.status === 204 ? (undefined as T) : response.json();
}
const logoutKey = "cc.signout";
const blocked = () => localStorage.getItem(logoutKey) !== null;
const keyName = "cc.operation";
function Workspace() {
  const [revoking, revoke] = useState(
    () => localStorage.getItem(logoutKey) === "pending",
  );
  const [page, go] = useState("Overview");
  const [kind, choose] = useState<string>("purchase");
  const [dark, theme] = useState(false),
    [view, setView] = useState<View>(),
    [msg, note] = useState(""),
    [busy, lock] = useState(false),
    [search, find] = useState(""),
    [month, period] = useState("2026-12"),
    [active, select] = useState(""),
    [pending, setPending] = useState(localStorage.getItem(keyName));
  const writing = useRef(false);
  const generation = useRef(0),
    dialog = useRef<HTMLDialogElement>(null);
  function clear() {
    generation.current++;
    setView(undefined);
    find("");
    select("");
    dialog.current?.close();
  }
  function fail(e: unknown) {
    if (e instanceof Failure) {
      if (e.status === 401) {
        clear();
        note("Please sign in.");
      } else if (e.status === 409)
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
      const k = localStorage.getItem(keyName);
      if (k && !writing.current) {
        try {
          const result = await api<{ committed: boolean }>(
            "operations/" + encodeURIComponent(k) + "/resolve",
            {},
          );
          if (g === generation.current && localStorage.getItem(keyName) === k) {
            localStorage.removeItem(keyName);
            setPending(null);
            note(
              result.committed
                ? "Saved entry recovered."
                : "The entry was not saved. You can submit again.",
            );
            void refresh();
          }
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
  async function save(data: object) {
    if (busy || localStorage.getItem(keyName)) return;
    lock(true);
    writing.current = true;
    let unknown = false;
    const key = crypto.randomUUID();
    localStorage.setItem(keyName, key);
    setPending(key);
    try {
      await api("transactions", { ...data, key });
      note("Saved");
      dialog.current?.close();
      return true;
    } catch (e) {
      if (!(e instanceof Failure) || e.status >= 500) {
        unknown = true;
        note("Save unconfirmed. Refresh to check the receipt.");
        return false;
      }
      fail(e);
    } finally {
      lock(false);
      if (localStorage.getItem(keyName) === key) {
        writing.current = false;
        if (!unknown) {
          localStorage.removeItem(keyName);
          setPending(null);
        }
        await refresh();
      }
    }
    return false;
  }
  const plans = view?.plans;
  async function configure(data: object) {
    if (!plans || busy) return;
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
      if (g === generation.current) note("Saved.");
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
  const monthly = view?.rows.filter((r) => r.date.startsWith(month)) ?? [];
  const rows =
    view?.rows.filter(
      (r) =>
        r.date.startsWith(month) &&
        (r.merchant + " " + r.category)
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
                  if (e.target.value) period(e.target.value);
                }}
              />
              <button onClick={() => void refresh()}>Refresh</button>
            </div>
            <nav>
              {["Overview", "Transactions", "Budget", "Goals"].map((n) => (
                <button
                  key={n}
                  aria-current={page === n ? "page" : undefined}
                  onClick={() => go(n)}
                >
                  {n}
                </button>
              ))}
            </nav>
            {plans && page === "Overview" ? (
              <Overview
                p={plans}
                month={month}
                rows={monthly}
                submit={configure}
                inspect={(id) => {
                  select(id);
                  dialog.current?.showModal();
                }}
              />
            ) : plans && page === "Goals" ? (
              <fieldset disabled={busy}>
                <Goals
                  key={month + plans.rev}
                  p={plans}
                  month={month}
                  rows={monthly}
                  submit={configure}
                />
              </fieldset>
            ) : plans && page === "Budget" ? (
              <fieldset disabled={busy}>
                <Settings
                  basis={{ l: view.l, r: view.r }}
                  key={month + plans.rev}
                  p={plans}
                  month={month}
                  rows={monthly}
                  submit={configure}
                />
              </fieldset>
            ) : (
              <>
                <fieldset disabled={busy || !!pending}>
                  <form
                    className="add"
                    onSubmit={async (e) => {
                      e.preventDefault();
                      const f = e.currentTarget,
                        d = new FormData(f);
                      try {
                        if (
                          await save({
                            action: "add",
                            currency: "CAD",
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
                          })
                        )
                          f.reset();
                      } catch (err) {
                        fail(err);
                      }
                    }}
                  >
                    <label>
                      Type
                      <select
                        value={kind}
                        onChange={(e) => choose(e.target.value)}
                      >
                        {kinds.map((k) => (
                          <option key={k}>{k}</option>
                        ))}
                      </select>
                    </label>
                    <label>
                      Account
                      <select name="account">
                        <option>unknown</option>
                        <option>chequing</option>
                        <option>savings</option>
                        <option>card</option>
                      </select>
                    </label>
                    {kind === "purchase" && (
                      <label>
                        Pending
                        <input type="checkbox" name="pending" />
                      </label>
                    )}
                    {(kind === "refund" || kind === "repayment") && (
                      <label>
                        {kind === "refund"
                          ? "Purchase"
                          : "Same payment on other account"}
                        <select name="related">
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
                        defaultValue={month + "-01"}
                        required
                      />
                    </label>
                    <label>
                      Merchant
                      <input required maxLength={160} name="merchant" />
                    </label>
                    <label>
                      Category
                      <input
                        required={kind === "purchase" || kind === "refund"}
                        name="category"
                        maxLength={160}
                      />
                    </label>
                    <label>
                      CAD
                      <input
                        required
                        name="amount"
                        inputMode="decimal"
                        placeholder="0.00"
                      />
                    </label>
                    <button className="primary">Add entry</button>
                  </form>
                </fieldset>
                <input
                  aria-label="Search"
                  placeholder="Search merchant or category"
                  value={search}
                  onChange={(e) => find(e.target.value)}
                />
                {!rows.length && <p>No matching entries for this month.</p>}
                {rows.map((r) => (
                  <article key={r.id}>
                    <button
                      className="detail"
                      onClick={() => {
                        select(r.id);
                        dialog.current?.showModal();
                      }}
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
                      key={r.rev}
                      onSubmit={(e) => {
                        e.preventDefault();
                        void save({
                          action: "edit",
                          id: r.id,
                          rev: r.rev,
                          category: new FormData(e.currentTarget).get(
                            "category",
                          ),
                        });
                      }}
                    >
                      <input
                        aria-label={"Category for " + r.merchant}
                        name="category"
                        required
                        defaultValue={r.category}
                      />
                      <button disabled={busy || !!pending}>Save</button>
                    </form>
                    <strong>{money(r.cents)}</strong>
                  </article>
                ))}
              </>
            )}
            <dialog ref={dialog} aria-label="Entry history">
              {row && (
                <>
                  <button onClick={() => dialog.current?.close()}>Close</button>
                  <h2>{row.merchant}</h2>
                  <p>
                    {row.account} · {row.posted ?? row.date} · {row.category} ·{" "}
                    {money(row.cents)}
                  </p>
                  <form
                    key={row.rev}
                    onSubmit={(e) => {
                      e.preventDefault();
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
                    <button disabled={busy || !!pending} className="primary">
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

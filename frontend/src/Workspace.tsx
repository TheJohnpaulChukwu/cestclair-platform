import { Documents } from "./document-intake/Documents.js";
import { appConfig } from "./config/app.config.js";
import {
  resolveMonthlyPlan,
  findAllowanceId,
} from "../../shared/contracts/financial-planning.js";
import { Goals, Overview } from "./Overview.js";
import { blankEntry, EntryForm, type EntryDraft } from "./EntryForm.js";
import { useState, useEffect, useRef } from "react";
import type { LedgerSnapshot } from "../../shared/contracts/manual-transactions.js";
import { selectLatestSnapshot } from "../../shared/contracts/manual-transactions.js";
import mark from "./ui-prototypes/Wordmark-light.svg";
import night from "./ui-prototypes/Wordmark-dark.svg";
import lake from "./ui-prototypes/lake.png";
import "./workspace.css";

import { formatCadFromCents, parseCadToCents } from "./currency.js";
import { FinancialPlanningSettings } from "./FinancialPlanningSettings.js";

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
class ApiRequestError extends Error {
  constructor(
    public status: number,
    public paired = false,
  ) {
    super(String(status));
  }
}
export async function sendApiRequest<T>(
  path: string,
  body?: object,
  method = body ? "POST" : "GET",
  readHeaders?: (headers: Headers) => void,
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
    throw new ApiRequestError(
      response.status,
      !!error &&
        typeof error === "object" &&
        "code" in error &&
        error.code === "paired",
    );
  }
  readHeaders?.(response.headers);
  return response.status === 204 ? (undefined as T) : response.json();
}
const logoutKey = "cc.signout";
const isLogoutPending = () => localStorage.getItem(logoutKey) !== null;
const pendingOperationStorageKey = "cc.operation";
export function Workspace() {
  const [isSigningOut, setIsSigningOut] = useState(
    () => localStorage.getItem(logoutKey) === "pending",
  );
  const [editingSnapshot, setEditingSnapshot] = useState<LedgerSnapshot>();
  const [documentsEnabled, setDocumentsEnabled] = useState(false);
  const [currentPage, setCurrentPage] = useState("Overview");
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
  const pendingIntent = useRef<{ key: string; done: () => void } | null>(null);

  const [isDarkMode, setDarkMode] = useState(false),
    [view, setView] = useState<LedgerSnapshot>(),
    [statusMessage, setStatusMessage] = useState(""),
    [isBusy, setIsBusy] = useState(false),
    [searchQuery, setSearchQuery] = useState(""),
    [month, setSelectedMonth] = useState("2026-12"),
    [selectedTransactionId, setSelectedTransactionId] = useState(""),
    [pendingOperationKey, setPendingOperationKey] = useState(
      localStorage.getItem(pendingOperationStorageKey),
    );
  const draft = entries[month] ?? blankEntry(month);
  function discardTransactionEdit(id: string) {
    setEdits((previous) => {
      const next = { ...previous };
      delete next[id];
      return next;
    });
  }
  function clearEntryDraft() {
    setEntries((previous) => {
      const next = { ...previous };
      delete next[month];
      return next;
    });
  }
  const isSubmittingTransaction = useRef(false);
  const workspaceGeneration = useRef(0),
    dialog = useRef<HTMLDialogElement>(null);
  function resetWorkspaceState() {
    workspaceGeneration.current++;
    setView(undefined);
    setDocumentsEnabled(false);
    setCurrentPage("Overview");
    setEditingSnapshot(undefined);
    setEntries({});
    setEdits({});
    pendingIntent.current = null;
    setSearchQuery("");
    setSelectedTransactionId("");
    dialog.current?.close();
  }
  function handleRequestFailure(e: unknown) {
    if (e instanceof ApiRequestError) {
      if (e.status === 401) {
        resetWorkspaceState();
        setStatusMessage("Please sign in.");
      } else if (e.paired)
        setStatusMessage(
          "Matched repayment amounts are locked together. Neither entry changed. Check both records. Paired correction is unavailable in this version.",
        );
      else if (e.status === 409)
        setStatusMessage(
          "This entry changed. Check the latest version before editing.",
        );
      else if (e.status === 429)
        setStatusMessage("Please wait a minute before trying again.");
      else
        setStatusMessage(
          e.status === 422
            ? "Check the date, amount and required fields."
            : "Request declined. Refresh and try again.",
        );
    } else
      setStatusMessage(
        e instanceof TypeError || e instanceof DOMException
          ? "Connection unavailable. Check your saved entries."
          : "Check the amount and try again.",
      );
  }
  async function finishLogout() {
    await navigator.locks.request(logoutKey, async () => {
      if (localStorage.getItem(logoutKey) !== "pending") return;
      try {
        await sendApiRequest("session", undefined, "DELETE");
      } catch (e) {
        if (!(e instanceof ApiRequestError && e.status === 401)) return;
      }
      localStorage.setItem(logoutKey, "signed-out");
      setIsSigningOut(false);
      setStatusMessage("Signed out");
    });
  }
  function signOut() {
    resetWorkspaceState();
    setStatusMessage("");
    setIsSigningOut(true);
    localStorage.setItem(logoutKey, "pending");
    void finishLogout();
  }
  async function refreshWorkspace() {
    if (isLogoutPending()) return;
    const requestGeneration = workspaceGeneration.current;
    try {
      let enabled = false;
      const snapshot = await sendApiRequest<LedgerSnapshot>(
        "transactions",
        undefined,
        "GET",
        (headers) => {
          enabled = headers.get("X-Document-Intake") === "enabled";
        },
      );
      if (
        requestGeneration !== workspaceGeneration.current ||
        isLogoutPending()
      )
        return;
      setDocumentsEnabled(enabled);
      setView((old) => (old ? selectLatestSnapshot(old, snapshot) : snapshot));
      const operationKey =
        pendingIntent.current?.key ??
        localStorage.getItem(pendingOperationStorageKey);
      if (operationKey && !isSubmittingTransaction.current) {
        try {
          await navigator.locks.request(
            pendingOperationStorageKey,
            async () => {
              if (
                requestGeneration !== workspaceGeneration.current ||
                isLogoutPending() ||
                (pendingIntent.current?.key !== operationKey &&
                  localStorage.getItem(pendingOperationStorageKey) !==
                    operationKey)
              )
                return;
              const result = await sendApiRequest<{ committed: boolean }>(
                "operations/" + encodeURIComponent(operationKey) + "/resolve",
                {},
              );
              if (
                requestGeneration !== workspaceGeneration.current ||
                isLogoutPending()
              )
                return;
              if (pendingIntent.current?.key === operationKey) {
                if (result.committed) pendingIntent.current.done();
                pendingIntent.current = null;
              }
              if (
                localStorage.getItem(pendingOperationStorageKey) ===
                operationKey
              )
                localStorage.removeItem(pendingOperationStorageKey);
              setPendingOperationKey(null);
              setStatusMessage(
                result.committed
                  ? "Saved entry recovered."
                  : "The entry was not saved. You can submit again.",
              );
              void refreshWorkspace();
            },
          );
        } catch {
          if (requestGeneration === workspaceGeneration.current)
            setStatusMessage("Save unconfirmed. Refresh to check the receipt.");
        }
      }
    } catch (e) {
      if (requestGeneration === workspaceGeneration.current)
        handleRequestFailure(e);
    }
  }
  useEffect(() => {
    const sync = () => {
      if (isLogoutPending()) {
        resetWorkspaceState();
        setStatusMessage("");
        const pending = localStorage.getItem(logoutKey) === "pending";
        setIsSigningOut(pending);
        if (pending) void finishLogout();
      } else void refreshWorkspace();
    };
    function changed(e: StorageEvent) {
      if (e.key === logoutKey && e.newValue !== null) {
        resetWorkspaceState();
        setStatusMessage("");
        setIsSigningOut(e.newValue === "pending");
      }
    }
    sync();
    window.addEventListener("storage", changed);
    window.addEventListener("online", sync);
    window.addEventListener("focus", sync);
    window.addEventListener("pagehide", resetWorkspaceState);
    window.addEventListener("pageshow", sync);
    const timer = setInterval(() => {
      if (document.visibilityState === "visible" && view && !isLogoutPending())
        void sendApiRequest("session").catch(handleRequestFailure);
    }, appConfig.sessionPollMs);
    return () => {
      clearInterval(timer);
      window.removeEventListener("storage", changed);
      window.removeEventListener("online", sync);
      window.removeEventListener("focus", sync);
      window.removeEventListener("pageshow", sync);
      window.removeEventListener("pagehide", resetWorkspaceState);
    };
  }, [!!view]);
  async function submitTransaction(
    transactionCommand: object,
    done: () => void = () => dialog.current?.close(),
  ) {
    if (
      isBusy ||
      isSubmittingTransaction.current ||
      pendingOperationKey ||
      isLogoutPending()
    )
      return;
    const requestGeneration = workspaceGeneration.current;
    isSubmittingTransaction.current = true;
    setIsBusy(true);
    setStatusMessage("Saving…");
    try {
      await navigator.locks.request(pendingOperationStorageKey, async () => {
        if (
          requestGeneration !== workspaceGeneration.current ||
          isLogoutPending()
        )
          return;
        if (localStorage.getItem(pendingOperationStorageKey)) {
          setStatusMessage(
            "Check the previous receipt before submitting again.",
          );
          return;
        }
        const key = crypto.randomUUID();
        pendingIntent.current = { key, done };
        localStorage.setItem(pendingOperationStorageKey, key);
        setPendingOperationKey(key);
        try {
          await sendApiRequest("transactions", { ...transactionCommand, key });
          if (
            requestGeneration === workspaceGeneration.current &&
            !isLogoutPending()
          ) {
            done();
            setStatusMessage("Saved");
          }
        } catch (e) {
          if (!(e instanceof ApiRequestError) || e.status >= 500) {
            if (requestGeneration === workspaceGeneration.current)
              setStatusMessage("Checking the save receipt…");
            return;
          }
          if (requestGeneration === workspaceGeneration.current)
            handleRequestFailure(e);
        }
        pendingIntent.current = null;
        localStorage.removeItem(pendingOperationStorageKey);
        setPendingOperationKey(null);
      });
    } finally {
      isSubmittingTransaction.current = false;
      if (requestGeneration === workspaceGeneration.current)
        await refreshWorkspace();
      setIsBusy(false);
    }
  }
  const plans = view?.plans;
  const draftConflict =
    !!editingSnapshot &&
    (editingSnapshot.plans?.rev !== plans?.rev ||
      (currentPage === "Goals" && editingSnapshot.r !== view?.r));
  const editorPlans = draftConflict ? editingSnapshot?.plans : plans;
  async function submitFinancialPlanChange(planCommand: object) {
    if (!plans || isBusy || draftConflict || isLogoutPending()) return;
    const requestGeneration = workspaceGeneration.current;
    setIsBusy(true);
    try {
      await sendApiRequest("plans", {
        key: crypto.randomUUID(),
        month,
        rev: plans.rev,
        ...("action" in planCommand && planCommand.action === "assign" && view
          ? { basis: { l: view.l, r: view.r } }
          : {}),
        ...planCommand,
      });
      if (requestGeneration === workspaceGeneration.current) {
        setEditingSnapshot(undefined);
        setStatusMessage("Saved.");
      }
    } catch (e) {
      if (requestGeneration === workspaceGeneration.current) {
        if (e instanceof ApiRequestError && e.status === 409)
          setStatusMessage(
            "Financial inputs changed. Check the latest plan before approving.",
          );
        else handleRequestFailure(e);
      }
    } finally {
      setIsBusy(false);
      if (requestGeneration === workspaceGeneration.current)
        await refreshWorkspace();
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
    if (isBusy || draftConflict || attempted.current === target) return;
    attempted.current = target;
    void submitFinancialPlanChange({ action: "open" });
  }, [month, plans?.rev, isBusy, draftConflict, retry]);
  const monthlyPlan = plans ? resolveMonthlyPlan(plans, month) : undefined;
  const budget = monthlyPlan?.budget.lines ?? [];
  const selectedCategory = (name: string) =>
    monthlyPlan ? findAllowanceId(monthlyPlan, name) : null;
  const label = (transaction: LedgerSnapshot["rows"][number]) =>
    budget.find((line) => line.id === transaction.categoryId)?.name ??
    transaction.category;
  function investigate(id: string) {
    const target = view?.rows.find((transaction) => transaction.id === id);
    if (!target) return;
    inspect(target.rev);
    setSelectedTransactionId(id);
    dialog.current?.showModal();
  }
  const monthly =
    view?.rows.filter((transaction) => transaction.date.startsWith(month)) ??
    [];
  const rows =
    view?.rows.filter(
      (transaction) =>
        transaction.date.startsWith(month) &&
        (transaction.merchant + " " + label(transaction))
          .toLowerCase()
          .includes(searchQuery.toLowerCase()),
    ) ?? [];
  const row = view?.rows.find(
    (transaction) => transaction.id === selectedTransactionId,
  );
  return (
    <div className={isDarkMode ? "workspace dusk" : "workspace"}>
      <header>
        <img src={isDarkMode ? night : mark} alt="C’est Clair" />
        <button onClick={() => setDarkMode(!isDarkMode)}>
          {isDarkMode ? "Light" : "Dark"}
        </button>
        {view && <button onClick={signOut}>Sign out</button>}
      </header>
      <main>
        <p role="status">{statusMessage}</p>
        {isSigningOut ? (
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
                setIsBusy(true);
                try {
                  const requestGeneration = workspaceGeneration.current;
                  const password = new FormData(e.currentTarget).get(
                    "password",
                  );
                  await navigator.locks.request(logoutKey, async () => {
                    if (
                      requestGeneration !== workspaceGeneration.current ||
                      localStorage.getItem(logoutKey) === "pending"
                    )
                      return;
                    await sendApiRequest("session", { password });
                    if (
                      requestGeneration === workspaceGeneration.current &&
                      localStorage.getItem(logoutKey) !== "pending"
                    )
                      localStorage.removeItem(logoutKey);
                  });
                  if (
                    requestGeneration !== workspaceGeneration.current ||
                    isLogoutPending()
                  )
                    return;
                  setStatusMessage("");
                  await refreshWorkspace();
                } catch (err) {
                  handleRequestFailure(err);
                } finally {
                  setIsBusy(false);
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
              <button disabled={isBusy} className="primary">
                Sign in
              </button>
            </form>
          </section>
        ) : (
          <>
            <div className="line">
              <h1>{currentPage}</h1>
              {currentPage !== "Documents" && (
                <>
                  {" "}
                  <input
                    aria-label="Month"
                    type="month"
                    value={month}
                    onChange={(e) => {
                      if (e.target.value && month !== e.target.value) {
                        setEditingSnapshot(undefined);
                        setSelectedMonth(e.target.value);
                      }
                    }}
                  />
                  <button
                    onClick={() => {
                      void refreshWorkspace().then(() =>
                        retryOpen((n) => n + 1),
                      );
                    }}
                  >
                    Refresh
                  </button>
                </>
              )}
            </div>
            <nav>
              {[
                "Overview",
                "Transactions",
                "Budget",
                "Goals",
                ...(documentsEnabled ? ["Documents"] : []),
              ].map((pageName) => (
                <button
                  key={pageName}
                  aria-current={currentPage === pageName ? "page" : undefined}
                  onClick={() => {
                    if (pageName !== currentPage) {
                      setEditingSnapshot(undefined);
                      setCurrentPage(pageName);
                    }
                  }}
                >
                  {pageName}
                </button>
              ))}
            </nav>
            {draftConflict && (
              <div role="alert">
                Your unsaved plan is shown below. The saved figures changed
                elsewhere. Copy your edits before loading the latest version.{" "}
                <button
                  onClick={() => {
                    setEditingSnapshot(undefined);
                    setStatusMessage("");
                  }}
                >
                  Discard draft and reload
                </button>
              </div>
            )}
            {currentPage === "Documents" ? (
              documentsEnabled && (
                <Documents
                  onExpired={() =>
                    handleRequestFailure(new ApiRequestError(401))
                  }
                />
              )
            ) : plans && currentPage === "Overview" ? (
              <Overview
                financialPlans={plans}
                month={month}
                rows={monthly}
                submit={submitFinancialPlanChange}
                inspect={investigate}
              />
            ) : editorPlans && currentPage === "Goals" ? (
              <fieldset
                disabled={isBusy || draftConflict}
                onChangeCapture={() => setEditingSnapshot(view)}
              >
                <Goals
                  key={
                    month + ":" + (draftConflict ? editingSnapshot!.r : view.r)
                  }
                  financialPlans={editorPlans}
                  month={month}
                  rows={
                    draftConflict
                      ? editingSnapshot!.rows.filter((transaction) =>
                          transaction.date.startsWith(month),
                        )
                      : monthly
                  }
                  submit={submitFinancialPlanChange}
                />
              </fieldset>
            ) : editorPlans && currentPage === "Budget" ? (
              <fieldset
                disabled={isBusy || draftConflict}
                onChangeCapture={() => setEditingSnapshot(view)}
              >
                <FinancialPlanningSettings
                  basis={{ ledgerRevision: view.l, workspaceRevision: view.r }}
                  key={month + editorPlans.rev}
                  financialPlans={editorPlans}
                  month={month}
                  rows={
                    draftConflict
                      ? editingSnapshot!.rows.filter((transaction) =>
                          transaction.date.startsWith(month),
                        )
                      : monthly
                  }
                  submit={submitFinancialPlanChange}
                />
              </fieldset>
            ) : (
              <>
                <fieldset disabled={isBusy || !!pendingOperationKey}>
                  <EntryForm
                    draft={draft}
                    view={view}
                    fail={handleRequestFailure}
                    update={(fields) => {
                      setEntries((previous) => ({
                        ...previous,
                        [month]: {
                          ...(previous[month] ?? blankEntry(month)),
                          ...fields,
                        },
                      }));
                      setStatusMessage("");
                    }}
                    submit={(command) =>
                      submitTransaction(command, clearEntryDraft)
                    }
                  />
                </fieldset>
                <input
                  aria-label="Search"
                  placeholder="Search merchant or category"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                />
                <datalist id="allowances">
                  {budget.map((budgetLine) => (
                    <option value={budgetLine.name} key={budgetLine.id} />
                  ))}
                </datalist>
                {!rows.length && <p>No matching entries for this month.</p>}
                {rows.map((transaction) => {
                  const edit = edits[transaction.id],
                    plan = plans?.rev ?? 0;
                  const destination = selectedCategory(label(transaction));
                  const ambiguous =
                    destination !== null &&
                    destination !== transaction.categoryId;
                  const conflict =
                    edit &&
                    (edit.rev !== transaction.rev || edit.plan !== plan);
                  const unchanged =
                    !edit ||
                    (!edit.confirmed &&
                      edit.label.trim().toLowerCase() ===
                        label(transaction).trim().toLowerCase());
                  const revise = (value: string, confirmed = false) => {
                    setEdits((all) => ({
                      ...all,
                      [transaction.id]: {
                        label: value,
                        rev: transaction.rev,
                        plan,
                        categoryId: selectedCategory(value),
                        confirmed,
                      },
                    }));
                    setStatusMessage("");
                  };
                  return (
                    <article key={transaction.id}>
                      <button
                        className="detail"
                        onClick={() => investigate(transaction.id)}
                      >
                        {transaction.merchant}
                        <small>
                          {transaction.date} · {transaction.kind}
                          {transaction.kind === "repayment" &&
                          transaction.related
                            ? " · matched counterpart"
                            : ""}
                          {transaction.pending ? " · pending" : ""} · Details
                        </small>
                      </button>
                      <form
                        onSubmit={(e) => {
                          e.preventDefault();
                          if (edit && !unchanged && !conflict)
                            void submitTransaction(
                              {
                                action: "edit",
                                id: transaction.id,
                                rev: transaction.rev,
                                category: edit.label,
                                categoryId: edit.categoryId,
                                planMonth: transaction.date.slice(0, 7),
                                planRev: plan,
                              },
                              () => discardTransactionEdit(transaction.id),
                            );
                        }}
                      >
                        <input
                          aria-label={"Category for " + transaction.merchant}
                          name="category"
                          required
                          list="allowances"
                          disabled={
                            isBusy || !!pendingOperationKey || !!conflict
                          }
                          value={edit?.label ?? label(transaction)}
                          onChange={(e) => revise(e.target.value)}
                        />
                        <button
                          disabled={
                            unchanged ||
                            isBusy ||
                            !!pendingOperationKey ||
                            !!conflict
                          }
                        >
                          Save
                        </button>
                      </form>
                      {unchanged && ambiguous && !conflict && (
                        <div>
                          Unbudgeted · {label(transaction)}{" "}
                          <button
                            disabled={isBusy || !!pendingOperationKey}
                            onClick={() => revise(label(transaction), true)}
                          >
                            Assign to {label(transaction)} · {month}
                          </button>
                        </div>
                      )}
                      {conflict && (
                        <div role="alert">
                          Server · {label(transaction)} ·{" "}
                          {formatCadFromCents(transaction.cents)}. Your draft ·{" "}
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
                              discardTransactionEdit(transaction.id);
                              setStatusMessage("");
                            }}
                          >
                            Use server value
                          </button>
                        </div>
                      )}
                      <strong>{formatCadFromCents(transaction.cents)}</strong>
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
                    {formatCadFromCents(row.cents)}
                  </p>
                  <form
                    key={row.id + ":" + investigation}
                    onSubmit={(e) => {
                      e.preventDefault();
                      if (row.rev !== investigation) return;
                      const formData = new FormData(e.currentTarget);
                      try {
                        void submitTransaction({
                          id: row.id,
                          rev: row.rev,
                          reason: formData.get("reason"),
                          ...(formData.get("mode") === "undo"
                            ? {
                                action: "undo",
                                operation: row.history[0]?.operation,
                              }
                            : {
                                action: "edit",
                                ...(formData.get("posted")
                                  ? { posted: formData.get("posted") }
                                  : {}),
                                cents: parseCadToCents(
                                  String(formData.get("amount")),
                                ),
                              }),
                        });
                      } catch (err) {
                        handleRequestFailure(err);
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
                      disabled={
                        isBusy ||
                        !!pendingOperationKey ||
                        row.rev !== investigation
                      }
                      className="primary"
                    >
                      Confirm
                    </button>
                  </form>
                  <p role="status">{statusMessage}</p>
                  <h3>History</h3>
                  {row.history.map((h) => (
                    <p key={h.operation}>
                      {h.action} · {h.category} · {formatCadFromCents(h.cents)}{" "}
                      {h.reason}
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

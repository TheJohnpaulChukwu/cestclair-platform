// @vitest-environment jsdom
import { useState } from "react";
import { afterEach, expect, test, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { EntryForm, blankEntry } from "../src/EntryForm.js";
import {
  diningId,
  month,
  purchase,
  snapshot,
} from "./support/workspace.fixtures.js";

afterEach(cleanup);

function renderEntry(view = snapshot()) {
  const submit = vi
    .fn<(command: object) => Promise<void>>()
    .mockResolvedValue(undefined);
  const fail = vi.fn();
  function DraftEditor({ ledger }: { ledger: typeof view }) {
    const [draft, setDraft] = useState(() => blankEntry(month));
    return (
      <EntryForm
        draft={draft}
        view={ledger}
        submit={submit}
        fail={fail}
        update={(fields) => setDraft((current) => ({ ...current, ...fields }))}
      />
    );
  }
  const { rerender } = render(<DraftEditor ledger={view} />);
  change("Merchant", "Test cafe");
  change("CAD", "12.50");
  return {
    submit,
    fail,
    refresh: (ledger: typeof view) => rerender(<DraftEditor ledger={ledger} />),
  };
}
function change(label: string, value: string) {
  fireEvent.change(screen.getByLabelText(label), { target: { value } });
}
function submitForm() {
  fireEvent.submit(
    screen.getByRole<HTMLButtonElement>("button", { name: "Add entry" }).form!,
  );
}

test("a pending purchase binds its category to the transaction month and reviewed plan", () => {
  const { submit } = renderEntry();
  change("Date", "2026-12-15");
  change("Account", "card");
  change("Category", "Dining");
  fireEvent.click(screen.getByLabelText("Pending"));
  submitForm();
  expect(submit).toHaveBeenCalledExactlyOnceWith({
    action: "add",
    kind: "purchase",
    currency: "CAD",
    account: "card",
    pending: true,
    date: "2026-12-15",
    merchant: "Test cafe",
    category: "Dining",
    categoryId: diningId,
    cents: 1250,
    planMonth: month,
    planRev: 3,
  });
});

test("a changed category needs fresh consent before a keyboard submission", () => {
  const { refresh, submit } = renderEntry();
  change("Category", "Dining");
  const updated = snapshot();
  const plans = updated.plans!;
  plans.rev++;
  plans.months[month]!.budget.lines = [
    { id: diningId, name: "Meals", cents: 10000 },
    { id: "new", name: "Dining", cents: 5000 },
  ];
  refresh(updated);
  submitForm();
  expect(submit).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button", { name: "Keep Meals" }));
  submitForm();
  expect(submit).toHaveBeenCalledExactlyOnceWith(
    expect.objectContaining({
      category: "Meals",
      categoryId: diningId,
      planRev: 4,
    }),
  );
});

test("a refund cannot silently detach from a changed purchase", () => {
  const original = purchase();
  const { submit, refresh } = renderEntry(snapshot([original]));
  change("Type", "refund");
  change("Category", "Dining");
  change("Purchase", original.id);
  refresh(snapshot([{ ...original, rev: 3 }]));
  expect(screen.getByRole("alert").textContent).toContain(
    "selected record changed",
  );
  submitForm();
  expect(submit).not.toHaveBeenCalled();
  fireEvent.click(screen.getByText("Cancel selection"));
  change("Purchase", original.id);
  submitForm();
  expect(submit).toHaveBeenCalledExactlyOnceWith(
    expect.objectContaining({
      kind: "refund",
      related: original.id,
      relatedRev: 3,
    }),
  );
});

test("a counterpart requires opposite accounts and matching cents", () => {
  const repayment = purchase({ kind: "repayment", account: "chequing" });
  const { submit, fail } = renderEntry(snapshot([repayment]));
  change("Type", "repayment");
  submitForm();
  expect(submit).not.toHaveBeenCalled();
  change("Same payment on other account", repayment.id);
  expect(screen.getByRole("alert").textContent).toContain("other side");
  submitForm();
  change("Account", "card");
  change("CAD", "12.49");
  submitForm();
  expect(fail).toHaveBeenCalledExactlyOnceWith(new Error("Check the amount"));
  expect(submit).not.toHaveBeenCalled();
  change("CAD", "12.50");
  submitForm();
  expect(submit).toHaveBeenCalledExactlyOnceWith(
    expect.objectContaining({
      payment: "counterpart",
      related: repayment.id,
      relatedRev: 2,
      cents: 1250,
    }),
  );
});

test("a competing match requires an explicit separate payment decision", () => {
  const original = purchase({ kind: "repayment" });
  const { submit, refresh } = renderEntry(snapshot([original]));
  change("Type", "repayment");
  change("Account", "savings");
  change("Same payment on other account", original.id);
  refresh(
    snapshot([original, { ...original, id: "second", related: original.id }]),
  );
  expect(screen.getByRole("alert").textContent).toContain("already matched");
  submitForm();
  expect(submit).not.toHaveBeenCalled();
  fireEvent.click(screen.getByText("Cancel selection"));
  change("Same payment on other account", "independent");
  expect(screen.getByText(/reduce debt again/)).toBeTruthy();
  submitForm();
  expect(submit).toHaveBeenCalledExactlyOnceWith(
    expect.objectContaining({ payment: "independent" }),
  );
  expect(submit.mock.calls[0]?.[0]).not.toHaveProperty("related");
});

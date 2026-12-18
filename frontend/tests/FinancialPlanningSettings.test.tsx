// @vitest-environment jsdom
import {
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from "@testing-library/react";
import { afterEach, expect, test, vi } from "vitest";
import { FinancialPlanningSettings } from "../src/FinancialPlanningSettings.js";
import {
  diningId,
  financialPlans,
  month,
  purchase,
} from "./support/workspace.fixtures.js";

afterEach(cleanup);
function settings() {
  const submit = vi.fn().mockResolvedValue(undefined);
  const plans = financialPlans();
  const original = plans.months[month]!;
  const basis = { ledgerRevision: 4, workspaceRevision: 7 };
  const props = {
    month,
    rows: [purchase()],
    financialPlans: plans,
    submit,
    basis,
  };
  const { rerender } = render(<FinancialPlanningSettings {...props} />);
  return {
    submit,
    original,
    refresh: (changes: Partial<typeof basis>) =>
      rerender(
        <FinancialPlanningSettings
          {...props}
          basis={{ ...basis, ...changes }}
        />,
      ),
  };
}

test.each([{ ledgerRevision: 5 }, { workspaceRevision: 8 }])(
  "a change in %o invalidates approval until the comparison is reviewed",
  (changes) => {
    const { submit, original, refresh } = settings();
    fireEvent.click(screen.getByText("Adjust budget this month"));
    fireEvent.change(screen.getByLabelText("Monthly CAD"), {
      target: { value: "130.50" },
    });
    fireEvent.click(screen.getByText("Preview adjustments"));
    expect(screen.getByText(/^Before/).textContent).toContain(
      "$1,900.00 projected",
    );
    expect(screen.getByText(/^After/).textContent).toContain(
      "$1,869.50 projected",
    );
    refresh(changes);
    expect(screen.queryByText("Approve this month only")).toBeNull();
    expect(submit).not.toHaveBeenCalled();
    fireEvent.click(screen.getByText("Review updated preview"));
    fireEvent.click(screen.getByText("Approve this month only"));
    expect(submit).toHaveBeenCalledExactlyOnceWith({
      action: "apply",
      basis: {
        l: changes.ledgerRevision ?? 4,
        r: changes.workspaceRevision ?? 7,
      },
      next: {
        ...original,
        budget: {
          ...original.budget,
          lines: [{ id: diningId, name: "Dining", cents: 13050 }],
        },
      },
    });
    expect(original.budget.lines[0]?.cents).toBe(10000);
  },
);

test("duplicating a profile preserves line identities but saves a distinct template", () => {
  const { submit, original } = settings();
  const budget = within(screen.getByText("Essentials · budget").parentElement!);
  expect(
    budget.getByRole<HTMLButtonElement>("button", { name: "Retire" }).disabled,
  ).toBe(true);
  fireEvent.click(budget.getByText("Duplicate"));
  fireEvent.click(screen.getByText("Save template"));
  expect(submit).toHaveBeenCalledExactlyOnceWith({
    action: "save",
    profile: {
      ...original.budget,
      name: "Essentials copy",
      id: expect.any(String),
    },
  });
  expect(submit.mock.calls[0]![0].profile.id).not.toBe(original.budget.id);
});

test("invalid income cannot be saved and removing a line drops its value", () => {
  const { submit } = settings();
  fireEvent.click(screen.getByText("New income profile"));
  fireEvent.change(screen.getByLabelText("Name"), {
    target: { value: "Contract" },
  });
  fireEvent.click(screen.getByText("Add line"));
  fireEvent.change(screen.getByLabelText("Source"), {
    target: { value: "Fees" },
  });
  fireEvent.change(screen.getByLabelText("Monthly CAD"), {
    target: { value: "4.567" },
  });
  fireEvent.click(screen.getByText("Save template"));
  expect(screen.getByRole("alert").textContent).toContain("two decimals");
  expect(submit).not.toHaveBeenCalled();
  fireEvent.click(screen.getByText("Remove"));
  expect(screen.queryByLabelText("Monthly CAD")).toBeNull();
  fireEvent.click(screen.getByText("Cancel"));
  expect(submit).not.toHaveBeenCalled();
});

test("preview and cancel are read-only, while default and retirement target the selected profile", () => {
  const plans = financialPlans();
  const extra = {
    ...plans.months[month]!.budget,
    id: "alternate",
    name: "Travel",
  };
  plans.profiles.push(extra);
  const submit = vi.fn().mockResolvedValue(undefined);
  render(
    <FinancialPlanningSettings
      month={month}
      financialPlans={plans}
      rows={[]}
      basis={{ ledgerRevision: 4, workspaceRevision: 7 }}
      submit={submit}
    />,
  );
  fireEvent.click(screen.getByText("Make default"));
  expect(submit).toHaveBeenCalledExactlyOnceWith({
    action: "default",
    id: extra.id,
  });
  submit.mockClear();
  const travel = () =>
    within(screen.getByText("Travel · budget").parentElement!);
  fireEvent.click(travel().getByText("Preview"));
  expect(screen.getByText("Travel")).toBeTruthy();
  fireEvent.click(screen.getByText("Cancel"));
  expect(submit).not.toHaveBeenCalled();
  fireEvent.click(travel().getByText("Retire"));
  expect(submit).toHaveBeenCalledExactlyOnceWith({
    action: "retire",
    id: extra.id,
  });
});

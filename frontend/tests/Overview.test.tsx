// @vitest-environment jsdom
import {
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from "@testing-library/react";
import { afterEach, expect, test, vi } from "vitest";
import { Goals, Overview } from "../src/Overview.js";
import {
  financialPlans,
  month,
  purchase,
} from "./support/workspace.fixtures.js";

afterEach(cleanup);
const trip = {
  id: "a3b38940-825c-4dab-9b85-0dbda6af0872",
  name: "Trip",
  start: "2026-11-01",
  opening: 5000,
  target: 15000,
  monthly: 3000,
  priority: 1,
  archived: false,
  deadline: "2027-01",
};

test("the overview nets refunds against pending spending and opens the right transaction", () => {
  const inspect = vi.fn();
  const refund = purchase({
    kind: "refund",
    id: "refund",
    merchant: "Return",
    cents: 2000,
  });
  render(
    <Overview
      month={month}
      financialPlans={financialPlans()}
      rows={[purchase({ pending: true, cents: 13500 }), refund]}
      inspect={inspect}
      submit={vi.fn()}
    />,
  );
  expect(screen.getByText(/Dining ·/).textContent).toContain("$15.00 over");
  expect(
    screen.getByLabelText<HTMLProgressElement>("Budget consumed").value,
  ).toBe(100);
  expect(screen.getByText(/Forecast surplus/).textContent).toContain(
    "$1,885.00",
  );
  const diningDetails = within(
    screen.getByText(/Dining ·/).closest("details")!,
  );
  expect(diningDetails.getByText(/Test cafe/).textContent).toContain("pending");
  fireEvent.click(diningDetails.getByText(/Return/));
  expect(inspect).toHaveBeenCalledExactlyOnceWith(refund.id);
});

test("missing plans show provisional figures without a misleading progress bar", () => {
  render(
    <Overview
      month={month}
      financialPlans={{ rev: 0, profiles: [], defaults: [], months: {} }}
      rows={[]}
      inspect={vi.fn()}
      submit={vi.fn()}
    />,
  );
  expect(screen.queryByRole("progressbar")).toBeNull();
  expect(screen.getByText(/Incomplete plan/)).toBeTruthy();
  expect(screen.getByText(/Add a budget/)).toBeTruthy();
});

function allocation(archived = false) {
  const submit = vi.fn().mockResolvedValue(undefined);
  const deposit = purchase({
    kind: "contribution",
    merchant: "Deposit",
    cents: 1250,
  });
  const plans = {
    ...financialPlans(),
    goals: [{ ...trip, archived }],
    assignments: {
      [deposit.id]: {
        date: deposit.date,
        sign: 1,
        parts: [{ goal: trip.id, cents: 500 }],
      },
    },
  };
  render(
    <Goals
      financialPlans={plans}
      month={month}
      rows={[deposit]}
      submit={submit}
    />,
  );
  fireEvent.click(screen.getByText(/Deposit · contribution/));
  function save(amount: string) {
    fireEvent.change(screen.getByLabelText("Trip CAD"), {
      target: { value: amount },
    });
    fireEvent.click(screen.getByText("Save split"));
  }
  return { submit, save, deposit };
}

test("only explicit zero releases an existing allocation", () => {
  const { submit, save, deposit } = allocation();
  expect(screen.getByText(/Net assigned/).textContent).toContain(
    "$47.50 required per month",
  );
  save("");
  expect(screen.getByRole("alert").textContent).toContain("Enter zero");
  save("12.51");
  expect(screen.getByRole("alert").textContent).toContain("exceeds transfer");
  save("oops");
  expect(screen.getByRole("alert").textContent).toContain("Check amounts");
  expect(submit).not.toHaveBeenCalled();
  save("0");
  expect(submit).toHaveBeenCalledExactlyOnceWith({
    action: "assign",
    event: deposit.id,
    parts: [],
    release: [trip.id],
  });
});

test("the exact transfer amount may be assigned", () => {
  const { submit, save, deposit } = allocation();
  save("12.50");
  expect(submit).toHaveBeenCalledExactlyOnceWith({
    action: "assign",
    event: deposit.id,
    parts: [{ goal: trip.id, cents: 1250 }],
    release: [],
  });
});

test("archived allocations remain protected until restored", () => {
  const { submit } = allocation(true);
  expect(screen.getByLabelText<HTMLInputElement>("Trip CAD").readOnly).toBe(
    true,
  );
  fireEvent.click(screen.getByText("Save split"));
  expect(screen.getByRole("alert").textContent).toContain("Restore");
  expect(submit).not.toHaveBeenCalled();
  fireEvent.click(screen.getByText("Restore"));
  expect(submit).toHaveBeenCalledExactlyOnceWith({
    action: "goal",
    goal: trip,
  });
});

test("goal edits reject malformed amounts and save cents with the original identity", () => {
  const { submit } = allocation();
  fireEvent.click(screen.getByText("Edit"));
  const field = screen.getByLabelText("target CAD");
  fireEvent.change(field, { target: { value: "99.991" } });
  fireEvent.click(screen.getByText("Save goal"));
  expect(screen.getByRole("alert").textContent).toContain(
    "valid dollar amounts",
  );
  expect(submit).not.toHaveBeenCalled();
  fireEvent.change(field, { target: { value: "99.99" } });
  fireEvent.click(screen.getByText("Save goal"));
  expect(submit).toHaveBeenCalledExactlyOnceWith({
    action: "goal",
    goal: { ...trip, target: 9999 },
  });
});

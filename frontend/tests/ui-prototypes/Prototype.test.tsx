// @vitest-environment jsdom
import { installDialogMethods } from "../support/dialog.js";
import {
  within,
  cleanup,
  fireEvent,
  render,
  screen,
} from "@testing-library/react";
import { afterEach, beforeAll, afterAll, expect, test, vi } from "vitest";
import type { Prototype as PrototypeComponent } from "../../src/ui-prototypes/Prototype.js";

let Prototype: typeof PrototypeComponent;
beforeAll(installDialogMethods);
beforeAll(async () => {
  vi.stubGlobal("matchMedia", () =>
    Object.assign(new EventTarget(), { matches: false }),
  );
  vi.stubGlobal("scrollTo", vi.fn());
  ({ Prototype } = await import("../../src/ui-prototypes/Prototype.js"));
});
afterEach(cleanup);
afterAll(() => vi.unstubAllGlobals());

function select(label: string, value: string) {
  fireEvent.change(screen.getByLabelText(label), { target: { value } });
}
function button(name: string) {
  return screen.getByRole<HTMLButtonElement>("button", { name });
}
test.each([
  ["Loading", "Checking account coverage", "Simulate loaded"],
  ["Error", "Connection interrupted", "Retry"],
  ["Incomplete", "Credit card activity ends", "Simulate updated coverage"],
])("%s hides the April totals until recovery", (scenario, message, retry) => {
  render(<Prototype />);
  select("Scenario", scenario);
  expect(screen.queryByRole("heading", { name: "April 2026" })).toBeNull();
  expect(screen.getByRole("status").textContent).toContain(message);
  fireEvent.click(button(retry));
  expect(screen.getByRole("heading", { name: "April 2026" })).toBeTruthy();
});
test("December approval requires overlap, authorization and both sides of repayment", () => {
  render(<Prototype />);
  select("Scenario", "December");
  select("Search ledger", "nonexistent");
  expect(screen.getByText(/0 results/)).toBeTruthy();
  fireEvent.click(button("Clear filters"));
  fireEvent.click(button("Stage captures"));
  const approve = button("Approve import");
  expect(approve.disabled).toBe(true);
  select("Apple resolution", "replace");
  select("Overlap resolution", "skip");
  expect(approve.disabled).toBe(true);
  fireEvent.click(screen.getByLabelText(/Link both sides/));
  expect(approve.disabled).toBe(false);
  fireEvent.click(approve);
  expect(screen.getByText("Import receipt")).toBeTruthy();
  fireEvent.click(button("Investigate payment"));
  expect(screen.getByText("Linked debit")).toBeTruthy();
  fireEvent.click(button("Close investigation"));
  expect(screen.queryByText("Linked debit")).toBeNull();
  fireEvent.click(button("Reset scenario"));
  expect(button("Stage captures")).toBeTruthy();
});
test("an excluded item remains reversible before approval", () => {
  render(<Prototype />);
  fireEvent.click(screen.getByRole("button", { name: /^Review \(/ }));
  select("Decision reason", "Duplicate receipt");
  fireEvent.click(button("Exclude incoming"));
  expect(screen.getByText(/Duplicate receipt/)).toBeTruthy();
  fireEvent.click(button("Undo"));
  expect(screen.getByText(/Draft undone/)).toBeTruthy();
  expect(screen.queryByText(/draft · exclude/)).toBeNull();
  expect(screen.queryByText(/Approve 1 decision/)).toBeNull();
});
test("a sample batch keeps ambiguous rows on hold", () => {
  render(<Prototype />);
  select("Scenario", "Empty");
  fireEvent.click(button("Try sample upload"));
  fireEvent.click(button("Stage 40 transactions"));
  expect(screen.getByText(/to include.*held/).textContent).toContain(
    "35 to include · 0 to exclude · 5 held",
  );
  fireEvent.click(button("Approve 35 decisions"));
  expect(screen.getByText(/Approved once/)).toBeTruthy();
  expect(
    within(screen.getByRole("dialog")).getByRole("button", {
      name: "Review (5)",
    }),
  ).toBeTruthy();
});
test("the review centre takes the user to the held April item", () => {
  render(<Prototype />);
  fireEvent.click(button("More"));
  fireEvent.click(button("Review Centre"));
  expect(screen.getByRole("dialog", { name: "Review Centre" })).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: /Pine Market/ }));
  expect(screen.getByLabelText("Decision reason")).toBeTruthy();
});

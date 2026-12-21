// @vitest-environment jsdom
import { installDialogMethods } from "./support/dialog.js";
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from "@testing-library/react";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { Workspace } from "../src/Workspace.js";
import { purchase, snapshot } from "./support/workspace.fixtures.js";

// These tests cover one tab's decisions. Chrome journeys exercise real locks.
beforeEach(installDialogMethods);
beforeEach(() => {
  vi.stubGlobal(
    "navigator",
    Object.create(navigator, {
      locks: {
        value: {
          request: async (_name: string, run: () => Promise<void>) => run(),
        },
      },
    }),
  );
  vi.stubGlobal("fetch", vi.fn());
});
afterEach(() => {
  cleanup();
  localStorage.clear();
  vi.unstubAllGlobals();
});
function input(label: string, value: string) {
  fireEvent.change(screen.getByLabelText(label), { target: { value } });
}
function click(name: string) {
  fireEvent.click(screen.getByRole("button", { name }));
}
function openTransactions() {
  click("Transactions");
  input("Merchant", "Synthetic market");
  input("Category", "Dining");
  input("CAD", "12.50");
}

async function openWorkspace(view = snapshot()) {
  const request = vi.mocked(fetch);
  request.mockImplementation(async () => Response.json(view));
  await act(async () => {
    render(<Workspace />);
  });
  expect(screen.getByRole("heading", { name: "Overview" })).toBeTruthy();
  return request;
}

test.each([true, false])(
  "a lost save reply recovers once and clears only committed drafts (committed=%s)",
  async (committed) => {
    const request = await openWorkspace();
    openTransactions();
    const writes: string[] = [];
    const resolutions: string[] = [];
    request.mockImplementation(async (url, options) => {
      if (options?.method === "GET") return Response.json(snapshot());
      if (url === "/api/v1/transactions") {
        const command = JSON.parse(String(options?.body));
        writes.push(command.key);
        throw new TypeError("offline");
      }
      resolutions.push(String(url));
      return Response.json({ committed });
    });
    await act(async () => click("Add entry"));
    expect(writes).toHaveLength(1);
    expect(resolutions).toEqual([`/api/v1/operations/${writes[0]}/resolve`]);
    expect(screen.getByRole("status").textContent).toContain(
      committed ? "Saved entry recovered" : "entry was not saved",
    );
    expect(localStorage.getItem("cc.operation")).toBeNull();
    expect(screen.getByLabelText<HTMLInputElement>("Merchant").value).toBe(
      committed ? "" : "Synthetic market",
    );
  },
);

test("unconfirmed writes remain blocked if receipt recovery fails", async () => {
  localStorage.setItem("cc.operation", "pending-key");
  vi.mocked(fetch).mockImplementation(async (url) => {
    if (String(url).endsWith("/resolve")) throw new TypeError("offline");
    return Response.json(snapshot());
  });
  await act(async () => {
    render(<Workspace />);
  });
  click("Transactions");
  expect(screen.getByRole("status").textContent).toContain("Save unconfirmed");
  expect(screen.getByLabelText("Merchant").matches(":disabled")).toBe(true);
  expect(localStorage.getItem("cc.operation")).toBe("pending-key");
});

test("sign-out hides the workspace immediately and retries revocation on reconnect", async () => {
  const request = await openWorkspace();
  request.mockRejectedValue(new TypeError("offline"));
  await act(async () => click("Sign out"));
  expect(screen.getByText("Sign-out pending")).toBeTruthy();
  expect(screen.queryByText("Transactions")).toBeNull();
  expect(localStorage.getItem("cc.signout")).toBe("pending");
  request.mockResolvedValueOnce(new Response(null, { status: 204 }));
  await act(async () => {
    fireEvent(window, new Event("online"));
  });
  expect(request).toHaveBeenLastCalledWith(
    "/api/v1/session",
    expect.objectContaining({ method: "DELETE" }),
  );
  expect(screen.getByRole("button", { name: "Sign in" })).toBeTruthy();
  expect(localStorage.getItem("cc.signout")).toBe("signed-out");
});

test.each([
  [409, "paired", "Matched repayment amounts are locked"],
  [409, "changed", "This entry changed"],
  [422, "invalid", "Check the date"],
  [429, "limited", "Please wait a minute"],
] as const)(
  "declined entry (%s %s) keeps the draft for correction",
  async (status, code, message) => {
    const request = await openWorkspace();
    openTransactions();
    request.mockResolvedValueOnce(Response.json({ code }, { status }));
    await act(async () => click("Add entry"));
    expect(screen.getByRole("status").textContent).toContain(message);
    expect(screen.getByLabelText<HTMLInputElement>("Merchant").value).toBe(
      "Synthetic market",
    );
    expect(localStorage.getItem("cc.operation")).toBeNull();
  },
);
test("signing in after session expiry reloads the ledger", async () => {
  const request = vi.mocked(fetch);
  request
    .mockResolvedValueOnce(new Response(null, { status: 401 }))
    .mockResolvedValueOnce(new Response(null, { status: 204 }))
    .mockImplementation(async () => Response.json(snapshot()));
  await act(async () => {
    render(<Workspace />);
  });
  input("Password", "synthetic");
  await act(async () => click("Sign in"));
  expect(request).toHaveBeenCalledWith(
    "/api/v1/session",
    expect.objectContaining({
      method: "POST",
      body: JSON.stringify({ password: "synthetic" }),
    }),
  );
  expect(screen.getByRole("heading", { name: "Overview" })).toBeTruthy();
});
test("a late refresh cannot reopen the ledger after another tab signs out", async () => {
  const request = await openWorkspace();
  let finish!: (reply: Response) => void;
  request.mockReturnValueOnce(
    new Promise((resolve) => {
      finish = resolve;
    }),
  );
  click("Refresh");
  localStorage.setItem("cc.signout", "signed-out");
  fireEvent(
    window,
    new StorageEvent("storage", { key: "cc.signout", newValue: "signed-out" }),
  );
  await act(async () => {
    finish(Response.json(snapshot()));
  });
  expect(screen.queryByText("Transactions")).toBeNull();
  expect(screen.getByRole("button", { name: "Sign in" })).toBeTruthy();
});
test("correction sends the reviewed revision, exact cents and reason", async () => {
  const row = purchase();
  const request = await openWorkspace(snapshot([row]));
  click("Transactions");
  input("Search", "absent");
  expect(screen.queryByText(row.merchant)).toBeNull();
  input("Search", "cafe");
  fireEvent.click(screen.getByText(row.merchant));
  const history = within(screen.getByRole("dialog"));
  fireEvent.change(history.getByLabelText("Amount"), {
    target: { value: "8.07" },
  });
  input("Reason", "Updated receipt");
  request.mockResolvedValueOnce(new Response(null, { status: 204 }));
  await act(async () => click("Confirm"));
  const write = request.mock.calls.find(
    ([, options]) => options?.method === "POST",
  );
  expect(JSON.parse(String(write?.[1]?.body))).toMatchObject({
    action: "edit",
    id: row.id,
    rev: row.rev,
    cents: 807,
    reason: "Updated receipt",
  });
  expect(screen.queryByRole("dialog")).toBeNull();
});

test.each([204, 409])(
  "plan approval uses the reviewed basis and reports the server outcome (%i)",
  async (status) => {
    const request = await openWorkspace();
    click("Budget");
    click("Adjust budget this month");
    input("Monthly CAD", "130.50");
    click("Preview adjustments");
    request.mockResolvedValueOnce(new Response(null, { status }));
    await act(async () => click("Approve this month only"));
    const approval = request.mock.calls.find(
      ([url]) => url === "/api/v1/plans",
    );
    expect(JSON.parse(String(approval?.[1]?.body))).toMatchObject({
      action: "apply",
      month: "2026-12",
      rev: 3,
      basis: { l: 4, r: 7 },
    });
    expect(screen.getByRole("status").textContent).toContain(
      status === 409 ? "Financial inputs changed" : "Saved.",
    );
  },
);
test("a failed month opening waits for an explicit retry", async () => {
  const request = await openWorkspace();
  request.mockResolvedValueOnce(new Response(null, { status: 422 }));
  await act(async () => input("Month", "2027-01"));
  const openings = () =>
    request.mock.calls.filter(([url]) => url === "/api/v1/plans");
  expect(openings()).toHaveLength(1);
  await act(async () => click("Refresh"));
  expect(openings()).toHaveLength(2);
  expect(JSON.parse(String(openings()[1]?.[1]?.body))).toMatchObject({
    action: "open",
    month: "2027-01",
  });
});

test("Documents is available only on configured servers and its data clears on logout", async () => {
  const request = vi.mocked(fetch);
  request.mockImplementation(async (url) =>
    url === "/api/v1/imports"
      ? Response.json([])
      : Response.json(snapshot(), {
          headers: { "X-Document-Intake": "enabled" },
        }),
  );
  await act(async () => {
    render(<Workspace />);
  });
  await act(async () => click("Documents"));
  expect(screen.getByText("No recent uploads.")).toBeTruthy();
  await act(async () => click("Sign out"));
  expect(screen.queryByText("No recent uploads.")).toBeNull();
});

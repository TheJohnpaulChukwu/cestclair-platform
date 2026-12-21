// @vitest-environment jsdom
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
} from "@testing-library/react";
import { afterEach, expect, test, vi } from "vitest";
import { Documents } from "../../src/document-intake/Documents.js";
import { documentConfig } from "../../src/config/document.config.js";

const pdf = new File(["%PDF-"], "secret.pdf", { type: "application/pdf" });
const png = new File(["png"], "image.png", { type: "image/png" });
function batch(...states: string[]) {
  const slots = states.map((status) => ({
    key: crypto.randomUUID(),
    status,
    received: status !== "missing",
    size: 5,
    format: "pdf",
    failure: status === "failed" ? "unreadable" : null,
  }));
  const received = slots.filter((s) => s.received).length;
  return {
    id: crypto.randomUUID(),
    key: crypto.randomUUID(),
    revision: received,
    received,
    expected: slots.length,
    slots,
    expires: Date.now() + 604800000,
    safeToClose: received === slots.length,
    cancelled: false,
  };
}
const choose = (label: string, files: File[]) =>
  fireEvent.change(screen.getByLabelText(label), { target: { files } });
const click = (name: string) =>
  fireEvent.click(screen.getByRole("button", { name }));
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

test("server acknowledgement separates transfer from reading and does not store filenames", async () => {
  const item = batch("missing", "missing");
  const request = vi
    .fn<typeof fetch>()
    .mockResolvedValueOnce(Response.json([]))
    .mockResolvedValueOnce(Response.json(item));
  let resolveUpload!: (value: Response) => void;
  const first = new Promise<Response>((resolve) => {
    resolveUpload = resolve;
  });
  request
    .mockReturnValueOnce(first)
    .mockResolvedValueOnce(Response.json({}))
    .mockResolvedValueOnce(
      Response.json([
        {
          ...item,
          safeToClose: true,
          received: 2,
          slots: item.slots.map((s) => ({
            ...s,
            status: "queued",
            received: true,
          })),
        },
      ]),
    );
  vi.stubGlobal("fetch", request);
  render(<Documents onExpired={vi.fn()} />);
  await screen.findByText("No recent uploads.");
  choose("Choose documents", [pdf, pdf]);
  await act(async () => click("Upload 2 files"));
  expect(screen.getByText(/Keep this page open/)).toBeTruthy();
  expect(screen.queryByText(/Safe to close/)).toBeNull();
  expect(String(request.mock.calls[1]![1]!.body)).not.toContain("secret");
  resolveUpload(Response.json({}));
  await screen.findByText(/Safe to close/);
  expect(screen.getByText("2 of 2 received")).toBeTruthy();
  expect(
    request.mock.calls.filter(
      ([, options]) => options?.body instanceof FormData,
    ),
  ).toHaveLength(2);
  expect(localStorage.length).toBe(0);
});

test("return to four successes and replace only the unreadable fifth file", async () => {
  const item = batch(
    "published",
    "published",
    "published",
    "published",
    "failed",
  );
  const replacement = batch("missing").slots[0]!;
  const amended = {
    ...item,
    slots: [...item.slots.slice(0, 4), replacement],
    received: 4,
    safeToClose: false,
  };
  const request = vi
    .fn<typeof fetch>()
    .mockResolvedValueOnce(Response.json([item]))
    .mockResolvedValueOnce(Response.json(amended))
    .mockResolvedValueOnce(Response.json({}))
    .mockResolvedValueOnce(Response.json([amended]));
  vi.stubGlobal("fetch", request);
  render(<Documents onExpired={vi.fn()} />);
  await screen.findByText("4 processed · 1 needs attention");
  expect(screen.getByText(/Safe to close/)).toBeTruthy();
  await act(async () => choose("Replace file 5", [pdf]));
  expect(request.mock.calls[1]![0]).toBe(
    "/api/v1/imports/" +
      item.id +
      "/documents/" +
      item.slots[4]!.key +
      "/retry",
  );
  expect(request.mock.calls[2]![0]).toBe(
    "/api/v1/imports/" + item.id + "/documents/" + replacement.key,
  );
  expect(request).toHaveBeenCalledTimes(4);
});

test.each([true, false])(
  "reselect whole set or missing files only (%s)",
  async (whole) => {
    const item = batch("queued", "missing");
    const request = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(Response.json([item]))
      .mockResolvedValueOnce(Response.json({}))
      .mockResolvedValueOnce(Response.json([item]));
    vi.stubGlobal("fetch", request);
    render(<Documents onExpired={vi.fn()} />);
    await screen.findByText(/Keep this page open/);
    await act(async () => choose("Resume upload", [png]));
    expect(screen.getByRole("alert").textContent).toContain("same order");
    await act(async () => choose("Resume upload", whole ? [pdf, pdf] : [pdf]));
    expect(request.mock.calls[1]![0]).toContain(item.slots[1]!.key);
    expect(request).toHaveBeenCalledTimes(3);
  },
);

test("stop polling on expiry and abort in-flight reads on logout", async () => {
  vi.useFakeTimers();
  const expired = vi.fn();
  const request = vi
    .fn<typeof fetch>()
    .mockResolvedValueOnce(Response.json([batch("leased")]))
    .mockResolvedValueOnce(new Response(null, { status: 401 }));
  vi.stubGlobal("fetch", request);
  await act(async () => {
    render(<Documents onExpired={expired} />);
  });
  await act(() => vi.advanceTimersByTimeAsync(documentConfig.pollMs));
  expect(expired).toHaveBeenCalledOnce();
  await act(() => vi.advanceTimersByTimeAsync(documentConfig.pollMs * 2));
  expect(request).toHaveBeenCalledTimes(2);
  const blocked = new Promise<Response>(() => {});
  request.mockReturnValueOnce(blocked);
  cleanup();
  render(<Documents onExpired={expired} />);
  cleanup();
  expect(request.mock.calls[2]![1]!.signal?.aborted).toBe(true);
});

test("refresh after a lost response, confirm cancellation and keep unresolved files", async () => {
  const item = batch("missing", "failed");
  const request = vi
    .fn<typeof fetch>()
    .mockRejectedValueOnce(Error("private"))
    .mockResolvedValueOnce(Response.json([item]))
    .mockResolvedValueOnce(Response.json({ ...item, cancelled: true }))
    .mockResolvedValueOnce(Response.json([{ ...item, cancelled: true }]));
  vi.stubGlobal("fetch", request);
  render(<Documents onExpired={vi.fn()} />);
  await screen.findByRole("alert");
  await act(async () => click("Refresh uploads"));
  click("Cancel unfinished files");
  await act(async () => click("Confirm cancellation"));
  expect(request.mock.calls[2]![0]).toBe(
    "/api/v1/imports/" + item.id + "/cancel",
  );
  expect(screen.getByText("Cancelled")).toBeTruthy();
  expect(screen.queryByLabelText("Resume upload")).toBeNull();
});

test("an uncertain reservation retries the same intent and a lost file acknowledgement preserves other receipts", async () => {
  const item = batch("missing", "missing");
  const request = vi
    .fn<typeof fetch>()
    .mockResolvedValueOnce(Response.json([]))
    .mockRejectedValueOnce(Error("offline"))
    .mockRejectedValueOnce(Error("offline"))
    .mockResolvedValueOnce(Response.json(item))
    .mockRejectedValueOnce(Error("lost"))
    .mockResolvedValueOnce(Response.json({}))
    .mockResolvedValueOnce(
      Response.json([
        {
          ...item,
          received: 1,
          slots: [
            item.slots[0],
            { ...item.slots[1], status: "queued", received: true },
          ],
        },
      ]),
    );
  vi.stubGlobal("fetch", request);
  render(<Documents onExpired={vi.fn()} />);
  await screen.findByText("No recent uploads.");
  choose("Choose documents", [pdf, pdf]);
  await act(async () => click("Upload 2 files"));
  await act(async () => click("Upload 2 files"));
  expect(request.mock.calls[1]![1]!.body).toBe(request.mock.calls[3]![1]!.body);
  expect(screen.getByText("1 of 2 received")).toBeTruthy();
  expect(screen.getByRole("alert").textContent).toContain("not confirmed");
});

test("the cutoff removes retry controls without another poll", async () => {
  vi.useFakeTimers();
  const item = { ...batch("missing"), expires: Date.now() + 1000 };
  const request = vi
    .fn<typeof fetch>()
    .mockResolvedValueOnce(Response.json([item]));
  vi.stubGlobal("fetch", request);
  await act(async () => {
    render(<Documents onExpired={vi.fn()} />);
  });
  await act(() => vi.advanceTimersByTimeAsync(1001));
  expect(screen.queryByLabelText("Resume upload")).toBeNull();
  expect(screen.getByText("Upload window expired")).toBeTruthy();
  expect(request).toHaveBeenCalledTimes(1);
});

test("pause stops remaining transfers and retrieves the server receipts", async () => {
  const item = batch("missing", "missing");
  const request = vi
    .fn<typeof fetch>()
    .mockResolvedValueOnce(Response.json([]))
    .mockResolvedValueOnce(Response.json(item))
    .mockImplementationOnce(
      (_, options) =>
        new Promise((_, reject) =>
          options?.signal?.addEventListener("abort", () =>
            reject(Error("paused")),
          ),
        ),
    )
    .mockResolvedValueOnce(Response.json([item]));
  vi.stubGlobal("fetch", request);
  render(<Documents onExpired={vi.fn()} />);
  await screen.findByText("No recent uploads.");
  choose("Choose documents", [pdf, pdf]);
  await act(async () => click("Upload 2 files"));
  await act(async () => click("Pause transfer"));
  expect(request.mock.calls[2]![1]!.signal?.aborted).toBe(true);
  expect(request).toHaveBeenCalledTimes(4);
  expect(screen.getByLabelText("Resume upload")).toBeTruthy();
});

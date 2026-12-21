import { z } from "zod";
import { appConfig } from "../config/app.config.js";
import { documentConfig } from "../config/document.config.js";

const slot = z.object({
  key: z.uuid(),
  size: z.int().positive(),
  format: z.enum(["jpeg", "png", "pdf", "text"]),
  received: z.boolean(),
  status: z.enum([
    "missing",
    "queued",
    "leased",
    "ready",
    "published",
    "failed",
    "quarantined",
    "cancelled",
  ]),
  failure: z.string().nullable(),
});
const progress = z.object({
  id: z.uuid(),
  revision: z.int().nonnegative(),
  expires: z.int(),
  cancelled: z.boolean(),
  slots: z.array(slot).nonempty(),
  expected: z.int().positive(),
  received: z.int().nonnegative(),
  safeToClose: z.boolean(),
});
export type Batch = z.infer<typeof progress>;
export type Slot = z.infer<typeof slot>;

function formatOf(file: File) {
  const format = new Map([
    ["image/png", "png"],
    ["image/jpeg", "jpeg"],
    ["application/pdf", "pdf"],
  ]).get(file.type);
  if (!format || !file.size) throw Error("format");
  return format;
}

export function describe(file: File) {
  return { key: crypto.randomUUID(), size: file.size, format: formatOf(file) };
}

/** Resolve a whole-set or missing-only selection in the original slot order. */
export function resumeFiles(batch: Batch, files: File[]) {
  const missing = batch.slots.filter((s) => !s.received);
  const selection = files.length === batch.expected ? batch.slots : missing;
  if (files.length !== selection.length) throw Error("order");
  return selection.flatMap((slot, index) => {
    const file = files[index]!;
    if (file.size !== slot.size || formatOf(file) !== slot.format)
      throw Error("order");
    return slot.received ? [] : [{ file, slot }];
  });
}

/** No filename or document body enters a manifest, cache or diagnostic message. */
export function uploadClient(signal: AbortSignal) {
  async function request(path: string, body?: object) {
    const transfer = body instanceof FormData;
    const options: RequestInit = {
      cache: "no-store",
      signal: AbortSignal.any([
        signal,
        AbortSignal.timeout(
          transfer
            ? documentConfig.transferTimeoutMs
            : appConfig.requestTimeoutMs,
        ),
      ]),
    };
    if (body) {
      options.method = "POST";
      options.body = transfer ? body : JSON.stringify(body);
      if (!transfer) options.headers = { "Content-Type": "application/json" };
    }
    const response = await fetch(
      appConfig.apiBasePath + "imports" + path,
      options,
    );
    if (!response.ok) throw Error(String(response.status));
    return response;
  }
  return {
    async recent() {
      return z.array(progress).parse(await (await request("")).json());
    },
    async change(path: string, command: object) {
      return progress.parse(await (await request(path, command)).json());
    },
    async transfer(
      batch: Batch,
      pairs: { file: File; slot: Slot }[],
      received: () => void,
    ) {
      let interrupted = false;
      // Continue independent files even when one response is lost. GET resolves receipts.
      for (const { slot, file } of pairs) {
        signal.throwIfAborted();
        const body = new FormData();
        body.append("file", file, "document." + slot.format);
        try {
          await request("/" + batch.id + "/documents/" + slot.key, body);
          received();
        } catch (error) {
          if (error instanceof Error && error.message === "401") throw error;
          interrupted = true;
        }
      }
      if (interrupted) throw Error("interrupted");
    },
  };
}

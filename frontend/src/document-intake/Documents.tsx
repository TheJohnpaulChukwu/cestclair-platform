import { useEffect, useRef, useState } from "react";
import { documentConfig } from "../config/document.config.js";
import { BatchCard, isReading } from "./BatchCard.js";
import {
  describe,
  resumeFiles,
  uploadClient,
  type Batch,
} from "./upload-client.js";
import "./documents.css";

const messages: Record<string, string> = {
  format: "Select non-empty PNG, JPEG or PDF files.",
  order:
    "Select the original files in the same order, or just the missing ones.",
  interrupted:
    "Some transfers were not confirmed. Check the receipts below before resuming.",
  "409": "This batch changed. Check the latest progress before trying again.",
  "413": "The selection exceeds the upload or reservation limits.",
  "422": "Check the format and size of each document.",
};
type Client = ReturnType<typeof uploadClient>;

export function Documents({ onExpired }: { onExpired: () => void }) {
  const [batches, setBatches] = useState<Batch[]>();
  const [files, setFiles] = useState<File[]>([]);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [transfer, setTransfer] = useState("");
  const current = useRef<AbortController | null>(null);
  // Retry a lost reservation response with the exact same operation and slot keys.
  const reservation = useRef<{
    key: string;
    slots: ReturnType<typeof describe>[];
  } | null>(null);
  const picker = useRef<HTMLInputElement>(null);

  async function run(action?: (client: Client) => Promise<void>) {
    current.current?.abort();
    const controller = new AbortController();
    current.current = controller;
    const { signal } = controller;
    const client = uploadClient(signal);
    setBusy(!!action);
    setTransfer("");
    setError("");
    try {
      if (action) await action(client);
      const recent = await client.recent();
      if (!signal.aborted) setBatches(recent);
    } catch (reason) {
      if (signal.aborted) return;
      const code = reason instanceof Error ? reason.message : "";
      if (code === "401") {
        controller.abort();
        setBatches(undefined);
        onExpired();
        return;
      }
      setError(
        messages[code] ??
          "Connection interrupted. Refresh uploads before trying again.",
      );
      if (action && !["format", "order"].includes(code)) {
        try {
          const recent = await client.recent();
          if (!signal.aborted) setBatches(recent);
        } catch (failure) {
          if (
            !signal.aborted &&
            failure instanceof Error &&
            failure.message === "401"
          )
            onExpired();
        }
      }
    } finally {
      if (!signal.aborted) {
        setBusy(false);
        setTransfer("");
      }
    }
  }

  useEffect(() => {
    void run();
    return () => current.current?.abort();
  }, []);
  useEffect(() => {
    const hasPending = () =>
      batches?.some(
        (batch) =>
          !batch.cancelled && batch.expires > Date.now() && isReading(batch),
      );
    if (busy || error || !hasPending()) return;
    const timer = setTimeout(() => {
      if (hasPending()) void run();
    }, documentConfig.pollMs);
    return () => clearTimeout(timer);
  }, [batches, busy, error]);

  async function send(
    client: Client,
    batch: Batch,
    pairs: ReturnType<typeof resumeFiles>,
  ) {
    let received = batch.received;
    const update = () =>
      setTransfer(
        "Keep this page open · " +
          received +
          " of " +
          batch.expected +
          " received",
      );
    update();
    await client.transfer(batch, pairs, () => {
      received++;
      update();
    });
  }
  function start() {
    void run(async (client) => {
      reservation.current ??= {
        key: crypto.randomUUID(),
        slots: files.map(describe),
      };
      const batch = await client.change("", reservation.current);
      reservation.current = null;
      const pairs = resumeFiles(batch, files);
      setFiles([]);
      if (picker.current) picker.current.value = "";
      await send(client, batch, pairs);
    });
  }

  return (
    <div className="documents">
      <section className="selection">
        <h2>Upload documents</h2>
        <p>
          Use synthetic screenshots or PDF statements only. Up to 10 files, 12
          MiB each and 60 MiB in total.
        </p>
        <label>
          Choose documents
          <input
            ref={picker}
            type="file"
            multiple
            disabled={busy}
            accept="image/png,image/jpeg,application/pdf"
            onChange={(e) => {
              reservation.current = null;
              setFiles(Array.from(e.target.files ?? []));
            }}
          />
        </label>
        <button
          className="primary"
          disabled={!files.length || busy}
          onClick={start}
        >
          {files.length
            ? "Upload " +
              files.length +
              (files.length === 1 ? " file" : " files")
            : "Upload"}
        </button>
        {transfer && (
          <>
            <p role="status">{transfer}</p>
            <button onClick={() => void run()}>Pause transfer</button>
          </>
        )}
      </section>
      <div className="line">
        <h2>Recent uploads</h2>
        <button disabled={busy} onClick={() => void run()}>
          Refresh uploads
        </button>
      </div>
      {error && <p role="alert">{error}</p>}
      {batches?.length === 0 && <p>No recent uploads.</p>}
      {batches?.map((batch) => (
        <BatchCard
          key={batch.id + ":" + batch.revision}
          batch={batch}
          busy={busy}
          resume={(selection) =>
            void run((client) =>
              send(client, batch, resumeFiles(batch, selection)),
            )
          }
          replace={(index, file) =>
            void run(async (client) => {
              const changed = await client.change(
                "/" +
                  batch.id +
                  "/documents/" +
                  batch.slots[index]!.key +
                  "/retry",
                {
                  key: crypto.randomUUID(),
                  revision: batch.revision,
                  replacement: describe(file),
                },
              );
              await send(client, changed, [
                { slot: changed.slots[index]!, file },
              ]);
            })
          }
          cancel={() =>
            void run(async (client) => {
              await client.change("/" + batch.id + "/cancel", {
                key: crypto.randomUUID(),
                revision: batch.revision,
              });
            })
          }
        />
      ))}
    </div>
  );
}

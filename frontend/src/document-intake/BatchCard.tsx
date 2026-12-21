import { useState, useEffect } from "react";
import type { Batch } from "./upload-client.js";

const labels = {
  missing: "Waiting for upload",
  queued: "Queued",
  leased: "Reading",
  ready: "Finishing",
  published: "Processed",
  failed: "Could not read",
  quarantined: "Needs attention",
  cancelled: "Cancelled",
};
export function isReading(batch: Batch) {
  return batch.slots.some((s) =>
    ["queued", "leased", "ready"].includes(s.status),
  );
}

export function BatchCard({
  batch,
  busy,
  resume,
  replace,
  cancel,
}: {
  batch: Batch;
  busy: boolean;
  resume: (files: File[]) => void;
  replace: (index: number, file: File) => void;
  cancel: () => void;
}) {
  const [confirm, setConfirm] = useState(false);
  const [expired, setExpired] = useState(() => batch.expires <= Date.now());
  useEffect(() => {
    if (expired || batch.cancelled) return;
    const timer = setTimeout(
      () => setExpired(true),
      batch.expires - Date.now(),
    );
    return () => clearTimeout(timer);
  }, [batch.expires, batch.cancelled, expired]);
  const active = !expired && !batch.cancelled;
  const missing = batch.expected - batch.received;
  const processed = batch.slots.filter((s) => s.status === "published").length;
  const failed = batch.slots.filter(
    (s) => s.status === "failed" || s.status === "quarantined",
  ).length;
  const pending = isReading(batch);
  const outcome = failed
    ? processed +
      " processed · " +
      failed +
      (failed === 1 ? " needs" : " need") +
      " attention"
    : processed + " processed";
  function notice() {
    if (batch.cancelled) return "Cancelled";
    if (expired) return "Upload window expired";
    if (busy) return null;
    if (!batch.safeToClose)
      return "Keep this page open until all files arrive.";
    return pending
      ? "Safe to close. Return later to check progress."
      : "Safe to close.";
  }
  return (
    <section className="batch">
      <div className="line">
        <strong>
          {batch.received} of {batch.expected} received
        </strong>
        <small>Batch {batch.id.slice(0, 8)}</small>
      </div>
      <progress
        aria-label="Files received"
        value={batch.received}
        max={batch.expected}
      />
      <div aria-live="polite">
        <strong>{notice()}</strong>
        {(!pending || !active) && <p>{outcome}</p>}
      </div>
      <ol>
        {batch.slots.map((slot, index) => {
          const needsHelp =
            slot.status === "failed" || slot.status === "quarantined";
          return (
            <li
              key={slot.key}
              className={needsHelp ? "needs-attention" : undefined}
            >
              <div className="line">
                <span>
                  File {index + 1} · {slot.format.toUpperCase()} ·{" "}
                  {Math.ceil(slot.size / 1024)} KB
                </span>
                <strong>
                  {expired &&
                  ["missing", "queued", "leased", "ready"].includes(slot.status)
                    ? "Expired"
                    : slot.failure === "no_rows"
                      ? "No transactions found"
                      : labels[slot.status]}
                </strong>
              </div>
              {needsHelp && active && (
                <label>
                  Replace file {index + 1}
                  <input
                    type="file"
                    disabled={busy}
                    accept="image/png,image/jpeg,application/pdf"
                    onChange={(e) => {
                      const file = e.target.files?.[0];
                      e.target.value = "";
                      if (file) replace(index, file);
                    }}
                  />
                </label>
              )}
            </li>
          );
        })}
      </ol>
      {active && missing > 0 && (
        <>
          <p>Select all files or just the missing ones in the same order.</p>
          <label>
            Resume upload
            <input
              type="file"
              multiple
              disabled={busy}
              accept="image/png,image/jpeg,application/pdf"
              onChange={(e) => {
                const files = Array.from(e.target.files ?? []);
                e.target.value = "";
                if (files.length) resume(files);
              }}
            />
          </label>
        </>
      )}
      {active &&
        (missing > 0 || pending) &&
        (confirm ? (
          <div className="line">
            <p>Processed files will stay. Unfinished files will stop.</p>
            <button disabled={busy} onClick={cancel}>
              Confirm cancellation
            </button>
            <button onClick={() => setConfirm(false)}>Keep uploading</button>
          </div>
        ) : (
          <button disabled={busy} onClick={() => setConfirm(true)}>
            Cancel unfinished files
          </button>
        ))}
    </section>
  );
}

import { randomUUID } from "node:crypto";
type LedgerFailureEvent = {
  requestId: string;
  route: "read" | "write";
  at: string;
  code: string;
};
const knownCodes = new Set([
  "denied",
  "invalid",
  "missing",
  "size",
  "integrity",
  "busy",
  "closed",
  "conflict",
  "paired",
  "range",
  "unknown",
  "rolled-back",
  "retryable",
  "unavailable",
]);

/**
 * Flags repeated ledger failures without recording transaction details.
 *
 * @remarks
 * Bounds recent diagnostics and raises the first integrity alarm even when
 * the daily event limit is reached. Failed notifications mark delivery as
 * degraded without changing the outcome of a financial operation.
 *
 * @author Johnpaul Chukwu
 * @Date 2026-12-14
 */
export class LedgerFailureMonitor {
  readonly recent: LedgerFailureEvent[] = [];
  integrityEvent?: LedgerFailureEvent;

  count = 0;
  alarm = false;
  degraded = false;
  private day = -1;
  private groups = new Map<string, { start: number; hits: number }>();

  /** Allow startup to supply a notification sink without exposing entry details. */
  constructor(
    private readonly notify: (
      code: string,
      event: LedgerFailureEvent,
    ) => void | Promise<void> = () => {},
  ) {}

  /** A failing sink degrades monitoring without changing the financial outcome. */
  private emit(code: string, event: LedgerFailureEvent) {
    try {
      const delivery = this.notify(code, event);
      if (delivery)
        void delivery.catch(() => {
          this.degraded = true;
        });
    } catch {
      this.degraded = true;
    }
  }

  /** Bound daily diagnostics and alert on integrity failures or repeated requests. */
  record(code: string, route: "read" | "write" = "write", time = Date.now()) {
    const day = Math.floor(time / 86400000);
    if (day !== this.day) {
      this.day = day;
      this.count = 0;
      this.recent.length = 0;
      this.groups.clear();
    }
    const saturated = this.count >= 1000;
    this.count = Math.min(1000, this.count + 1);
    try {
      if (saturated && code !== "integrity") return;
      const event = {
        requestId: randomUUID(),
        route,
        at: new Date(time).toISOString(),
        code: knownCodes.has(code) ? code : "unavailable",
      };
      if (!saturated) {
        if (this.recent.length === 32) this.recent.shift();
        this.recent.push(event);
      }
      if (code === "integrity") {
        if (!this.alarm) {
          this.alarm = true;
          this.integrityEvent = event;
          this.emit("integrity", event);
        }
        return;
      }

      const group =
        route +
        (["invalid", "denied", "missing", "size"].includes(code)
          ? "-denial"
          : "-failure");
      const previous = this.groups.get(group);
      const current =
        previous && time - previous.start < 60000
          ? previous
          : { start: time, hits: 0 };
      this.groups.set(group, current);
      current.hits = Math.min(6, current.hits + 1);
      if (current.hits === 5) this.emit("repeated", event);
    } catch {
      this.degraded = true;
    }
  }
}

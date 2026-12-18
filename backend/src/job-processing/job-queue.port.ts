import type { z } from "zod";
import type { identity } from "../extraction/extraction.contract.js";

/** Durable transport. The application retains authoritative job and review state. */
export interface ExtractionQueue {
  /** Publish a validated attempt idempotently, resolving only after durable acceptance. */
  publish(frame: Uint8Array): Promise<void>;

  /** Acknowledge only after the handler commits or durably rejects a reply. */
  consume(
    handle: (
      frame: Uint8Array,
      expected: z.infer<typeof identity>,
    ) => Promise<void>,
    signal: AbortSignal,
  ): Promise<void>;
}

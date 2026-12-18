import type { z } from "zod";
import type { jobIdentitySchema } from "../extraction/extraction.contract.js";

type Decision = "published" | "quarantined";
type Outcome = { job: string; status: Decision | "failed" };

/** Owner-scoped inbox for completed extraction attempts. */
export interface ResultQueue {
  /** Settle one available reply atomically, checking expiry and cancellation before commit.
   * Return null when idle. Never acknowledge an uncommitted decision. */
  consume(
    decide: (
      frame: Uint8Array,
      expected: z.infer<typeof jobIdentitySchema>,
    ) => Decision,
  ): Promise<Outcome | null>;
}

import type { z } from "zod";
import type {
  jobIdentitySchema,
  extractionFrameSchema,
} from "../extraction/extraction.contract.js";

type Frame = z.infer<typeof extractionFrameSchema>;
export type Decision =
  | {
      status: "published";
      evidence: Omit<
        Extract<Frame, { type: "result" }>,
        "type" | "job" | "source" | "attempt" | "version"
      >;
    }
  | { status: "failed"; code: Extract<Frame, { type: "error" }>["code"] }
  | { status: "quarantined" };
type Outcome = { job: string; status: Decision["status"] };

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

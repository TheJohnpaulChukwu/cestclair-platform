import { parseFrame } from "../extraction/extraction.codec.js";
import type { ResultQueue } from "./job-queue.port.js";

/** Validate the frame against trusted delivery metadata. Storage failures propagate. */
export function consumeNext(queue: ResultQueue) {
  return queue.consume((frame, expected) => {
    try {
      const reply = parseFrame(frame, expected, "reply");
      if (reply.type === "error") return { status: "failed", code: reply.code };
      if (reply.type !== "result") return { status: "quarantined" };
      const { pages, engine, rows, gaps, layout, accountHint } = reply;
      return {
        status: "published",
        evidence: { pages, engine, rows, gaps, layout, accountHint },
      };
    } catch {
      return { status: "quarantined" };
    }
  });
}

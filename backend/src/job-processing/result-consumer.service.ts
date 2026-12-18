import { parseFrame } from "../extraction/extraction.codec.js";
import type { ResultQueue } from "./job-queue.port.js";

/** Validate the frame against trusted delivery metadata. Storage failures propagate. */
export function consumeNext(queue: ResultQueue) {
  return queue.consume((frame, expected) => {
    try {
      parseFrame(frame, expected, "reply");
      return "published";
    } catch {
      return "quarantined";
    }
  });
}

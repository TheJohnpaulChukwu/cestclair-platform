import { expect, test } from "vitest";
import { consumeNext } from "../../src/job-processing/result-consumer.service.js";
import { ids, result } from "../extraction/extraction-frame.fixtures.js";
test("consume validated replies without a database driver", async () => {
  const frame = new TextEncoder().encode(JSON.stringify(result));
  for (const attempt of [ids.attempt, "f".repeat(32)]) {
    const outcome = await consumeNext({
      async consume(decide) {
        return {
          job: ids.job,
          status: decide(frame, { ...ids, attempt }).status,
        };
      },
    });
    expect(outcome?.status).toBe(
      attempt === ids.attempt ? "published" : "quarantined",
    );
  }
});

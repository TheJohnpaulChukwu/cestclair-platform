import { appConfig } from "../../backend/src/config/app.config.js";
import { spawnSync } from "node:child_process";
import { expect, test } from "vitest";
import { parseFrame } from "../../backend/src/extraction/extraction.codec.js";
import {
  ids,
  job,
  result,
  error,
  encode,
  ok,
  bad,
} from "../../backend/tests/extraction/frames.js";
test("Python consumes TypeScript frames and produces replies for TypeScript", () => {
  const r = spawnSync(
    "uv",
    [
      "run",
      "--directory",
      "intelligence",
      "--locked",
      "--no-build",
      "python",
      "-B",
      "-m",
      "tests.messaging.extraction_peer",
    ],
    {
      env: { ...process.env, PYTHONPATH: "src" },
      input: encode({
        ids,
        ok,
        bad,
        maxFileBytes: appConfig.upload.maxFileBytes,
      }),
      encoding: "utf8",
      timeout: 10000,
    },
  );
  expect(r.status, r.stderr).toBe(0);
  const replies: string[] = JSON.parse(r.stdout);
  expect(
    replies.map((s) =>
      parseFrame(
        Buffer.from(s),
        ids,
        s.includes('"type":"job"') ? "job" : "reply",
      ),
    ),
  ).toEqual([job, result, error]);
});

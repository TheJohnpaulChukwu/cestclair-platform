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
  validExtractionFrames,
  invalidExtractionFrames,
} from "../../backend/tests/extraction/extraction-frame.fixtures.js";
test("Python consumes TypeScript frames and produces replies for TypeScript", () => {
  const pythonPeer = spawnSync(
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
        ok: validExtractionFrames,
        bad: invalidExtractionFrames,
        maxFileBytes: appConfig.upload.maxFileBytes,
      }),
      encoding: "utf8",
      timeout: 10000,
    },
  );
  expect(pythonPeer.status, pythonPeer.stderr).toBe(0);
  const replies: string[] = JSON.parse(pythonPeer.stdout);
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

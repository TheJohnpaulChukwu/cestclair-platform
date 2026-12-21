import { readFileSync } from "node:fs";
import {
  ids,
  job,
  error,
  validExtractionFrames,
  invalidExtractionFrames,
} from "./extraction-frame.fixtures.js";
import { expect, test } from "vitest";
import {
  parseFrame,
  encodeJob,
} from "../../src/extraction/extraction.codec.js";
import { wireSchema } from "../../src/extraction/extraction.contract.js";
import { originalExpiresAt } from "../../src/extraction/retention.policy.js";

test("shared wire schema is the checked-in contract", () => {
  expect(wireSchema).toEqual(
    JSON.parse(
      readFileSync("shared/schemas/extraction-v1.schema.json", "utf8"),
    ),
  );
});
test("TypeScript rejects malformed, oversized and misdirected frames", () => {
  for (const s of validExtractionFrames)
    expect(
      parseFrame(
        Buffer.from(s),
        ids,
        s.includes('"type":"job"') ? "job" : "reply",
      ),
    ).toEqual(JSON.parse(s));
  for (const s of invalidExtractionFrames)
    expect(
      () =>
        parseFrame(
          Buffer.from(s),
          ids,
          s.includes('"type":"job"') ? "job" : "reply",
        ),
      s.slice(0, 150),
    ).toThrow("invalid extraction frame");
  expect(() => parseFrame(Buffer.from([255]), ids, "reply")).toThrow(
    "invalid extraction frame",
  );
});
test("review can shorten but never extend the seven-day retention ceiling", () => {
  const intake = 1700000000000;
  expect(originalExpiresAt(intake)).toBe(intake + 604800000);
  expect(originalExpiresAt(intake, intake + 120)).toBe(intake + 120);
  expect(originalExpiresAt(intake, intake + 604800001)).toBe(
    intake + 604800000,
  );
  expect(() => originalExpiresAt(intake, intake - 1)).toThrow();
  expect(() => originalExpiresAt(Number.MAX_SAFE_INTEGER)).toThrow();
});

test("v1 rolling upgrade reads legacy output and writes the legacy input shape", () => {
  // Frozen consumer and producer examples independent of current schema construction.
  const oldError =
    '{"version":1,"job":"aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa","source":"bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb","attempt":"cccccccccccccccccccccccccccccccc","type":"error","code":"timeout"}';
  expect(parseFrame(Buffer.from(oldError), ids, "reply").type).toBe("error");
  const oldJob =
    '{"version":1,"job":"aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa","source":"bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb","attempt":"cccccccccccccccccccccccccccccccc","type":"job","storageKey":"dddddddddddddddddddddddddddddddd","format":"png"}';
  expect(Buffer.from(encodeJob(job, ids)).toString()).toBe(oldJob);
  expect(() => encodeJob(error, ids)).toThrow("invalid extraction frame");
  expect(() => parseFrame(Buffer.from(oldJob), ids, "reply")).toThrow(
    "invalid extraction frame",
  );
});

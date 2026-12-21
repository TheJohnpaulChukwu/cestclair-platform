import { randomUUID } from "node:crypto";
import { expect, test, vi } from "vitest";
import {
  uploadManifestSchema,
  calculateReservationBytes,
} from "../../src/document-intake/batch.contract.js";

// Smaller limits distinguish actual config use from matching hardcoded defaults.
vi.mock("../../src/config/app.config.js", async (load) => {
  const { appConfig } =
    await load<typeof import("../../src/config/app.config.js")>();
  return {
    appConfig: {
      ...appConfig,
      upload: {
        ...appConfig.upload,
        formats: ["pdf", "text"],
        maxFileBytes: 5,
        maxTextBytes: 2,
        maxFilesPerBatch: 2,
        maxBatchBytes: 6,
      },
    },
  };
});

test("intake honors the configured formats and individual and aggregate limits", () => {
  function reserve(format: string, ...sizes: number[]) {
    return calculateReservationBytes(
      uploadManifestSchema.parse({
        key: randomUUID(),
        slots: sizes.map((size) => ({ key: randomUUID(), format, size })),
      }),
    );
  }
  expect(reserve("pdf", 5, 1)).toBe(6);
  expect(reserve("text", 2)).toBe(2);
  expect(() => reserve("png", 1)).toThrow();
  expect(() => reserve("pdf", 6)).toThrow("size");
  expect(() => reserve("text", 3)).toThrow("size");
  expect(() => reserve("pdf", 5, 2)).toThrow("size");
  expect(() => reserve("pdf", 1, 1, 1)).toThrow("size");
});

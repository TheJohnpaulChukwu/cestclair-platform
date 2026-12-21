import { databaseConfig } from "../infrastructure/database/database.config.js";

const MiB = 1024 * 1024;

/** Application defaults only. Startup supplies the owner, origin and private connection details. */
export const appConfig = Object.freeze({
  database: databaseConfig,
  requestBodyBytes: 16 * 1024,
  upload: Object.freeze({
    cleanupIntervalMs: 60_000,
    formats: Object.freeze(["text", "png", "jpeg", "pdf"] as const),
    maxFileBytes: 12 * MiB,
    maxTextBytes: 64 * 1024,
    maxFilesPerBatch: 10,
    maxBatchBytes: 60 * MiB,
    maxBatchesPerOwner: 2,
    maxReservedBytesPerOwner: 120 * MiB,
    maxTransfersPerOwner: 2,
    timeoutMs: 60_000,
    multipartOverheadBytes: 8192,
    maxHeaderBytes: 4096,
    maxHeaderPairs: 16,
  }),
});

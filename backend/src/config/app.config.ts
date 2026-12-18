import { databaseConfig } from "../infrastructure/database/database.config.js";

/** Application defaults only. Startup supplies the owner, origin and private connection details. */
export const appConfig = Object.freeze({
  database: databaseConfig,
  requestBodyBytes: 16 * 1024,
  uploadTimeoutMs: 60_000,
});

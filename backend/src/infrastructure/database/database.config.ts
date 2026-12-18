/** One pool per trusted identity. Milliseconds throughout. Uploads can stream for 60 seconds. */
export const databaseConfig = Object.freeze({
  maxConnections: 4,
  checkoutMs: 500,
  idleMs: 10000,
  statementMs: 5000,
  transactionMs: 75000,
  ledgerDeadlineMs: 5000,
  ledgerStatementMs: 2000,
  ledgerLockMs: 500,
});

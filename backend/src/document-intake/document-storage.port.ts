/** Private source lifecycle. Only the intake service can finalize or delete bytes. */
export interface DocumentStorage {
  /** Finalize under a server-issued key or fail without publishing a partial file. */
  stage(
    key: string,
    bytes: AsyncIterable<Uint8Array>,
    maxBytes: number,
  ): Promise<{ size: number; digest: string }>;

  /** Remove a source idempotently. Propagate failures for cleanup retry. */
  remove(key: string): Promise<void>;
}

/** Only managed names in this owner's dedicated namespace can be swept. */
export interface IntakeStorage extends DocumentStorage {
  /** Read a bounded snapshot and match it against the owner-scoped receipt. */
  readVerified(
    key: string,
    size: number,
    digest: string,
  ): Promise<Buffer | null>;
  /** List complete sources separately from interrupted transfers. */
  completeKeys(): Promise<string[]>;
  /** Enumerate opaque keys, including interrupted writes. */
  keys(): Promise<string[]>;
}

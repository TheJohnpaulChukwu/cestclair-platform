import { appConfig } from "../config/app.config.js";
import { z } from "zod";
import { OperationRejectedError } from "../common/operation-rejected.error.js";

const { upload } = appConfig;
export const uploadSlotSchema = z.strictObject({
  key: z.uuid().toLowerCase(),
  format: z.enum(upload.formats),
  size: z.int().positive(),
  hint: z.enum(["card", "chequing", "savings", "unknown"]).optional(),
});
export type Slot = z.infer<typeof uploadSlotSchema>;
export const uploadManifestSchema = z.strictObject({
  key: z.uuid().toLowerCase(),
  slots: z.array(uploadSlotSchema).nonempty(),
});
export type Manifest = z.infer<typeof uploadManifestSchema>;

/** Reserve the entire declared batch before the first byte arrives. */
export function calculateReservationBytes(input: Manifest) {
  const keys = new Set([input.key]);
  let totalBytes = 0;
  for (const item of input.slots) {
    if (keys.has(item.key)) throw new OperationRejectedError("conflict");
    keys.add(item.key);
    totalBytes += item.size;
    if (
      item.size >
      (item.format === "text" ? upload.maxTextBytes : upload.maxFileBytes)
    )
      throw new OperationRejectedError("size");
  }
  if (
    input.slots.length > upload.maxFilesPerBatch ||
    totalBytes > upload.maxBatchBytes
  )
    throw new OperationRejectedError("size");
  return totalBytes;
}

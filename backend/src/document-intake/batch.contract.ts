import { appConfig } from "../config/app.config.js";
import { z } from "zod";
import { Refusal } from "../common/refusal.error.js";

const { upload } = appConfig;
export const slot = z.strictObject({
  key: z.uuid().toLowerCase(),
  format: z.enum(upload.formats),
  size: z.int().positive(),
  hint: z.enum(["card", "chequing", "savings", "unknown"]).optional(),
});
export type Slot = z.infer<typeof slot>;
export const manifest = z.strictObject({
  key: z.uuid().toLowerCase(),
  slots: z.array(slot).nonempty(),
});
export type Manifest = z.infer<typeof manifest>;

/** Reserve the entire declared batch before the first byte arrives. */
export function reservation(input: Manifest) {
  const keys = new Set([input.key]);
  let total = 0;
  for (const item of input.slots) {
    if (keys.has(item.key)) throw new Refusal("conflict");
    keys.add(item.key);
    total += item.size;
    if (
      item.size >
      (item.format === "text" ? upload.maxTextBytes : upload.maxFileBytes)
    )
      throw new Refusal("size");
  }
  if (
    input.slots.length > upload.maxFilesPerBatch ||
    total > upload.maxBatchBytes
  )
    throw new Refusal("size");
  return total;
}

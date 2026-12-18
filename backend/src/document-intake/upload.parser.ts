import { appConfig } from "../config/app.config.js";
import { Busboy, type BusboyFileStream } from "@fastify/busboy";
import type { FastifyRequest } from "fastify";
import { pipeline } from "node:stream/promises";
import { Refusal } from "../common/refusal.error.js";

import type { DocumentStorage } from "./document-storage.port.js";
import type { Slot } from "./batch.contract.js";

const { upload } = appConfig;
const kinds = {
  pdf: ["application/pdf", "255044462d"],
  jpeg: ["image/jpeg", "ffd8ff"],
  png: ["image/png", "89504e470d0a1a0a"],
  text: ["text/plain", ""],
} as const;

/** Count actual bytes in storage. Reject partial signatures even across chunks. */
async function* validated(file: BusboyFileStream, format: Slot["format"]) {
  const signature = Buffer.from(kinds[format][1], "hex");
  let prefix = Buffer.alloc(0);
  const text: Buffer[] = [];
  for await (const data of file.iterator({ destroyOnReturn: false })) {
    if (!Buffer.isBuffer(data)) throw new Refusal("invalid");
    if (format === "text") text.push(data);
    else if (prefix.length < signature.length)
      prefix = Buffer.concat([
        prefix,
        data.subarray(0, signature.length - prefix.length),
      ]);
    yield data;
  }
  if (file.truncated) throw new Refusal("size");
  if (!prefix.equals(signature)) throw new Refusal("invalid");
  if (format === "text") {
    const raw = Buffer.concat(text),
      value = raw.toString("utf8");
    if (
      !value.trim() ||
      value.includes("\0") ||
      value.startsWith("%PDF-") ||
      !Buffer.from(value).equals(raw)
    )
      throw new Refusal("invalid");
  }
}

/** Stream one file with backpressure. Wait for the final boundary before accepting it. */
export async function receive(
  req: FastifyRequest,
  slot: Slot,
  storage: DocumentStorage,
  key: string,
) {
  const type = req.headers["content-type"];
  if (!type?.toLowerCase().startsWith("multipart/form-data;"))
    throw new Refusal("invalid");
  const ceiling = slot.size + upload.multipartOverheadBytes;
  if (Number(req.headers["content-length"]) > ceiling)
    throw new Refusal("size");
  let parser;
  try {
    parser = new Busboy({
      headers: { "content-type": type },
      limits: {
        parts: 1,
        files: 1,
        fields: 0,
        fileSize: slot.size,
        headerSize: upload.maxHeaderBytes,
        headerPairs: upload.maxHeaderPairs,
      },
    });
  } catch {
    throw new Refusal("invalid");
  }
  let active: BusboyFileStream | undefined;
  let rejected = false;
  let failure: unknown;
  let writing: Promise<void> | undefined;
  let result: Awaited<ReturnType<DocumentStorage["stage"]>> | undefined;
  const reject = () => {
    rejected = true;
  };
  parser
    .on("partsLimit", reject)
    .on("fieldsLimit", reject)
    .on("filesLimit", reject);
  parser.on("file", (name, file, _filename, encoding, mime) => {
    // A truncated request may fail before the asynchronous file open finishes.
    active = file;
    file.on("error", reject);
    if (
      name !== "file" ||
      mime !== kinds[slot.format][0] ||
      !["binary", "7bit", "8bit"].includes(encoding)
    ) {
      reject();
      file.resume();
      return;
    }
    writing = storage.stage(key, validated(file, slot.format), slot.size).then(
      (value) => {
        result = value;
      },
      (error: unknown) => {
        failure = error;
        file.resume();
      },
    );
  });
  let total = 0;

  /** Include multipart overhead even if the sender omits Content-Length. */
  async function* bounded() {
    for await (const chunk of req.raw.iterator({ destroyOnReturn: false })) {
      total += chunk.length;
      if (total > ceiling) {
        req.raw.resume();
        break;
      }
      yield chunk;
    }
  }
  const timer = setTimeout(() => req.raw.destroy(), upload.timeoutMs);
  try {
    try {
      await pipeline(bounded(), parser);
    } catch {
      reject();
      active?.destroy();
    }
    await writing;
    if (total > ceiling) throw new Refusal("size");
    if (rejected) throw new Refusal("invalid");
    if (failure) throw failure;
    if (!result) throw new Refusal("invalid");
    return result;
  } finally {
    clearTimeout(timer);
  }
}

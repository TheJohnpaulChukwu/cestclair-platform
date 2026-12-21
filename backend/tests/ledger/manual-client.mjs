import process from "node:process";
// Synthetic client only. Persist intent before handing it to transport.
import { readFileSync, writeFileSync, existsSync, unlinkSync } from "node:fs";
import { join } from "node:path";
const pending = join(process.argv[2], "pending.json");
function handlePendingIntent(request) {
  if (existsSync(pending)) {
    const intent = JSON.parse(readFileSync(pending, "utf8"));
    if (request.resume) return intent;
    if (request.ack === intent.key) {
      unlinkSync(pending);
      return { saved: true };
    }
  } else if (request.send) {
    writeFileSync(pending, JSON.stringify(request.send), {
      flag: "wx",
      mode: 0o600,
      flush: true,
    });
    return request.send;
  }
  return { blocked: true };
}
if (process.send)
  process.on("message", (request) =>
    process.send(handlePendingIntent(request)),
  );
else
  process.stdout.write(
    JSON.stringify(handlePendingIntent(JSON.parse(readFileSync(0, "utf8")))),
  );

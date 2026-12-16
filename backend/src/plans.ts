import { claim } from "./operations.js";
import type pg from "pg";
import { change, current, type Plans } from "../../shared/contracts/plans.js";
import { Refusal, state } from "./posting.js";
export async function readPlans(
  db: pg.PoolClient,
  owner: string,
): Promise<Plans> {
  return (
    (
      await db.query(
        "select body from ledger.plans where owner=$1 order by rev desc limit 1",
        [owner],
      )
    ).rows[0]?.body ?? { rev: 0, profiles: [], defaults: [], months: {} }
  );
}
export async function savePlan(
  db: pg.PoolClient,
  owner: string,
  input: unknown,
) {
  const parsed = change.safeParse(input);
  if (!parsed.success) throw new Refusal("invalid");
  const c = parsed.data,
    { month, key } = c,
    intent = JSON.stringify(c);
  const { closed, l, r } = await state(db, owner, true);
  const old = (
    await db.query(
      "select rev,intent from ledger.plans where owner=$1 and operation=$2",
      [owner, key],
    )
  ).rows[0];
  if (old) {
    if (old.intent !== intent) throw new Refusal("conflict");
    return { rev: Number(old.rev) };
  }
  // Keep replay of receipts from the pre-basis protocol above this gate.
  if (c.action === "apply" || c.action === "assign") {
    if (!c.basis) throw new Refusal("invalid");
    if (c.basis.l !== l || c.basis.r !== r) throw new Refusal("conflict");
  }
  const p = await readPlans(db, owner);
  const replay = await claim(
    db,
    owner,
    key,
    "plan",
    intent,
    c.action === "open" && p.months[month] ? p.rev : undefined,
  );
  if (replay) return replay;
  if (p.rev !== c.rev) throw new Refusal("conflict");
  if (closed.includes(month)) throw new Refusal("closed");
  if (c.action === "goal") {
    const g = c.goal;
    if (
      Object.values(p.assignments ?? {}).some(
        (a) => a.date <= g.start && a.parts.some((b) => b.goal === g.id),
      )
    )
      throw new Refusal("invalid");
    p.goals = [...(p.goals ?? []).filter((v) => v.id !== g.id), g];
  } else if (c.action === "assign") {
    const row = (
      await db.query(
        "select effective::text as date,cents,kind from ledger.events where owner=$1 and id=$2",
        [owner, c.event],
      )
    ).rows[0];
    if (
      !row ||
      !["contribution", "withdrawal"].includes(row.kind) ||
      !row.date.startsWith(month) ||
      c.parts.reduce((sum, x) => sum + x.cents, 0) > Number(row.cents) ||
      c.parts.some(
        (x) =>
          !p.goals?.some(
            (g) => g.id === x.goal && g.start < row.date && !g.archived,
          ),
      )
    )
      throw new Refusal("invalid");
    const before = p.assignments?.[c.event]?.parts ?? [];
    const removed = before.filter(
      (part) => !c.parts.some((next) => part.goal === next.goal),
    );
    const release = c.release ?? [];
    if (
      removed.length !== release.length ||
      removed.some(
        (part) =>
          !release.includes(part.goal) ||
          !p.goals?.some((g) => g.id === part.goal && !g.archived),
      )
    )
      throw new Refusal("invalid");
    p.assignments ??= {};
    p.assignments[c.event] = {
      date: row.date,
      sign: row.kind === "withdrawal" ? -1 : 1,
      parts: c.parts,
    };
  } else if (c.action === "open") {
    if (p.months[month]) return { rev: p.rev };
    p.months[month] = current(p, month);
  } else if (c.action === "apply") p.months[month] = c.next;
  else {
    const value =
      c.action === "save" ? c.profile : p.profiles.find((v) => v.id === c.id);
    if (!value) throw new Refusal("invalid");
    const { kind, id } = value;
    const rest = p.profiles.filter((v) => v.id !== id);
    if (c.action === "retire") {
      if (current({ ...p, months: {} }, "9999-12")[kind].id === id)
        throw new Refusal("invalid");
      p.profiles = rest;
    } else {
      if (c.action === "save") {
        if (
          rest.some(
            (v) =>
              v.kind === kind &&
              v.name.toLowerCase() === value.name.toLowerCase(),
          ) ||
          p.profiles.some((v) => v.id === id && v.kind !== kind)
        )
          throw new Refusal("invalid");
        p.profiles = [...rest, value];
      }
      const prior = p.defaults.filter((d) => d.value.kind === kind);
      if (
        c.action === "default" ||
        !prior.length ||
        current({ ...p, months: {} }, month)[kind].id === id
      ) {
        p.defaults = p.defaults.filter(
          (d) => d.month !== month || d.value.kind !== kind,
        );
        p.defaults.push({ month, value });
      }
    }
  }
  await appendPlan(db, owner, p, key, intent);
  await db.query("update ledger.owners set r=r+1 where owner=$1", [owner]);
  return { rev: p.rev };
}

// A first-use snapshot shares the posting key and its single workspace increment.
// Its tagged intent cannot replay as a standalone plan command.
export async function appendPlan(
  db: pg.PoolClient,
  owner: string,
  p: Plans,
  key: string,
  intent: string,
) {
  p.rev++;
  await db.query("insert into ledger.plans values($1,$2,$3,$4,$5)", [
    owner,
    p.rev,
    key,
    intent,
    p,
  ]);
}

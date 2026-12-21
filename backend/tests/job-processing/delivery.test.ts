import { postgresResultQueue } from "../../src/job-processing/postgres-result-queue.adapter.js";
import { cancelDelivery } from "../../src/job-processing/job.repository.js";
import { consumeNext } from "../../src/job-processing/result-consumer.service.js";
import { randomUUID } from "node:crypto";
import type pg from "pg";
import { test, expect } from "vitest";
import {
  withIsolatedLedger,
  ownerId,
  otherOwnerId,
} from "../support/ledger-test-environment.js";
import { LedgerService } from "../../src/ledger/ledger.service.js";
import { manualTransactionCommandSchema } from "../../../shared/contracts/manual-transactions.js";
import { result } from "../extraction/extraction-frame.fixtures.js";
import { migrate } from "../../src/infrastructure/database/schema.migrations.js";

async function seed(admin: pg.Client) {
  const op = randomUUID(),
    batch = randomUUID(),
    slot = randomUUID(),
    job = randomUUID(),
    now = Date.now();
  await admin.query(
    "insert into ledger.operations(owner,operation,route) values($1,$2,'batch'),($1,$3,'document')",
    [ownerId, op, slot],
  );
  await admin.query(
    "insert into ledger.import_batches values($1,$2,$3,1,$4,$5,$6)",
    [
      ownerId,
      batch,
      op,
      { slots: [{ key: slot, format: "pdf", size: 1 }] },
      now,
      now + 604800000,
    ],
  );
  await admin.query(
    "insert into ledger.import_jobs(owner,batch,slot,job,storage_key,fingerprint,bytes,received) values($1,$2,$3,$4,$5,$6,1,$7)",
    [
      ownerId,
      batch,
      slot,
      job,
      randomUUID().replaceAll("-", ""),
      "b".repeat(64),
      now,
    ],
  );
  return job;
}
const grant = `create role manager login; grant usage on schema delivery to manager; grant execute on all functions in schema delivery to manager;
 insert into delivery.worker_owners values('manager','${ownerId}')`;
const claim = async (pool: pg.Pool) =>
  (await pool.query("select * from delivery.claim()")).rows;
const finish = async (
  pool: pg.Pool,
  job: string,
  attempt: string,
  reply: Buffer | null,
) =>
  (
    await pool.query("select delivery.finish($1,$2,$3) as accepted", [
      job,
      attempt,
      reply,
    ])
  ).rows[0].accepted;
test(
  "v10 receipt survives upgrade, only the live lease can finish and worker outage leaves manual entry usable",
  () =>
    withIsolatedLedger(async (admin, connect) => {
      await migrate(admin, 10);
      await admin.query("insert into ledger.owners(owner) values($1)", [
        ownerId,
      ]);
      const job = await seed(admin);
      await migrate(admin);
      await admin.query("reset role");
      await admin.query(grant);
      const worker = connect("manager"),
        web = connect();
      await expect(
        worker.query("select * from ledger.events"),
      ).rejects.toMatchObject({ code: "42501" });
      await expect(
        worker.query("select * from ledger.import_jobs"),
      ).rejects.toMatchObject({ code: "42501" });
      await expect(claim(web)).rejects.toMatchObject({ code: "42501" });
      const leases = (
        await Promise.all([claim(worker), claim(connect("manager"))])
      ).flat();
      expect(leases).toHaveLength(1);
      const first = leases[0];
      expect(first).toMatchObject({
        job,
        format: "pdf",
        receipt_owner: ownerId,
        expected_bytes: 1,
        fingerprint: "b".repeat(64),
      });
      const renew = async () =>
        (
          await worker.query("select delivery.renew($1,$2) ok", [
            job,
            first.attempt,
          ])
        ).rows[0].ok;
      expect(await renew()).toBe(true);
      const ledger = new LedgerService(web, ownerId);
      await ledger.submitTransactionCommand(
        manualTransactionCommandSchema.parse({
          action: "add",
          key: randomUUID(),
          date: "2026-12-01",
          merchant: "Sample",
          category: "Home",
          cents: 100,
          currency: "CAD",
        }),
      );
      expect((await ledger.getLedgerSnapshot()).total).toBe(100);
      await admin.query("update ledger.import_jobs set lease_until=0");
      expect(await renew()).toBe(false);
      expect(
        await finish(worker, job, first.attempt, Buffer.from("late")),
      ).toBe(false);
      const [second] = await claim(worker);
      expect(second.attempt).not.toBe(first.attempt);
      expect(
        await finish(worker, job, first.attempt, Buffer.from("late")),
      ).toBe(false);
      expect(await finish(worker, job, second.attempt, null)).toBe(true);
      expect(await claim(worker)).toEqual([]);
      await admin.query("update ledger.import_jobs set available_at=0");
      const [third] = await claim(worker);
      await admin.query("update ledger.import_jobs set deadline=0");
      expect(
        await finish(worker, job, third.attempt, Buffer.from("late")),
      ).toBe(false);
      expect(await claim(worker)).toEqual([]);
      expect(
        (await admin.query("select status from ledger.import_jobs")).rows,
      ).toEqual([{ status: "failed" }]);
    }, false),
  15000,
);

test(
  "cancellation and publication serialize, while invalid or expired replies cannot publish",
  () =>
    withIsolatedLedger(async (admin, connect) => {
      await admin.query(grant);
      const worker = connect("manager"),
        owner = connect(),
        stranger = connect(otherOwnerId);
      const start = async () => {
        const job = await seed(admin);
        const [lease] = await claim(worker);
        const frame = Buffer.from(
          JSON.stringify({
            ...result,
            job: job.replaceAll("-", ""),
            source: lease.source.replaceAll("-", ""),
            attempt: lease.attempt.replaceAll("-", ""),
          }),
        );
        return {
          job,
          send: (reply = frame) => finish(worker, job, lease.attempt, reply),
        };
      };
      const first = await start();
      expect(await cancelDelivery(stranger, first.job)).toBe(false);
      expect(await cancelDelivery(owner, first.job)).toBe(true);
      expect(await first.send()).toBe(false);
      const second = await start();
      expect(await second.send()).toBe(true);
      expect(await second.send()).toBe(false);
      expect(await cancelDelivery(owner, second.job)).toBe(true);
      expect(await consumeNext(postgresResultQueue(owner))).toBeNull();
      const third = await start();
      expect(await third.send()).toBe(true);
      expect(await consumeNext(postgresResultQueue(stranger))).toBeNull();
      expect(
        await Promise.all([
          consumeNext(postgresResultQueue(owner)),
          consumeNext(postgresResultQueue(owner)),
        ]),
      ).toEqual(
        expect.arrayContaining([null, { job: third.job, status: "published" }]),
      );
      expect(await cancelDelivery(owner, third.job)).toBe(false);
      expect(
        (
          await owner.query(
            "update ledger.import_jobs set status='queued' where job=$1",
            [third.job],
          )
        ).rowCount,
      ).toBe(0);
      const invalid = await start();
      await expect(invalid.send(Buffer.alloc(1048577))).rejects.toMatchObject({
        code: "23514",
      });
      expect(
        await invalid.send(
          Buffer.from(JSON.stringify({ ...result, version: 2 })),
        ),
      ).toBe(true);
      expect(await consumeNext(postgresResultQueue(owner))).toEqual({
        job: invalid.job,
        status: "quarantined",
      });
      const expired = await start();
      await expired.send();
      await admin.query(
        "update ledger.import_batches set created=0,expires=604800000",
      );
      expect(await consumeNext(postgresResultQueue(owner))).toEqual({
        job: expired.job,
        status: "failed",
      });
      expect(await consumeNext(postgresResultQueue(owner))).toBeNull();
      expect(
        (
          await owner.query(
            "select job from ledger.import_jobs where status='published'",
          )
        ).rows,
      ).toEqual([{ job: third.job }]);
    }),
  15000,
);

test(
  "a malformed manifest cannot block the next job or cause endless retries",
  () =>
    withIsolatedLedger(async (admin, connect) => {
      await admin.query(grant);
      const worker = connect("manager");
      const malformed = await seed(admin);
      await admin.query(
        `update ledger.import_batches set manifest='{"slots":false}'`,
      );
      await admin.query("update ledger.import_jobs set received=0");
      const valid = await seed(admin);
      for (let i = 1; i <= 3; i++) {
        const [lease] = await claim(worker);
        expect(lease.job).toBe(valid);
        expect(await finish(worker, valid, lease.attempt, null)).toBe(true);
        expect(await claim(worker)).toEqual([]);
        await admin.query("update ledger.import_jobs set available_at=0");
      }
      expect(await claim(worker)).toEqual([]);
      expect(
        (
          await admin.query(
            "select job,tries,status from ledger.import_jobs order by tries",
          )
        ).rows,
      ).toEqual([
        { job: malformed, tries: 0, status: "failed" },
        { job: valid, tries: 3, status: "failed" },
      ]);
    }),
  15000,
);

test(
  "competing cancellation and finish observe the first writer's commit in either order",
  () =>
    withIsolatedLedger(async (admin, connect) => {
      await admin.query(grant);
      const worker = connect("manager"),
        owner = connect();
      for (const cancelFirst of [true, false]) {
        const job = await seed(admin);
        const [lease] = await claim(worker);
        // Hold the job so both real requests queue in a known order before either wins.
        await admin.query("begin");
        await admin.query(
          "select job from ledger.import_jobs where job=$1 for update",
          [job],
        );
        const cancel = () => cancelDelivery(owner, job);
        const complete = () =>
          finish(worker, job, lease.attempt, Buffer.from("queued"));
        const blocked = async (count: number) =>
          expect
            .poll(
              async () => {
                await admin.query("select pg_stat_clear_snapshot()");
                return Number(
                  (
                    await admin.query(
                      "select count(*) n from pg_stat_activity where datname=current_database() and wait_event_type='Lock' and usename in ('manager',$1)",
                      [ownerId],
                    )
                  ).rows[0].n,
                );
              },
              { timeout: 3000 },
            )
            .toBe(count);
        const first = cancelFirst ? cancel() : complete();
        let second;
        try {
          await blocked(1);
          second = cancelFirst ? complete() : cancel();
          await blocked(2);
        } finally {
          await admin.query("commit");
        }
        expect(await first).toBe(true);
        expect(await second).toBe(!cancelFirst);
        expect(await consumeNext(postgresResultQueue(owner))).toBeNull();
      }
    }),
  15000,
);

test(
  "a restricted policy controls deadlines, heartbeat and retry exhaustion",
  () =>
    withIsolatedLedger(async (admin, connect) => {
      await admin.query(grant);
      const worker = connect("manager");
      await expect(
        worker.query("update delivery.policy set lease_ms=1"),
      ).rejects.toMatchObject({ code: "42501" });
      await expect(
        admin.query("update delivery.policy set heartbeat_ms=lease_ms"),
      ).rejects.toMatchObject({ code: "23514" });
      await expect(
        admin.query("update delivery.policy set retry_ms=array[-1]"),
      ).rejects.toMatchObject({ code: "23514" });
      await admin.query(
        "update delivery.policy set lease_ms=15000,heartbeat_ms=5000,attempt_ms=60000,retry_ms=array[7000]",
      );
      const job = await seed(admin);
      const [first] = await claim(worker);
      const timing = await admin.query(
        "select deadline-lease_until as gap,delivery.heartbeat_ms() as heartbeat from ledger.import_jobs",
      );
      expect(timing.rows).toEqual([{ gap: "45000", heartbeat: 5000 }]);
      await finish(worker, job, first.attempt, null);
      const retry = await admin.query(
        "select available_at between floor(extract(epoch from clock_timestamp())*1000)+5000 and floor(extract(epoch from clock_timestamp())*1000)+7000 as delayed from ledger.import_jobs",
      );
      expect(retry.rows[0].delayed).toBe(true);
      await admin.query("update ledger.import_jobs set available_at=0");
      const [last] = await claim(worker);
      await finish(worker, job, last.attempt, null);
      expect(
        (await admin.query("select status from ledger.import_jobs")).rows,
      ).toEqual([{ status: "failed" }]);
    }),
  15000,
);

test("a worker cannot claim, renew or settle outside its assigned owner", () =>
  withIsolatedLedger(async (admin, connect) => {
    const job = await seed(admin);
    await admin.query(grant);
    await admin.query(
      "create role outsider login; grant usage on schema delivery to outsider; grant execute on all functions in schema delivery to outsider",
    );
    const outsider = connect("outsider");
    expect(await claim(outsider)).toEqual([]);
    await admin.query(
      "insert into delivery.worker_owners values('outsider',$1)",
      [otherOwnerId],
    );
    expect(await claim(outsider)).toEqual([]);
    const [lease] = await claim(connect("manager"));
    expect(lease.job).toBe(job);
    expect(
      (
        await outsider.query("select delivery.renew($1,$2) as ok", [
          job,
          lease.attempt,
        ])
      ).rows,
    ).toEqual([{ ok: false }]);
    expect(await finish(outsider, job, lease.attempt, null)).toBe(false);
    await expect(
      outsider.query("select * from delivery.worker_owners"),
    ).rejects.toMatchObject({ code: "42501" });
  }));

test("draft and terminal state commit once together, even after a lost acknowledgement", () =>
  withIsolatedLedger(async (admin, connect) => {
    await admin.query(grant);
    const worker = connect("manager"),
      owner = connect(),
      stranger = connect(otherOwnerId);
    const job = await seed(admin);
    const [lease] = await claim(worker);
    const duplicateRows = [...result.rows, ...result.rows];
    const frame = Buffer.from(
      JSON.stringify({
        ...result,
        rows: duplicateRows,
        job: job.replaceAll("-", ""),
        source: lease.source.replaceAll("-", ""),
        attempt: lease.attempt.replaceAll("-", ""),
      }),
    );
    expect(await finish(worker, job, lease.attempt, frame)).toBe(true);
    await admin.query(`create function ledger.interrupt_publication() returns trigger language plpgsql as $$
 begin
 if (select jsonb_array_length(evidence->'rows') from ledger.import_drafts where slot=new.slot)=2 then
 raise exception 'interrupted after rows'; end if;
 return new; end $$;
 create trigger interrupt before update on ledger.import_jobs for each row execute function ledger.interrupt_publication()`);
    await expect(consumeNext(postgresResultQueue(owner))).rejects.toThrow(
      "interrupted after rows",
    );
    expect(
      (await owner.query("select * from ledger.import_drafts")).rows,
    ).toEqual([]);
    expect(
      (await owner.query("select status,reply from ledger.import_jobs")).rows,
    ).toEqual([{ status: "ready", reply: frame }]);
    await admin.query("drop trigger interrupt on ledger.import_jobs");
    await consumeNext(postgresResultQueue(owner));
    expect(await consumeNext(postgresResultQueue(connect()))).toBeNull();
    expect(
      (await owner.query("select evidence from ledger.import_drafts")).rows,
    ).toEqual([
      {
        evidence: {
          pages: 1,
          gaps: [],
          engine: result.engine,
          rows: duplicateRows,
        },
      },
    ]);
    expect(
      (await owner.query("select status,reply from ledger.import_jobs")).rows,
    ).toEqual([{ status: "published", reply: null }]);
    expect(
      (await stranger.query("select * from ledger.import_drafts")).rows,
    ).toEqual([]);
    await expect(
      worker.query("select * from ledger.import_drafts"),
    ).rejects.toMatchObject({ code: "42501" });
    expect((await owner.query("select * from ledger.events")).rows).toEqual([]);
  }));

test("terminal error is a safe failure with no evidence or queue residue", () =>
  withIsolatedLedger(async (admin, connect) => {
    await admin.query(grant);
    const job = await seed(admin),
      worker = connect("manager"),
      owner = connect();
    const [lease] = await claim(worker);
    const frame = {
      type: "error",
      version: 1,
      code: "no_rows",
      job: job.replaceAll("-", ""),
      source: lease.source.replaceAll("-", ""),
      attempt: lease.attempt.replaceAll("-", ""),
    };
    await finish(
      worker,
      job,
      lease.attempt,
      Buffer.from(JSON.stringify(frame)),
    );
    expect(await consumeNext(postgresResultQueue(owner))).toEqual({
      job,
      status: "failed",
    });
    expect(
      (await owner.query("select reply,failure_code from ledger.import_jobs"))
        .rows,
    ).toEqual([{ reply: null, failure_code: "no_rows" }]);
    expect(
      (await owner.query("select * from ledger.import_drafts")).rows,
    ).toEqual([]);
  }));

test("upgrade retains v13 validated results, strips old replies and leaves ready work intact", () =>
  withIsolatedLedger(async (admin) => {
    await migrate(admin, 13);
    await admin.query("insert into ledger.owners(owner) values($1)", [ownerId]);
    for (const [status, reply] of [
      ["published", Buffer.from(JSON.stringify(result))],
      [
        "published",
        Buffer.from(JSON.stringify({ type: "error", code: "encrypted" })),
      ],
      ["quarantined", Buffer.from([255])],
      ["ready", Buffer.from("pending")],
    ] as const) {
      const job = await seed(admin);
      await admin.query(
        "update ledger.import_jobs set status=$2,reply=$3 where job=$1",
        [job, status, reply],
      );
    }
    await migrate(admin);
    expect(
      (await admin.query("select evidence from ledger.import_drafts")).rows,
    ).toEqual([
      {
        evidence: {
          pages: 1,
          gaps: [],
          engine: result.engine,
          rows: result.rows,
        },
      },
    ]);
    expect(
      (
        await admin.query(
          "select status from ledger.import_jobs where reply is not null",
        )
      ).rows,
    ).toEqual([{ status: "ready" }]);
    expect(
      (
        await admin.query(
          "select failure_code from ledger.import_jobs where status='failed'",
        )
      ).rows,
    ).toEqual([{ failure_code: "encrypted" }]);
  }, false));

import { URL } from "node:url";
import console from "node:console";
import { test, before, after, describe } from "node:test";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { chromium } from "playwright-core";
import process from "node:process";
import { createInterface } from "node:readline";
import assert from "node:assert/strict";

// Assign by registration order so parameterized journeys also run exactly once.
const selection = process.env.JOURNEY_SHARD ?? "1/1";
if (!/^[1-9]\d*\/[1-9]\d*$/.test(selection))
  throw Error("Invalid journey shard");
const [shard, count] = selection.split("/").map(Number);
if (!Number.isSafeInteger(count) || shard > count)
  throw Error("Invalid journey shard");
const concurrency = process.env.JOURNEY_CONCURRENCY ?? "1";
if (!["1", "2"].includes(concurrency))
  throw Error("Invalid journey concurrency");
const selected = [];
let registered = 0;
let browser;
before(async () => {
  browser = await chromium.launch({ channel: "chrome" });
});
after(async () => {
  await browser?.close();
});
const click = (p, name) => p.getByRole("button", { name, exact: true }).click();
function journey(name, work) {
  const assigned = (registered % count) + 1;
  registered += 1;
  if (assigned !== shard) return;
  selected.push({ name, work });
}

function registerJourney({ name, work }) {
  test(name, { timeout: 40000 }, async (t) => {
    const server = spawn(
      process.execPath,
      ["dist/rehearsal/integration/e2e/rehearsal.js"],
      { stdio: ["ignore", "pipe", "inherit"] },
    );
    const exit = once(server, "exit");
    const pages = [];
    t.after(async () => {
      try {
        await Promise.all(pages.map((p) => p.context().close()));
      } finally {
        server.kill();
        await exit;
      }
    });
    const [line] = await Promise.race([
      once(createInterface({ input: server.stdout }), "line"),
      exit.then(() => {
        throw Error("Launcher exited");
      }),
    ]);
    const [, , url, pw] = line.split(" ");
    assert.match(url, /^https:\/\/127\.0\.0\.1:\d+$/);
    async function open() {
      const p = await (
        await browser.newContext({ ignoreHTTPSErrors: true })
      ).newPage();
      pages.push(p);
      p.setDefaultTimeout(7000);
      await p.goto(url);
      await p.locator("input[type=password]").fill(pw);
      await p.keyboard.press("Enter");
      await p.locator(".vista").waitFor();
      return p;
    }
    await work(await open(), open, url, pw);
  });
}
async function add(p, merchant = "Fixture", value = "27.32") {
  await click(p, "Transactions");
  for (const [k, v] of Object.entries({
    merchant,
    category: "Dining",
    amount: value,
  }))
    await p.locator(".add [name=" + k + "]").fill(v);
}
const submit = (p) => click(p, "Add entry");
async function preview(p, i, v) {
  await click(p, "Budget");
  await click(p, "Adjust budget this month");
  if (i === 0) await p.getByLabel("Category", { exact: true }).first().fill(v);
  else await p.getByLabel("Monthly CAD").nth(i).fill(v);
  await click(p, "Preview adjustments");
}
journey(
  "rename keeps one allowance in preview, approval and drill-through",
  async (p) => {
    await preview(p, 0, "Housing");
    const impact = await p.getByText(/^After ·/).textContent();
    await click(p, "Approve this month only");
    await p.getByText("Saved.", { exact: true }).first().waitFor();
    await p.reload();
    await p.locator(".vista").waitFor();
    assert.match(impact, /1,200\.00 projected/);
    const home = p.locator(".category").filter({ hasText: "Housing" });
    assert.match(await home.textContent(), /1,600\.00 of/);
    await home.locator("summary").click();
    await home.getByText(/Lakeview/).waitFor();
  },
);
journey("stale impact needs a second review", async (p, open) => {
  const b = await open();
  await preview(p, 2, "400");
  await p.getByText(/^After .*1,150/).waitFor();
  await add(b, "Surprise", "800");
  await submit(b);
  await b.getByText("Surprise", { exact: false }).first().waitFor();
  const response = p.waitForResponse((r) => r.url().endsWith("/plans"));
  await click(p, "Approve this month only");
  assert.equal((await response).status(), 409);
  await p.getByText(/^After .*600\.00/).waitFor();
  await click(p, "Review updated preview");
  await click(p, "Approve this month only");
  await p.getByText("Saved.", { exact: true }).first().waitFor();
});
journey(
  "offline logout survives reconnect, Back and reload",
  async (p, open, url) => {
    const b = await open();
    await p.context().setOffline(true);
    await click(p, "Sign out");
    await p
      .getByText(/unconfirmed|unavailable|pending/i)
      .first()
      .waitFor();
    await p.context().setOffline(false);
    await p.reload();
    await p.locator("input[type=password], .vista").first().waitFor();
    assert.equal(await p.locator(".vista").count(), 0);
    await p.goto("about:blank");
    await p.goBack();
    await p.locator("input[type=password]").waitFor();
    assert.equal((await p.request.get(url + "/api/v1/session")).status(), 401);
    await b.reload();
    await b.locator(".vista").waitFor();
  },
);
journey(
  "lost acknowledgement clears just the recovered add, permits deliberate repeat",
  async (p) => {
    await add(p);
    let drop = true;
    await p.route("**/api/v1/transactions", async (route) => {
      if (!drop || route.request().method() !== "POST") return route.continue();
      drop = false;
      assert.equal((await route.fetch()).status(), 200);
      await route.abort();
    });
    await submit(p);
    await p
      .getByText("Saved entry recovered.", { exact: true })
      .first()
      .waitFor();
    assert.equal(await p.locator(".add [name=merchant]").inputValue(), "");
    await submit(p);
    assert.equal(
      await p.locator("article").filter({ hasText: "Fixture" }).count(),
      1,
    );
    await add(p);
    await submit(p);
    await p.locator("article").filter({ hasText: "Fixture" }).nth(1).waitFor();
  },
);
journey(
  "dirty category survives another session and needs resolution",
  async (p, open) => {
    const b = await open();
    const input = (x) => x.getByLabel("Category for Juniper Table");
    await click(p, "Transactions");
    await click(b, "Transactions");
    await input(p).fill("Trip draft");
    await input(b).fill("Fuel");
    await input(b).press("Enter");
    await b.getByText("Saved", { exact: true }).first().waitFor();
    await click(p, "Refresh");
    await p.getByText(/Server.*Fuel/).waitFor();
    assert.equal(await input(p).inputValue(), "Trip draft");
    await click(p, "Keep my draft");
    await input(p).press("Enter");
    await p.getByText("Saved", { exact: true }).first().waitFor();
    await p.reload();
    await click(p, "Transactions");
    assert.equal(await input(p).inputValue(), "Trip draft");
  },
);
journey(
  "unfinished entry keeps the complete date across month changes",
  async (p) => {
    await add(p, "Lodging", "16.00");
    const date = p.locator(".add [name=date]");
    await date.fill("2026-12-23");
    await p.getByLabel("Month", { exact: true }).fill("2027-01");
    await p.getByLabel("Month", { exact: true }).fill("2026-12");
    assert.equal(await date.inputValue(), "2026-12-23");
    assert.equal(await p.locator(".add [name=amount]").inputValue(), "16.00");
  },
);
journey("paired repayment refusal explains why", async (p) => {
  await add(p, "Mirror", "200");
  await p.locator(".add select").first().selectOption("repayment");
  await p.locator("[name=account]").selectOption("card");
  await p.locator("[name=related]").selectOption({ index: 1 });
  await submit(p);
  await p.getByText(/matched counterpart/).click();
  await p.locator("dialog [name=amount]").fill("199");
  await p.locator("[name=reason]").fill("Test");
  await click(p, "Confirm");
  await p
    .locator("dialog")
    .getByText(/matched repayment/i)
    .first()
    .waitFor();
});
journey(
  "sign-out hides the workspace in sibling tabs before confirmation",
  async (p, open, url) => {
    const sibling = await p.context().newPage();
    sibling.setDefaultTimeout(7000);
    await sibling.goto(url);
    await sibling.locator(".vista").waitFor();
    await p.context().setOffline(true);
    await click(p, "Sign out");
    await sibling.locator(".vista").waitFor({ state: "detached" });
    await p.context().setOffline(false);
    await p.locator("input[type=password]").waitFor();
    await sibling.reload();
    await sibling.locator("input[type=password]").waitFor();
  },
);
journey(
  "pending revocation survives a browser process restart",
  async (p, open, url, pw) => {
    const fs = await import("node:fs/promises");
    const dir = await fs.mkdtemp("/tmp/cc-profile-");
    const launch = () =>
      chromium.launchPersistentContext(dir, {
        channel: "chrome",
        ignoreHTTPSErrors: true,
      });
    let context;
    try {
      context = await launch();
      const a = await context.newPage();
      a.setDefaultTimeout(7000);
      await a.goto(url);
      await a.locator("[name=password]").fill(pw);
      await a.keyboard.press("Enter");
      await a.locator(".vista").waitFor();
      await context.setOffline(true);
      await click(a, "Sign out");
      await a.getByText("Sign-out pending").waitFor();
      await context.close();
      context = await launch();
      const b = await context.newPage();
      b.setDefaultTimeout(7000);
      const reads = [];
      b.on("request", (r) => {
        if (r.url().endsWith("/transactions")) reads.push(r.method());
      });
      await b.goto(url);
      await b.locator("[name=password]").waitFor();
      assert.deepEqual(reads, []);
      assert.equal(
        (await b.request.get(url + "/api/v1/session")).status(),
        401,
      );
      await b.locator("[name=password]").fill(pw);
      await b.keyboard.press("Enter");
      await b.locator(".vista").waitFor();
    } finally {
      await context?.close();
      await fs.rm(dir, { recursive: true, force: true });
    }
  },
);
journey("a failed delivery keeps the exact draft for retry", async (p) => {
  await add(p, "Retry", "30.19");
  let drop = true;
  await p.route("**/api/v1/transactions", (r) => {
    if (drop && r.request().method() === "POST") {
      drop = false;
      return r.abort();
    }
    return r.continue();
  });
  await submit(p);
  await p
    .getByText(/entry was not saved/)
    .first()
    .waitFor();
  assert.equal(await p.locator(".add [name=amount]").inputValue(), "30.19");
  await submit(p);
  await p.locator("article").filter({ hasText: "Retry" }).waitFor();
});
journey(
  "refresh does not replace an amount correction with another revision",
  async (p, open) => {
    const b = await open();
    for (const x of [p, b]) await click(x, "Transactions");
    await p.getByRole("button", { name: /Juniper Table/ }).click();
    await p.locator("dialog [name=amount]").fill("149");
    await b.getByLabel("Category for Juniper Table").fill("Lunch");
    await b.getByLabel("Category for Juniper Table").press("Enter");
    await b.getByText("Saved", { exact: true }).first().waitFor();
    await p.evaluate(() =>
      globalThis.dispatchEvent(new globalThis.Event("focus")),
    );
    await p
      .locator("dialog")
      .getByText(/changed during editing/i)
      .waitFor();
    assert.equal(await p.locator("dialog [name=amount]").inputValue(), "149");
    assert.ok(await p.getByRole("button", { name: "Confirm" }).isDisabled());
  },
);
journey(
  "a selected repayment cannot silently become unlinked after refresh",
  async (p, open) => {
    const b = await open();
    for (const x of [p, b]) {
      await add(x, "Linked", "200");
      await x.locator(".add select").first().selectOption("repayment");
      await x.locator("[name=account]").selectOption("card");
      await x.locator("[name=related]").selectOption({ index: 1 });
    }
    await submit(b);
    await b.getByText(/matched counterpart/).waitFor();
    await click(p, "Refresh");
    await p.getByText(/matched counterpart/).waitFor();
    if (await p.getByRole("button", { name: "Add entry" }).isEnabled()) {
      const response = p.waitForResponse(
        (r) =>
          r.url().endsWith("transactions") && r.request().method() === "POST",
      );
      await submit(p);
      assert.fail("unlinked save status " + (await response).status());
    }
  },
);
journey(
  "December rehearsal across two themes, four screens, keyboard and magnified layouts",
  async (p) => {
    let samples = 0;
    for (const [width, height, zoom = 1] of [
      [320, 568],
      [390, 844],
      [568, 320],
      [768, 1024],
      [1024, 768],
      [1440, 900],
      [720, 450, 2],
    ]) {
      await p.setViewportSize({ width, height });
      await p.evaluate((z) => {
        globalThis.document.documentElement.style.zoom = String(z);
      }, zoom);
      for (const theme of ["Dark", "Light"]) {
        for (const page of ["Overview", "Transactions", "Budget", "Goals"]) {
          await click(p, page);
          const size = await p.evaluate(() => [
            globalThis.document.documentElement.scrollWidth,
            globalThis.innerWidth,
          ]);
          assert.ok(
            size[0] <= size[1],
            JSON.stringify({ page, theme, width, height, zoom, size }),
          );
          samples++;
        }
        await click(p, theme);
      }
    }
    assert.equal(samples, 56);
    await click(p, "Overview");
    await p.getByText("$1,240.00", { exact: true }).waitFor();
    await p.locator(".metrics summary").nth(1).focus();
    await p.keyboard.press("Enter");
    await p.keyboard.press("Tab");
    await p.keyboard.press("Enter");
    await p.locator("dialog[open]").waitFor();
    await p.keyboard.press("Escape");
    assert.ok(await p.locator(".metrics button:focus").count());
  },
);
journey(
  "plan replacement invalidates an older preview even without a new purchase",
  async (p, open) => {
    const b = await open();
    await preview(p, 2, "400");
    await preview(b, 2, "350.01");
    await click(b, "Approve this month only");
    await b.getByText("Saved.", { exact: true }).first().waitFor();
    const response = p.waitForResponse((r) => r.url().endsWith("/plans"));
    await click(p, "Approve this month only");
    assert.equal((await response).status(), 409);
    await p
      .getByText(/Financial inputs changed/)
      .first()
      .waitFor();
    await p.reload();
    await click(p, "Budget");
    await p
      .getByText(/350\.01/)
      .first()
      .waitFor();
  },
);
journey(
  "unconfirmed write stays blocked through a failed lookup and recovers after reload",
  async (p) => {
    await add(p, "Recover", "2.79");
    await p.route("**/api/v1/operations/*/resolve", (route) => route.abort());
    await p.route("**/api/v1/transactions", async (route) => {
      if (route.request().method() !== "POST") return route.continue();
      assert.equal((await route.fetch()).status(), 200);
      await route.abort();
    });
    const interrupted = p.waitForEvent("requestfailed", (r) =>
      r.url().endsWith("/resolve"),
    );
    await submit(p);
    await interrupted;
    const key = await p.evaluate(() =>
      globalThis.localStorage.getItem("cc.operation"),
    );
    assert.ok(key);
    await p
      .getByText(/Save unconfirmed/)
      .first()
      .waitFor();
    assert.ok(await p.getByRole("button", { name: "Add entry" }).isDisabled());
    await p.unrouteAll({ behavior: "wait" });
    const recovered = p.waitForResponse((r) =>
      r.url().endsWith("/" + key + "/resolve"),
    );
    await p.reload();
    assert.deepEqual(await (await recovered).json(), { committed: true });
    await p.waitForFunction(
      () => !globalThis.localStorage.getItem("cc.operation"),
    );
    await p
      .getByText("Saved entry recovered.", { exact: true })
      .first()
      .waitFor();
    await click(p, "Transactions");
    assert.equal(
      await p.locator("article").filter({ hasText: "Recover" }).count(),
      1,
    );
  },
);
journey(
  "an external profile change leaves the unfinished allowance visible",
  async (p, open) => {
    const b = await open();
    await click(p, "Budget");
    await click(p, "Adjust budget this month");
    await p.getByLabel("Monthly CAD").first().fill("1599");
    await preview(b, 2, "400");
    await click(b, "Approve this month only");
    await b.getByText("Saved.", { exact: true }).first().waitFor();
    await click(p, "Refresh");
    await p.getByText(/unsaved plan/i).waitFor();
    assert.equal(
      await p.getByLabel("Monthly CAD").first().inputValue(),
      "1599",
    );
    assert.ok(
      await p.getByRole("button", { name: "Preview adjustments" }).isDisabled(),
    );
    await click(p, "Discard draft and reload");
    await p
      .getByText(/400\.00/)
      .first()
      .waitFor();
  },
);
journey(
  "goal splits remain visible but cannot be applied after a competing plan update",
  async (p, open) => {
    const b = await open();
    await click(p, "Goals");
    await p
      .locator("summary")
      .filter({ hasText: /contribution/ })
      .click();
    await p.getByLabel("House fund CAD").fill("710");
    await preview(b, 2, "400");
    await click(b, "Approve this month only");
    await b.getByText("Saved.", { exact: true }).first().waitFor();
    await click(p, "Refresh");
    await p.getByText(/unsaved plan/i).waitFor();
    assert.equal(await p.getByLabel("House fund CAD").inputValue(), "710");
    assert.ok(await p.getByRole("button", { name: "Save split" }).isDisabled());
    await click(p, "Discard draft and reload");
    await p
      .locator("summary")
      .filter({ hasText: /contribution/ })
      .click();
    assert.equal(await p.getByLabel("House fund CAD").inputValue(), "750.00");
  },
);

async function snapshot(p) {
  const res = await p.request.get(
    new URL("/api/v1/transactions", p.url()).href,
  );
  assert.equal(res.status(), 200);
  return res.json();
}
const field = (p, name) => p.locator(".add [name=" + name + "]");
async function selectPayment(p, original, account = "card") {
  await add(p, "Second observation", "200");
  await field(p, "kind").selectOption("repayment");
  await field(p, "account").selectOption(account);
  await field(p, "date").fill("2026-12-10");
  await field(p, "related").selectOption(original);
}
async function contest(a, open) {
  const b = await open(),
    initial = await snapshot(a);
  const original = initial.rows.find((r) => r.kind === "repayment").id;
  await selectPayment(a, original);
  await selectPayment(b, original);
  await submit(b);
  await b.getByText(/matched counterpart/).waitFor();
  await click(a, "Refresh");
  await a.getByText(/matched counterpart/).waitFor();
  assert.ok(await a.getByRole("button", { name: "Add entry" }).isDisabled());
  const matched = await snapshot(a);
  assert.equal(matched.l, initial.l + 1);
  assert.equal(matched.rows.filter((x) => x.related === original).length, 1);
  return { original, matched };
}
for (const [name, value] of [
  ["merchant", "Updated store"],
  ["amount", "200.00"],
]) {
  journey(
    "contested payment persists after editing " + name,
    async (p, open) => {
      const { original, matched } = await contest(p, open);
      await field(p, name).fill(value);
      const selection = await field(p, "related").inputValue();
      const enabled = await p
        .getByRole("button", { name: "Add entry" })
        .isEnabled();
      if (enabled) {
        const posted = p.waitForResponse(
          (r) =>
            r.url().endsWith("/transactions") &&
            r.request().method() === "POST",
        );
        await submit(p);
        assert.equal((await posted).status(), 200);
      }
      await p.reload();
      await p.locator(".vista").waitFor();
      const v = await snapshot(p);
      const result = {
        selectionHeld: selection === original,
        enabled,
        debt: v.debtChange,
        spent: v.total,
        observations: v.rows.filter((x) => x.kind === "repayment").length,
        writes: v.l - matched.l,
      };
      console.info("payment result", name, JSON.stringify(result));
      assert.deepEqual(result, {
        selectionHeld: true,
        enabled: false,
        debt: 33000,
        spent: 236000,
        observations: 2,
        writes: 0,
      });
      assert.deepEqual(v, matched);
    },
  );
}
journey(
  "conflict survives editing, navigation and keyboard or direct submission until cancellation",
  async (p, open) => {
    const { original, matched } = await contest(p, open);
    const posts = [];
    p.on("request", (r) => {
      if (r.method() === "POST" && r.url().endsWith("/transactions"))
        posts.push(r.postDataJSON());
    });
    async function held() {
      assert.equal(await field(p, "related").inputValue(), original);
      assert.ok(
        await p.getByRole("button", { name: "Add entry" }).isDisabled(),
      );
      await p
        .getByRole("alert")
        .filter({ hasText: /matched/ })
        .waitFor();
    }
    for (const [k, v] of [
      ["date", "2026-12-11"],
      ["category", "Transfer"],
      ["account", "savings"],
      ["merchant", "Changed"],
      ["amount", "200.00"],
    ]) {
      if (k === "account") await field(p, k).selectOption(v);
      else await field(p, k).fill(v);
      await held();
    }
    assert.ok(await field(p, "kind").isDisabled());
    await field(p, "amount").press("Enter");
    await p.locator(".add").evaluate((f) => f.requestSubmit());
    for (let i = 0; i < 2; i++) {
      await click(p, "Refresh");
      await held();
    }
    await p.evaluate(() =>
      globalThis.dispatchEvent(new globalThis.Event("focus")),
    );
    await click(p, "Overview");
    await click(p, "Transactions");
    await held();
    await p.getByLabel("Month", { exact: true }).fill("2027-01");
    await p.getByLabel("Month", { exact: true }).fill("2026-12");
    await held();
    await field(p, "merchant").fill("Another edit");
    await held();
    assert.equal(posts.length, 0);
    const v = await snapshot(p);
    assert.equal(v.l, matched.l);
    assert.deepEqual(v.rows, matched.rows);
    assert.deepEqual([v.debtChange, v.total], [33000, 236000]);
    await click(p, "Cancel selection");
    assert.equal(await field(p, "related").inputValue(), "");
    assert.ok(await p.getByRole("button", { name: "Add entry" }).isDisabled());
    await field(p, "kind").selectOption("income");
    await field(p, "kind").selectOption("repayment");
    assert.ok(await p.getByRole("button", { name: "Add entry" }).isDisabled());
    await field(p, "account").selectOption("card");
    await field(p, "related").selectOption("independent");
    await submit(p);
    await p.getByText("Saved", { exact: true }).first().waitFor();
    assert.equal(posts.length, 1);
    assert.equal(posts[0].payment, "independent");
    assert.equal(posts[0].related, undefined);
    await p.reload();
    await p.locator(".vista").waitFor();
    const deliberate = await snapshot(p);
    assert.deepEqual(
      [deliberate.debtChange, deliberate.total, deliberate.l],
      [13000, 236000, matched.l + 1],
    );
  },
);
journey(
  "card first, competing match, explicit reselection and dropped reply",
  async (p, open) => {
    const b = await open();
    for (const name of ["Card A", "Card B"]) {
      await add(b, name, "200");
      await field(b, "kind").selectOption("repayment");
      await field(b, "account").selectOption("card");
      await field(b, "related").selectOption("independent");
      await submit(b);
      await b.locator("article").filter({ hasText: name }).waitFor();
      await b.locator(".add [name=merchant]:enabled").waitFor();
    }
    const v = await snapshot(b);
    const id = (name) => v.rows.find((r) => r.merchant === name).id;
    await click(p, "Refresh");
    for (const x of [p, b]) await selectPayment(x, id("Card A"), "chequing");
    await submit(b);
    await b.getByText(/matched counterpart/).waitFor();
    await click(p, "Refresh");
    await p.getByText(/matched counterpart/).waitFor();
    await field(p, "amount").fill("200.00");
    assert.equal(await field(p, "related").inputValue(), id("Card A"));
    await click(p, "Cancel selection");
    await field(p, "related").selectOption(id("Card B"));
    let saves = 0;
    await p.route("**/api/v1/transactions", async (r) => {
      if (r.request().method() !== "POST") return r.continue();
      saves++;
      assert.equal((await r.fetch()).status(), 200);
      await r.abort();
    });
    await submit(p);
    await p
      .getByText("Saved entry recovered.", { exact: true })
      .first()
      .waitFor();
    await submit(p);
    await p.reload();
    await p.locator(".vista").waitFor();
    assert.equal(saves, 1);
    const final = await snapshot(p);
    assert.equal(final.l, v.l + 2);
    assert.equal(final.debtChange, v.debtChange);
    assert.equal(final.total, 236000);
    for (const label of ["Card A", "Card B"]) {
      const legs = final.rows.filter((r) => r.related === id(label));
      assert.equal(legs.length, 1);
      assert.equal(legs[0].history.length, 1);
    }
  },
);
journey(
  "a refund selection survives ordinary edits and must be cancelled before switching type",
  async (p) => {
    await add(p, "Refund", "40");
    await field(p, "kind").selectOption("refund");
    const r = (await snapshot(p)).rows.find((x) => x.kind === "purchase");
    await field(p, "related").selectOption(r.id);
    await field(p, "merchant").fill("Return");
    assert.ok(await field(p, "kind").isDisabled());
    await click(p, "Budget");
    await click(p, "Transactions");
    assert.equal(await field(p, "related").inputValue(), r.id);
    await click(p, "Cancel selection");
    await field(p, "kind").selectOption("repayment");
    assert.ok(await p.getByRole("button", { name: "Add entry" }).isDisabled());
  },
);
journey(
  "a blank assigned amount is not an instruction to release savings",
  async (p) => {
    await click(p, "Goals");
    await p
      .locator("summary")
      .filter({ hasText: /contribution/ })
      .click();
    const v = await snapshot(p);
    await p.getByLabel("House fund CAD").fill("");
    await click(p, "Save split");
    await p
      .getByText(/enter zero/i)
      .first()
      .waitFor();
    assert.deepEqual(await snapshot(p), v);
    await p.getByLabel("House fund CAD").fill("0");
    await click(p, "Save split");
    await p.getByText("Saved.", { exact: true }).first().waitFor();
    const after = await snapshot(p),
      event = v.rows.find((r) => r.kind === "contribution");
    assert.deepEqual(after.plans.assignments[event.id].parts, []);
    assert.equal(after.savings, v.savings);
    assert.equal(after.l, v.l);
  },
);

for (const refreshFirst of [false, true])
  journey(
    "linked refund with " +
      (refreshFirst ? "refresh" : "stale keyboard submission") +
      " requires renewed consent",
    async (p, open) => {
      const b = await open();
      const original = (await snapshot(p)).rows.find(
        (r) => r.merchant === "Juniper Table",
      );
      await add(p, "Return", "150");
      await field(p, "kind").selectOption("refund");
      await field(p, "account").selectOption("card");
      await field(p, "date").fill("2026-12-10");
      await field(p, "related").selectOption(original.id);
      await click(p, "Overview");
      await click(p, "Transactions");
      await click(b, "Transactions");
      await b.getByRole("button", { name: /Juniper Table/ }).click();
      await b.locator("dialog [name=amount]").fill("125");
      await b.locator("dialog [name=reason]").fill("receipt");
      await click(b, "Confirm");
      await b.getByText("Saved", { exact: true }).first().waitFor();
      const before = await snapshot(b);
      assert.deepEqual(
        [before.l, before.r, before.total, before.debtChange],
        [12, 17, 233500, 30500],
      );
      const posts = [];
      p.on("request", (r) => {
        if (r.method() === "POST" && r.url().endsWith("/transactions"))
          posts.push(r.postDataJSON());
      });
      if (refreshFirst) await click(p, "Refresh");
      else {
        const reply = p.waitForResponse(
          (r) =>
            r.request().method() === "POST" &&
            r.url().endsWith("/transactions"),
        );
        await field(p, "amount").press("Enter");
        const status = (await reply).status();
        await b.reload();
        await b.locator(".vista").waitFor();
        const saved = await snapshot(b);
        console.info(
          "refund attempt",
          status,
          saved.l,
          saved.r,
          saved.total,
          saved.debtChange,
        );
        assert.equal(status, 409);
        assert.equal(posts[0].relatedRev, original.rev);
      }
      const alert = p
        .locator(".add [role=alert]")
        .filter({ hasText: /record changed/i });
      await alert.waitFor();
      assert.equal(await field(p, "amount").inputValue(), "150");
      assert.equal(await field(p, "merchant").inputValue(), "Return");
      await field(p, "merchant").fill("Return edited");
      await click(p, "Refresh");
      await click(p, "Overview");
      await click(p, "Transactions");
      assert.deepEqual(await snapshot(b), before);
      const opened = p.waitForResponse(
        (r) => r.url().endsWith("/plans") && r.request().method() === "POST",
      );
      await p.getByLabel("Month", { exact: true }).fill("2027-01");
      assert.equal((await opened).status(), 200);
      const january = await snapshot(b);
      assert.deepEqual(january.rows, before.rows);
      assert.equal(january.r, before.r + 1);
      await p.getByLabel("Month", { exact: true }).fill("2026-12");
      await alert.waitFor();
      assert.equal(await field(p, "related").inputValue(), original.id);
      assert.equal(await field(p, "merchant").inputValue(), "Return edited");
      assert.ok(
        await p.getByRole("button", { name: "Add entry" }).isDisabled(),
      );
      await field(p, "amount").press("Enter");
      await p.locator(".add").evaluate((f) => f.requestSubmit());
      assert.deepEqual(await snapshot(b), january);
      assert.equal(posts.length, refreshFirst ? 0 : 1);
      await click(p, "Cancel selection");
      await field(p, "related").selectOption(original.id);
      await p.route("**/api/v1/transactions", async (r) => {
        if (r.request().method() !== "POST") return r.continue();
        assert.equal((await r.fetch()).status(), 200);
        await r.abort();
      });
      await submit(p);
      await p
        .getByText("Saved entry recovered.", { exact: true })
        .first()
        .waitFor();
      await submit(p);
      await p.reload();
      await p.locator(".vista").waitFor();
      const final = await snapshot(p);
      assert.deepEqual(final, await snapshot(b));
      assert.deepEqual(
        [final.l, final.r, final.total, final.debtChange],
        [13, 19, 218500, 15500],
      );
      assert.equal(
        final.rows.filter((r) => r.related === original.id).length,
        1,
      );
      assert.equal(posts.length, refreshFirst ? 1 : 2);
      assert.equal(posts.at(-1).relatedRev, original.rev + 1);
    },
  );

async function approveLines(p) {
  await click(p, "Preview adjustments");
  await click(p, "Approve this month only");
  await p.getByText("Saved.", { exact: true }).first().waitFor();
}
const january = "2027-01",
  december = "2026-12";
const changeMonth = (p, m) => p.getByLabel("Month", { exact: true }).fill(m);
const planReply = (p) =>
  p.waitForResponse(
    (r) => r.url().endsWith("/plans") && r.request().method() === "POST",
  );
async function replaceGroceries(b) {
  await click(b, "Refresh");
  await click(b, "Budget");
  await click(b, "Adjust budget this month");
  await click(b, "Add line");
  await b.locator('.editor input[value="Groceries"]').fill("Market");
  await b.locator(".editor .line input").nth(12).fill("Groceries");
  await approveLines(b);
}
for (const refresh of [true, false])
  journey(
    "effective category survives cross-month " +
      (refresh ? "refresh" : "retry"),
    async (p, open) => {
      const b = await open();
      const opened = planReply(p);
      await changeMonth(p, january);
      await opened;
      await add(p, "Cross", "100");
      await field(p, "category").fill("Groceries");
      await field(p, "date").fill("2026-12-04");
      await replaceGroceries(b);
      const before = await snapshot(b);
      if (refresh) await click(p, "Refresh");
      else {
        const response = p.waitForResponse(
          (r) =>
            r.url().endsWith("/transactions") &&
            r.request().method() === "POST",
        );
        await submit(p);
        assert.equal((await response).status(), 409);
      }
      await p.locator(".add [role=alert]").waitFor({ timeout: 2500 });
      await field(p, "amount").fill("100.00");
      await click(p, "Overview");
      await click(p, "Transactions");
      await field(p, "amount").press("Enter");
      await p.locator(".add").evaluate((f) => f.requestSubmit());
      assert.ok(
        await p.getByRole("button", { name: "Add entry" }).isDisabled(),
      );
      assert.deepEqual(await snapshot(b), before);
      await field(p, "category").fill("Market");
      assert.ok(
        await p.getByRole("button", { name: "Add entry" }).isDisabled(),
      );
      await p.getByRole("button", { name: /^Use Market/ }).click();
      await submit(p);
      await p.getByText("Saved", { exact: true }).first().waitFor();
      await p.reload();
      await p.locator(".vista").waitFor();
      const v = await snapshot(p);
      assert.equal(
        v.rows.find((r) => r.merchant === "Cross").categoryId,
        before.plans.months[december].budget.lines[1].id,
      );
      assert.equal(v.total, 246000);
      assert.match(await p.locator("body").innerText(), /1,200\.00/);
    },
  );
for (const existing of [true, false])
  journey(
    "unchanged category protects " +
      (existing ? "retired identity" : "unassigned entry"),
    async (p) => {
      if (!existing) {
        await add(p, "Tickets", "200");
        await field(p, "category").fill("Concerts");
        await submit(p);
        await p.getByText("Saved", { exact: true }).first().waitFor();
      }
      await click(p, "Budget");
      await click(p, "Adjust budget this month");
      if (existing)
        await p
          .locator(".editor .line")
          .nth(1)
          .getByRole("button", { name: "Remove" })
          .click();
      await click(p, "Add line");
      const last = p.locator(".editor .line").nth(existing ? 5 : 6);
      await last
        .locator("input")
        .nth(0)
        .fill(existing ? "Groceries" : "Concerts");
      await last
        .locator("input")
        .nth(1)
        .fill(existing ? "700" : "300");
      await approveLines(p);
      const before = await snapshot(p);
      await click(p, "Transactions");
      const row = p
        .locator("article")
        .filter({ hasText: existing ? /Grove Foods.*purchase/ : "Tickets" });
      assert.ok(
        await row
          .getByRole("button", { name: "Save", exact: true })
          .isDisabled(),
      );
      await row.locator("input").press("Enter");
      const save = row.getByRole("button", { name: "Save", exact: true });
      assert.ok(await save.isDisabled());
      assert.deepEqual(await snapshot(p), before);
      await row.locator("input").fill(existing ? " GROCERIES " : "Concerts ");
      assert.ok(await save.isDisabled());
      await row.getByRole("button", { name: /Assign to/ }).click();
      await save.click();
      await p.getByText("Saved", { exact: true }).first().waitFor();
      await p.reload();
      await p.locator(".vista").waitFor();
      const v = await snapshot(p);
      assert.equal(
        v.rows.find(
          (r) =>
            r.merchant === (existing ? "Grove Foods" : "Tickets") &&
            r.kind === "purchase",
        ).categoryId,
        before.plans.months[december].budget.lines.at(-1).id,
      );
    },
  );
journey(
  "effective month is initialized on posting and failed open retries on refresh",
  async (p) => {
    await add(p, "Future", "100");
    await field(p, "date").fill("2027-01-17");
    await submit(p);
    await p.getByText("Saved", { exact: true }).first().waitFor();
    const after = await snapshot(p);
    assert.deepEqual(after.plans.months[january], after.plans.months[december]);
    await p.route("**/plans", (r) => r.abort(), { times: 1 });
    await changeMonth(p, "2027-02");
    await p
      .getByText(/Connection unavailable/)
      .first()
      .waitFor();
    const opened = planReply(p);
    await click(p, "Refresh");
    await opened;
    assert.ok((await snapshot(p)).plans.months["2027-02"]);
  },
);
journey(
  "month opening resumes after navigating during a delayed posting",
  async (p) => {
    await add(p, "Lunch", "95");
    let release;
    const hold = new Promise((done) => {
      release = done;
    });
    await p.route("**/transactions", async (route) => {
      if (route.request().method() !== "POST") return route.continue();
      const response = await route.fetch();
      await hold;
      await route.fulfill({ response });
    });
    const opened = planReply(p);
    await submit(p);
    await changeMonth(p, january);
    release();
    await opened;
    const after = await snapshot(p);
    assert.ok(after.plans.months[january]);
    assert.equal(
      after.rows.find((r) => r.merchant === "Lunch").date,
      "2026-12-01",
    );
  },
);
journey(
  "a future plan replacement requires the new identity before a backdated refund can post",
  async (p) => {
    await click(p, "Budget");
    await click(p, "Adjust budget this month");
    await p
      .locator(".editor .line")
      .nth(2)
      .getByRole("button", { name: "Remove" })
      .click();
    await click(p, "Add line");
    await p.locator(".editor .line input").nth(10).fill("Dining");
    await p.locator(".editor .line input").nth(11).fill("350");
    await approveLines(p);
    const opened = planReply(p);
    await changeMonth(p, january);
    await opened;
    await add(p, "Cross refund", "25");
    await field(p, "kind").selectOption("refund");
    await field(p, "date").fill("2026-12-15");
    await p.locator(".add [role=alert]").waitFor();
    assert.ok(await p.getByRole("button", { name: "Add entry" }).isDisabled());
    await p.getByRole("button", { name: /Use Dining/ }).click();
    await submit(p);
    await p.getByText("Saved", { exact: true }).first().waitFor();
    const v = await snapshot(p);
    const refund = v.rows.find((r) => r.merchant === "Cross refund");
    assert.equal(
      refund.categoryId,
      v.plans.months[december].budget.lines.at(-1).id,
    );
    assert.notEqual(
      refund.categoryId,
      v.plans.months[january].budget.lines[2].id,
    );
  },
);

for (const [kind, cross, refresh, choice, expected] of [
  ["purchase", false, false, "Keep Market", 1200],
  ["purchase", false, true, "Use Groceries", 1100],
  ["purchase", true, false, "Use Transit", 1200],
  ["purchase", true, true, "Keep unassigned", 1100],
  ["refund", false, false, "Keep Market", 1200],
  ["refund", false, true, "Use Groceries", 1200],
  ["refund", true, false, "Keep unassigned", 1200],
  ["refund", true, true, "Use Transit", 1200],
])
  journey(
    "draft conflict stays blocked through text reversal · " +
      kind +
      " " +
      choice +
      " " +
      (refresh ? "refresh" : "retry"),
    async (p, open) => {
      const b = await open();
      if (cross) {
        const opened = planReply(p);
        await changeMonth(p, january);
        await opened;
      }
      await add(p, "Review test", "100");
      await field(p, "kind").selectOption(kind);
      const input = field(p, "category");
      await input.fill("Groceries");
      await field(p, "date").fill("2026-12-04");
      await replaceGroceries(b);
      const before = await snapshot(b);
      const writes = [];
      p.on("request", (r) => {
        if (r.method() === "POST" && r.url().endsWith("/transactions"))
          writes.push(r.postDataJSON());
      });
      if (refresh) await click(p, "Refresh");
      else {
        const reply = p.waitForResponse(
          (r) =>
            r.request().method() === "POST" &&
            r.url().endsWith("/transactions"),
        );
        await submit(p);
        assert.equal((await reply).status(), 409);
      }
      const keep = p.getByRole("button", { name: "Keep Market" });
      await keep.waitFor();
      const blocked = async () => {
        const disabled = await p
          .getByRole("button", { name: "Add entry" })
          .isDisabled();
        await input.press("Enter");
        await p.locator(".add").evaluate((f) => f.requestSubmit());
        assert.ok(
          disabled,
          "category text did not explicitly resolve the conflict",
        );
        assert.ok(await keep.isVisible());
        assert.equal(writes.length, refresh ? 0 : 1);
      };
      await input.press("End");
      await input.press("Space");
      await input.press("Backspace");
      assert.equal(await input.inputValue(), "Groceries");
      await blocked();
      for (const value of [
        " Groceries",
        "Groceries ",
        "GROCERIES",
        "Groceriesx",
        "Groceries",
        "",
      ]) {
        await input.fill(value);
        await blocked();
      }
      // Simulate a paste input event without touching the system clipboard.
      await input.evaluate((el) => {
        const setter = Object.getOwnPropertyDescriptor(
          globalThis.HTMLInputElement.prototype,
          "value",
        ).set;
        setter.call(el, "Groceries");
        el.dispatchEvent(
          new globalThis.InputEvent("input", {
            bubbles: true,
            inputType: "insertFromPaste",
            data: "Groceries",
          }),
        );
      });
      assert.equal(await input.inputValue(), "Groceries");
      await blocked();
      if (cross) {
        // The old plan still exists in January. Moving the date back to it
        // must not quietly release a previously contested decision.
        await field(p, "date").fill("2027-01-04");
        assert.ok(
          await p.getByRole("button", { name: "Add entry" }).isDisabled(),
        );
        await field(p, "date").fill("2026-12-04");
      }
      await input.press("End");
      await input.press("x");
      await input.press("Backspace");
      await field(p, "merchant").fill("Review test edited");
      await click(p, "Refresh");
      await click(p, "Overview");
      await click(p, "Transactions");
      if (cross) {
        await changeMonth(p, december);
        await changeMonth(p, january);
      }
      await blocked();
      if (choice === "Use Transit") await input.fill("Transit");
      if (choice === "Keep unassigned") await input.fill("Books");
      await blocked();
      await b.reload();
      await b.locator(".vista").waitFor();
      assert.deepEqual(await snapshot(b), before);
      await p.getByRole("button", { name: new RegExp("^" + choice) }).click();
      await p.route("**/api/v1/transactions", async (r) => {
        if (r.request().method() !== "POST") return r.continue();
        const reply = await r.fetch();
        assert.equal(reply.status(), 200);
        const replay = await r.fetch();
        assert.deepEqual(await replay.json(), await reply.json());
        await r.abort();
      });
      await submit(p);
      await p
        .getByText("Saved entry recovered.", { exact: true })
        .first()
        .waitFor();
      await submit(p);
      await p.reload();
      await p.locator(".vista").waitFor();
      const v = await snapshot(p),
        lines = before.plans.months[december].budget.lines;
      assert.deepEqual(v, await snapshot(b));
      assert.equal(writes.length, refresh ? 1 : 2);
      const name =
        choice === "Keep unassigned" ? "Books" : choice.split(" ")[1];
      const saved = v.rows.filter((r) => r.merchant === "Review test edited");
      assert.equal(saved.length, 1);
      assert.equal(saved[0].category, name);
      assert.equal(
        saved[0].categoryId,
        lines.find((l) => l.name === name)?.id ?? null,
      );
      assert.deepEqual(
        [v.l, v.r, v.total],
        [before.l + 1, before.r + 1, kind === "refund" ? 226000 : 246000],
      );
      assert.equal(
        await p
          .locator("summary")
          .filter({ hasText: "Forecast surplus" })
          .locator("strong")
          .textContent(),
        "$" + expected.toLocaleString("en-CA") + ".00",
      );
      if (choice === "Keep Market")
        assert.match(
          await p.locator("body").innerText(),
          kind === "refund" ? /Market · \$280\.00/ : /Market · \$480\.00/,
        );
    },
  );

if (registered < count) throw Error("More shards than journeys");

describe(
  "Isolated Chrome journeys",
  { concurrency: Number(concurrency) },
  () => {
    for (const entry of selected) registerJourney(entry);
  },
);

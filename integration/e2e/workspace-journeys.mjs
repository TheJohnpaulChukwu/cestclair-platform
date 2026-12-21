import { Buffer } from "node:buffer";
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
const click = (browserPage, name) =>
  browserPage.getByRole("button", { name, exact: true }).click();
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
      [
        "dist/rehearsal/integration/e2e/rehearsal.js",
        ...(name.startsWith("documents ·")
          ? [
              name.includes("unreadable")
                ? "--synthetic-results"
                : "--synthetic-intake",
            ]
          : []),
      ],
      { stdio: ["ignore", "pipe", "inherit"] },
    );
    const exit = once(server, "exit");
    const pages = [];
    t.after(async () => {
      try {
        await Promise.all(
          pages.map((browserPage) => browserPage.context().close()),
        );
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
    const [, , url, fixturePassword] = line.split(" ");
    assert.match(url, /^https:\/\/127\.0\.0\.1:\d+$/);
    async function open() {
      const browserPage = await (
        await browser.newContext({ ignoreHTTPSErrors: true })
      ).newPage();
      pages.push(browserPage);
      browserPage.setDefaultTimeout(7000);
      await browserPage.goto(url);
      await browserPage.locator("input[type=password]").fill(fixturePassword);
      await browserPage.keyboard.press("Enter");
      await browserPage.locator(".vista").waitFor();
      return browserPage;
    }
    await work(await open(), open, url, fixturePassword);
  });
}
async function fillTransactionForm(
  browserPage,
  merchant = "Fixture",
  value = "27.32",
) {
  await click(browserPage, "Transactions");
  for (const [fieldName, fieldValue] of Object.entries({
    merchant,
    category: "Dining",
    amount: value,
  }))
    await browserPage.locator(".add [name=" + fieldName + "]").fill(fieldValue);
}
const submitTransactionForm = (browserPage) => click(browserPage, "Add entry");
async function previewMonthlyBudgetAdjustment(
  browserPage,
  fieldIndex,
  fieldValue,
) {
  await click(browserPage, "Budget");
  await click(browserPage, "Adjust budget this month");
  if (fieldIndex === 0)
    await browserPage
      .getByLabel("Category", { exact: true })
      .first()
      .fill(fieldValue);
  else
    await browserPage
      .getByLabel("Monthly CAD")
      .nth(fieldIndex)
      .fill(fieldValue);
  await click(browserPage, "Preview adjustments");
}
journey(
  "rename keeps one allowance in preview, approval and drill-through",
  async (browserPage) => {
    await previewMonthlyBudgetAdjustment(browserPage, 0, "Housing");
    const impact = await browserPage.getByText(/^After ·/).textContent();
    await click(browserPage, "Approve this month only");
    await browserPage.getByText("Saved.", { exact: true }).first().waitFor();
    await browserPage.reload();
    await browserPage.locator(".vista").waitFor();
    assert.match(impact, /1,200\.00 projected/);
    const home = browserPage
      .locator(".category")
      .filter({ hasText: "Housing" });
    assert.match(await home.textContent(), /1,600\.00 of/);
    await home.locator("summary").click();
    await home.getByText(/Lakeview/).waitFor();
  },
);
journey("stale impact needs a second review", async (browserPage, open) => {
  const secondPage = await open();
  await previewMonthlyBudgetAdjustment(browserPage, 2, "400");
  await browserPage.getByText(/^After .*1,150/).waitFor();
  await fillTransactionForm(secondPage, "Surprise", "800");
  await submitTransactionForm(secondPage);
  await secondPage.getByText("Surprise", { exact: false }).first().waitFor();
  const response = browserPage.waitForResponse((r) =>
    r.url().endsWith("/plans"),
  );
  await click(browserPage, "Approve this month only");
  assert.equal((await response).status(), 409);
  await browserPage.getByText(/^After .*600\.00/).waitFor();
  await click(browserPage, "Review updated preview");
  await click(browserPage, "Approve this month only");
  await browserPage.getByText("Saved.", { exact: true }).first().waitFor();
});
journey(
  "offline logout survives reconnect, Back and reload",
  async (browserPage, open, url) => {
    const secondPage = await open();
    await browserPage.context().setOffline(true);
    await click(browserPage, "Sign out");
    await browserPage
      .getByText(/unconfirmed|unavailable|pending/i)
      .first()
      .waitFor();
    await browserPage.context().setOffline(false);
    await browserPage.reload();
    await browserPage.locator("input[type=password], .vista").first().waitFor();
    assert.equal(await browserPage.locator(".vista").count(), 0);
    await browserPage.goto("about:blank");
    await browserPage.goBack();
    await browserPage.locator("input[type=password]").waitFor();
    assert.equal(
      (await browserPage.request.get(url + "/api/v1/session")).status(),
      401,
    );
    await secondPage.reload();
    await secondPage.locator(".vista").waitFor();
  },
);
journey(
  "lost acknowledgement clears just the recovered add, permits deliberate repeat",
  async (browserPage) => {
    await fillTransactionForm(browserPage);
    let drop = true;
    await browserPage.route("**/api/v1/transactions", async (route) => {
      if (!drop || route.request().method() !== "POST") return route.continue();
      drop = false;
      assert.equal((await route.fetch()).status(), 200);
      await route.abort();
    });
    await submitTransactionForm(browserPage);
    await browserPage
      .getByText("Saved entry recovered.", { exact: true })
      .first()
      .waitFor();
    assert.equal(
      await browserPage.locator(".add [name=merchant]").inputValue(),
      "",
    );
    await submitTransactionForm(browserPage);
    assert.equal(
      await browserPage
        .locator("article")
        .filter({ hasText: "Fixture" })
        .count(),
      1,
    );
    await fillTransactionForm(browserPage);
    await submitTransactionForm(browserPage);
    await browserPage
      .locator("article")
      .filter({ hasText: "Fixture" })
      .nth(1)
      .waitFor();
  },
);
journey(
  "dirty category survives another session and needs resolution",
  async (browserPage, open) => {
    const secondPage = await open();
    const input = (x) => x.getByLabel("Category for Juniper Table");
    await click(browserPage, "Transactions");
    await click(secondPage, "Transactions");
    await input(browserPage).fill("Trip draft");
    await input(secondPage).fill("Fuel");
    await input(secondPage).press("Enter");
    await secondPage.getByText("Saved", { exact: true }).first().waitFor();
    await click(browserPage, "Refresh");
    await browserPage.getByText(/Server.*Fuel/).waitFor();
    assert.equal(await input(browserPage).inputValue(), "Trip draft");
    await click(browserPage, "Keep my draft");
    await input(browserPage).press("Enter");
    await browserPage.getByText("Saved", { exact: true }).first().waitFor();
    await browserPage.reload();
    await click(browserPage, "Transactions");
    assert.equal(await input(browserPage).inputValue(), "Trip draft");
  },
);
journey(
  "unfinished entry keeps the complete date across month changes",
  async (browserPage) => {
    await fillTransactionForm(browserPage, "Lodging", "16.00");
    const date = browserPage.locator(".add [name=date]");
    await date.fill("2026-12-23");
    await browserPage.getByLabel("Month", { exact: true }).fill("2027-01");
    await browserPage.getByLabel("Month", { exact: true }).fill("2026-12");
    assert.equal(await date.inputValue(), "2026-12-23");
    assert.equal(
      await browserPage.locator(".add [name=amount]").inputValue(),
      "16.00",
    );
  },
);
journey("paired repayment refusal explains why", async (browserPage) => {
  await fillTransactionForm(browserPage, "Mirror", "200");
  await browserPage.locator(".add select").first().selectOption("repayment");
  await browserPage.locator("[name=account]").selectOption("card");
  await browserPage.locator("[name=related]").selectOption({ index: 1 });
  await submitTransactionForm(browserPage);
  await browserPage.getByText(/matched counterpart/).click();
  await browserPage.locator("dialog [name=amount]").fill("199");
  await browserPage.locator("[name=reason]").fill("Test");
  await click(browserPage, "Confirm");
  await browserPage
    .locator("dialog")
    .getByText(/matched repayment/i)
    .first()
    .waitFor();
});
journey(
  "sign-out hides the workspace in sibling tabs before confirmation",
  async (browserPage, open, url) => {
    const sibling = await browserPage.context().newPage();
    sibling.setDefaultTimeout(7000);
    await sibling.goto(url);
    await sibling.locator(".vista").waitFor();
    await browserPage.context().setOffline(true);
    await click(browserPage, "Sign out");
    await sibling.locator(".vista").waitFor({ state: "detached" });
    await browserPage.context().setOffline(false);
    await browserPage.locator("input[type=password]").waitFor();
    await sibling.reload();
    await sibling.locator("input[type=password]").waitFor();
  },
);
journey(
  "pending revocation survives a browser process restart",
  async (browserPage, open, url, fixturePassword) => {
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
      const firstPage = await context.newPage();
      firstPage.setDefaultTimeout(7000);
      await firstPage.goto(url);
      await firstPage.locator("[name=password]").fill(fixturePassword);
      await firstPage.keyboard.press("Enter");
      await firstPage.locator(".vista").waitFor();
      await context.setOffline(true);
      await click(firstPage, "Sign out");
      await firstPage.getByText("Sign-out pending").waitFor();
      await context.close();
      context = await launch();
      const secondPage = await context.newPage();
      secondPage.setDefaultTimeout(7000);
      const reads = [];
      secondPage.on("request", (r) => {
        if (r.url().endsWith("/transactions")) reads.push(r.method());
      });
      await secondPage.goto(url);
      await secondPage.locator("[name=password]").waitFor();
      assert.deepEqual(reads, []);
      assert.equal(
        (await secondPage.request.get(url + "/api/v1/session")).status(),
        401,
      );
      await secondPage.locator("[name=password]").fill(fixturePassword);
      await secondPage.keyboard.press("Enter");
      await secondPage.locator(".vista").waitFor();
    } finally {
      await context?.close();
      await fs.rm(dir, { recursive: true, force: true });
    }
  },
);
journey(
  "a failed delivery keeps the exact draft for retry",
  async (browserPage) => {
    await fillTransactionForm(browserPage, "Retry", "30.19");
    let drop = true;
    await browserPage.route("**/api/v1/transactions", (r) => {
      if (drop && r.request().method() === "POST") {
        drop = false;
        return r.abort();
      }
      return r.continue();
    });
    await submitTransactionForm(browserPage);
    await browserPage
      .getByText(/entry was not saved/)
      .first()
      .waitFor();
    assert.equal(
      await browserPage.locator(".add [name=amount]").inputValue(),
      "30.19",
    );
    await submitTransactionForm(browserPage);
    await browserPage.locator("article").filter({ hasText: "Retry" }).waitFor();
  },
);
journey(
  "refresh does not replace an amount correction with another revision",
  async (browserPage, open) => {
    const secondPage = await open();
    for (const x of [browserPage, secondPage]) await click(x, "Transactions");
    await browserPage.getByRole("button", { name: /Juniper Table/ }).click();
    await browserPage.locator("dialog [name=amount]").fill("149");
    await secondPage.getByLabel("Category for Juniper Table").fill("Lunch");
    await secondPage.getByLabel("Category for Juniper Table").press("Enter");
    await secondPage.getByText("Saved", { exact: true }).first().waitFor();
    await browserPage.evaluate(() =>
      globalThis.dispatchEvent(new globalThis.Event("focus")),
    );
    await browserPage
      .locator("dialog")
      .getByText(/changed during editing/i)
      .waitFor();
    assert.equal(
      await browserPage.locator("dialog [name=amount]").inputValue(),
      "149",
    );
    assert.ok(
      await browserPage.getByRole("button", { name: "Confirm" }).isDisabled(),
    );
  },
);
journey(
  "a selected repayment cannot silently become unlinked after refresh",
  async (browserPage, open) => {
    const secondPage = await open();
    for (const x of [browserPage, secondPage]) {
      await fillTransactionForm(x, "Linked", "200");
      await x.locator(".add select").first().selectOption("repayment");
      await x.locator("[name=account]").selectOption("card");
      await x.locator("[name=related]").selectOption({ index: 1 });
    }
    await submitTransactionForm(secondPage);
    await secondPage.getByText(/matched counterpart/).waitFor();
    await click(browserPage, "Refresh");
    await browserPage.getByText(/matched counterpart/).waitFor();
    if (
      await browserPage.getByRole("button", { name: "Add entry" }).isEnabled()
    ) {
      const response = browserPage.waitForResponse(
        (r) =>
          r.url().endsWith("transactions") && r.request().method() === "POST",
      );
      await submitTransactionForm(browserPage);
      assert.fail("unlinked save status " + (await response).status());
    }
  },
);
journey(
  "December rehearsal across two themes, four screens, keyboard and magnified layouts",
  async (browserPage) => {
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
      await browserPage.setViewportSize({ width, height });
      await browserPage.evaluate((z) => {
        globalThis.document.documentElement.style.zoom = String(z);
      }, zoom);
      for (const theme of ["Dark", "Light"]) {
        for (const page of ["Overview", "Transactions", "Budget", "Goals"]) {
          await click(browserPage, page);
          const size = await browserPage.evaluate(() => [
            globalThis.document.documentElement.scrollWidth,
            globalThis.innerWidth,
          ]);
          assert.ok(
            size[0] <= size[1],
            JSON.stringify({ page, theme, width, height, zoom, size }),
          );
          samples++;
        }
        await click(browserPage, theme);
      }
    }
    assert.equal(samples, 56);
    await click(browserPage, "Overview");
    await browserPage.getByText("$1,240.00", { exact: true }).waitFor();
    await browserPage.locator(".metrics summary").nth(1).focus();
    await browserPage.keyboard.press("Enter");
    await browserPage.keyboard.press("Tab");
    await browserPage.keyboard.press("Enter");
    await browserPage.locator("dialog[open]").waitFor();
    await browserPage.keyboard.press("Escape");
    assert.ok(await browserPage.locator(".metrics button:focus").count());
  },
);
journey(
  "plan replacement invalidates an older preview even without a new purchase",
  async (browserPage, open) => {
    const secondPage = await open();
    await previewMonthlyBudgetAdjustment(browserPage, 2, "400");
    await previewMonthlyBudgetAdjustment(secondPage, 2, "350.01");
    await click(secondPage, "Approve this month only");
    await secondPage.getByText("Saved.", { exact: true }).first().waitFor();
    const response = browserPage.waitForResponse((r) =>
      r.url().endsWith("/plans"),
    );
    await click(browserPage, "Approve this month only");
    assert.equal((await response).status(), 409);
    await browserPage
      .getByText(/Financial inputs changed/)
      .first()
      .waitFor();
    await browserPage.reload();
    await click(browserPage, "Budget");
    await browserPage
      .getByText(/350\.01/)
      .first()
      .waitFor();
  },
);
journey(
  "unconfirmed write stays blocked through a failed lookup and recovers after reload",
  async (browserPage) => {
    await fillTransactionForm(browserPage, "Recover", "2.79");
    await browserPage.route("**/api/v1/operations/*/resolve", (route) =>
      route.abort(),
    );
    await browserPage.route("**/api/v1/transactions", async (route) => {
      if (route.request().method() !== "POST") return route.continue();
      assert.equal((await route.fetch()).status(), 200);
      await route.abort();
    });
    const interrupted = browserPage.waitForEvent("requestfailed", (r) =>
      r.url().endsWith("/resolve"),
    );
    await submitTransactionForm(browserPage);
    await interrupted;
    const key = await browserPage.evaluate(() =>
      globalThis.localStorage.getItem("cc.operation"),
    );
    assert.ok(key);
    await browserPage
      .getByText(/Save unconfirmed/)
      .first()
      .waitFor();
    assert.ok(
      await browserPage.getByRole("button", { name: "Add entry" }).isDisabled(),
    );
    await browserPage.unrouteAll({ behavior: "wait" });
    const recovered = browserPage.waitForResponse((r) =>
      r.url().endsWith("/" + key + "/resolve"),
    );
    await browserPage.reload();
    assert.deepEqual(await (await recovered).json(), { committed: true });
    await browserPage.waitForFunction(
      () => !globalThis.localStorage.getItem("cc.operation"),
    );
    await browserPage
      .getByText("Saved entry recovered.", { exact: true })
      .first()
      .waitFor();
    await click(browserPage, "Transactions");
    assert.equal(
      await browserPage
        .locator("article")
        .filter({ hasText: "Recover" })
        .count(),
      1,
    );
  },
);
journey(
  "an external profile change leaves the unfinished allowance visible",
  async (browserPage, open) => {
    const secondPage = await open();
    await click(browserPage, "Budget");
    await click(browserPage, "Adjust budget this month");
    await browserPage.getByLabel("Monthly CAD").first().fill("1599");
    await previewMonthlyBudgetAdjustment(secondPage, 2, "400");
    await click(secondPage, "Approve this month only");
    await secondPage.getByText("Saved.", { exact: true }).first().waitFor();
    await click(browserPage, "Refresh");
    await browserPage.getByText(/unsaved plan/i).waitFor();
    assert.equal(
      await browserPage.getByLabel("Monthly CAD").first().inputValue(),
      "1599",
    );
    assert.ok(
      await browserPage
        .getByRole("button", { name: "Preview adjustments" })
        .isDisabled(),
    );
    await click(browserPage, "Discard draft and reload");
    await browserPage
      .getByText(/400\.00/)
      .first()
      .waitFor();
  },
);
journey(
  "goal splits remain visible but cannot be applied after a competing plan update",
  async (browserPage, open) => {
    const secondPage = await open();
    await click(browserPage, "Goals");
    await browserPage
      .locator("summary")
      .filter({ hasText: /contribution/ })
      .click();
    await browserPage.getByLabel("House fund CAD").fill("710");
    await previewMonthlyBudgetAdjustment(secondPage, 2, "400");
    await click(secondPage, "Approve this month only");
    await secondPage.getByText("Saved.", { exact: true }).first().waitFor();
    await click(browserPage, "Refresh");
    await browserPage.getByText(/unsaved plan/i).waitFor();
    assert.equal(
      await browserPage.getByLabel("House fund CAD").inputValue(),
      "710",
    );
    assert.ok(
      await browserPage
        .getByRole("button", { name: "Save split" })
        .isDisabled(),
    );
    await click(browserPage, "Discard draft and reload");
    await browserPage
      .locator("summary")
      .filter({ hasText: /contribution/ })
      .click();
    assert.equal(
      await browserPage.getByLabel("House fund CAD").inputValue(),
      "750.00",
    );
  },
);

async function fetchLedgerSnapshot(browserPage) {
  const res = await browserPage.request.get(
    new URL("/api/v1/transactions", browserPage.url()).href,
  );
  assert.equal(res.status(), 200);
  return res.json();
}
const transactionField = (browserPage, name) =>
  browserPage.locator(".add [name=" + name + "]");
async function selectPayment(browserPage, original, account = "card") {
  await fillTransactionForm(browserPage, "Second observation", "200");
  await transactionField(browserPage, "kind").selectOption("repayment");
  await transactionField(browserPage, "account").selectOption(account);
  await transactionField(browserPage, "date").fill("2026-12-10");
  await transactionField(browserPage, "related").selectOption(original);
}
async function simulateCompetingRepaymentMatches(firstPage, open) {
  const secondPage = await open(),
    initial = await fetchLedgerSnapshot(firstPage);
  const original = initial.rows.find((r) => r.kind === "repayment").id;
  await selectPayment(firstPage, original);
  await selectPayment(secondPage, original);
  await submitTransactionForm(secondPage);
  await secondPage.getByText(/matched counterpart/).waitFor();
  await click(firstPage, "Refresh");
  await firstPage.getByText(/matched counterpart/).waitFor();
  assert.ok(
    await firstPage.getByRole("button", { name: "Add entry" }).isDisabled(),
  );
  const matched = await fetchLedgerSnapshot(firstPage);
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
    async (browserPage, open) => {
      const { original, matched } = await simulateCompetingRepaymentMatches(
        browserPage,
        open,
      );
      await transactionField(browserPage, name).fill(value);
      const selection = await transactionField(
        browserPage,
        "related",
      ).inputValue();
      const enabled = await browserPage
        .getByRole("button", { name: "Add entry" })
        .isEnabled();
      if (enabled) {
        const posted = browserPage.waitForResponse(
          (r) =>
            r.url().endsWith("/transactions") &&
            r.request().method() === "POST",
        );
        await submitTransactionForm(browserPage);
        assert.equal((await posted).status(), 200);
      }
      await browserPage.reload();
      await browserPage.locator(".vista").waitFor();
      const v = await fetchLedgerSnapshot(browserPage);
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
  async (browserPage, open) => {
    const { original, matched } = await simulateCompetingRepaymentMatches(
      browserPage,
      open,
    );
    const posts = [];
    browserPage.on("request", (r) => {
      if (r.method() === "POST" && r.url().endsWith("/transactions"))
        posts.push(r.postDataJSON());
    });
    async function held() {
      assert.equal(
        await transactionField(browserPage, "related").inputValue(),
        original,
      );
      assert.ok(
        await browserPage
          .getByRole("button", { name: "Add entry" })
          .isDisabled(),
      );
      await browserPage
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
      if (k === "account")
        await transactionField(browserPage, k).selectOption(v);
      else await transactionField(browserPage, k).fill(v);
      await held();
    }
    assert.ok(await transactionField(browserPage, "kind").isDisabled());
    await transactionField(browserPage, "amount").press("Enter");
    await browserPage.locator(".add").evaluate((f) => f.requestSubmit());
    for (let i = 0; i < 2; i++) {
      await click(browserPage, "Refresh");
      await held();
    }
    await browserPage.evaluate(() =>
      globalThis.dispatchEvent(new globalThis.Event("focus")),
    );
    await click(browserPage, "Overview");
    await click(browserPage, "Transactions");
    await held();
    await browserPage.getByLabel("Month", { exact: true }).fill("2027-01");
    await browserPage.getByLabel("Month", { exact: true }).fill("2026-12");
    await held();
    await transactionField(browserPage, "merchant").fill("Another edit");
    await held();
    assert.equal(posts.length, 0);
    const v = await fetchLedgerSnapshot(browserPage);
    assert.equal(v.l, matched.l);
    assert.deepEqual(v.rows, matched.rows);
    assert.deepEqual([v.debtChange, v.total], [33000, 236000]);
    await click(browserPage, "Cancel selection");
    assert.equal(
      await transactionField(browserPage, "related").inputValue(),
      "",
    );
    assert.ok(
      await browserPage.getByRole("button", { name: "Add entry" }).isDisabled(),
    );
    await transactionField(browserPage, "kind").selectOption("income");
    await transactionField(browserPage, "kind").selectOption("repayment");
    assert.ok(
      await browserPage.getByRole("button", { name: "Add entry" }).isDisabled(),
    );
    await transactionField(browserPage, "account").selectOption("card");
    await transactionField(browserPage, "related").selectOption("independent");
    await submitTransactionForm(browserPage);
    await browserPage.getByText("Saved", { exact: true }).first().waitFor();
    assert.equal(posts.length, 1);
    assert.equal(posts[0].payment, "independent");
    assert.equal(posts[0].related, undefined);
    await browserPage.reload();
    await browserPage.locator(".vista").waitFor();
    const deliberate = await fetchLedgerSnapshot(browserPage);
    assert.deepEqual(
      [deliberate.debtChange, deliberate.total, deliberate.l],
      [13000, 236000, matched.l + 1],
    );
  },
);
journey(
  "card first, competing match, explicit reselection and dropped reply",
  async (browserPage, open) => {
    const secondPage = await open();
    for (const name of ["Card A", "Card B"]) {
      await fillTransactionForm(secondPage, name, "200");
      await transactionField(secondPage, "kind").selectOption("repayment");
      await transactionField(secondPage, "account").selectOption("card");
      await transactionField(secondPage, "related").selectOption("independent");
      await submitTransactionForm(secondPage);
      await secondPage.locator("article").filter({ hasText: name }).waitFor();
      await secondPage.locator(".add [name=merchant]:enabled").waitFor();
    }
    const v = await fetchLedgerSnapshot(secondPage);
    const id = (name) => v.rows.find((r) => r.merchant === name).id;
    await click(browserPage, "Refresh");
    for (const x of [browserPage, secondPage])
      await selectPayment(x, id("Card A"), "chequing");
    await submitTransactionForm(secondPage);
    await secondPage.getByText(/matched counterpart/).waitFor();
    await click(browserPage, "Refresh");
    await browserPage.getByText(/matched counterpart/).waitFor();
    await transactionField(browserPage, "amount").fill("200.00");
    assert.equal(
      await transactionField(browserPage, "related").inputValue(),
      id("Card A"),
    );
    await click(browserPage, "Cancel selection");
    await transactionField(browserPage, "related").selectOption(id("Card B"));
    let saves = 0;
    await browserPage.route("**/api/v1/transactions", async (r) => {
      if (r.request().method() !== "POST") return r.continue();
      saves++;
      assert.equal((await r.fetch()).status(), 200);
      await r.abort();
    });
    await submitTransactionForm(browserPage);
    await browserPage
      .getByText("Saved entry recovered.", { exact: true })
      .first()
      .waitFor();
    await submitTransactionForm(browserPage);
    await browserPage.reload();
    await browserPage.locator(".vista").waitFor();
    assert.equal(saves, 1);
    const final = await fetchLedgerSnapshot(browserPage);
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
  async (browserPage) => {
    await fillTransactionForm(browserPage, "Refund", "40");
    await transactionField(browserPage, "kind").selectOption("refund");
    const r = (await fetchLedgerSnapshot(browserPage)).rows.find(
      (x) => x.kind === "purchase",
    );
    await transactionField(browserPage, "related").selectOption(r.id);
    await transactionField(browserPage, "merchant").fill("Return");
    assert.ok(await transactionField(browserPage, "kind").isDisabled());
    await click(browserPage, "Budget");
    await click(browserPage, "Transactions");
    assert.equal(
      await transactionField(browserPage, "related").inputValue(),
      r.id,
    );
    await click(browserPage, "Cancel selection");
    await transactionField(browserPage, "kind").selectOption("repayment");
    assert.ok(
      await browserPage.getByRole("button", { name: "Add entry" }).isDisabled(),
    );
  },
);
journey(
  "a blank assigned amount is not an instruction to release savings",
  async (browserPage) => {
    await click(browserPage, "Goals");
    await browserPage
      .locator("summary")
      .filter({ hasText: /contribution/ })
      .click();
    const v = await fetchLedgerSnapshot(browserPage);
    await browserPage.getByLabel("House fund CAD").fill("");
    await click(browserPage, "Save split");
    await browserPage
      .getByText(/enter zero/i)
      .first()
      .waitFor();
    assert.deepEqual(await fetchLedgerSnapshot(browserPage), v);
    await browserPage.getByLabel("House fund CAD").fill("0");
    await click(browserPage, "Save split");
    await browserPage.getByText("Saved.", { exact: true }).first().waitFor();
    const after = await fetchLedgerSnapshot(browserPage),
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
    async (browserPage, open) => {
      const secondPage = await open();
      const original = (await fetchLedgerSnapshot(browserPage)).rows.find(
        (r) => r.merchant === "Juniper Table",
      );
      await fillTransactionForm(browserPage, "Return", "150");
      await transactionField(browserPage, "kind").selectOption("refund");
      await transactionField(browserPage, "account").selectOption("card");
      await transactionField(browserPage, "date").fill("2026-12-10");
      await transactionField(browserPage, "related").selectOption(original.id);
      await click(browserPage, "Overview");
      await click(browserPage, "Transactions");
      await click(secondPage, "Transactions");
      await secondPage.getByRole("button", { name: /Juniper Table/ }).click();
      await secondPage.locator("dialog [name=amount]").fill("125");
      await secondPage.locator("dialog [name=reason]").fill("receipt");
      await click(secondPage, "Confirm");
      await secondPage.getByText("Saved", { exact: true }).first().waitFor();
      const before = await fetchLedgerSnapshot(secondPage);
      assert.deepEqual(
        [before.l, before.r, before.total, before.debtChange],
        [12, 17, 233500, 30500],
      );
      const posts = [];
      browserPage.on("request", (r) => {
        if (r.method() === "POST" && r.url().endsWith("/transactions"))
          posts.push(r.postDataJSON());
      });
      if (refreshFirst) await click(browserPage, "Refresh");
      else {
        const reply = browserPage.waitForResponse(
          (r) =>
            r.request().method() === "POST" &&
            r.url().endsWith("/transactions"),
        );
        await transactionField(browserPage, "amount").press("Enter");
        const status = (await reply).status();
        await secondPage.reload();
        await secondPage.locator(".vista").waitFor();
        const saved = await fetchLedgerSnapshot(secondPage);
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
      const alert = browserPage
        .locator(".add [role=alert]")
        .filter({ hasText: /record changed/i });
      await alert.waitFor();
      assert.equal(
        await transactionField(browserPage, "amount").inputValue(),
        "150",
      );
      assert.equal(
        await transactionField(browserPage, "merchant").inputValue(),
        "Return",
      );
      await transactionField(browserPage, "merchant").fill("Return edited");
      await click(browserPage, "Refresh");
      await click(browserPage, "Overview");
      await click(browserPage, "Transactions");
      assert.deepEqual(await fetchLedgerSnapshot(secondPage), before);
      const opened = browserPage.waitForResponse(
        (r) => r.url().endsWith("/plans") && r.request().method() === "POST",
      );
      await browserPage.getByLabel("Month", { exact: true }).fill("2027-01");
      assert.equal((await opened).status(), 200);
      const january = await fetchLedgerSnapshot(secondPage);
      assert.deepEqual(january.rows, before.rows);
      assert.equal(january.r, before.r + 1);
      await browserPage.getByLabel("Month", { exact: true }).fill("2026-12");
      await alert.waitFor();
      assert.equal(
        await transactionField(browserPage, "related").inputValue(),
        original.id,
      );
      assert.equal(
        await transactionField(browserPage, "merchant").inputValue(),
        "Return edited",
      );
      assert.ok(
        await browserPage
          .getByRole("button", { name: "Add entry" })
          .isDisabled(),
      );
      await transactionField(browserPage, "amount").press("Enter");
      await browserPage.locator(".add").evaluate((f) => f.requestSubmit());
      assert.deepEqual(await fetchLedgerSnapshot(secondPage), january);
      assert.equal(posts.length, refreshFirst ? 0 : 1);
      await click(browserPage, "Cancel selection");
      await transactionField(browserPage, "related").selectOption(original.id);
      await browserPage.route("**/api/v1/transactions", async (r) => {
        if (r.request().method() !== "POST") return r.continue();
        assert.equal((await r.fetch()).status(), 200);
        await r.abort();
      });
      await submitTransactionForm(browserPage);
      await browserPage
        .getByText("Saved entry recovered.", { exact: true })
        .first()
        .waitFor();
      await submitTransactionForm(browserPage);
      await browserPage.reload();
      await browserPage.locator(".vista").waitFor();
      const final = await fetchLedgerSnapshot(browserPage);
      assert.deepEqual(final, await fetchLedgerSnapshot(secondPage));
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

async function approveLines(browserPage) {
  await click(browserPage, "Preview adjustments");
  await click(browserPage, "Approve this month only");
  await browserPage.getByText("Saved.", { exact: true }).first().waitFor();
}
const january = "2027-01",
  december = "2026-12";
const changeMonth = (browserPage, m) =>
  browserPage.getByLabel("Month", { exact: true }).fill(m);
const planReply = (browserPage) =>
  browserPage.waitForResponse(
    (r) => r.url().endsWith("/plans") && r.request().method() === "POST",
  );
async function replaceGroceries(secondPage) {
  await click(secondPage, "Refresh");
  await click(secondPage, "Budget");
  await click(secondPage, "Adjust budget this month");
  await click(secondPage, "Add line");
  await secondPage.locator('.editor input[value="Groceries"]').fill("Market");
  await secondPage.locator(".editor .line input").nth(12).fill("Groceries");
  await approveLines(secondPage);
}
for (const refresh of [true, false])
  journey(
    "effective category survives cross-month " +
      (refresh ? "refresh" : "retry"),
    async (browserPage, open) => {
      const secondPage = await open();
      const opened = planReply(browserPage);
      await changeMonth(browserPage, january);
      await opened;
      await fillTransactionForm(browserPage, "Cross", "100");
      await transactionField(browserPage, "category").fill("Groceries");
      await transactionField(browserPage, "date").fill("2026-12-04");
      await replaceGroceries(secondPage);
      const before = await fetchLedgerSnapshot(secondPage);
      if (refresh) await click(browserPage, "Refresh");
      else {
        const response = browserPage.waitForResponse(
          (r) =>
            r.url().endsWith("/transactions") &&
            r.request().method() === "POST",
        );
        await submitTransactionForm(browserPage);
        assert.equal((await response).status(), 409);
      }
      await browserPage.locator(".add [role=alert]").waitFor({ timeout: 2500 });
      await transactionField(browserPage, "amount").fill("100.00");
      await click(browserPage, "Overview");
      await click(browserPage, "Transactions");
      await transactionField(browserPage, "amount").press("Enter");
      await browserPage.locator(".add").evaluate((f) => f.requestSubmit());
      assert.ok(
        await browserPage
          .getByRole("button", { name: "Add entry" })
          .isDisabled(),
      );
      assert.deepEqual(await fetchLedgerSnapshot(secondPage), before);
      await transactionField(browserPage, "category").fill("Market");
      assert.ok(
        await browserPage
          .getByRole("button", { name: "Add entry" })
          .isDisabled(),
      );
      await browserPage.getByRole("button", { name: /^Use Market/ }).click();
      await submitTransactionForm(browserPage);
      await browserPage.getByText("Saved", { exact: true }).first().waitFor();
      await browserPage.reload();
      await browserPage.locator(".vista").waitFor();
      const v = await fetchLedgerSnapshot(browserPage);
      assert.equal(
        v.rows.find((r) => r.merchant === "Cross").categoryId,
        before.plans.months[december].budget.lines[1].id,
      );
      assert.equal(v.total, 246000);
      assert.match(await browserPage.locator("body").innerText(), /1,200\.00/);
    },
  );
for (const existing of [true, false])
  journey(
    "unchanged category protects " +
      (existing ? "retired identity" : "unassigned entry"),
    async (browserPage) => {
      if (!existing) {
        await fillTransactionForm(browserPage, "Tickets", "200");
        await transactionField(browserPage, "category").fill("Concerts");
        await submitTransactionForm(browserPage);
        await browserPage.getByText("Saved", { exact: true }).first().waitFor();
      }
      await click(browserPage, "Budget");
      await click(browserPage, "Adjust budget this month");
      if (existing)
        await browserPage
          .locator(".editor .line")
          .nth(1)
          .getByRole("button", { name: "Remove" })
          .click();
      await click(browserPage, "Add line");
      const last = browserPage.locator(".editor .line").nth(existing ? 5 : 6);
      await last
        .locator("input")
        .nth(0)
        .fill(existing ? "Groceries" : "Concerts");
      await last
        .locator("input")
        .nth(1)
        .fill(existing ? "700" : "300");
      await approveLines(browserPage);
      const before = await fetchLedgerSnapshot(browserPage);
      await click(browserPage, "Transactions");
      const row = browserPage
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
      assert.deepEqual(await fetchLedgerSnapshot(browserPage), before);
      await row.locator("input").fill(existing ? " GROCERIES " : "Concerts ");
      assert.ok(await save.isDisabled());
      await row.getByRole("button", { name: /Assign to/ }).click();
      await save.click();
      await browserPage.getByText("Saved", { exact: true }).first().waitFor();
      await browserPage.reload();
      await browserPage.locator(".vista").waitFor();
      const v = await fetchLedgerSnapshot(browserPage);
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
  async (browserPage) => {
    await fillTransactionForm(browserPage, "Future", "100");
    await transactionField(browserPage, "date").fill("2027-01-17");
    await submitTransactionForm(browserPage);
    await browserPage.getByText("Saved", { exact: true }).first().waitFor();
    const after = await fetchLedgerSnapshot(browserPage);
    assert.deepEqual(after.plans.months[january], after.plans.months[december]);
    await browserPage.route("**/plans", (r) => r.abort(), { times: 1 });
    await changeMonth(browserPage, "2027-02");
    await browserPage
      .getByText(/Connection unavailable/)
      .first()
      .waitFor();
    const opened = planReply(browserPage);
    await click(browserPage, "Refresh");
    await opened;
    assert.ok((await fetchLedgerSnapshot(browserPage)).plans.months["2027-02"]);
  },
);
journey(
  "month opening resumes after navigating during a delayed posting",
  async (browserPage) => {
    await fillTransactionForm(browserPage, "Lunch", "95");
    let release;
    const hold = new Promise((done) => {
      release = done;
    });
    await browserPage.route("**/transactions", async (route) => {
      if (route.request().method() !== "POST") return route.continue();
      const response = await route.fetch();
      await hold;
      await route.fulfill({ response });
    });
    const opened = planReply(browserPage);
    await submitTransactionForm(browserPage);
    await changeMonth(browserPage, january);
    release();
    await opened;
    const after = await fetchLedgerSnapshot(browserPage);
    assert.ok(after.plans.months[january]);
    assert.equal(
      after.rows.find((r) => r.merchant === "Lunch").date,
      "2026-12-01",
    );
  },
);
journey(
  "a future plan replacement requires the new identity before a backdated refund can post",
  async (browserPage) => {
    await click(browserPage, "Budget");
    await click(browserPage, "Adjust budget this month");
    await browserPage
      .locator(".editor .line")
      .nth(2)
      .getByRole("button", { name: "Remove" })
      .click();
    await click(browserPage, "Add line");
    await browserPage.locator(".editor .line input").nth(10).fill("Dining");
    await browserPage.locator(".editor .line input").nth(11).fill("350");
    await approveLines(browserPage);
    const opened = planReply(browserPage);
    await changeMonth(browserPage, january);
    await opened;
    await fillTransactionForm(browserPage, "Cross refund", "25");
    await transactionField(browserPage, "kind").selectOption("refund");
    await transactionField(browserPage, "date").fill("2026-12-15");
    await browserPage.locator(".add [role=alert]").waitFor();
    assert.ok(
      await browserPage.getByRole("button", { name: "Add entry" }).isDisabled(),
    );
    await browserPage.getByRole("button", { name: /Use Dining/ }).click();
    await submitTransactionForm(browserPage);
    await browserPage.getByText("Saved", { exact: true }).first().waitFor();
    const v = await fetchLedgerSnapshot(browserPage);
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
    async (browserPage, open) => {
      const secondPage = await open();
      if (cross) {
        const opened = planReply(browserPage);
        await changeMonth(browserPage, january);
        await opened;
      }
      await fillTransactionForm(browserPage, "Review test", "100");
      await transactionField(browserPage, "kind").selectOption(kind);
      const input = transactionField(browserPage, "category");
      await input.fill("Groceries");
      await transactionField(browserPage, "date").fill("2026-12-04");
      await replaceGroceries(secondPage);
      const before = await fetchLedgerSnapshot(secondPage);
      const writes = [];
      browserPage.on("request", (r) => {
        if (r.method() === "POST" && r.url().endsWith("/transactions"))
          writes.push(r.postDataJSON());
      });
      if (refresh) await click(browserPage, "Refresh");
      else {
        const reply = browserPage.waitForResponse(
          (r) =>
            r.request().method() === "POST" &&
            r.url().endsWith("/transactions"),
        );
        await submitTransactionForm(browserPage);
        assert.equal((await reply).status(), 409);
      }
      const keep = browserPage.getByRole("button", { name: "Keep Market" });
      await keep.waitFor();
      const blocked = async () => {
        const disabled = await browserPage
          .getByRole("button", { name: "Add entry" })
          .isDisabled();
        await input.press("Enter");
        await browserPage.locator(".add").evaluate((f) => f.requestSubmit());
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
        await transactionField(browserPage, "date").fill("2027-01-04");
        assert.ok(
          await browserPage
            .getByRole("button", { name: "Add entry" })
            .isDisabled(),
        );
        await transactionField(browserPage, "date").fill("2026-12-04");
      }
      await input.press("End");
      await input.press("x");
      await input.press("Backspace");
      await transactionField(browserPage, "merchant").fill(
        "Review test edited",
      );
      await click(browserPage, "Refresh");
      await click(browserPage, "Overview");
      await click(browserPage, "Transactions");
      if (cross) {
        await changeMonth(browserPage, december);
        await changeMonth(browserPage, january);
      }
      await blocked();
      if (choice === "Use Transit") await input.fill("Transit");
      if (choice === "Keep unassigned") await input.fill("Books");
      await blocked();
      await secondPage.reload();
      await secondPage.locator(".vista").waitFor();
      assert.deepEqual(await fetchLedgerSnapshot(secondPage), before);
      await browserPage
        .getByRole("button", { name: new RegExp("^" + choice) })
        .click();
      await browserPage.route("**/api/v1/transactions", async (r) => {
        if (r.request().method() !== "POST") return r.continue();
        const reply = await r.fetch();
        assert.equal(reply.status(), 200);
        const replay = await r.fetch();
        assert.deepEqual(await replay.json(), await reply.json());
        await r.abort();
      });
      await submitTransactionForm(browserPage);
      await browserPage
        .getByText("Saved entry recovered.", { exact: true })
        .first()
        .waitFor();
      await submitTransactionForm(browserPage);
      await browserPage.reload();
      await browserPage.locator(".vista").waitFor();
      const v = await fetchLedgerSnapshot(browserPage),
        lines = before.plans.months[december].budget.lines;
      assert.deepEqual(v, await fetchLedgerSnapshot(secondPage));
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
        await browserPage
          .locator("summary")
          .filter({ hasText: "Forecast surplus" })
          .locator("strong")
          .textContent(),
        "$" + expected.toLocaleString("en-CA") + ".00",
      );
      if (choice === "Keep Market")
        assert.match(
          await browserPage.locator("body").innerText(),
          kind === "refund" ? /Market · \$280\.00/ : /Market · \$480\.00/,
        );
    },
  );

const screenshot = {
  name: "sample.png",
  mimeType: "image/png",
  buffer: Buffer.from("89504e470d0a1a0a", "hex"),
};
const statement = {
  name: "sample.pdf",
  mimeType: "application/pdf",
  buffer: Buffer.from("%PDF-"),
};
journey(
  "documents · ten receipts survive a new session and logout clears progress",
  async (page, open) => {
    await page.setViewportSize({ width: 390, height: 820 });
    await click(page, "Documents");
    await page
      .getByLabel("Choose documents")
      .setInputFiles([...Array(8).fill(screenshot), statement, statement]);
    await page.getByRole("button", { name: "Upload 10 files" }).focus();
    await page.keyboard.press("Enter");
    await page.getByText(/Safe to close/).waitFor();
    await page.getByText("10 of 10 received").waitFor();
    await page.close();
    const next = await open();
    await next.setViewportSize({ width: 768, height: 1024 });
    await click(next, "Documents");
    await next.getByText("10 of 10 received").waitFor();
    await click(next, "Dark");
    await next.locator(".dusk .batch").waitFor();
    await next.evaluate(() => {
      globalThis.document.body.style.zoom = "200%";
    });
    assert.equal(
      await next.evaluate(
        () =>
          globalThis.document.documentElement.scrollWidth <=
          globalThis.innerWidth,
      ),
      true,
    );
    await click(next, "Sign out");
    await next.locator("input[type=password]").waitFor();
    assert.equal(await next.locator(".batch").count(), 0);
  },
);
journey(
  "documents · one unreadable file is replaced without uploading the other four",
  async (page) => {
    await click(page, "Documents");
    await page
      .getByLabel("Choose documents")
      .setInputFiles([...Array(4).fill(screenshot), statement]);
    await click(page, "Upload 5 files");
    await page.getByText("4 processed · 1 needs attention").waitFor();
    await page.getByLabel("Replace file 5").setInputFiles(screenshot);
    await page.getByText("5 processed", { exact: true }).waitFor();
    assert.equal(await page.locator(".batch li").count(), 5);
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

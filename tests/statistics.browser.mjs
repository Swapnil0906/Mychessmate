import assert from "node:assert/strict";
import { createRequire } from "node:module";
import test from "node:test";
const { chromium } = createRequire(import.meta.url)("playwright-core");

test("statistics, exercise entry points, filters, session details and storage retry", { timeout: 120000 }, async () => {
  const browser = await chromium.launch({ channel: "chrome", headless: true });
  try {
    for (const mobile of [false, true]) {
      const context = await browser.newContext({
        baseURL: "http://127.0.0.1:" + (process.env.TRAINER_PORT || 3000),
        viewport: mobile ? { width: 320, height: 640 } : { width: 1366, height: 850 },
        isMobile: mobile, hasTouch: mobile,
      });
      const page = await context.newPage();
      const errors = [];
      page.on("pageerror", e => errors.push(e.message));
      page.on("console", msg => { if (msg.type() === "error") errors.push(msg.text()); });
      let workers = 0;
      page.on("worker", () => workers++);
      page.setDefaultTimeout(12000);
      const click = node => mobile ? node.tap() : node.click();
      const choose = text => click(page.getByText(text, { exact: true }).filter({ visible: true }));
      const link = href => click(page.locator(`a[href="${href}"]:visible`).first());
      const fit = async () => assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
      const stats = async () => {
        if (mobile) await link("/more");
        await link("/stats");
        await page.waitForURL("**/stats");
      };
      try {
        await page.goto("/");
        await stats();
        await page.getByText("No training history yet").waitFor();
        await choose("Coordinates");
        await page.getByText("No coordinate answers in this view.").waitFor();
        const cells = page.locator("button[data-square]:visible");
        assert.equal(await cells.count(), 64);
        await fit();
        await choose("Notation");
        await page.getByText("No notation answers in this view.").waitFor();
        const categories = page.getByRole("region", { name: "Notation categories" });
        assert.equal(await categories.locator("details").count(), 13);
        assert.match(await categories.innerText(), /Unpracticed/);
        await fit();
        assert.equal(workers, 0);
        const lifetime = page.locator('dl[aria-label="Lifetime skills"]:visible');
        const combo = name => page.getByRole("combobox", { name, exact: true });
        await choose("Mastery");
        await lifetime.waitFor();
        assert.equal(workers, 1);
        assert.equal(await lifetime.locator("dd").first().innerText(), "275");
        await page.getByText("No practice recorded in this scope yet.").waitFor();
        await page.getByText(/Only exploration is available/).waitFor();
        await fit();
        await combo("Skill scope").selectOption("coordinate");
        await choose("Overview");
        await page.getByText("No training history yet").waitFor();
        await choose("Mastery");
        await lifetime.waitFor();
        assert.equal(await combo("Skill scope").inputValue(), "coordinate");
        assert.equal(workers, 1);
        await choose("Overview");
        await page.reload();
        await page.getByText("No training history yet").waitFor();
        workers = 0;
        await fit();
        await choose("Start training");
        await link("/train/notation");
        await choose("Observe & Write");
        await page.getByText("Notation keyboard").waitFor();
        await choose("Read & Execute");
        await page.getByText("Legal move indicators").waitFor();
        await choose("‹ Training");
        await link("/train/coordinates");
        await choose("Fixed Challenge");
        await choose("Custom");
        await page.getByLabel("Question count (1–1,000)").fill("2");
        await choose("Start training");
        const targets = [];
        for (const correct of [true, false]) {
          await page.locator(".board:visible button:enabled").first().waitFor();
          const target = await page.locator("main h1:visible").innerText();
          targets.push(target);
          const square = correct ? target : target === "a1" ? "b1" : "a1";
          await click(page.locator(`.board:visible [data-square="${square}"]`));
        }
        await page.getByText("Practice complete", { exact: true }).waitFor();
        await stats();
        const metrics = page.locator('dl[aria-label="Training overview"]');
        await metrics.waitFor();
        assert.equal(await metrics.locator("dd").first().innerText(), "2");
        assert.equal(await metrics.locator("dd").nth(1).innerText(), "50%");
        await fit();
        await page.evaluate(() => {
          const open = IDBFactory.prototype.open;
          window.statsReads = 0;
          IDBFactory.prototype.open = function(...args) {
            window.statsReads++;
            return open.apply(this, args);
          };
        });
        await page.getByLabel("Date range").selectOption("7");
        await choose("View chart data");
        assert.equal(await page.locator("table:visible tbody tr").count(), 7);
        await fit();
        const exercise = page.getByRole("combobox", { name: "Exercise" });
        await exercise.selectOption("observeWrite");
        await page.getByText("No sessions or answers match these filters.").waitFor();
        await choose("Coordinates");
        const orientation = page.getByRole("combobox", { name: "Orientation" });
        const metric = page.getByRole("combobox", { name: "Heatmap metric" });
        const inspection = page.getByRole("region", { name: "Square inspection" });
        const square = name => page.locator(`button[data-square="${name}"]:visible`);
        assert.equal(await cells.count(), 64);
        assert.equal(await cells.first().getAttribute("data-square"), "a8");
        assert.equal(await square(targets[1]).getAttribute("data-band"), "0");
        await click(square(targets[1]));
        assert.ok((await inspection.innerText()).includes("Selected instead"));
        await metric.selectOption("averageCorrectMs");
        assert.equal(await square(targets[1]).getAttribute("data-band"), "missing");
        await click(square(targets[0]));
        assert.ok((await inspection.innerText()).includes("Limited evidence"));
        await orientation.selectOption("black");
        assert.equal(await cells.first().getAttribute("data-square"), "h1");
        assert.equal(await square(targets[0]).getAttribute("data-band"), "empty");
        await orientation.selectOption("white");
        await metric.selectOption("attempts");
        assert.equal(await cells.first().getAttribute("data-square"), "a8");
        assert.equal(await square(targets[0]).locator("strong").innerText(), "1");
        await cells.first().focus();
        await page.keyboard.press("ArrowRight");
        await page.keyboard.press("ArrowDown");
        await page.keyboard.press("Enter");
        assert.equal(await square("b7").getAttribute("aria-pressed"), "true");
        await page.getByLabel("Date range").selectOption("30");
        await orientation.selectOption("combined");
        await fit();
        await choose("Overview");
        assert.equal(await exercise.inputValue(), "observeWrite");
        assert.equal(await page.getByLabel("Date range").inputValue(), "30");
        await exercise.selectOption("coordinate");
        await page.getByLabel("Date range").selectOption("all");
        await click(page.locator("summary").last());
        await page.getByText("Fixed Challenge · Standard · white view").waitFor();
        assert.equal(await page.locator("table:visible tbody tr").count(), 2);
        await fit();
        assert.equal(await page.evaluate(() => window.statsReads), 0);
        assert.equal(workers, 0);
        await page.evaluate(() => {
          const original = IDBFactory.prototype.open;
          IDBFactory.prototype.open = function() {
            IDBFactory.prototype.open = original;
            throw new Error("Storage unavailable");
          };
        });
        await choose("Refresh");
        await page.locator("main").getByRole("alert").waitFor();
        await choose("Retry");
        await metrics.waitFor();
        await link("/train");
        await link("/train/notation");
        await choose("Observe & Write");
        await choose("Fixed Challenge");
        await choose("Custom");
        await page.getByRole("textbox", { name: "Question count (1–1,000)" }).fill("1");
        await page.evaluate(() => { Math.random = () => 0; });
        await choose("Start training");
        await page.locator('input[aria-label="Your SAN"]:enabled').fill("wrong");
        await page.keyboard.press("Enter");
        await page.getByText("Practice complete", { exact: true }).waitFor();
        await stats();
        await metrics.waitFor();
        await page.evaluate(() => {
          window.statsReads = 0;
          const original = IDBDatabase.prototype.transaction;
          IDBDatabase.prototype.transaction = function(...args) {
            window.statsReads++;
            return original.apply(this, args);
          };
        });
        await exercise.selectOption("coordinate");
        await choose("Coordinates");
        await metric.selectOption("attempts");
        await choose("Notation");
        const direction = page.getByRole("combobox", { name: "Notation exercise" });
        const board = page.getByRole("combobox", { name: "Board orientation" });
        await direction.selectOption("readExecute");
        await page.getByText("No notation answers in this view.").waitFor();
        await direction.selectOption("observeWrite");
        await board.selectOption("black");
        await page.getByText("No notation answers in this view.").waitFor();
        await board.selectOption("white");
        await page.getByLabel("Date range").selectOption("7");
        const quiet = categories.locator("details").filter({ hasText: "Quiet" });
        assert.match(await quiet.innerText(), /1 attempt · 0% Limited evidence/);
        if (mobile) await click(quiet.locator("summary"));
        else {
          await quiet.locator("summary").focus();
          await page.keyboard.press("Enter");
        }
        await quiet.locator("li").waitFor();
        assert.match(await quiet.innerText(), /Expected Nc6 · Submitted wrong/);
        for (const [name, label, count] of [["Piece type", "Knight", 6], ["Question difficulty", "Beginner", 4]]) {
          const rows = page.getByRole("region", { name }).locator(":scope > div");
          assert.equal(await rows.count(), count);
          assert.match(await rows.filter({ hasText: label }).innerText(), /1 attempt/);
        }
        await fit();
        await choose("Coordinates");
        assert.equal(await metric.inputValue(), "attempts");
        await choose("Overview");
        assert.equal(await exercise.inputValue(), "coordinate");
        await choose("Notation");
        assert.equal(await direction.inputValue(), "observeWrite");
        assert.equal(await board.inputValue(), "white");
        assert.equal(await page.getByLabel("Date range").inputValue(), "7");
        assert.equal(await page.evaluate(() => window.statsReads), 0);
        assert.equal(workers, 0);
        await choose("Mastery");
        await lifetime.waitFor();
        assert.equal(workers, 1);
        await combo("Skill scope").selectOption("coordinate");
        assert.equal(await lifetime.locator("dd").first().innerText(), "210");
        await combo("Square profiles").selectOption("black");
        await combo("Map metric").selectOption("Confidence");
        assert.equal(await cells.first().getAttribute("data-square"), "h1");
        await combo("Square profiles").selectOption("white");
        assert.equal(await cells.first().getAttribute("data-square"), "a8");
        await click(square(targets[0]));
        const profile = page.getByRole("region", { name: "Skill profile" });
        assert.ok((await profile.innerText()).includes("coordinate:square:" + targets[0] + ":orientation:white"));
        assert.match(await profile.innerText(), /Learning/);
        await page.getByRole("table", { name: "Skill progression" }).waitFor();
        await combo("Review status").selectOption("upcoming");
        await combo("Direct trainer targets").selectOption("coordinate");
        await page.getByText(/2 upcoming/, { exact: false }).filter({ visible: true }).first().waitFor();
        await fit();
        await combo("Skill scope").selectOption("notation");
        await combo("Skill dimension").selectOption({ label: "Notation · Direction · Piece" });
        await combo("Inspect skill").selectOption("notation:direction:observeWrite:piece:n");
        assert.match(await profile.innerText(), /Observe & Write · Knight/);
        await combo("Preview trainer").selectOption("observeWrite");
        await combo("Preview difficulty").selectOption("master");
        await page.getByText(/19 candidate skills/).waitFor();
        await combo("History exercise").selectOption("observeWrite");
        await combo("Date range").selectOption("all");
        await fit();
        await choose("Notation");
        assert.equal(await direction.inputValue(), "observeWrite");
        await choose("Overview");
        assert.equal(await exercise.inputValue(), "coordinate");
        await choose("Mastery");
        await lifetime.waitFor();
        assert.equal(await combo("Skill scope").inputValue(), "notation");
        assert.equal(workers, 1);
        assert.equal(await page.evaluate(() => window.statsReads), 0);

        // This context is disposable. Add deterministic evidence only inside its isolated database.
        await page.evaluate(async () => {
          const db = await new Promise((resolve, reject) => {
            const request = indexedDB.open("mychessmate.training");
            request.onsuccess = () => resolve(request.result);
            request.onerror = () => reject(request.error);
          });
          const tx = db.transaction(["sessions", "attempts"], "readwrite");
          const now = Date.now();
          for (const [id, target, ago, correct, bucket] of [
            ["focus", "e4", 60000, false, "weakness"], ["due", "d4", 86400000, true, "review"],
            ["variety", "c4", 60000, true, "maintenance"],
          ]) {
            const time = i => new Date(now - ago + i * 1000).toISOString();
            tx.objectStore("sessions").add({ id, mode: "coordinate", orientation: "black", status: "completed",
              practice: { format: "fixed", strategy: "adaptive" }, startedAt: time(0), endedAt: time(13),
              lastAttemptAt: time(12), attempts: 12, correct: correct ? 12 : 0, incorrect: correct ? 0 : 12,
              accuracy: Number(correct), averageResponseMs: 500, totalResponseMs: 6000 });
            for (let i = 1; i <= 12; i++) tx.objectStore("attempts").add({ id: id + i, sessionId: id,
              attemptedAt: time(i), mode: "coordinate", orientation: "black", target, correct, responseMs: 500,
              selected: correct ? target : "a1", selection: { strategy: "adaptive", bucket, version: "1.0.0",
                targetSkill: "coordinate:square:" + target + ":orientation:black" } });
          }
          await new Promise((resolve, reject) => { tx.oncomplete = resolve; tx.onabort = reject; });
          db.close();
        });
        await choose("Refresh");
        await lifetime.waitFor();
        await combo("Preview orientation").selectOption("black");
        await page.getByText("Weakness 1 · Review 1 · Exploration 61 · Maintenance 1").waitFor();
        await combo("Square profiles").selectOption("black");
        assert.match(await square("e4").innerText(), /!/);
        await click(square("e4"));
        assert.match(await profile.innerText(), /Weak/);
        await combo("Review status").selectOption("overdue");
        await page.getByRole("button", { name: "Coordinates · d4 · Black" }).waitFor();
        await page.getByText("Recorded requests · 36 of 36 answers").waitFor();
        await fit();
        assert.equal(workers, 2);
        assert.deepEqual(errors, []);
      } catch (error) {
        console.log({ mobile, errors, body: await page.locator("body").innerText() });
        throw error;
      } finally {
        await context.close();
      }
    }
  } finally {
    await browser.close();
  }
});

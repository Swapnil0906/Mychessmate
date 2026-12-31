import assert from "node:assert/strict";
import { createRequire } from "node:module";
import test from "node:test";
const { chromium } = createRequire(import.meta.url)("playwright-core");

test("adaptive sessions use the worker on desktop and simulated touch", { timeout: 120000 }, async () => {
  const browser = await chromium.launch({ channel: "chrome", headless: true });
  try {
    for (const mobile of [false, true]) {
      const context = await browser.newContext({
        baseURL: "http://127.0.0.1:" + (process.env.TRAINER_PORT || 3000),
        viewport: mobile ? { width: 320, height: 640 } : { width: 1366, height: 850 },
        isMobile: mobile, hasTouch: mobile,
      });
      const page = await context.newPage();
      page.setDefaultTimeout(10000);
      const errors = [];
      let workers = 0;
      page.on("worker", () => workers++);
      page.on("pageerror", e => errors.push(e.message));
      page.on("console", msg => { if (["error", "warning"].includes(msg.type())) errors.push(msg.text()); });
      const click = locator => mobile ? locator.tap() : locator.click();
      const choose = name => click(page.getByText(name, { exact: true }).filter({ visible: true }));
      const fit = async () => assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
      const cell = square => page.locator(`.board:visible [data-square="${square}"]`);
      try {
        for (const [exercise, strategy] of [["coordinates", "Adaptive"], ["play", "Weakness Focus"], ["write", "Scheduled Review"]]) {
          const coord = exercise === "coordinates";
          await page.goto(coord ? "/train/coordinates" : "/train/notation");
          if (exercise === "write") await choose("Observe & Write");
          await choose(strategy);
          await choose("Fixed Challenge");
          await choose("Custom");
          await page.getByLabel("Question count (1–1,000)").fill(coord ? "2" : "1");
          await fit();
          await page.evaluate(() => { Math.random = () => 0; });
          await choose("Start training");
          await page.locator(".board:visible").waitFor();
          await fit();
          assert.equal(await page.getByText("Why these questions?").count(), 0);
          if (coord) {
            const target = page.locator("main h1:visible");
            const first = await target.innerText();
            await click(cell(first));
            await page.getByText("1 / 2", { exact: true }).waitFor();
            await page.reload();
            await page.locator(".board:visible button:enabled").first().waitFor();
            assert.notEqual(await target.innerText(), first);
            await click(cell(await target.innerText()));
          } else if (exercise === "play") {
            await click(cell("b8"));
            await click(cell("c6"));
          } else {
            await page.locator('input[aria-label="Your SAN"]:enabled').waitFor();
            await page.getByRole("textbox", { name: "Your SAN" }).fill("Nc6");
            await page.keyboard.press("Enter");
          }
          await page.getByText("Practice complete", { exact: true }).waitFor();
          await choose("Why these questions?");
          const summary = page.getByRole("region", { name: "Adaptive summary" });
          assert.ok((await summary.innerText()).includes(strategy));
          await choose("Skills and mastery estimates");
          await fit();
        }
        assert.equal(workers, 4);
        assert.deepEqual(errors, []);
      } catch (err) {
        console.log({ mobile, workers, errors, body: await page.locator("body").innerText() });
        throw err;
      } finally {
        await context.close();
      }
    }
  } finally {
    await browser.close();
  }
});

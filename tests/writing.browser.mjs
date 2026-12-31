// Disposable Chrome profiles. See docs/notation-training.md for the optional runner.
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import test from "node:test";

const { chromium } = createRequire(import.meta.url)("playwright-core");
const baseURL = "http://127.0.0.1:" + (process.env.TRAINER_PORT || 3000);

async function exercise(browser, mobile) {
  const context = await browser.newContext({
    baseURL, isMobile: mobile, hasTouch: mobile, reducedMotion: mobile ? "reduce" : "no-preference",
    viewport: mobile ? { width: 320, height: 640 } : { width: 1366, height: 850 },
  });
  const page = await context.newPage();
  const errors = [];
  page.setDefaultTimeout(12000);
  page.on("pageerror", error => errors.push(error.message));
  page.on("console", msg => {
    if (["error", "warning"].includes(msg.type())) errors.push(msg.text());
  });
  const text = name => page.getByText(name, { exact: true }).filter({ visible: true });
  const click = locator => mobile ? locator.tap() : locator.click();
  const choose = name => click(text(name));
  const field = page.getByRole("textbox", { name: "Your SAN" });
  const board = page.locator(".board:visible");
  const fit = async () => assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  const ready = async () => page.locator('input[aria-label="Your SAN"]:enabled').waitFor();
  const shot = async name => {
    if (process.env.TRAINER_SHOTS) await page.screenshot({
      path: process.env.TRAINER_SHOTS + "/" + (mobile ? "mobile-" : "desktop-") + name + ".png",
    });
  };
  async function start(level, random) {
    await page.locator("main select:visible").selectOption(level);
    await page.evaluate(value => { Math.random = () => value; }, random);
    await choose("Start training");
    await field.waitFor();
    assert.ok(await field.isDisabled());
    const original = await board.getAttribute("aria-label");
    assert.match(original, /original position/);
    await ready();
    await fit();
    return original;
  }
  const hasPiece = square => board.locator(`[data-square="${square}"] span[aria-hidden]`).count();
  const active = () => page.evaluate(() => sessionStorage.getItem("mychessmate.notation.active.v1"));
  try {
    await page.goto("/train");
    await click(page.locator('main a[href="/train/notation"]'));
    await text("Read & Execute").waitFor();
    assert.equal(await text("Upcoming").count(), 0);
    await choose("Observe & Write");
    await text("Notation keyboard").waitFor();
    assert.equal(await text("Legal move indicators").count(), 0);
    await fit();
    if (!mobile) await choose("Notation keyboard");
    await start("beginner", 0);
    assert.equal(await text("Nc6").count(), 0);
    assert.ok(!(await board.getAttribute("aria-label")).includes("Nc6"));
    const box = await board.boundingBox();
    assert.ok(Math.abs(box.width - box.height) < 1 && box.y >= 0);
    await shot("writing");
    await choose("Show original");
    assert.equal(await hasPiece("b8"), 1);
    await choose("Show result");
    assert.equal(await hasPiece("c6"), 1);
    await choose("Replay move");
    assert.ok(await field.isEnabled());
    await page.getByRole("img", { name: /moved from b8 to c6/ }).waitFor();
    // Fractional vh key heights can round by a browser layout unit (1/64 px).
    assert.ok(Math.abs((await board.boundingBox()).y - box.y) < .1);
    await field.fill("  ");
    assert.ok(await text("Submit").isDisabled());
    if (mobile) {
      assert.equal(await field.getAttribute("inputmode"), "none");
      for (const name of ["Clear", "N", "b", "Backspace", "c", "6"]) {
        await click(page.getByRole("button", { name, exact: true }));
      }
      assert.equal(await field.inputValue(), "Nc6");
      await choose("Submit");
    } else {
      await field.fill(" Nc6 ");
      await field.press("Enter");
    }
    await text("Explain").waitFor();
    assert.ok(Math.abs((await board.boundingBox()).y - box.y) < .1);
    await choose("Explain");
    await click(page.getByRole("dialog").getByText("Next question"));
    await ready();
    const sessionId = await active();
    await page.reload();
    await ready();
    assert.equal(await active(), sessionId);
    assert.equal(await page.locator("dd:visible").first().innerText(), "1");
    await choose("End session");
    await text("Practice complete").waitFor();
    await choose("Change configuration");
    await choose("Fixed Challenge");
    await choose("Custom");
    await page.getByLabel("Question count", { exact: false }).fill("1");
    await choose("Black");
    const cases = [
      ["advanced", 0, "0-0", "e1", "g1", "f1"],
      ["advanced", .13, "0-0-0", "e1", "c1", "d1"],
      ["advanced", .32, "exd3", "e4", "d3"],
      ["advanced", .4, "a8=Q", "a7", "a8", "queen"],
      ["master", .06, "a8=N", "a7", "a8", "knight"],
      ["master", .11, "a8=R", "a7", "a8", "rook"],
      ["master", .16, "a8=B", "a7", "a8", "bishop"],
      ["intermediate", .87, "Qh5#", "d1", "h5"],
      ["master", .91, "Nd2", "b3", "d2"],
    ];
    for (const [i, [level, value, san, from, to, special]] of cases.entries()) {
      if (mobile && i === 2) await page.setViewportSize({ width: 812, height: 375 });
      if (mobile && i === 3) await page.setViewportSize({ width: 390, height: 844 });
      await start(level, value);
      assert.equal(await board.locator('[data-mark="last"]').count(), 2);
      assert.equal(await hasPiece(from), 0);
      assert.equal(await hasPiece(to), 1);
      if (i < 2) assert.equal(await hasPiece(special), 1);
      if (i === 2) assert.equal(await hasPiece("d4"), 0);
      if (i >= 3 && i <= 6) assert.match(await board.getAttribute("aria-label"), new RegExp(special));
      if (i === 4) await shot("writing-promotion");
      if (i === 0 && mobile) await choose("O-O");
      else await field.fill(san);
      await choose("Submit");
      await text("Practice complete").waitFor();
      assert.equal(await page.locator("dd:visible").nth(1).innerText(), i === 8 ? "0%" : "100%");
      if (i === 8) {
        await text("Mistake review").waitFor();
        await text("Nd2").waitFor();
        await text("Nb3d2").waitFor();
        await text("Include the full starting square.").waitFor();
        await text("Show original").waitFor();
        await choose("Replay move");
        await page.getByRole("img", { name: /moved from b3 to d2/ }).waitFor();
      }
      await choose("Change configuration");
    }
    await choose("Timed Challenge");
    await choose("Custom");
    await page.getByLabel("Seconds", { exact: true }).fill("10");
    await choose("Mixed");
    await start("mixed", .06);
    const timed = await active();
    await page.reload();
    await ready();
    assert.equal(await active(), timed);
    await choose("‹ Train");
    await choose("Continue training");
    await text("00:01").waitFor();
    await choose("Replay move");
    await text("Practice complete").waitFor();
    assert.equal(await page.locator("dd:visible").first().innerText(), "0");
    assert.equal(await active(), null);
    await choose("Train again");
    await ready();
    assert.notEqual(await active(), timed);
    await choose("‹ Train");
    await choose("End and leave");
    await page.waitForURL("**/train");
    await click(page.locator('main a[href="/train/notation"]:visible'));
    await text("Start training").waitFor();
    await text("Notation keyboard").waitFor();
    assert.deepEqual(errors, []);
  } catch (error) {
    console.log({ mobile, errors, body: (await page.locator("body").innerText()).slice(0, 550) });
    throw error;
  } finally {
    await context.close();
  }
}

test("Observe & Write on desktop and simulated touch", { timeout: 180000 }, async () => {
  const browser = await chromium.launch({ channel: "chrome", headless: true });
  try {
    await Promise.all([exercise(browser, false), exercise(browser, true)]);
  } finally {
    await browser.close();
  }
});

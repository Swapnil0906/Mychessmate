// Optional production checks using the same external runner as coordinate.browser.mjs.
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import test from "node:test";
import { themes } from "../src/lib/themes.ts";

const { chromium } = createRequire(import.meta.url)("playwright-core");
const baseURL = "http://127.0.0.1:" + (process.env.TRAINER_PORT || 3000);

async function scenario(browser, mobile) {
  const context = await browser.newContext({
    baseURL, isMobile: mobile, hasTouch: mobile,
    viewport: mobile ? { width: 320, height: 640 } : { width: 1366, height: 850 },
  });
  const page = await context.newPage();
  page.setDefaultTimeout(9000);
  const errors = [];
  page.on("pageerror", error => errors.push(error.message));
  page.on("console", msg => {
    if (["error", "warning"].includes(msg.type())) errors.push(msg.text());
  });
  const text = name => page.getByText(name, { exact: true }).filter({ visible: true });
  const click = node => mobile ? node.tap() : node.click();
  const choose = name => click(text(name));
  const cell = square => page.locator(`.board:visible [data-square="${square}"]`);
  const board = page.locator(".board:visible");
  const ready = () => board.locator("button:enabled").first().waitFor();
  const id = () => page.evaluate(() => sessionStorage.getItem("mychessmate.notation.active.v1"));
  const fit = async () => assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  const shot = async name => {
    await page.evaluate(() => window.scrollTo(0, 0));
    if (process.env.TRAINER_SHOTS) await page.screenshot({
      path: process.env.TRAINER_SHOTS + "/" + (mobile ? "mobile-" : "desktop-") + name + ".png", fullPage: true,
    });
  };
  async function start(difficulty, value) {
    await page.locator("main select:visible").selectOption(difficulty);
    // A deterministic draw in an isolated test profile. IDs use crypto.
    await page.evaluate(n => { Math.random = () => n; }, value);
    await choose("Start training");
    await ready();
    await fit();
    assert.equal(await board.locator("[data-mark],[data-check],[data-legal]").count(), 0);
    const box = await board.boundingBox();
    assert.ok(Math.abs(box.width - box.height) < 1 && box.y >= 0 && box.y + box.height <= page.viewportSize().height,
      JSON.stringify(box));
  }

  try {
    await page.goto("/train");
    await click(page.locator('main a[href="/train/notation"]'));
    await text("Start training").waitFor();
    await fit();
    await shot("setup");
    await start("beginner", 0);
    await text("Nc6").waitFor();
    await shot("exercise");
    const initialBoard = await board.boundingBox();
    await click(cell("b8"));
    await click(cell("b5"));
    await text("Illegal move. Try again.").waitFor();
    if (mobile) {
      await click(cell("b8"));
      await click(cell("c6"));
    } else {
      await cell("b8").focus();
      for (const key of ["Enter", "ArrowRight", "ArrowDown", "ArrowDown", "Enter"]) await page.keyboard.press(key);
    }
    await text("Explain").waitFor();
    assert.equal((await board.boundingBox()).y, initialBoard.y);
    await choose("Explain");
    await page.getByRole("dialog").getByText("N stands for the knight.").waitFor();
    await click(page.getByRole("dialog").getByText("Next question"));
    await ready();
    await choose("‹ Train");
    await choose("Continue training");
    const active = await id();
    await page.reload();
    await ready();
    assert.equal(await id(), active);
    assert.equal(await page.locator("dd:visible").first().innerText(), "1");
    await choose("End session");
    await text("Practice complete").waitFor();
    assert.equal(await id(), null);
    await choose("Train again");
    await ready();
    assert.notEqual(await id(), active);
    await choose("‹ Train");
    await choose("End and leave");
    await page.waitForURL("**/train");
    await click(page.locator('main a[href="/train/notation"]:visible'));
    await choose("Fixed Challenge");
    await choose("Custom");
    const count = page.getByLabel("Question count", { exact: false });
    await count.fill("1001");
    assert.ok(await text("Start training").isDisabled());
    await count.fill("1");
    await choose("Black");
    await choose("Legal move indicators");
    const palettes = Object.keys(themes);
    const cases = [
      ["advanced", 0, "O-O", "e1", "g1"],
      ["advanced", .13, "O-O-O", "e1", "c1"],
      ["advanced", .32, "exd3", "e4", "d3"],
      ["advanced", .4, "a8=Q", "a7", "a8", "Queen"],
      ["master", .06, "a8=N", "a7", "a8", "Knight"],
      ["master", .11, "a8=R", "a7", "a8", "Rook"],
      ["master", .16, "a8=B", "a7", "a8", "Bishop"],
      ["intermediate", .87, "Qh5#", "d1", "h5"],
      ["master", .91, "Nb3d2", "b1", "d2"],
      ["master", .06, "a8=N", "a7", "a8", "Queen"],
    ];
    for (const [i, [level, value, san, from, to, choice]] of cases.entries()) {
      const palette = palettes[i % palettes.length];
      await page.evaluate(board => localStorage.setItem("mychessmate.appearance.v1",
        JSON.stringify({ theme: "forest", mode: "dark", board })), palette);
      if (mobile) await page.setViewportSize({ width: [320, 375, 390, 430, 812][i % 5], height: i % 5 === 4 ? 375 : 740 });
      await page.reload();
      await count.waitFor();
      await start(level, value);
      assert.equal(await page.locator("main h1:visible").innerText(), san);
      assert.equal(await board.locator("[data-square]").first().getAttribute("data-square"), "h1");
      assert.deepEqual(await page.evaluate(() => ["--board-light", "--board-dark"].map(name =>
        getComputedStyle(document.documentElement).getPropertyValue(name).trim())), [...themes[palette].board]);
      if (i === 2) await shot("monochrome");
      if (!mobile && i === 0) {
        const a = await cell(from).boundingBox(), b = await cell(to).boundingBox();
        await page.mouse.move(a.x + 10, a.y + 10);
        await page.mouse.down();
        await page.mouse.move(b.x + 10, b.y + 10, { steps: 8 });
        await page.mouse.up();
      } else {
        await click(cell(from));
        await cell(to).locator("[data-legal]").waitFor();
        await click(cell(to));
      }
      if (choice) {
        await choose("Cancel");
        assert.equal(await page.locator("dd:visible").first().innerText(), "0");
        await click(cell(from));
        await click(cell(to));
        await choose(choice);
      }
      await text("Practice complete").waitFor();
      await fit();
      assert.equal(await page.locator("dd:visible").nth(1).innerText(), i >= 8 ? "0%" : "100%");
      await choose("Show expected move");
      await choose("Show starting position");
      if (i === 8) {
        await text("Mistake review").waitFor();
        await shot("review");
      }
      await choose("Change configuration");
    }
    if (mobile) await page.setViewportSize({ width: 320, height: 640 });
    await choose("Timed Challenge");
    await choose("Custom");
    const seconds = page.getByLabel("Seconds", { exact: true });
    await seconds.fill("9");
    assert.ok(await text("Start training").isDisabled());
    await seconds.fill("10");
    await choose("Mixed");
    await start("mixed", .06);
    const timed = await id();
    await page.waitForTimeout(1300);
    await page.reload();
    await ready();
    assert.equal(await id(), timed);
    assert.notEqual(await page.locator("main strong:visible").first().innerText(), "00:10");
    await text("Practice complete").waitFor({ timeout: 12000 });
    await click(page.locator('nav:visible a[href="/"]'));
    await page.waitForURL(baseURL + "/");
    await click(page.locator('nav:visible a[href="/train"]'));
    await click(page.locator('main a[href="/train/notation"]:visible'));
    await text("Start training").waitFor();
    await start("master", .06);
    await click(cell("a7"));
    await click(cell("a8"));
    await text("Promote pawn").waitFor();
    await text("Practice complete").waitFor({ timeout: 12000 });
    assert.equal(await page.locator("dd:visible").first().innerText(), "0");
    assert.deepEqual(errors, []);
  } catch (error) {
    console.log({ mobile, errors, body: (await page.locator("body").innerText()).slice(0, 550) });
    throw error;
  } finally {
    await context.close();
  }
}

test("Read & Execute on desktop and simulated touch", { timeout: 180000 }, async () => {
  const browser = await chromium.launch({ channel: "chrome", headless: true });
  try {
    await Promise.all([scenario(browser, false), scenario(browser, true)]);
  } finally {
    await browser.close();
  }
});

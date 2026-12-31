// Optional production regression suite. Run against localhost in fresh contexts.
// Playwright is provided by the test environment, not bundled with the app.
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { test } from "node:test";

const { chromium } = createRequire(import.meta.url)("playwright-core");
const baseURL = "http://127.0.0.1:" + (process.env.TRAINER_PORT || 3000);

async function records(page) {
  return page.evaluate(async () => {
    const db = await new Promise((resolve, reject) => {
      const request = indexedDB.open("mychessmate.training");
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    const all = store => new Promise((resolve, reject) => {
      const request = db.transaction(store).objectStore(store).getAll();
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    const sessions = await all("sessions");
    const answers = await all("attempts");
    db.close();
    const id = sessionStorage.getItem("mychessmate.coordinates.active.v1");
    const checkpoint = JSON.parse(localStorage.getItem("mychessmate.coordinates.pending.v1." + id));
    return { id, sessions, answers, checkpoint };
  });
}

async function scenario(browser, mobile) {
  const context = await browser.newContext({
    baseURL, isMobile: mobile, hasTouch: mobile,
    viewport: mobile ? { width: 320, height: 640 } : { width: 1366, height: 850 },
  });
  const page = await context.newPage();
  page.setDefaultTimeout(6500);
  const errors = [];
  page.on("pageerror", error => errors.push(error.message));
  page.on("console", msg => {
    if (["error", "warning"].includes(msg.type())) errors.push(msg.text());
  });
  const text = name => page.getByText(name, { exact: true }).filter({ visible: true });
  const click = locator => mobile ? locator.tap() : locator.click();
  const choose = name => click(text(name));
  const ready = () => page.locator(".board:visible button:enabled").first().waitFor();
  const start = async () => { await choose("Start training"); await ready(); };
  const target = () => page.locator("main h1:visible").innerText();
  const timer = () => page.locator("section[aria-label='Coordinate Recognition']:visible strong").innerText();
  const answer = async () => {
    const square = await target();
    await click(page.locator(`.board:visible [data-square="${square}"]`));
    await ready();
    assert.notEqual(await target(), square);
  };
  const menu = () => click(page.locator("main a[href='/train/coordinates']:visible"));
  const fit = async () => assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  const submit = text("Start training");
  const input = name => page.getByLabel(name, { exact: true });

  await page.goto("/train/coordinates");
  await choose("Timed Challenge");
  await choose("Custom");
  await fit();
  for (const value of ["9", "-1", "1e1", "10.5", "60", ""]) {
    await input("Seconds").fill(value);
    assert(await submit.isDisabled());
  }
  await input("Seconds").fill("0");
  await input("Hours").fill("4");
  await text("Total · 04:00:00").waitFor();
  await input("Minutes").fill("1");
  assert(await submit.isDisabled());
  await choose("60 s");
  await start();
  for (let i = 0; i < 3; i++) await answer();
  const before = await records(page);
  const { deadline } = before.checkpoint;
  assert.equal(before.answers.length, 3);
  assert.equal(deadline, Date.parse(before.sessions[0].startedAt) + 60000);
  const other = await context.newPage();
  await other.bringToFront();
  // Headless Chromium can leave both tabs visible. In that case explicitly
  // suspend the first page so no JS countdown callbacks can execute.
  const client = await context.newCDPSession(page);
  const simulate = await page.evaluate(() => !document.hidden);
  if (simulate) await client.send("Page.setWebLifecycleState", { state: "frozen" });
  await new Promise(resolve => setTimeout(resolve, 15000));
  if (simulate) await client.send("Page.setWebLifecycleState", { state: "active" });
  await page.bringToFront();
  await other.close();
  for (const reload of [false, true]) {
    if (reload) await page.reload();
    await ready();
    await page.waitForTimeout(160);
    const display = await timer();
    assert.match(display, /^00:\d{2}$/);
    assert(Math.abs(Number(display.slice(3)) - Math.ceil((deadline - Date.now()) / 1000)) <= 1);
    const after = await records(page);
    assert.equal(after.id, before.id);
    assert.equal(after.checkpoint.deadline, deadline);
    assert.deepEqual(after.answers, before.answers);
  }
  await text("Practice complete").waitFor({ timeout: 50000 });
  await click(page.locator("nav:visible a[href='/']"));
  await text("Your next move.").waitFor();
  await click(page.locator("nav:visible a[href='/train']"));
  await menu();
  await submit.waitFor();
  await page.locator("button:enabled").filter({ hasText: "Start training" }).waitFor();
  assert(await page.getByRole("radio", { name: "60 s", exact: true }).isChecked());
  const completed = await records(page);
  assert.equal(completed.id, null);
  assert.equal(completed.sessions.length, 1);
  assert.equal(completed.sessions[0].status, "completed");
  assert.equal(Date.parse(completed.sessions[0].endedAt), deadline);
  assert.deepEqual(completed.answers, before.answers);

  await choose("Fixed Challenge");
  await choose("Custom");
  const count = page.getByLabel(/Question count/);
  for (const value of ["0", "-1", "1.2", "1e2", "1001", ""]) {
    await count.fill(value);
    assert(await submit.isDisabled());
  }
  await count.fill("1000");
  assert(await submit.isEnabled());
  await count.fill("2");
  await start();
  await answer();
  const fixed = await records(page);
  await page.reload();
  await ready();
  assert.equal((await records(page)).id, fixed.id);
  await text("1 / 2").waitFor();
  await click(page.locator(`.board:visible [data-square="${await target()}"]`));
  await choose("Train again");
  await ready();
  const again = await records(page);
  assert.notEqual(again.id, fixed.id);
  assert.equal(again.answers.length, 5);
  await choose("‹ Train");
  await page.keyboard.press("Escape");
  await answer();
  await choose("‹ Train");
  await choose("End and leave");
  await page.waitForURL("**/train");
  assert((await records(page)).sessions.some(s => s.id === again.id && s.status === "abandoned" && s.attempts === 1));
  await menu();
  await choose("Free Practice");
  await start();
  await answer();
  const free = await records(page);
  await page.reload();
  await ready();
  assert.equal((await records(page)).id, free.id);
  await choose("End session");
  await text("Practice complete").waitFor();
  await click(page.locator("header:visible a[href='/settings']:visible").first());
  await page.waitForURL("**/settings");
  await page.goBack();
  await submit.waitFor();
  await fit();
  await choose("Timed Challenge");
  await choose("Custom");
  await input("Minutes").fill("0");
  await input("Seconds").fill("10");
  await text("Total · 00:10").waitFor();
  await start();
  await choose("‹ Train");
  await page.waitForTimeout(1400);
  assert((await timer()) < "00:10");
  await choose("Continue training");
  const expiring = await records(page);
  // Delay the new page's scripts until the original deadline has passed.
  await page.route("**/_next/static/**/*.js", async route => {
    await new Promise(resolve => setTimeout(resolve, Math.max(0, expiring.checkpoint.deadline - Date.now() + 200)));
    await route.continue();
  });
  await page.reload({ timeout: 20000 });
  await text("Practice complete").waitFor();
  const final = await records(page);
  assert(final.sessions.some(s => s.id === expiring.id && s.status === "completed" && s.attempts === 0));
  assert.equal(final.sessions.length, expiring.sessions.length);
  assert.deepEqual(errors, []);
  await context.close();
}

test("coordinate lifecycle across desktop and simulated touch", { timeout: 150000 }, async () => {
  const browser = await chromium.launch({ channel: "chrome", headless: true });
  try {
    await Promise.all([scenario(browser, false), scenario(browser, true)]);
  } finally {
    await browser.close();
  }
});

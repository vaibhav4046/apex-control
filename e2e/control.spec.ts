import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";
import { spawn, type ChildProcess } from "node:child_process";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
// @ts-expect-error a plain JavaScript file without types
import { importRecording } from "../scripts/import-recording.mjs";

const HOSTED = "http://127.0.0.1:3211";
const DEV = "http://localhost:5173";
const PHONE = { width: 375, height: 812 };
const DESKTOP = { width: 1440, height: 900 };
const SHOTS = process.env.SCREENSHOTS;

async function shot(page: Page, name: string, fullPage = false) {
  if (SHOTS) await page.screenshot({ path: join(SHOTS, `${name}.png`), fullPage, animations: "disabled" });
}

async function noSideScroll(page: Page) {
  expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
}

/** Automatic rules of WCAG 2.2 A and AA, which include the text contrast. */
async function accessible(page: Page) {
  const { violations } = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21aa", "wcag22aa"]).analyze();
  expect(violations.map(({ id, nodes }) => [id, nodes.map((node) => node.html)])).toEqual([]);
}

function collectErrors(page: Page, errors: string[] = []) {
  page.on("console", (message) => message.type() === "error" && errors.push(message.text()));
  page.on("pageerror", (error) => errors.push(error.message));
  return errors;
}

test("a visitor without an account follows the sample run on two screens and approves it", async ({ browser }) => {
  const phone = await (await browser.newContext({ viewport: PHONE, hasTouch: true })).newPage();
  const desk = await (await browser.newContext({ viewport: DESKTOP })).newPage();
  const errors = collectErrors(desk, collectErrors(phone));

  await desk.goto(HOSTED);
  await shot(desk, "landing-desktop");
  await phone.goto(HOSTED);
  await noSideScroll(phone);
  await shot(phone, "landing-phone");
  await accessible(phone);
  await phone.getByRole("button", { name: "Watch the sample run" }).click();
  await expect(phone.getByRole("heading", { level: 1 })).toContainText("--json");
  await expect(phone.getByText("Sample data", { exact: true })).toBeVisible();

  // The same address on a second screen shows the same run.
  await desk.goto(phone.url());
  await expect(desk.locator(".worker-running").first()).toBeVisible({ timeout: 30_000 });
  await noSideScroll(phone);
  await expect(desk.locator(".worker-done")).toHaveCount(1, { timeout: 40_000 });
  await shot(desk, "run-desktop");
  await accessible(desk);
  await shot(phone, "run-phone");

  const approve = phone.getByRole("button", { name: "Approve and apply" });
  await expect(approve).toBeEnabled({ timeout: 70_000 });
  await noSideScroll(phone);
  await shot(phone, "review-phone", true);
  await accessible(phone);
  await shot(desk, "review-desktop", true);
  await approve.click();
  await expect(desk.locator(".fact-state")).toContainText("Applied");
  await expect(phone.getByText("No real file changed").first()).toBeVisible();
  expect(errors).toEqual([]);
});

test("a visitor can stop the sample run, and a wrong address says so", async ({ page }) => {
  await page.goto(HOSTED);
  await page.getByRole("button", { name: "Watch the sample run" }).click();
  await page.getByRole("button", { name: "Stop this run" }).click();
  await expect(page.locator(".fact-state")).toContainText("Stopped");
  await page.goto(`${HOSTED}/run/nothing-here`);
  await expect(page.getByRole("heading", { name: "This run is not here" })).toBeVisible();
  await page.goto(`${HOSTED}/nowhere`);
  await expect(page.getByRole("heading", { name: "There is no page here" })).toBeVisible();
});

test("an owner pairs a real bridge, starts a goal, approves the diff, and sees it go offline", async ({ browser }) => {
  const folder = mkdtempSync(join(tmpdir(), "apex-e2e-"));
  const project = mkdtempSync(join(tmpdir(), "apex-project-"));
  writeFileSync(join(project, "NOTES.md"), "- first note\n");
  const config = join(folder, "bridge.json");
  const python = (...args: string[]) =>
    spawn("uv", ["run", "--no-project", "--with", "httpx==0.28.1", "python", "-u", "apex_bridge.py", "--config", config, ...args], {
      cwd: "bridge",
      stdio: "pipe",
    });
  const finished = (child: ChildProcess) =>
    new Promise<void>((resolve, reject) => {
      let output = "";
      child.stdout?.on("data", (data) => (output += data));
      child.stderr?.on("data", (data) => (output += data));
      child.on("exit", (code) => (code === 0 ? resolve() : reject(new Error(output))));
    });

  const page = await (await browser.newContext({ viewport: PHONE, hasTouch: true })).newPage();
  const errors = collectErrors(page);
  await page.goto(DEV);
  // Computers from an earlier run of this test.
  await expect(page.getByRole("heading", { name: "Your computers" })).toBeVisible();
  while ((await page.locator(".device").count()) > 0) {
    const before = await page.locator(".device").count();
    await page.locator(".device").first().getByRole("button", { name: "Remove" }).click();
    await page.locator(".device").first().getByRole("button", { name: /^Remove / }).click();
    await expect(page.locator(".device")).toHaveCount(before - 1);
  }
  await expect(page.getByRole("heading", { name: "Pair your first computer" })).toBeVisible();
  await page.getByRole("button", { name: "Show a pairing code" }).click();
  const code = await page.locator(".pair-code").innerText();
  await noSideScroll(page);
  await shot(page, "pair-phone", true);
  await accessible(page);

  await finished(python("pair", code, "--server", HOSTED, "--name", "Test-laptop"));
  await finished(python("offer", "notes", project, "--check", "exit 0", "--share-diff"));
  const record = join(folder, "run.jsonl");
  let bridge = python("run", "--team", "example_team:make_team", "--record", record);
  try {
    await expect(page.getByText("Offers notes")).toBeVisible({ timeout: 30_000 });
    await expect(page.getByText("Online", { exact: true })).toBeVisible();
    await page.getByLabel("What should the team do?").fill("Write down the release date");
    await shot(page, "cockpit-phone", true);
    await accessible(page);
    await page.getByRole("button", { name: "Start", exact: true }).click();

    // The page opens the live run by itself when the computer answers.
    await expect(page).toHaveURL(/\/run\//, { timeout: 30_000 });
    await expect(page.getByText("notes on Test-laptop")).toBeVisible();
    const approve = page.getByRole("button", { name: "Approve and apply" });
    await expect(approve).toBeEnabled({ timeout: 30_000 });
    await expect(page.locator(".line-add")).toHaveText(/Write down the release date/);
    expect(readFileSync(join(project, "NOTES.md"), "utf8")).toBe("- first note\n");
    const everything = await page.locator("body").innerText();
    expect(everything).not.toContain(project);

    await approve.click();
    await expect(page.locator(".fact-state")).toContainText("Applied", { timeout: 20_000 });
    expect(readFileSync(join(project, "NOTES.md"), "utf8")).toBe("- first note\n- Write down the release date\n");
    await expect(page.getByText("You approved it at")).toBeVisible();

    // The record of this run can replace the sample on the public page.
    const { frames } = importRecording(readFileSync(record, "utf8"), { title: "Test", isRecord: true });
    expect(frames.at(-1).snapshot).toMatchObject({ state: "done", applied: false });
    expect(JSON.stringify(frames)).toContain("Write down the release date");

    // Without a sign-in the same address shows nothing.
    const stranger = await (await browser.newContext()).newPage();
    await stranger.goto(page.url().replace(DEV, HOSTED));
    await expect(stranger.getByRole("heading", { name: "This run is not here" })).toBeVisible();

    stopTree(bridge);
    await expect(page.getByText("Test-laptop is offline")).toBeVisible({ timeout: 75_000 });
    await page.evaluate(() => scrollTo(0, 0));
    await shot(page, "offline-phone");
    bridge = python("run", "--team", "example_team:make_team");
    await expect(page.getByText("Test-laptop is offline")).toBeHidden({ timeout: 30_000 });
  } finally {
    stopTree(bridge);
  }
  expect(errors).toEqual([]);
});

/** "uv run" starts Python as a child, so on Windows end the whole tree of this one process. */
function stopTree(child: ChildProcess) {
  if (process.platform === "win32") spawn("taskkill", ["/pid", String(child.pid), "/T", "/F"]);
  else child.kill("SIGINT");
}

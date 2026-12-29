import { readFile } from "node:fs/promises";
import { expect, test, type Page } from "@playwright/test";
import { strFromU8, unzipSync, zipSync } from "fflate";
import { OCTOBER, requirementWorkbook } from "../requirement-fixture";

const run = ` ${Date.now().toString(36)}`;
let page: Page;
const problems: string[] = [];

test.describe.configure({ mode: "serial" });
test.beforeAll(async ({ browser }) => {
  page = await browser.newPage();
  page.on("console", (m) => m.type() === "error" && problems.push(m.text()));
  page.on("pageerror", (e) => problems.push(e.message));
  await page.goto("/login");
  await page.getByLabel("Email").fill(process.env.E2E_ADMIN_EMAIL!);
  await page.getByLabel("Password", { exact: true }).fill(process.env.E2E_ADMIN_PASSWORD!);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page).toHaveURL(/dashboard/);
});
test.afterAll(() => expect(problems).toEqual([]));

const figure = (label: string) =>
  page.locator("dl > div", { has: page.getByText(label, { exact: true }) }).locator("dd");
async function make(name: string) {
  const [file] = await Promise.all([
    page.waitForEvent("download"),
    page.getByRole("button", { name: `Download ${name}` }).click(),
  ]);
  const files = unzipSync(new Uint8Array(await readFile(await file.path())));
  return {
    name: file.suggestedFilename(),
    text: Object.keys(files)
      .filter((f) => /^(ppt\/slides|xl)\/[^_]*\.xml$/.test(f))
      .map((f) => strFromU8(files[f]))
      .join(""),
  };
}

test("the Requirement workbook is imported and becomes the source of the reports", async () => {
  await page.goto("/master-data");
  const form = page.locator("form", {
    has: page.getByLabel("Latest Training Requirement Status workbook"),
  });
  await form.getByLabel("Latest Training Requirement Status workbook").setInputFiles({
    name: `Requirement${run}.xlsx`,
    mimeType: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    buffer: requirementWorkbook(OCTOBER(run)),
  });
  await form.getByRole("button", { name: "Compare with current data" }).click();
  await expect(page.getByText("Nothing is saved yet")).toBeVisible();
  await page.getByRole("button", { name: /^Import \d+ trainings$/ }).click();
  await expect(page.getByText("This version is imported and active.")).toBeVisible();
});

test("a monthly report is downloaded with one click", async () => {
  await page.goto("/training-reports?month=11&year=2026");
  await page.getByLabel("Month").selectOption("October");
  await expect(figure("Total trainings")).toHaveText("7");
  await expect(page.getByText("Not in the total: 1 without usable dates, 1 with a")).toBeVisible();
  const deck = await make("PowerPoint");
  expect(deck.name).toBe("CTaDel_External_Trainings_Oct26.pptx");
  expect(deck.text).toContain(`Soft Skills${run}`);
  const excel = await make("Excel");
  expect(excel.name).toBe("CTaDel_External_Trainings_Oct26.xlsx");
  expect(excel.text).toContain(`Kafka${run}`);
});

test("the AI settles a training that may be entered twice", async () => {
  await page.goto("/administration/ai");
  await page.getByLabel("API key").fill("test-key-1234");
  await page.getByRole("button", { name: "Test and save" }).click();
  await expect(page.getByText("Connected. The test request worked.")).toBeVisible();
  await page.goto("/training-reports?month=10&year=2026");
  await expect(figure("Total trainings")).toHaveText("6");
  await expect(page.getByText("Not in the total: 1 entered twice")).toBeVisible();
  expect((await make("Excel")).text).toContain("Already entered in sheet 2026");
  await page.goto("/administration/ai");
  await page.getByRole("button", { name: "Disconnect" }).click();
  await expect(page.getByText("Not connected")).toBeVisible();
});

test("an annual report has the monthly comparison", async () => {
  await page.goto("/training-reports?month=10&year=2026");
  await page.getByLabel("Month").selectOption("Whole year");
  await expect(page).toHaveURL(/month=all/);
  await expect(figure("Total trainings")).toHaveText("7");
  const deck = await make("PowerPoint");
  expect(deck.name).toBe("CTaDel_External_Trainings_2026.pptx");
  expect(deck.text).toContain("Trainings Each Month");
  expect((await make("Excel")).text).toContain("Monthly Comparison");
});

test("a sheet can be left out, and a status can count elsewhere", async () => {
  await page.goto("/training-reports/settings");
  await page.getByLabel("Demand Based").uncheck();
  await page.getByRole("button", { name: "Save source" }).click();
  await expect(page.getByText("Saved. New reports and the dashboard")).toBeVisible();
  await page.getByLabel("Closed").selectOption("completed");
  await page.getByRole("button", { name: "Save statuses" }).click();
  await expect(page.getByText("Saved. New reports count statuses")).toBeVisible();
  await page.goto("/training-reports?month=10&year=2026");
  await expect(figure("Cancelled")).toHaveText("0");
  await expect(figure("Completed")).toHaveText("4");

  await page.goto("/training-reports/settings");
  await page.getByLabel("Demand Based").check();
  await page.getByRole("button", { name: "Save source" }).click();
  await expect(page.getByText("Saved. New reports and the dashboard")).toBeVisible();
  await page.getByLabel("Closed").selectOption("");
  await page.getByRole("button", { name: "Save statuses" }).click();
  await expect(page.getByText("Saved. New reports count statuses")).toBeVisible();
});

test("two spellings are joined, get a logo and are separated again", async () => {
  await page.goto(`/master-data/accounts?q=${encodeURIComponent(`Acmee${run}`)}`);
  await page
    .getByRole("listitem")
    .filter({ hasText: `Acmee${run}` })
    .getByRole("link", { name: "Compare and join" })
    .first()
    .click();
  await page.getByLabel("Show this account as").fill(`Acme${run}`);
  await page.getByRole("button", { name: "Show under this name" }).click();
  await expect(page.getByRole("heading", { name: `Acme${run}`, exact: true })).toBeVisible();
  await expect(page.getByText(`written as Acmee${run}`)).toBeVisible();

  const logo = page.getByLabel("New logo");
  await logo.setInputFiles({ name: "a.png", mimeType: "image/png", buffer: Buffer.from("no") });
  await page.getByRole("button", { name: "Save logo" }).click();
  await expect(page.getByText("Use a PNG or JPEG picture")).toBeVisible();
  await logo.setInputFiles("public/ctadel-logo.png");
  await page.getByRole("button", { name: "Save logo" }).click();
  await expect(page.getByText("Logo saved.")).toBeVisible();
  await expect(page.getByRole("img", { name: `Acme${run} logo` })).toBeVisible();

  await page.getByRole("button", { name: "Separate" }).click();
  await expect(page.getByText(`written as Acmee${run}`)).toHaveCount(0);
});

test("logos from one zip file go to the accounts they are named after", async () => {
  await page.goto("/master-data/accounts");
  const picture = new Uint8Array(await readFile("public/ctadel-logo.png"));
  const zip = zipSync({
    [`logos/acmee${run}.png`]: picture,
    "logos/Nobody at all.png": picture,
    "notes.txt": new Uint8Array([1]),
  });
  const input = page.getByLabel("Logo files");
  await input.setInputFiles({
    name: "a.zip",
    mimeType: "application/zip",
    buffer: Buffer.from("no"),
  });
  await expect(page.getByText("This zip file could not be read.")).toBeVisible();
  await input.setInputFiles({
    name: "logos.zip",
    mimeType: "application/zip",
    buffer: Buffer.from(zip),
  });
  await expect(page.getByText("Nobody at all.png: No account has this name.")).toBeVisible();
  await page.getByRole("button", { name: "Save 1 logo" }).click();
  await expect(page.getByText("1 logo saved.")).toBeVisible();
  await expect(page.getByRole("img", { name: `Acmee${run} logo` })).toBeVisible();
});

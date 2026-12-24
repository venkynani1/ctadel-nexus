import { readFile } from "node:fs/promises";
import { expect, test, type Page } from "@playwright/test";
import { strFromU8, unzipSync } from "fflate";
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
  await page.getByLabel("Password").fill(process.env.E2E_ADMIN_PASSWORD!);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page).toHaveURL(/dashboard/);
});
test.afterAll(() => expect(problems).toEqual([]));

const figure = (label: string) =>
  page.locator("dl > div", { has: page.getByText(label, { exact: true }) }).locator("dd");
async function make(name: string) {
  await page.getByRole("button", { name: `Generate ${name}` }).click();
  const [file] = await Promise.all([
    page.waitForEvent("download"),
    page.getByRole("link", { name: `Download ${name}`, exact: true }).click(),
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

test("a monthly report shows its checks, follows the choices and downloads", async () => {
  await page.goto("/training-reports");
  await page.getByLabel("Month").selectOption("October");
  await page.getByLabel("Year").first().selectOption("2026");
  await page.getByRole("button", { name: "Generate Report", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Monthly report, October 2026" })).toBeVisible();
  // A tick from an earlier test run would point to another record, so the start is always the same.
  await expect(figure("Total requirements")).toHaveText("6");
  await expect(page.getByText("1 training has no usable dates")).toBeVisible();
  await expect(page.getByText("1 training looks entered twice")).toBeVisible();
  await expect(page.getByText("1 training began earlier and still ran")).toBeVisible();

  await page.getByLabel(`Kafka${run}`).check();
  await expect(figure("WIP")).toHaveText("1");
  await page.getByLabel(new RegExp(`Prompt Design${run}`)).check();
  await expect(figure("Completed")).toHaveText("2");
  await page.getByLabel("Note on the overview slide (optional)").fill(`** Note${run}`);

  const deck = await make("PowerPoint");
  expect(deck.name).toBe("CTaDel_External_Trainings_Oct26.pptx");
  expect(deck.text).toContain(`** Note${run}`);
  expect(deck.text).toContain(`Kafka${run}`);
  const excel = await make("Excel");
  expect(excel.name).toBe("CTaDel_External_Trainings_Oct26.xlsx");
  expect(excel.text).toContain(`Kafka${run}`);

  await page.goto("/training-reports");
  const row = page.getByRole("row").nth(1);
  await expect(row).toContainText("October 2026");
  await expect(row.getByRole("link", { name: /Download/ })).toHaveCount(2);
  await row.getByRole("link", { name: "October 2026" }).click();
  await expect(page.getByLabel(`Kafka${run}`)).toBeChecked();
});

test("an annual report has the monthly comparison", async () => {
  await page.goto("/training-reports");
  await page.getByRole("button", { name: "Generate Annual Report" }).click();
  await expect(page.getByRole("heading", { name: "Annual report, 2026" })).toBeVisible();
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
  await page.goto("/training-reports/review?month=10&year=2026");
  await expect(figure("Cancelled")).toHaveText("0");
  await expect(figure("Completed")).toHaveText("3");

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

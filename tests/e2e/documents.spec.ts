import { readFile } from "node:fs/promises";
import { expect, test, type Page } from "@playwright/test";
import { strFromU8, unzipSync } from "fflate";
import { metricsWorkbook } from "../metrics-fixture";

// Needs tests/e2e/fake-ai.mjs running and the app started with ANTHROPIC_BASE_URL=http://localhost:9100.
const run = Date.now().toString(36);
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
// The browser logs the refused forms itself.
test.afterAll(() => expect(problems.filter((p) => !p.includes("400"))).toEqual([]));

async function download(name: string) {
  const [file] = await Promise.all([
    page.waitForEvent("download"),
    page.getByRole("button", { name, exact: true }).click(),
  ]);
  return { name: file.suggestedFilename(), data: await readFile(await file.path()) };
}
const wordText = (data: Buffer) =>
  strFromU8(unzipSync(new Uint8Array(data))["word/document.xml"]).replace(/<[^>]+>/g, "");
const choose = async (data: Buffer) => {
  await page.goto("/master-data");
  await page.getByLabel("Latest CTaDel Metrics workbook").setInputFiles({
    name: `Metrics ${run}.xlsx`,
    mimeType: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    buffer: data,
  });
  await page
    .locator("form", { has: page.getByLabel("Latest CTaDel Metrics workbook") })
    .getByRole("button", { name: "Compare with current data" })
    .click();
};

test("a trainer evaluation form is filled in and downloaded", async () => {
  await page.goto("/trainer-evaluation");
  await expect(page.getByLabel("Evaluation mode")).toHaveValue("over_phone");
  await expect(page.getByLabel("Evaluation date")).toHaveValue(/^\d{4}-\d\d-\d\d$/);
  await page.getByLabel("Course name").fill(`Kafka ${run}`);
  await page.getByLabel("Vendor name").fill("Sample Vendor");
  await page.getByLabel("Trainer name").fill("Sample Trainer");
  await page.getByLabel("Evaluator 1 name").fill("Asha Rao");
  await page.getByLabel("Evaluator 1 email").fill("asha@example.test");
  await page.getByLabel("Evaluator 2 name").fill("Ben Lee");
  await page.getByRole("button", { name: "Download Word form" }).click();
  await expect(page.getByText("Enter a valid email for evaluator 2.")).toBeVisible();
  await page.getByLabel("Evaluator 2 email").fill("ben@example.test");
  const blank = await download("Download Word form");
  expect(blank.name).toBe(`Kafka ${run}_Sample Trainer_Sample Vendor_FeedbackForm.docx`);
  expect(wordText(blank.data)).toContain("Ben Lee, ben@example.test");

  await page.getByText("Add ratings and the decision (optional)").click();
  await page.getByLabel("Rating, Communication").selectOption("5");
  await page.getByLabel("Remarks, Communication").fill("Very clear");
  expect(wordText((await download("Download Word form")).data)).toContain("Very clear");
});

test("the Metrics workbook is previewed, imported, updated and restored", async () => {
  const first = [
    { title: `Java ${run} - Batch 1`, account: `Account ${run}` },
    {
      title: `Java ${run} - Batch 2`,
      account: `Account ${run}`,
      start: "2026-08-20",
      trainer: "Second Trainer",
      nominated: "65 (Client)",
    },
  ];
  await choose(await metricsWorkbook(first));
  await expect(page.getByText("Nothing is saved yet")).toBeVisible();
  await expect(page.getByText('Nominated (Count) is "65 (Client)"')).toBeVisible();
  await page.goto(`/training-feedback?q=${run}`);
  await expect(page.getByText("No rated training matches your search.")).toBeVisible();
  await page.goBack();
  await page.getByRole("button", { name: /^Import \d+ trainings$/ }).click();
  await expect(page.getByText("This version is imported and active.")).toBeVisible();

  await choose(await metricsWorkbook(first));
  await expect(page).toHaveURL(/master-data/);
  await expect(page.getByText("Every row").or(page.getByText("same file")).first()).toBeVisible();

  await choose(await metricsWorkbook([{ ...first[0], nominated: 44 }]));
  await expect(page.getByText("Nominated (Count): 31 to 44")).toBeVisible();
  await page.getByRole("button", { name: /^Import \d+ trainings$/ }).click();
  await expect(page.getByText("This version is imported and active.")).toBeVisible();
  await page.goto("/master-data");
  await page.getByText(/^Show \d+$/).click();
  await expect(page.getByText(`Java ${run} - Batch 2`)).toBeVisible();

  await page.getByRole("button", { name: "Restore" }).first().click();
  await expect(page.getByText("Nominated (Count): 44 to 31")).toBeVisible();
  await page.getByRole("button", { name: "Do not import" }).click();
  await expect(page).toHaveURL(/master-data$/);
});

test("a feedback report starts from the ratings and takes comments", async () => {
  await page.goto("/training-feedback");
  await page.getByLabel("Search trainings").fill(`account ${run}`);
  await page.getByRole("button", { name: "Search" }).click();
  await page.getByRole("link", { name: `Java ${run} - Batch 1` }).click();
  const comments = page.getByLabel("Comments");
  await expect(comments).toHaveValue(
    /training.*\n.*trainer.*\n.*design.*\n.*(organised|administration)/,
  );
  const first = (await comments.inputValue()).split("\n")[0];
  await comments.fill(`${await comments.inputValue()}\nLoved the labs`);
  await page.getByLabel("Prepared by").fill("Asha Rao");
  const word = await download("Download Word");
  expect(word.name).toBe(`Java ${run} - Batch 1_FeedbackForm.docx`);
  expect(wordText(word.data)).toContain("Loved the labs");
  expect(wordText(word.data)).toContain(first);
  const pdf = await download("Download PDF");
  expect(pdf.data.subarray(0, 5).toString()).toBe("%PDF-");
  await comments.fill("line\n".repeat(80));
  await page.getByRole("button", { name: "Download PDF" }).click();
  await expect(page.getByText(/lines too long for the one-page form/)).toBeVisible();
});

test("a training that is not in the workbook is typed in, and AI tidies its comments", async () => {
  await page.goto("/administration/ai");
  await page.getByLabel("API key").fill("test-key-1234");
  await page.getByRole("button", { name: "Test and save" }).click();
  await expect(page.getByText("Connected. The test request worked.")).toBeVisible();

  await page.goto("/training-feedback/new");
  await page.getByLabel("Course title").fill(`Go ${run}`);
  await page.getByLabel("Training Administration").fill("4");
  await page.getByLabel("Training Design and Methodology").fill("4.5");
  await page.getByLabel("Trainer Delivery").fill("5");
  await page.getByLabel("Comments").fill("labs usefull\nmore time 4 questions");
  await page.getByRole("button", { name: "Improve with AI" }).click();
  await expect(page.getByLabel("Comments")).toHaveValue(/The labs were useful\./);
  const text = wordText((await download("Download Word")).data);
  expect(text).toContain("More time for questions would help.");
  expect(text.split("4.5").length).toBeGreaterThan(2);

  await page.goto("/administration/ai");
  await page.getByRole("button", { name: "Disconnect" }).click();
  await expect(page.getByText("Not connected")).toBeVisible();
});

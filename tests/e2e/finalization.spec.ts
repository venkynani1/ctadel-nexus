import { expect, test, type Page } from "@playwright/test";
import { pdf } from "../fixtures";

const tag = Date.now().toString(36);
const press = (page: Page, name: string | RegExp) => page.getByRole("button", { name }).click();

async function signIn(page: Page, email: string, password: string) {
  await page.goto("/login");
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill(password);
  await press(page, "Sign in");
  await expect(page).toHaveURL(/dashboard|change-password/);
}
const asAdmin = (page: Page) =>
  signIn(page, process.env.E2E_ADMIN_EMAIL!, process.env.E2E_ADMIN_PASSWORD!);

test("a quotation file is added, found, previewed, archived and restored", async ({ page }) => {
  await asAdmin(page);
  await page.goto("/vendors/new");
  await page.getByLabel("Vendor name").fill(`Lemur ${tag}`);
  await press(page, /vendor/i);
  await expect(page.getByRole("heading", { level: 1, name: `Lemur ${tag}` })).toBeVisible();
  await page.getByRole("link", { name: "Add a file" }).click();
  await expect(page.locator("select[name=vendor]")).not.toHaveValue("");
  await page.getByLabel("Course, if it is for one").fill(`Lemur course ${tag}`);

  const add = async (name: string, buffer: Buffer) => {
    await page
      .getByLabel("File", { exact: true })
      .setInputFiles({ name, mimeType: "application/pdf", buffer });
    await press(page, "Save document");
  };
  await add("quote.pdf", Buffer.from("not a pdf"));
  await expect(page.getByRole("alert").filter({ hasText: "Use a PDF" })).toBeVisible();
  await add(`Lemur quote ${tag}.pdf`, pdf("Rate"));
  await expect(page.getByText(`Lemur quote ${tag}.pdf is saved.`)).toBeVisible();

  await page.goto("/documents");
  await page.getByLabel("Search").fill(tag);
  await page.locator("select[name=kind]").selectOption("vendor_quotation");
  await page.locator("select[name=vendor]").selectOption(`Lemur ${tag}`);
  await press(page, "Show");
  const row = page.getByRole("row", { name: new RegExp(`Lemur quote ${tag}`) });
  await expect(row).toContainText(`Lemur course ${tag}`);
  const href = await row.getByRole("link", { name: /^Download/ }).getAttribute("href");
  const shown = await page.request.get(`${href}?view`);
  expect(shown.headers()["content-disposition"]).toMatch(/^inline/);
  expect(shown.headers()["x-content-type-options"]).toBe("nosniff");
  expect((await page.request.get(href!)).headers()["content-disposition"]).toMatch(/^attachment/);

  await row.getByRole("button", { name: "Archive" }).click();
  await expect(page.getByText("No document matches these filters.")).toBeVisible();
  await page.getByLabel("Archived files only").check();
  await press(page, "Show");
  await row.getByRole("button", { name: "Restore" }).click();
  await expect(page.getByText("No document matches these filters.")).toBeVisible();
  await page.getByRole("link", { name: "Clear filters" }).click();
  await expect(page).toHaveURL(/documents$/);
  await expect(page.getByRole("row", { name: new RegExp(`Lemur quote ${tag}`) })).toBeVisible();

  await page.goto(`/administration/audit?q=${tag}&area=documents`);
  await expect(page.getByText(`downloaded Lemur quote ${tag}.pdf`).first()).toBeVisible();
  const log = await page.request.get("/administration/audit/export?area=documents");
  expect((await log.body()).subarray(0, 2).toString()).toBe("PK");
});

test("the assistant answers from records and keeps to the person's access", async ({
  page,
  browser,
}) => {
  await asAdmin(page);
  await page.goto("/administration/ai");
  await page.getByLabel("API key").fill("test-key-1234");
  await press(page, "Test and save");
  await expect(page.getByText("The test request worked.")).toBeVisible();

  await page.goto("/assistant");
  await press(page, "What were the monthly training totals this year?");
  const answer = page.getByText(/^The year 2026 has \d+ trainings\.$/);
  await expect(answer).toBeVisible();
  const total = (await answer.innerText()).match(/has (\d+)/)![1];
  await page.getByText(/^Training totals, 2026/).click();
  await expect(page.getByRole("row", { name: new RegExp(`^All of 2026 ${total} `) })).toBeVisible();

  await page.getByLabel("Ask something else").fill("Please invent a total");
  await press(page, "Ask");
  await expect(page.getByText(/here are the records themselves/)).toBeVisible();
  await expect(page.getByText("987654")).toHaveCount(0);

  await page.goto("/administration");
  await page.getByLabel("Full name").fill("Lena Lemur");
  await page.getByLabel("Email").fill(`lemur-${tag}@example.test`);
  await press(page, "Add user");
  const notice = page.getByRole("status").filter({ hasText: "temporary password" });
  const temporary = (await notice.innerText()).match(/temporary password (\S+)/)![1];
  const viewer = await (await browser.newContext()).newPage();
  await signIn(viewer, `lemur-${tag}@example.test`, temporary);
  await viewer.getByLabel("Current password").fill(temporary);
  await viewer.getByLabel("New password", { exact: true }).fill(`a-long-password-${tag}`);
  await viewer.getByLabel("Repeat new password").fill(`a-long-password-${tag}`);
  await press(viewer, "Change password");
  await expect(viewer).toHaveURL(/dashboard/);

  await viewer.goto("/assistant");
  await viewer.getByLabel("Your question").fill("Who has the lowest hourly rate?");
  await press(viewer, "Ask");
  await expect(viewer.getByText("You do not have access to vendor rates and costs.")).toBeVisible();
  await expect(viewer.locator("details")).toHaveCount(0);

  await viewer.goto(`/documents?q=${tag}`);
  await expect(viewer.getByText("No document matches these filters.")).toBeVisible();
  for (const path of ["/documents/new", "/master-data/attendance"]) {
    await viewer.goto(path);
    await expect(viewer).toHaveURL(/no-access/);
  }
  expect((await viewer.request.get("/administration/audit/export")).status()).toBe(403);
});

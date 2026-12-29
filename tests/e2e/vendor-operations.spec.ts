import { expect, test, type Page } from "@playwright/test";
import postgres from "postgres";
import { docx } from "../fixtures";

// Needs tests/e2e/fake-ai.mjs running and the app started with ANTHROPIC_BASE_URL=http://localhost:9100.
const run = Date.now().toString(36);
let page: Page;
const problems: string[] = [];

test.describe.configure({ mode: "serial" });
test.beforeAll(async ({ browser }) => {
  const context = await browser.newContext({ permissions: ["clipboard-read", "clipboard-write"] });
  page = await context.newPage();
  page.on("console", (m) => m.type() === "error" && problems.push(m.text()));
  page.on("pageerror", (e) => problems.push(e.message));
  await page.goto("/login");
  await page.getByLabel("Email").fill(process.env.E2E_ADMIN_EMAIL!);
  await page.getByLabel("Password", { exact: true }).fill(process.env.E2E_ADMIN_PASSWORD!);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page).toHaveURL(/dashboard/);
});
// The browser itself logs the one refused request with 409.
test.afterAll(() => expect(problems.filter((p) => !/\b409\b/.test(p))).toEqual([]));

test("the AI key is tested before it is saved, and never shown again", async () => {
  await page.goto("/administration/ai");
  await page.getByLabel("API key").fill("wrong-key-0000");
  await page.getByRole("button", { name: "Test and save" }).click();
  await expect(page.getByText("Not saved. The AI provider rejected the key.")).toBeVisible();
  await page.getByLabel("API key").fill("test-key-1234");
  await page.getByRole("button", { name: "Test and save" }).click();
  await expect(page.getByText("Connected. The test request worked.")).toBeVisible();
  await expect(page.getByText("Ends in 1234")).toBeVisible();
  await page.reload();
  expect(await page.content()).not.toContain("test-key-1234");
});

test("a key locked with another CREDENTIALS_KEY is explained and can be replaced", async () => {
  test.skip(!process.env.DATABASE_URL, "Needs the test database");
  const sql = postgres(process.env.DATABASE_URL!, { max: 1 });
  await sql`update nexus.integration_credentials set ciphertext = sha256('other') || sha256('key')
    where integration_key = 'ai'`;
  await sql.end();
  await page.reload();
  await page.getByRole("button", { name: "Test connection" }).click();
  await expect(page.getByText(/The saved AI key cannot be read/)).toBeVisible();
  await page.getByLabel("API key").fill("test-key-1234");
  await page.getByRole("button", { name: "Test and save" }).click();
  await expect(page.getByText("Connected. The test request worked.")).toBeVisible();
  await page.getByRole("button", { name: "Test connection" }).click();
  await expect(page.getByText("The connection works.")).toBeVisible();
});

test("a Word requirement becomes a reviewed record, then an email", async () => {
  await page.goto("/vendor-enquiry/new");
  await page.getByRole("button", { name: "Upload a file or screenshot" }).click();
  await page.getByLabel("File or screenshot").setInputFiles({
    name: "huge.txt",
    mimeType: "text/plain",
    buffer: Buffer.alloc(6 * 1024 * 1024, 65),
  });
  await page.getByRole("button", { name: "Read with AI" }).click();
  await expect(page.getByText("Files can be up to 4 MB.")).toBeVisible();
  await page.getByLabel("File or screenshot").setInputFiles({
    name: "requirement.docx",
    mimeType: "application/octet-stream",
    buffer: docx(["Kafka Streams training for 20 people"]),
  });
  await page.getByRole("button", { name: "Read with AI" }).click();
  await expect(page.getByRole("heading", { name: "Check what the AI found" })).toBeVisible();
  await expect(page.getByText("Kafka Streams training for 20 people")).toBeVisible();
  await expect(page.getByLabel("Course name")).toHaveValue("Kafka Streams");
  await expect(page.getByLabel("Mode of training")).toHaveValue("Virtual");
  await expect(page.getByLabel("Lab requirements")).toHaveValue("");
  await expect(page.getByLabel("Location")).toBeHidden();
  await page.getByLabel("Number of participants").fill("25");
  await page.getByRole("button", { name: "Save and write the email" }).click();

  const body = await page.getByLabel("Body", { exact: true }).inputValue();
  expect(body).toContain("Participants: 25");
  expect(body).toContain("Tentative dates: mid January");
  expect(body).not.toContain("Example Account");
  await page.getByLabel("Subject", { exact: true }).fill("Kafka enquiry, edited");
  await page.getByRole("button", { name: "Copy subject" }).click();
  await expect(page.getByRole("button", { name: "Copied" })).toBeVisible();
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe("Kafka enquiry, edited");
});

test("a changed requirement writes the email again", async () => {
  await page.goto("/vendor-enquiry/new");
  await page.getByLabel("Email or Excel contents").fill("Need Kafka");
  await page.getByRole("button", { name: "Read with AI" }).click();
  await page.getByLabel("Mode of training").selectOption("In person");
  await page.getByLabel("Location").fill("Pune");
  await page.getByRole("button", { name: "Save and write the email" }).click();
  const body = page.getByLabel("Body", { exact: true });
  await expect(body).toHaveValue(/Location: Pune/);
  await page.getByText("Edit requirement").click();
  await page.getByLabel("Location").fill("Chennai");
  await page.getByRole("button", { name: "Save requirement" }).click();
  await expect(body).toHaveValue(/Location: Chennai/);
});

test("typing it in works without AI, and disconnecting removes the key", async () => {
  await page.goto("/administration/ai");
  await page.getByRole("button", { name: "Disconnect" }).click();
  await expect(page.getByText("Not connected")).toBeVisible();
  await page.goto("/vendor-enquiry/new");
  await page.getByLabel("Course name").fill(`Typed ${run}`);
  await page.getByRole("button", { name: "Save and write the email" }).click();
  await expect(page.getByRole("heading", { name: `Typed ${run}`, level: 1 })).toBeVisible();
  await expect(page.getByText("Not provided").first()).toBeVisible();
});

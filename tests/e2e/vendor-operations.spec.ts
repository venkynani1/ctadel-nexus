import { expect, test, type Page } from "@playwright/test";
import { readSheet } from "read-excel-file/node";
import writeExcelFile from "write-excel-file/node";
import { docx } from "../fixtures";

// Needs tests/e2e/fake-ai.mjs running and the app started with ANTHROPIC_BASE_URL=http://localhost:9100.
const run = Date.now().toString(36);
const vendorA = `Alpha ${run}`;
const vendorB = `Beta ${run}`;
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
  await page.getByLabel("Password").fill(process.env.E2E_ADMIN_PASSWORD!);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page).toHaveURL(/dashboard/);
});
test.afterAll(() => expect(problems).toEqual([]));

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

test("vendors are added by hand, with contacts, trainers and quotations", async () => {
  await page.goto("/vendors/new");
  await page.getByLabel("Vendor name").fill(vendorA);
  await page.getByLabel("Specializations").fill("Kafka, Java");
  await page.getByRole("button", { name: "Add vendor" }).click();
  await expect(page.getByRole("heading", { name: vendorA, level: 1 })).toBeVisible();

  await page.getByText("Add a contact", { exact: true }).click();
  await page.getByLabel("Contact name").fill("Asha Rao");
  await page.getByLabel("Contact email").fill(`asha-${run}@example.test`);
  await page.getByRole("button", { name: "Save contact" }).click();
  await expect(page.getByText("Primary", { exact: true })).toBeVisible();

  await page.getByText("Add a trainer", { exact: true }).click();
  await page.getByLabel("Trainer name").fill("Ravi K");
  await page.getByLabel("Profile").last().fill("Kafka Streams, 9 years");
  await page.getByRole("button", { name: "Save trainer" }).click();
  await expect(page.getByRole("paragraph").filter({ hasText: "Ravi K" })).toBeVisible();

  await page.getByText("Add a quotation", { exact: true }).click();
  await page.getByLabel("Course", { exact: true }).fill("Kafka Streams");
  await page.getByLabel("Rate per hour").fill("2500");
  await page.getByRole("button", { name: "Save quotation" }).click();
  await expect(page.getByRole("cell", { name: "₹2,500" })).toBeVisible();
});

test("vendors are imported from Excel after a preview, and exported again", async () => {
  const header = [
    "Vendor Name",
    "Website",
    "Specializations",
    "Notes",
    "Contact Name",
    "Email",
    "Phone",
    "Designation",
    "Primary Contact",
  ];
  const file = async (email: string) => ({
    name: "vendors.xlsx",
    mimeType: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    buffer: await writeExcelFile(
      [header, [vendorB, "", "Python", "", "Ben Lee", email, "", "", "Yes"]].map((r) =>
        r.map((value) => ({ value })),
      ),
    ).toBuffer(),
  });
  await page.goto("/vendors/import");
  await page.getByLabel("Excel file").setInputFiles(await file("broken"));
  await page.getByRole("button", { name: "Check file" }).click();
  await expect(page.getByText('Row 2: "broken" is not a valid email.')).toBeVisible();
  await page.getByLabel("Excel file").setInputFiles(await file(`ben-${run}@example.test`));
  await page.getByRole("button", { name: "Check file" }).click();
  await expect(page.getByText(`1 new vendor: ${vendorB}`)).toBeVisible();
  await page.goto(`/vendors?q=${encodeURIComponent(vendorB)}`);
  await expect(page.getByText("No vendor matches your search.")).toBeVisible();

  await page.goto("/vendors/import");
  await page.getByLabel("Excel file").setInputFiles(await file(`ben-${run}@example.test`));
  await page.getByRole("button", { name: "Check file" }).click();
  await page.getByRole("button", { name: "Import now" }).click();
  await expect(page.getByText("Import finished.")).toBeVisible();

  const response = await page.request.get("/vendors/export");
  const rows = await readSheet(await response.body());
  expect(rows.find((r) => r[0] === vendorB)?.slice(4, 6)).toEqual([
    "Ben Lee",
    `ben-${run}@example.test`,
  ]);
});

test("a Word requirement becomes a reviewed record, then a group email", async () => {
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
  await page.getByRole("button", { name: "Confirm and choose vendors" }).click();

  const first = page.getByRole("row", { name: new RegExp(vendorA) });
  await expect(first.getByText("Suggested")).toBeVisible();
  await expect(first).toContainText("₹2,500 per hour");
  await first.getByRole("checkbox").check();
  await page.getByPlaceholder("Filter by vendor, skill or contact").fill(vendorB);
  await page
    .getByRole("row", { name: new RegExp(vendorB) })
    .getByRole("checkbox")
    .check();
  await expect(page.getByText("2 contacts selected")).toBeVisible();
  await page.getByRole("button", { name: "Draft emails" }).click();

  await expect(page.getByRole("heading", { name: "Group email" })).toBeVisible();
  const body = await page.getByLabel("Body", { exact: true }).inputValue();
  expect(body).toContain("Participants: 25");
  expect(body).toContain("Tentative dates: mid January");
  expect(body).not.toContain("Example Account");
  await page.getByRole("button", { name: "Copy recipients" }).click();
  await expect(page.getByRole("button", { name: "Copied" })).toBeVisible();
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(
    `asha-${run}@example.test; ben-${run}@example.test`,
  );
  await page.getByLabel("Subject", { exact: true }).fill("Kafka enquiry, edited");
  await page.getByRole("button", { name: "Mark as sent" }).click();
  await expect(page.getByText(/Marked as sent on/)).toBeVisible();
  await expect(page.getByLabel("Subject", { exact: true })).toHaveValue("Kafka enquiry, edited");
  await expect(page.getByLabel("Subject", { exact: true })).not.toBeEditable();
  await page.getByLabel(`Vendor replied ${vendorA}`).click();
  await expect(page.getByLabel(`Vendor replied ${vendorA}`)).toBeChecked();
  await page.reload();
  await expect(page.getByLabel(`Vendor replied ${vendorA}`)).toBeChecked();
});

test("a pasted requirement becomes individual emails that greet each contact", async () => {
  await page.goto("/vendor-enquiry/new");
  await page.getByLabel("Email or Excel contents").fill("Need Kafka");
  await page.getByRole("button", { name: "Read with AI" }).click();
  await page.getByLabel("Mode of training").selectOption("In person");
  await page.getByLabel("Location").fill("Pune");
  await page.getByRole("button", { name: "Confirm and choose vendors" }).click();
  for (const v of [vendorA, vendorB])
    await page
      .getByRole("row", { name: new RegExp(v) })
      .getByRole("checkbox")
      .check();
  await page.getByLabel("Individual emails").check();
  await page.getByRole("button", { name: "Draft emails" }).click();
  await expect(page.getByRole("heading", { name: "Individual emails" })).toBeVisible();
  const bodies = page.getByLabel("Body", { exact: true });
  await expect(bodies.nth(0)).toHaveValue(/^Dear Asha Rao,[\s\S]*Location: Pune/);
  await expect(bodies.nth(1)).toHaveValue(/^Dear Ben Lee,/);
  await page.getByRole("button", { name: "Mark as sent" }).first().click();
  await expect(page.getByText(/Marked as sent on/)).toHaveCount(1);
  await expect(page.getByRole("button", { name: "Mark as sent" })).toHaveCount(1);
});

test("typing it in works without AI, and disconnecting removes the key", async () => {
  await page.goto("/administration/ai");
  await page.getByRole("button", { name: "Disconnect" }).click();
  await expect(page.getByText("Not connected")).toBeVisible();
  await page.goto("/vendor-enquiry/new");
  await page.getByLabel("Course name").fill(`Typed ${run}`);
  await page.getByRole("button", { name: "Confirm and choose vendors" }).click();
  await expect(page.getByRole("heading", { name: `Typed ${run}`, level: 1 })).toBeVisible();
  await expect(page.getByText("Not provided").first()).toBeVisible();
});

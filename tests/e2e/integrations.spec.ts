import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { expect, test, type Page } from "@playwright/test";
import { metricsWorkbook } from "../metrics-fixture";

// Needs tests/e2e/fake-microsoft.mjs running, and the app started with
// MICROSOFT_LOGIN_URL=http://localhost:9200, MICROSOFT_GRAPH_URL=http://localhost:9200/v1.0
// and CRON_SECRET=test-cron-secret.
const run = Date.now().toString(36);
const TENANT = "11111111-1111-4111-8111-111111111111";
const CLIENT = "22222222-2222-4222-8222-222222222222";
let page: Page;
const problems: string[] = [];

type Remote = {
  refreshes: number;
  seen: string[];
  files: { name: string; versions: number; sha256: string }[];
};
const microsoft = async (command: object): Promise<Remote> =>
  (
    await fetch("http://localhost:9200/control", { method: "POST", body: JSON.stringify(command) })
  ).json();
const press = (name: string | RegExp) => page.getByRole("button", { name }).click();
const says = (text: string | RegExp) => expect(page.getByText(text).first()).toBeVisible();
const put = (data: Buffer) =>
  microsoft({
    file: { drive: "b!site-drive", name: "Metrics.xlsx", data: data.toString("base64") },
  });

test.describe.configure({ mode: "serial" });
test.beforeAll(async ({ browser }) => {
  await microsoft({ reset: true });
  page = await (await browser.newContext()).newPage();
  page.on("console", (m) => m.type() === "error" && problems.push(m.text()));
  page.on("pageerror", (e) => problems.push(e.message));
  await page.goto("/login");
  await page.getByLabel("Email").fill(process.env.E2E_ADMIN_EMAIL!);
  await page.getByLabel("Password").fill(process.env.E2E_ADMIN_PASSWORD!);
  await press("Sign in");
  await expect(page).toHaveURL(/dashboard/);
});
test.afterAll(() => expect(problems).toEqual([]));

test("the app registration is checked, and a wrong secret is explained", async () => {
  await page.goto("/integrations/microsoft");
  await expect(
    page.getByText("http://localhost:3000/integrations/microsoft/callback"),
  ).toBeVisible();
  await page.getByLabel("Directory (tenant) ID").fill("my-company");
  await page.getByLabel("Application (client) ID").fill(CLIENT);
  await page.getByLabel("Client secret").fill("wrong-secret-value");
  await press("Save");
  await says("Enter the Directory (tenant) ID.");
  await page.getByLabel("Directory (tenant) ID").fill(TENANT);
  await press("Save");
  await says("Saved. Now connect");

  await page.goto("/integrations/sharepoint");
  await press("Connect SharePoint");
  await says("Microsoft did not accept the client secret.");

  await page.goto("/integrations/microsoft");
  await page.getByLabel("Client secret").fill("test-client-secret-9876");
  await press("Save");
  await says("Saved, ends in 9876.");
  expect(await page.content()).not.toContain("test-client-secret-9876");
});

test("sign-in handles a cancelled, forged and foreign answer, then connects", async () => {
  await page.goto("/integrations/sharepoint");
  await microsoft({ faults: { signIn: "access_denied" } });
  await press("Connect SharePoint");
  await says("The sign-in was cancelled");

  await microsoft({ faults: { state: "forged" } });
  await press("Connect SharePoint");
  await says("took too long or was started somewhere else");

  await microsoft({ faults: { tenant: "99999999-9999-4999-8999-999999999999" } });
  await page.goto("/integrations/sharepoint");
  await press("Connect SharePoint");
  await says("does not belong to the registered organization");

  await microsoft({ faults: {} });
  await press("Connect SharePoint");
  await says("training@example.test");
  await says("Sites.Selected");
  await page.getByLabel("Site address").fill("https://example.com/sites/Training");
  await press("Use this site");
  await says("Paste the site's address");
  await page.getByLabel("Site address").fill("https://example.sharepoint.com/sites/Other");
  await press("Use this site");
  await says("Microsoft does not let this app open that site.");
  await page
    .getByLabel("Site address")
    .fill("https://example.sharepoint.com/sites/Training/Shared%20Documents/Forms/AllItems.aspx");
  await press("Use this site");
  await says("Training team, https://example.sharepoint.com/sites/Training");
});

test("folders are browsed, files go up and down, and earlier versions stay", async () => {
  await page.getByRole("link", { name: "Browse SharePoint" }).click();
  await page.getByRole("link", { name: "Documents" }).click();
  await page.getByRole("link", { name: "Training files" }).click();
  await expect(page.getByRole("heading", { name: "Training files" })).toBeVisible();
  for (const [value, name] of [
    ["documents", "Documents"],
    ["reports", "Training reports"],
  ]) {
    await page.getByLabel("Use it for").selectOption(value);
    await press("Use this folder");
    await says(`${name}: new files are saved to Documents / Training files`);
  }
  const file = {
    name: `Notes ${run}.pdf`,
    mimeType: "application/pdf",
    buffer: Buffer.from("%PDF-1"),
  };
  await page.getByLabel("File", { exact: true }).setInputFiles(file);
  await press("Upload");
  await says(`Notes ${run}.pdf is uploaded.`);
  await page.getByLabel("File", { exact: true }).setInputFiles(file);
  await press("Upload");
  await says("A file with this name already exists there.");

  await put(await metricsWorkbook([{ title: `Old ${run}` }]));
  const current = await metricsWorkbook([
    {
      title: `Spark ${run}`,
      start: "2026-10-05",
      end: "2026-10-06",
      scores: [null, null, null, null],
    },
  ]);
  await put(current);
  await page.reload();
  await page.getByRole("link", { name: "Metrics.xlsx" }).click();
  const [download] = await Promise.all([
    page.waitForEvent("download"),
    page.getByRole("link", { name: "Download" }).click(),
  ]);
  expect((await readFile(await download.path())).equals(current)).toBe(true);
  await expect(page.getByRole("link", { name: "Version 1.0" })).toBeVisible();
  const [old] = await Promise.all([
    page.waitForEvent("download"),
    page.getByRole("link", { name: "Version 1.0" }).click(),
  ]);
  expect((await readFile(await old.path())).equals(current)).toBe(false);
});

test("a changed workbook opens a preview and imports only after a person confirms", async () => {
  await page.getByLabel("This is the workbook for").selectOption("requirement_status");
  await press("Use this file");
  await says("The next synchronization compares it");
  await page.goto("/integrations/storage");
  await press("Sync now");
  await says("This is the CTaDel Metrics workbook, not Training Requirement Status.");
  await press("Stop watching");
  await says("No file is watched.");

  await page.goBack();
  await page.goto("/integrations/sharepoint/files");
  await page.getByRole("link", { name: "Documents" }).click();
  await page.getByRole("link", { name: "Training files" }).click();
  await page.getByRole("link", { name: "Metrics.xlsx" }).click();
  await page.getByLabel("This is the workbook for").selectOption("ctadel_metrics");
  await press("Use this file");
  await says("The next synchronization compares it");
  await page.goto("/integrations/storage");
  await press("Sync now");
  await says("CTaDel Metrics has a new version waiting for confirmation.");
  await press("Sync now");
  await says("CTaDel Metrics has not changed.");
  await press("Compare now");
  await expect(page).toHaveURL(/master-data\/[0-9a-f-]{36}/);
  await says("Nothing is saved yet");
  await press(/^Import \d+ trainings?$/);
  await says("This version is imported and active.");
  await page.goto("/integrations/storage");
  await press("Compare now");
  await says("This file is the same as the active version.");
});

test("a new report is copied by itself, and a locked file is sent again later", async () => {
  const make = async (title: string) => {
    await page.goto("/training-feedback/new");
    await page.getByLabel("Course title").fill(title);
    await page.getByLabel(/Generate even if/).check();
    await press("Generate Word and PDF");
    await expect(page).toHaveURL(/training-feedback\/[0-9a-f-]{36}/);
  };
  await make(`Go: 100% ${run}`);
  const [word] = await Promise.all([
    page.waitForEvent("download"),
    page.getByRole("link", { name: "Download Word" }).click(),
  ]);
  const hash = createHash("sha256")
    .update(await readFile(await word.path()))
    .digest("hex");
  await expect
    .poll(async () => (await microsoft({})).files.filter((f) => f.name.includes("Go")).length)
    .toBe(2);
  expect((await microsoft({})).files.some((f) => f.sha256 === hash)).toBe(true);

  await microsoft({ faults: { graph: { status: 423, code: "resourceLocked" } } });
  await make(`Rust ${run}`);
  await page.goto("/integrations/storage");
  await expect
    .poll(async () => {
      await page.reload();
      return page.getByText("The file is open or locked by someone.").count();
    })
    .toBe(2);
  await page.goto("/integrations");
  await says("2 files were not copied.");
  await microsoft({ faults: { busy: 1 } });
});

test("an expired sign-in renews itself, and a withdrawn one asks for a person", async () => {
  test.setTimeout(60_000);
  await page.goto("/integrations/sharepoint");
  const before = (await microsoft({ expireAccess: true })).refreshes;
  // The renewed sign-in is ten seconds old before another renewal is allowed.
  await page.waitForTimeout(10_500);
  await press("Test connection");
  await says("The connection works.");
  expect((await microsoft({})).refreshes).toBe(before + 1);

  await microsoft({ expireAccess: true, revoke: true });
  await page.waitForTimeout(10_500);
  await press("Test connection");
  await says("The Microsoft sign-in has expired. Connect again.");
  await expect(page.getByText("Sign in again").first()).toBeVisible();
  await page.goto("/dashboard");
  await says("SharePoint needs attention.");
  await page.goto("/integrations/sharepoint");
  await press("Sign in again");
  await expect(page.getByText("Connected", { exact: true })).toBeVisible();
  await says("Training team");

  await microsoft({ faults: { graph: { status: 500, code: "generalException" } } });
  await press("Test connection");
  await says("Microsoft is busy right now.");
  await microsoft({ faults: {} });
  await press("Test connection");
  await says("The connection works.");
});

test("Forms responses are mapped, linked by a person and become a report", async () => {
  const row = (Q1: number, Q2: number, Q3: string, Comments: string, Title = `spark ${run}`) => ({
    Title,
    Q1,
    Q2,
    Q3,
    Comments,
    Email: "respondent@example.test",
  });
  await microsoft({
    rows: [
      row(5, 4, "5", "Clear examples."),
      row(4, 4, "4", "More labs, please."),
      row(1, 1, "Excellent", "Test entry"),
      row(3, 3, "3", "Other batch"),
      row(2, 2, "2", "", `Unknown ${run}`),
    ],
  });
  await page.goto("/integrations/forms");
  await expect(page.getByRole("link", { name: "Documents" })).toHaveCount(0);
  await page.getByRole("link", { name: "Training feedback responses" }).click();
  await expect(page.locator("select[name=training]")).toBeVisible();
  await expect(page.getByRole("option", { name: "Created" })).toHaveCount(0);
  await page.locator("select[name=training]").selectOption("Title");
  await page.locator("select[name=admin]").selectOption("Q1");
  await page.locator("select[name=material]").selectOption("Q1");
  await page.locator("select[name=trainer]").selectOption("Q3");
  await page.getByRole("checkbox", { name: "Your comments" }).check();
  await press("Save and read responses");
  await says("Each part of the form needs its own column.");
  await page.locator("select[name=material]").selectOption("Q2");
  await press("Save and read responses");
  await says("Saved. 5 new responses were read.");
  const asked = (await microsoft({})).seen.filter((s) => s.includes("/items"));
  expect(asked.length).toBeGreaterThan(2);
  expect(asked.some((s) => s.includes("Email"))).toBe(false);

  await page.goto("/training-feedback");
  await page.getByRole("link", { name: "Forms responses" }).click();
  await page.getByRole("link", { name: `spark ${run}` }).click();
  await expect(
    page.getByRole("radio", { name: new RegExp(`Spark ${run} Same title`) }),
  ).toBeChecked();
  await page.getByRole("checkbox", { name: /Other batch/ }).uncheck();
  await press("Link to this training");
  await expect(page).toHaveURL(/training-feedback\/forms\/[0-9a-f-]{36}/);
  await says("3 of 3 responses counted");
  await says("Not a score from 0 to 5: Trainer: Excellent");
  await page
    .getByRole("listitem")
    .filter({ hasText: "Test entry" })
    .getByRole("button", { name: "Leave out" })
    .click();
  await says("2 of 3 responses counted");
  await expect(page.getByLabel("Participant comments")).toHaveValue(/^[^T]*$/m);
  await expect(page.getByLabel("Participant comments")).not.toHaveValue(/Test entry/);
  await expect(page.locator("dd").filter({ hasText: /^4\.5$/ })).toHaveCount(2);
  await expect(page.locator("dd").filter({ hasText: /^4\.33$/ })).toHaveCount(1);

  // A change made elsewhere while the page is open must not slip into the report unseen.
  const other = await page.context().newPage();
  await other.goto(page.url());
  const clear = other.getByRole("listitem").filter({ hasText: "Clear examples." });
  await clear.getByRole("button", { name: "Leave out" }).click();
  await expect(other.getByText("1 of 3 responses counted")).toBeVisible();
  await press("Generate Word and PDF");
  await says("The responses changed while this page was open.");
  await clear.getByRole("button", { name: "Count it again" }).click();
  await expect(other.getByText("2 of 3 responses counted")).toBeVisible();
  await other.close();
  await page.reload();
  await press("Generate Word and PDF");
  await expect(page).toHaveURL(/training-feedback\/[0-9a-f-]{36}$/);
  await says("More labs, please.");
  await page.goto("/training-feedback/forms");
  await says("All in a report");
  await expect(page.getByRole("link", { name: `spark ${run}`, exact: true })).toBeVisible();
});

test("the daily run needs its secret and its switch", async ({ request }) => {
  const call = (secret?: string) =>
    request.get("/api/sync", {
      headers: secret ? { authorization: `Bearer ${secret}` } : {},
      maxRedirects: 0,
    });
  expect((await call()).status()).toBe(401);
  expect((await call("wrong")).status()).toBe(401);
  expect(await (await call("test-cron-secret")).json()).toEqual({ status: "off" });
  await page.goto("/integrations/storage");
  await press("Turn on the daily run");
  await says("Runs every day between 7 and 8 in the morning");
  // Files that failed less than a minute ago are left for the next run.
  await page.waitForTimeout(500);
  expect(await (await call("test-cron-secret")).json()).toEqual({ status: "ok", services: 2 });
  await page.reload();
  await says("daily run");
  await says("No new responses.");
  await press("Turn off the daily run");
  await says("Runs only when someone presses the button.");
});

test("OneDrive has its own sign-in, and disconnecting removes both", async () => {
  await page.goto("/integrations/onedrive");
  await press("Connect OneDrive");
  await says("Files.ReadWrite");
  await page.getByRole("link", { name: "Browse OneDrive" }).click();
  await page.getByRole("link", { name: "Training files" }).click();
  await expect(page.getByRole("heading", { name: "Training files" })).toBeVisible();
  const file = {
    name: `Mine ${run}.pdf`,
    mimeType: "application/pdf",
    buffer: Buffer.from("%PDF-2"),
  };
  await page.getByLabel("File", { exact: true }).setInputFiles(file);
  await press("Upload");
  await says(`Mine ${run}.pdf is uploaded.`);
  const hash = createHash("sha256").update(file.buffer).digest("hex");
  expect((await microsoft({})).files.some((f) => f.sha256 === hash)).toBe(true);
  await page.getByLabel("Use it for").selectOption("workbooks");
  await press("Use this folder");
  await says("Master workbooks: new files are saved to OneDrive / Training files");
  await page.goto("/integrations/onedrive");
  await press("Disconnect");
  await expect(page.getByText("Not connected")).toBeVisible();
  await page.goto("/integrations/onedrive/files");
  await expect(page).toHaveURL(/integrations\/onedrive$/);

  await page.goto("/integrations/storage");
  for (let n = 3; n > 0; n--) {
    await page.getByRole("button", { name: "Stop copying" }).first().click();
    await expect(page.getByRole("button", { name: "Stop copying" })).toHaveCount(n - 1);
  }
  await press("Stop watching");
  await says("No file is watched.");
  await page.goto("/integrations/forms");
  await press("Stop reading");
  await says("No form is connected yet.");
  await page.goto("/integrations/microsoft");
  await press("Remove");
  await says("It is encrypted and never shown again.");
  await page.goto("/integrations");
  await expect(page.getByText("Not connected")).toHaveCount(4);
  await page.goto("/administration/audit");
  await says("removed the Microsoft app registration");
});

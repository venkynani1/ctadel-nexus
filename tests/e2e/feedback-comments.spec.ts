import { readFile } from "node:fs/promises";
import { expect, test, type Page } from "@playwright/test";
import { strFromU8, unzipSync } from "fflate";
import { feedbackReport, FOUR, type Report } from "../feedback-report-fixture";
import { metricsWorkbook } from "../metrics-fixture";
import { readSource } from "../../src/lib/source-file";

const run = Date.now().toString(36);
const title = `Kafka ${run} - Batch 1`;
const campaign = `CMP-${run}`;
let page: Page;
const problems: string[] = [];
const sent: string[] = [];

test.describe.configure({ mode: "serial" });
test.beforeAll(async ({ browser }) => {
  page = await browser.newPage();
  page.on("console", (m) => m.type() === "error" && problems.push(m.text()));
  page.on("pageerror", (e) => problems.push(e.message));
  page.on("request", (r) => sent.push(decodeURIComponent(`${r.url()} ${r.postData() ?? ""}`)));
  await signIn(page, process.env.E2E_ADMIN_EMAIL!, process.env.E2E_ADMIN_PASSWORD!);
  await expect(page).toHaveURL(/dashboard/);

  // One course in two accounts, and one more.
  await page.goto("/master-data");
  await page.getByLabel("Latest CTaDel Metrics workbook").setInputFiles({
    name: `Metrics ${run}.xlsx`,
    mimeType: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    buffer: await metricsWorkbook([
      { title, account: `Account A ${run}` },
      { title, account: `Account B ${run}`, start: "2026-10-05", end: "2026-10-09" },
      { title: `Go ${run}`, account: `Account A ${run}` },
    ]),
  });
  await page
    .locator("form", { has: page.getByLabel("Latest CTaDel Metrics workbook") })
    .getByRole("button", { name: "Compare with current data" })
    .click();
  await page.getByRole("button", { name: /^Import \d+ trainings$/ }).click();
  await expect(page.getByText("This version is imported and active.")).toBeVisible();
  sent.length = 0;
});
test.afterAll(() => {
  expect(problems.filter((p) => !/40[03]/.test(p))).toEqual([]);
  // Nothing about the participants, no excluded comment and no file ever left the browser.
  expect(sent.join("\n")).not.toMatch(/secret/i);
  expect(sent.join("\n")).not.toContain("PK\u0003\u0004");
});

async function signIn(p: Page, email: string, password: string) {
  await p.goto("/login");
  await p.getByLabel("Email").fill(email);
  await p.getByLabel("Password", { exact: true }).fill(password);
  await p.getByRole("button", { name: "Sign in" }).click();
}
async function openBatch(account: "A" | "B", p = page) {
  await p.goto(`/training-feedback?q=${encodeURIComponent(`Account ${account} ${run}`)}`);
  await p.getByRole("link", { name: title }).click();
  await expect(p.getByText(`For ${title} · Account ${account} ${run}`)).toBeVisible();
}
const upload = async (r: Report = {}, p = page) =>
  p.getByLabel("Feedback report").setInputFiles({
    name: "renamed by someone.xlsx",
    mimeType: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    buffer: await feedbackReport({ campaign, training: title, responses: FOUR, ...r }),
  });
const dialog = (p = page) => p.getByRole("dialog", { name: "Review comments" });
const totals = async () =>
  (await dialog().locator("dl").last().innerText()).replace(/\s+/g, " ").trim();
const confirmBox = () => dialog().getByLabel(/This report belongs to the batch/);
const addButton = (n: number, p = page) =>
  dialog(p).getByRole("button", { name: `Add selected comments (${n})` });
const imported = (p = page) =>
  p.getByRole("region", { name: "Imported comments" }).getByRole("listitem");
async function download(name: string) {
  const [file] = await Promise.all([
    page.waitForEvent("download"),
    page.getByRole("button", { name, exact: true }).click(),
  ]);
  return readFile(await file.path());
}

test("nothing can be uploaded before a batch is chosen", async () => {
  await page.goto("/training-feedback/new");
  await expect(page.getByRole("button", { name: "Upload Comments" })).toBeDisabled();
  await expect(page.getByText("Choose a training from the Training Feedback list")).toBeVisible();
});

test("a wrong file, another training and mixed campaigns are refused", async () => {
  await openBatch("A");
  const refused = async (report: Report, why: RegExp) => {
    await upload(report);
    await expect(page.getByRole("alert")).toHaveText(why);
    await expect(dialog()).toBeHidden();
  };
  await refused({ training: `Kafka ${run} Batch 1` }, /This report is for .* not for/);
  await refused({ responses: [{ text: "a", campaign: "Z" }] }, /more than one campaign/);
  await refused({ responses: [{ text: { formula: "1+1" } }] }, /has a formula/);
  await page.getByLabel("Feedback report").setInputFiles({
    name: "a.xlsx",
    mimeType: "application/octet-stream",
    buffer: Buffer.alloc(5 * 1024 * 1024, 1),
  });
  await expect(page.getByRole("alert")).toHaveText(/up to 4 MB/);
  await expect(imported()).toHaveCount(0);
});

test("cancel changes nothing, and an empty report explains itself", async () => {
  await upload();
  await expect(dialog()).toContainText(campaign);
  await expect(dialog()).toContainText("20 Dec 2026");
  await expect(dialog()).toContainText(`Account A ${run}`);
  await expect(dialog()).toContainText("11 Aug to 1 Sep 2026");
  await expect(dialog()).toContainText("1 other batch has the same title.");
  expect(await totals()).toBe("2 New 0 Already imported 1 Blank 1 Excluded 0 Conflicting");
  await dialog().getByRole("button", { name: "Cancel" }).click();
  await expect(dialog()).toBeHidden();
  await page.reload();
  await expect(imported()).toHaveCount(0);

  await upload({ responses: [] });
  await expect(dialog()).toContainText("This report has no responses yet.");
  await expect(addButton(0)).toBeDisabled();
  await page.keyboard.press("Escape");
});

test("one comment is added, then the other, then nothing, then one more", async () => {
  await page.getByLabel("Participants' comments").fill("Typed by hand");
  await page.getByRole("button", { name: "Save typed comments" }).click();
  await expect(page.getByRole("button", { name: "Save typed comments" })).toBeDisabled();

  await upload();
  await expect(addButton(2)).toBeDisabled();
  await confirmBox().check();
  await dialog().getByRole("button", { name: "Clear selection" }).click();
  await expect(addButton(0)).toBeDisabled();
  await dialog().getByRole("button", { name: "Select all" }).click();
  await dialog()
    .getByLabel(/^First line/)
    .uncheck();
  await dialog().getByText("Show 2 skipped rows").click();
  await expect(dialog()).toContainText('Row 5. Marked "Invalid".');
  await addButton(1).click();
  await expect(page.getByText("1 comment added. 1 not selected.")).toBeVisible();
  await expect(imported()).toHaveCount(1);

  await upload();
  await expect(dialog()).toContainText("already linked to this batch");
  expect(await totals()).toBe("1 New 1 Already imported 1 Blank 1 Excluded 0 Conflicting");
  await addButton(1).click();
  await expect(imported()).toHaveCount(2);

  await upload();
  await expect(dialog()).toContainText("Every comment in this report is already imported.");
  await expect(addButton(0)).toBeDisabled();
  await dialog().getByRole("button", { name: "Cancel" }).click();

  const later = [...FOUR, { text: "The labs were useful." }];
  await upload({ responses: later });
  await addButton(1).click();
  await expect(page.getByText("1 comment added.")).toBeVisible();
  await expect(imported()).toHaveCount(3);

  await upload({ responses: [{ text: "The labs were <b>awful</b>." }, ...later.slice(1)] });
  expect(await totals()).toBe("0 New 2 Already imported 1 Blank 1 Excluded 1 Conflicting");
  await expect(dialog()).toContainText("The labs were <b>awful</b>.");
  await expect(addButton(0)).toBeDisabled();
  await page.keyboard.press("Escape");
});

test("typed and imported comments are there after a reload and in both files", async () => {
  await page.reload();
  await expect(page.getByLabel("Participants' comments")).toHaveValue("Typed by hand");
  await expect(imported()).toHaveCount(3);
  expect(await imported().nth(1).locator("span").innerText()).toBe(FOUR[1].text);
  await expect(page.getByText("4.75")).toBeVisible();

  const text = async () =>
    strFromU8(unzipSync(new Uint8Array(await download("Download Word")))["word/document.xml"])
      .replace(/<w:br\/>/g, "\n")
      .replace(/<[^>]+>/g, "");
  const word = await text();
  expect(word).toContain("Typed by hand");
  expect(word).toContain(FOUR[1].text as string);
  expect(word).toContain("4.75");
  expect(word).not.toMatch(/secret/i);

  // The PDF's own fonts have no Tamil letters, so that comment is left out of it.
  await page.getByRole("button", { name: "Download PDF" }).click();
  await expect(page.getByText(/The PDF cannot show .* Download Word instead/)).toBeVisible();
  await imported().nth(1).getByRole("button", { name: "Leave out" }).click();
  await expect(page.getByText("2 of 3 go in the report")).toBeVisible();
  const pdf = (await readSource(new Uint8Array(await download("Download PDF")), "a.pdf")).text;
  expect(pdf.split("The labs were useful.")).toHaveLength(3);
  expect(pdf).toContain("Typed by hand");
  expect(await text()).not.toContain("Second line");
  await imported().nth(1).getByRole("button", { name: "Put back" }).click();
  await expect(page.getByText("3 of 3 go in the report")).toBeVisible();

  // A download keeps what was typed since.
  await page.getByLabel("Participants' comments").fill("Typed by hand\nAnd one more");
  await text();
  await page.reload();
  await expect(page.getByLabel("Participants' comments")).toHaveValue(
    "Typed by hand\nAnd one more",
  );
});

test("the campaign cannot go to the other batch with the same title", async () => {
  await openBatch("B");
  await expect(imported()).toHaveCount(0);
  await upload();
  await expect(page.getByRole("alert")).toContainText(
    `already linked to another batch: ${title} · Account A ${run} · 11 Aug to 1 Sep 2026`,
  );
  await page.reload();
  await expect(imported()).toHaveCount(0);
});

test("two people adding the same report at once add each comment once", async ({ browser }) => {
  const other = await browser.newPage();
  await signIn(other, process.env.E2E_ADMIN_EMAIL!, process.env.E2E_ADMIN_PASSWORD!);
  await expect(other).toHaveURL(/dashboard/);
  const own = { campaign: `${campaign}-B` };
  await openBatch("B");
  await openBatch("B", other);
  for (const p of [page, other]) {
    await upload(own, p);
    await dialog(p)
      .getByLabel(/This report belongs/)
      .check();
  }
  await Promise.all([addButton(2).click(), addButton(2, other).click()]);
  for (const p of [page, other]) await expect(p.getByText(/comments? added\./)).toBeVisible();
  const said = await Promise.all(
    [page, other].map((p) => p.getByText(/comments? added\./).innerText()),
  );
  expect(said.sort()).toEqual(["0 comments added. 2 already there.", "2 comments added."]);
  await page.reload();
  await expect(imported()).toHaveCount(2);
  await other.close();
});

test("someone who may only view cannot open it or import through the server", async ({
  browser,
}) => {
  const batch = page.url().split("/").pop()!;
  await page.goto("/administration");
  const email = `reader-${run}@example.test`;
  await page.getByLabel("Full name").fill("Rhea Reader");
  await page.getByLabel("Email").fill(email);
  await page.getByRole("button", { name: "Add user" }).click();
  const notice = await page
    .getByRole("status")
    .filter({ hasText: "temporary password" })
    .innerText();
  const temporary = notice.match(/temporary password (\S+)/)![1];
  const reader = await (await browser.newContext()).newPage();
  await signIn(reader, email, temporary);
  await reader.getByLabel("Current password", { exact: true }).fill(temporary);
  await reader.getByLabel("New password", { exact: true }).fill("reader-password-1");
  await reader.getByLabel("Repeat new password", { exact: true }).fill("reader-password-1");
  await reader.getByRole("button", { name: "Change password" }).click();
  await expect(reader).toHaveURL(/dashboard/);
  await reader.goto(`/training-feedback?q=${run}`);
  await expect(reader.getByText(title).first()).toBeVisible();
  await expect(reader.getByRole("link", { name: title })).toHaveCount(0);
  const status = await reader.evaluate(
    async ([id, training]) => {
      const call = async (path: string, body?: Record<string, string>) =>
        (
          await fetch(`/api/${path}`, {
            method: body ? "POST" : "GET",
            headers: { "x-nexus": "1", "content-type": "application/x-www-form-urlencoded" },
            body: body && new URLSearchParams(body).toString(),
          })
        ).status;
      const rows = JSON.stringify([{ id: "x", at: "2026-12-19T10:00:00Z", body: "x" }]);
      return [
        await call(`page/feedback-one?id=${id}`),
        await call(`page/feedback-campaign?id=${id}&campaign=x`),
        await call("do/import-comments", { id, campaign: "x", training, rows, confirmed: "true" }),
        await call("do/save-comments", { id, comments: "x", version: "0" }),
        await call("do/show-comment", { id, shown: "false" }),
      ];
    },
    [batch, title],
  );
  expect(status).toEqual([403, 403, 403, 403, 403]);

  await page.goto("/administration/audit?area=master_data");
  await expect(
    page.getByText(
      new RegExp(`imported 2 feedback comments for ${title} from campaign ${campaign}-B`),
    ),
  ).toBeVisible();
  await expect(page.getByText("The labs were useful.")).toHaveCount(0);
});

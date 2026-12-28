import { expect, test, type Browser, type Page } from "@playwright/test";

const ADMIN = { email: process.env.E2E_ADMIN_EMAIL!, password: process.env.E2E_ADMIN_PASSWORD! };
const viewerEmail = `viewer-${Date.now()}@example.test`;
const VIEWER_PASSWORD = "a-long-viewer-password-1";

async function signIn(page: Page, email: string, password: string) {
  await page.goto("/login");
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password", { exact: true }).fill(password);
  await page.getByRole("button", { name: "Sign in" }).click();
}

async function newPage(browser: Browser) {
  const page = await (await browser.newContext()).newPage();
  const problems: string[] = [];
  page.on("console", (m) => m.type() === "error" && problems.push(m.text()));
  page.on("pageerror", (e) => problems.push(e.message));
  return { page, problems };
}

test("pages need a sign-in, and a wrong password says nothing about the account", async ({
  page,
}) => {
  for (const path of [
    "/dashboard",
    "/administration",
    "/settings",
    "/training-reports",
    "/vendor-enquiry",
  ]) {
    await page.goto(path);
    await expect(page).toHaveURL(/\/login$/);
  }
  await signIn(page, "nobody@example.test", "wrong-password");
  await expect(page.getByRole("alert").filter({ hasText: "not correct" })).toBeVisible();
});

test("a user's whole life: created, restricted, given access, deactivated", async ({ browser }) => {
  const { page: admin, problems } = await newPage(browser);
  await signIn(admin, ADMIN.email, ADMIN.password);
  await expect(admin.getByRole("heading", { name: "Dashboard" })).toBeVisible();

  await admin.goto("/administration");
  await admin.getByLabel("Full name").fill("Vik Viewer");
  await admin.getByLabel("Email").fill(viewerEmail);
  await admin.getByRole("button", { name: "Add user" }).click();
  const notice = await admin
    .getByRole("status")
    .filter({ hasText: "temporary password" })
    .innerText();
  const temporary = notice.match(/temporary password (\S+)/)![1];

  const { page: viewer, problems: viewerProblems } = await newPage(browser);
  await signIn(viewer, viewerEmail, temporary);
  await expect(viewer).toHaveURL(/change-password/);
  await viewer.goto("/dashboard");
  await expect(viewer).toHaveURL(/change-password/);
  await viewer.getByLabel("Current password", { exact: true }).fill(temporary);
  await viewer.getByLabel("New password", { exact: true }).fill(VIEWER_PASSWORD);
  await viewer.getByLabel("Repeat new password", { exact: true }).fill(VIEWER_PASSWORD);
  await viewer.getByRole("button", { name: "Change password" }).click();
  await expect(viewer).toHaveURL(/dashboard/);

  const menu = viewer.getByRole("navigation", { name: "Main" });
  await expect(menu.getByRole("link", { name: "Training Reports" })).toBeVisible();
  await expect(menu.getByRole("link", { name: "Administration" })).toHaveCount(0);
  for (const path of [
    "/administration",
    "/administration/audit",
    "/administration/ai",
    "/training-reports/settings",
    "/training-feedback/new",
    "/trainer-evaluation",
    "/master-data/attendance",
    "/vendor-enquiry",
  ]) {
    await viewer.goto(path);
    await expect(viewer).toHaveURL(/no-access/);
  }

  // The server refuses by itself, whatever the page shows.
  const headers = { "x-nexus": "1" };
  const ask = async (path: string) => (await viewer.request.get(`/api/${path}`)).status();
  for (const [path, status] of [
    ["report-data", 200],
    ["template?name=training-report.pptx", 200],
    ["template?name=training-feedback.docx", 403],
    ["template?name=trainer-evaluation.docx", 403],
    ["template?name=logos/logos.json", 404],
    ["template?name=../package.json", 404],
    ["page/users", 403],
    ["page/audit", 403],
    ["audit-export", 403],
    ["workbook?id=00000000-0000-4000-8000-000000000000", 403],
    ["page/constructor", 404],
  ] as const)
    expect(await ask(path), path).toBe(status);
  for (const name of ["create-user", "confirm-import", "save-ai", "save-role", "tidy-comments"]) {
    const send = await viewer.request.post(`/api/do/${name}`, { headers, form: { id: "x" } });
    expect(send.status() === 403 || "error" in (await send.json()), name).toBe(true);
  }
  // A form on another site cannot send the header, so its request is refused.
  expect((await viewer.request.post("/api/sign-out")).status()).toBe(403);
  const foreign = { ...headers, origin: "https://example.com" };
  expect((await viewer.request.post("/api/sign-out", { headers: foreign })).status()).toBe(403);

  await admin.goto("/administration");
  await admin
    .getByRole("row", { name: new RegExp(viewerEmail) })
    .getByRole("link")
    .click();
  await expect(admin).toHaveURL(/users/);
  await admin.getByLabel("Vendor Enquiry: view").selectOption("allow");
  await admin.getByRole("button", { name: "Save permissions" }).click();
  await expect(admin.getByText("Permissions saved.")).toBeVisible();
  await expect(admin.getByLabel("Vendor Enquiry: view")).toHaveValue("allow");
  await viewer.goto("/vendor-enquiry");
  await expect(viewer.getByRole("heading", { name: "Vendor Enquiry" })).toBeVisible();
  await expect(viewer.getByRole("link", { name: "New requirement" })).toHaveCount(0);

  await admin.getByLabel("Status").selectOption("false");
  await admin.getByRole("button", { name: "Save user" }).click();
  await expect(admin.getByText("User saved.")).toBeVisible();
  await expect(admin.getByLabel("Status")).toHaveValue("false");
  await viewer.goto("/dashboard");
  await expect(viewer).toHaveURL(/login/);
  await signIn(viewer, viewerEmail, VIEWER_PASSWORD);
  await expect(viewer.getByRole("alert").filter({ hasText: "inactive" })).toBeVisible();

  await admin.goto(`/administration/audit?q=${encodeURIComponent(viewerEmail)}`);
  await expect(admin.getByText(`added user ${viewerEmail} as viewer`)).toBeVisible();
  expect(problems).toEqual([]);
  // The browser itself notes every refusal this test asks for.
  expect(viewerProblems.filter((p) => !/status of (401|403|428)/.test(p))).toEqual([]);
});

test("the last Super Admin cannot be demoted, and role changes are kept", async ({ page }) => {
  await signIn(page, ADMIN.email, ADMIN.password);
  await expect(page).toHaveURL(/dashboard/);
  await page.goto("/administration");
  await page
    .getByRole("row", { name: new RegExp(ADMIN.email) })
    .getByRole("link")
    .click();
  await expect(page).toHaveURL(/users/);
  await page.getByLabel("Role").selectOption("viewer");
  await page.getByRole("button", { name: "Save user" }).click();
  await expect(page.getByText("At least one active Super Admin is required.")).toBeVisible();

  await page.goto("/administration/roles");
  const box = page.getByLabel("Viewer, Master Data: view");
  const before = await box.isChecked();
  await box.setChecked(!before);
  await page.getByRole("button", { name: "Save role" }).last().click();
  await expect(page.getByText("Role saved.")).toBeVisible();
  await page.reload();
  expect(await box.isChecked()).toBe(!before);
  await box.setChecked(before);
  await page.getByRole("button", { name: "Save role" }).last().click();
  await expect(page.getByText("Role saved.")).toBeVisible();

  await page.getByRole("button", { name: "Sign out" }).click();
  await expect(page).toHaveURL(/login/);
  await page.goto("/dashboard");
  await expect(page).toHaveURL(/login/);
});

test("sessions end on sign-out, on a password change and on a reset", async ({ browser }) => {
  const email = `sessions-${Date.now()}@example.test`;
  const { page: admin } = await newPage(browser);
  await signIn(admin, ADMIN.email, ADMIN.password);
  await expect(admin).toHaveURL(/dashboard/);
  const addUser = async (address: string) => {
    await admin.goto("/administration");
    await admin.getByLabel("Full name").fill("Sam Sessions");
    await admin.getByLabel("Email").fill(address);
    await admin.getByRole("button", { name: "Add user" }).click();
  };
  await addUser(email);
  const temporary = async () =>
    (
      await admin
        .getByRole("status")
        .filter({ hasText: /temporary password/i })
        .innerText()
    ).match(/(\w{4}-\w{4}-\w{4}-\w{4})/)![1];
  const first = await temporary();
  await addUser(email.toUpperCase());
  await expect(admin.getByText("A user with this email already exists.")).toBeVisible();

  const { page: laptop } = await newPage(browser);
  const { page: phone } = await newPage(browser);
  const change = async (page: Page, current: string, next: string) => {
    await page.getByLabel("Current password", { exact: true }).fill(current);
    await page.getByLabel("New password", { exact: true }).fill(next);
    await page.getByLabel("Repeat new password", { exact: true }).fill(next);
    await page.getByRole("button", { name: "Change password" }).click();
  };
  await signIn(laptop, email, first);
  await expect(laptop).toHaveURL(/change-password/);
  await change(laptop, first, "first-own-password-1");
  await expect(laptop).toHaveURL(/dashboard/);
  await signIn(phone, email, "first-own-password-1");
  await expect(phone).toHaveURL(/dashboard/);

  // A new password signs out the other device and keeps this one.
  await laptop.goto("/settings");
  await change(laptop, "not-my-password-1", "second-own-password-2");
  await expect(laptop.getByText("The current password is not correct.")).toBeVisible();
  await change(laptop, "first-own-password-1", "second-own-password-2");
  await expect(laptop.getByText("Other devices have been signed out.")).toBeVisible();
  await phone.goto("/dashboard");
  await expect(phone).toHaveURL(/login/);
  await laptop.goto("/dashboard");
  await expect(laptop).toHaveURL(/dashboard/);

  // A copy of the cookie is useless after signing out.
  const copy = await laptop.context().cookies();
  await laptop.getByRole("button", { name: "Sign out" }).click();
  await expect(laptop).toHaveURL(/login/);
  await laptop.context().addCookies(copy);
  await laptop.goto("/dashboard");
  await expect(laptop).toHaveURL(/login/);

  // A reset ends the session and brings back the forced change.
  await signIn(phone, email, "second-own-password-2");
  await expect(phone).toHaveURL(/dashboard/);
  await admin.goto("/administration");
  await admin
    .getByRole("row", { name: new RegExp(email) })
    .getByRole("link")
    .click();
  await admin.getByRole("button", { name: "Reset password" }).click();
  await expect(admin.getByRole("status").filter({ hasText: "Temporary" })).toBeVisible();
  const second = await temporary();
  await phone.goto("/dashboard");
  await expect(phone).toHaveURL(/login/);
  await signIn(phone, email, second);
  await expect(phone).toHaveURL(/change-password/);
});

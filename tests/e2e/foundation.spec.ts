import { expect, test, type Browser, type Page } from "@playwright/test";

const ADMIN = { email: process.env.E2E_ADMIN_EMAIL!, password: process.env.E2E_ADMIN_PASSWORD! };
const viewerEmail = `viewer-${Date.now()}@example.test`;
const VIEWER_PASSWORD = "a-long-viewer-password-1";

async function signIn(page: Page, email: string, password: string) {
  await page.goto("/login");
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill(password);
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
    "/vendors",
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
  await viewer.getByLabel("Current password").fill(temporary);
  await viewer.getByLabel("New password", { exact: true }).fill(VIEWER_PASSWORD);
  await viewer.getByLabel("Repeat new password").fill(VIEWER_PASSWORD);
  await viewer.getByRole("button", { name: "Change password" }).click();
  await expect(viewer).toHaveURL(/dashboard/);

  const menu = viewer.getByRole("navigation", { name: "Main" });
  await expect(menu.getByRole("link", { name: /Vendor Database/ })).toBeVisible();
  await expect(menu.getByRole("link", { name: "Administration" })).toHaveCount(0);
  for (const path of [
    "/administration",
    "/administration/audit",
    "/integrations",
    "/integrations/microsoft",
    "/integrations/sharepoint/files",
    "/integrations/storage",
    "/training-feedback/forms/link",
    "/vendor-enquiry",
    "/vendors/new",
    "/vendors/import",
  ]) {
    await viewer.goto(path);
    await expect(viewer).toHaveURL(/no-access/);
  }

  await admin.goto("/administration");
  await admin
    .getByRole("row", { name: new RegExp(viewerEmail) })
    .getByRole("link")
    .click();
  await expect(admin).toHaveURL(/users/);
  await admin.getByLabel("Integrations: view").selectOption("allow");
  await admin.getByRole("button", { name: "Save permissions" }).click();
  await expect(admin.getByText("Permissions saved.")).toBeVisible();
  await expect(admin.getByLabel("Integrations: view")).toHaveValue("allow");
  await viewer.goto("/integrations");
  await expect(viewer.getByRole("heading", { name: "Integrations" })).toBeVisible();
  await expect(viewer.getByRole("link", { name: /^Set up/ })).toHaveCount(0);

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
  expect(viewerProblems).toEqual([]);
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
  const box = page.getByLabel("Viewer, Attendance records: export");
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

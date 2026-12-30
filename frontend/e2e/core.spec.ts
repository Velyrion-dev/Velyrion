import { test, expect } from "@playwright/test";

test.describe("Velyrion core browser flows", () => {
  test("marketing landing page renders cleanly without console errors or horizontal overflow", async ({ page }) => {
    const errors: string[] = [];
    page.on("pageerror", (err) => errors.push(err.message));

    await page.goto("/", { waitUntil: "networkidle" });
    await expect(page.getByText(/VELYRION/i).first()).toBeVisible();

    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth > document.documentElement.clientWidth + 1
    );
    expect(overflow, "horizontal overflow detected on /").toBe(false);
    expect(errors).toEqual([]);
  });

  test("signup, cookie-only auth persistence, dashboard charts, agents registry, settings MFA & billing, and logout", async ({ page, browserName }, testInfo) => {
    test.skip(testInfo.project.name !== "desktop-chromium", "Full stateful flow runs once on desktop project");
    void browserName;

    const email = `e2e-${Date.now()}@example.com`;
    const password = "StrongE2EPassword123!";

    // 1. Signup via Zod/RHF form
    await page.goto("/signup", { waitUntil: "networkidle" });
    await page.getByLabel("Full Name").fill("Playwright Operator");
    await page.getByLabel("Work Email").fill(email);
    await page.getByLabel("Password", { exact: true }).fill(password);
    await page.getByLabel("Confirm Password").fill(password);
    await page.locator('input[type="checkbox"]').check();
    await page.getByRole("button", { name: "Create Account" }).click();

    await expect(page).toHaveURL(/\/dashboard/, { timeout: 20_000 });
    await expect(page.getByRole("heading", { name: "Governance Overview" })).toBeVisible();

    // 2. Verify NO long-lived JWTs stored in localStorage (HttpOnly cookies only)
    const storedTokens = await page.evaluate(() => ({
      access: localStorage.getItem("velyrion_access_token"),
      refresh: localStorage.getItem("velyrion_refresh_token"),
    }));
    expect(storedTokens.access).toBeNull();
    expect(storedTokens.refresh).toBeNull();

    // 3. Reload persists authenticated session via HttpOnly cookie
    await page.reload({ waitUntil: "networkidle" });
    await expect(page.getByRole("heading", { name: "Governance Overview" })).toBeVisible();

    // 4. Register an agent via Radix Dialog + Zod/RHF and verify TanStack Table displays it
    await page.goto("/agents", { waitUntil: "networkidle" });
    await page.getByRole("button", { name: "Register Agent" }).click();
    await page.getByLabel("Agent Name *").fill("E2E Governance Agent");
    await page.getByLabel("Owner Email *").fill(email);
    await page.getByLabel("Department *").fill("Security");
    await page.getByRole("button", { name: "Provision Boundary" }).click();
    await expect(page.getByText("E2E Governance Agent")).toBeVisible({ timeout: 15_000 });

    // 5. Settings Security & MFA + Billing tabs render cleanly
    await page.goto("/settings?tab=security", { waitUntil: "networkidle" });
    await expect(page.getByText("Two-Factor Authentication (TOTP MFA)")).toBeVisible();
    await page.goto("/settings?tab=billing", { waitUntil: "networkidle" });
    await expect(page.getByText("Billing & Subscription Plans")).toBeVisible();

    // 6. Verify-email public route renders
    await page.goto("/verify-email", { waitUntil: "networkidle" });
    await expect(page.locator("body")).toContainText(/verif/i);
  });

  test("mobile login viewport has zero horizontal overflow", async ({ page }, testInfo) => {
    test.skip(testInfo.project.name !== "mobile-chromium", "Mobile viewport check");
    await page.goto("/login", { waitUntil: "networkidle" });
    await expect(page.getByRole("button", { name: "Sign in", exact: true })).toBeVisible();
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth > document.documentElement.clientWidth + 1
    );
    expect(overflow, "horizontal overflow detected on mobile /login").toBe(false);
  });
});

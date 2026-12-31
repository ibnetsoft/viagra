import { expect, test } from "@playwright/test";

test("an open mobile app refreshes once when a new deployment is available", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  let latest = "local";
  let versionChecks = 0;
  let documentLoads = 0;
  await page.route("**/api/version*", (route) => {
    versionChecks++;
    return route.fulfill({ json: { version: latest } });
  });
  page.on("request", (request) => {
    if (request.isNavigationRequest() && request.url().includes("/app/bonuses")) documentLoads++;
  });
  const firstCheck = page.waitForResponse((response) => response.url().includes("/api/version"));
  await page.goto("/app/bonuses");
  await firstCheck;
  latest = "new-deployment";
  await page.evaluate(() => window.dispatchEvent(new Event("focus")));
  await page.waitForURL(/_appv=new-deployme/);
  await expect(page.getByRole("heading", { name: "원화·PV 지갑" })).toBeVisible();
  await expect.poll(() => versionChecks).toBeGreaterThanOrEqual(2);
  await page.evaluate(() => window.dispatchEvent(new Event("focus")));
  await expect.poll(() => versionChecks).toBeGreaterThanOrEqual(3);
  expect(documentLoads).toBe(2);
});

test("an open admin page updates itself when a deployment arrives", async ({ page }) => {
  await page.clock.install();
  let latest = "local";
  let documentLoads = 0;
  await page.route("**/api/version*", (route) => route.fulfill({ json: { version: latest } }));
  page.on("request", (request) => {
    if (request.isNavigationRequest() && request.url().includes("/admin")) documentLoads++;
  });
  const firstCheck = page.waitForResponse((response) => response.url().includes("/api/version"));
  await page.goto("/admin");
  await firstCheck;
  latest = "admin-deployment-2";
  await page.clock.fastForward(30_000);
  await page.waitForURL(/_appv=admin-deplo/);
  await expect(page.getByRole("heading", { name: "운영 현황을 한눈에" })).toBeVisible();
  expect(documentLoads).toBe(2);
});

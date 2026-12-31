import { expect, test } from "@playwright/test";

for (const portal of [
  { name: "member", page: "/app/bonuses", login: "/login" },
  { name: "admin", page: "/admin", login: "/admin/login" },
]) {
  test(`${portal.name} checks for a new deployment only on the login screen`, async ({ page }) => {
    await page.clock.install();
    let versionChecks = 0;
    await page.route("**/api/version*", (route) => {
      versionChecks++;
      return route.fulfill({ json: { version: "new-deployment" } });
    });

    await page.goto(portal.page);
    await page.clock.fastForward(30_000);
    await page.evaluate(() => window.dispatchEvent(new Event("focus")));
    expect(versionChecks).toBe(0);

    await page.goto(portal.login);
    await page.waitForURL(/_appv=new-deployme/);
    await page.waitForLoadState("networkidle");
    expect(versionChecks).toBeGreaterThanOrEqual(2);
    const checksAfterLogin = versionChecks;
    await page.clock.fastForward(30_000);
    await page.evaluate(() => window.dispatchEvent(new Event("focus")));
    expect(versionChecks).toBe(checksAfterLogin);
  });
}

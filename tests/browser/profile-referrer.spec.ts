import { expect, test } from "@playwright/test";

test.use({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });

test("member profile shows the referrer's name", async ({ page }) => {
  await page.goto("/app/profile");
  await expect(page.getByText("추천인 이름", { exact: true }).locator("..").locator("dd")).toHaveText("김민준");
});

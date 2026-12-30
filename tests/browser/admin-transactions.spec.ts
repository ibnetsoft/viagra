import { expect, test } from "@playwright/test";

test.use({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });

test("admin can inspect daily transactions on mobile", async ({ page }) => {
  await page.goto("/admin");
  await page.locator(".sidebar nav").getByRole("button", { name: "거래내역", exact: true }).click();
  await expect(page.getByRole("heading", { name: "일별 거래내역" })).toBeVisible();
  await page.getByRole("button", { name: "전체 기간" }).click();
  await expect(page.getByRole("columnheader", { name: "종류" })).toBeVisible();
  await expect(page.getByRole("columnheader", { name: "금액·수량" })).toBeVisible();
});

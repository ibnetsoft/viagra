import { test, expect } from "@playwright/test";

test("admin edits both counts and member sees them on the home bonus card", async ({ page }) => {
  await page.goto("/admin");
  await page.locator("nav").getByRole("button", { name: "회원 관리", exact: true }).click();
  await page.locator("tbody tr").filter({ has: page.locator("td:nth-child(3)").getByText("이서연", { exact: true }) })
    .getByRole("button", { name: "정보 수정" }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByRole("spinbutton", { name: "복주머니 개수" }).fill("5");
  await dialog.getByRole("spinbutton", { name: "보물상자 개수" }).fill("1");
  await dialog.getByRole("button", { name: "회원 정보 저장" }).click();
  await expect(dialog).not.toBeVisible();

  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/app");
  await expect(page.locator(".member-wallet-meta")).toContainText("복주머니: 5개");
  await expect(page.locator(".member-wallet-meta")).toContainText("보물상자: 1개");
  await page.reload();
  await expect(page.locator(".member-wallet-meta")).toContainText("복주머니: 5개");
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});

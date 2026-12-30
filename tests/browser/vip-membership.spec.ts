import { expect, test } from "@playwright/test";

test("admin promotes a member to VIP and the member sees the new label", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/admin");
  await page.locator(".sidebar nav").getByRole("button", { name: "회원 관리", exact: true }).click();
  const row = page.getByRole("row").filter({ hasText: "VP1002" });
  await row.getByRole("button", { name: "정보 수정" }).click();
  const dialog = page.getByRole("dialog");
  await expect(dialog).toContainText("회원 정보 수정");
  await dialog.getByRole("button", { name: "VIP 회원으로 등업" }).click();
  await expect(dialog).toContainText("회원 구분: VIP 회원");
  await expect(row).toContainText("VIP 회원");
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: "VIP 회원", exact: true }).click();
  await expect(page.locator("tbody tr")).toHaveCount(1);
  await page.goto("/app");
  await expect(page.locator(".member-grade").first()).toContainText("VIP 회원");
});

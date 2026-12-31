import { expect, test } from "@playwright/test";

test("admin adds bonus capacity to a VIP-labeled member without a purchase", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/admin");
  await page.getByRole("button", { name: "초기화", exact: true }).click();
  await page.evaluate(() => {
    const state = JSON.parse(localStorage.getItem("vital-partners-demo-v2")!);
    const member = state.members.find((row: { id: string }) => row.id === "demo-1");
    member.membership_tier = "vip";
    member.bonus_limit = 0;
    member.bonus_paid = 0;
    member.purchase_bonus_limit = 0;
    state.purchases = state.purchases.filter((row: { member_id: string }) => row.member_id !== "demo-1");
    localStorage.setItem("vital-partners-demo-v2", JSON.stringify(state));
  });
  await page.reload();
  await page.locator(".sidebar nav").getByRole("button", { name: "회원 관리", exact: true }).click();
  const row = page.getByRole("row").filter({ hasText: "VP1002" });
  await expect(row).toContainText("VIP 회원");
  await row.getByRole("button", { name: "정보 수정" }).click();
  const dialog = page.getByRole("dialog");
  await expect(dialog.getByRole("checkbox", { name: /VIP 회원/ })).toHaveCount(0);
  await expect(dialog.getByRole("button", { name: "VIP 설정 저장" })).toHaveCount(0);
  await dialog.getByRole("button", { name: "닫기" }).click();
  await expect(dialog).not.toBeVisible();

  await row.getByRole("button", { name: "충전·배송", exact: true }).click();
  await page.getByRole("region", { name: "선택 회원 충전 및 배송" })
    .getByRole("button", { name: "보너스 한도 추가" }).click();
  await dialog.getByLabel("추가할 보너스 한도 (원)").fill("500000");
  await dialog.getByLabel("처리 메모").fill("VIP 구분 없는 추가 한도 검증");
  await expect(dialog).toContainText("500,000원");
  await dialog.getByRole("button", { name: "보너스 한도 추가 확정" }).click();
  await expect(dialog).not.toBeVisible();
  const member = await page.evaluate(() => {
    const state = JSON.parse(localStorage.getItem("vital-partners-demo-v2")!);
    return state.members.find((row: { id: string }) => row.id === "demo-1");
  });
  expect(member.bonus_limit).toBe(500000);
  expect(member.membership_tier).toBe("vip");

  await page.goto("/app");
  await expect(page.locator(".member-limit")).toContainText("총 한도 500,000원");
});

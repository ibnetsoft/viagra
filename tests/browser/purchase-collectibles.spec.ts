import { test, expect } from "@playwright/test";
import { seedDemo } from "../../src/lib/demo";

test("5,500,000 won purchase adds three bags and one box on member home", async ({ page }) => {
  const data = seedDemo();
  data.members.find((m) => m.id === "demo-1")!.pv = 5_000_000;
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/app/products");
  await page.evaluate((saved) => localStorage.setItem("vital-partners-demo-v2", JSON.stringify(saved)), data);
  await page.reload();
  const card = page.locator(".member-product").filter({ hasText: "활력단 375개" });
  await expect(card).toContainText("보물상자 1개 · 복주머니 3개 추가");
  await card.getByRole("button", { name: "상품 선택 · PV로 구매" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "5,000,000 PV 결제 확정" }).click();
  await expect(page.getByRole("status")).toContainText("구매가 완료");
  await page.goto("/app");
  await expect(page.locator(".member-wallet-meta")).toContainText("복주머니: 3개");
  await expect(page.locator(".member-wallet-meta")).toContainText("보물상자: 1개");
  await page.reload();
  await expect(page.locator(".member-wallet-meta")).toContainText("보물상자: 1개");
});

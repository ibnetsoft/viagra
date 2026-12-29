import { expect, test } from "@playwright/test";
import { seedDemo } from "../../src/lib/demo";

test("bonus totals restart at zero while history remains visible", async ({ page }) => {
  const data = seedDemo();
  data.bonuses[0].created_at = new Date(Date.now() - 86_400_000).toISOString();
  data.bonusReportFrom = new Date(Date.now() - 60_000).toISOString();
  await page.goto("/admin");
  await page.evaluate((saved) => localStorage.setItem("vital-partners-demo-v2", JSON.stringify(saved)), data);
  await page.reload();
  const dashboard = page.locator(".stat-card").filter({ hasText: "누적 보너스 지급" });
  await expect(dashboard.locator(".stat-value")).toContainText("0");
  await expect(page.getByText("집계 초기화 이후 발생한 보너스가 없습니다.")).toBeVisible();
  await page.locator("nav button").filter({ hasText: "보너스 내역" }).click();
  await expect(page.locator(".stat-card").filter({ hasText: "실제 지급액" }).locator(".stat-value")).toContainText("0");
  await expect(page.getByText("보너스 합계는 집계 초기화 이후 기준입니다.", { exact: false })).toBeVisible();
  await expect(page.locator("tbody tr").filter({ hasText: "30,000원" })).toHaveCount(1);
  await page.evaluate(() => {
    const saved = JSON.parse(localStorage.getItem("vital-partners-demo-v2")!);
    saved.bonuses.unshift({ ...saved.bonuses[0], id: crypto.randomUUID(), event_key: "new-bonus", gross: 5000, paid: 5000, expired: 0, created_at: new Date().toISOString() });
    localStorage.setItem("vital-partners-demo-v2", JSON.stringify(saved));
  });
  await page.reload();
  await expect(dashboard.locator(".stat-value")).toContainText("5,000");
});

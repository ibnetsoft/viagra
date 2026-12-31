import { expect, test } from "@playwright/test";
import { seedDemo } from "../../src/lib/demo";

test("admin and member can inspect principal repayment separately", async ({ page }) => {
  const data = seedDemo();
  data.bonuses.unshift({
    id: crypto.randomUUID(), member_id: "demo-1", event_key: "principal:sample:2026-12-31",
    kind: "principal_repayment", gross: 20000, paid: 20000, expired: 0,
    reason: "", created_at: new Date().toISOString(),
  });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/admin");
  await page.evaluate((snapshot) => localStorage.setItem("vital-partners-demo-v2", JSON.stringify(snapshot)), data);
  await page.reload();
  await page.locator(".sidebar nav").getByRole("button", { name: "원금상환 내역" }).click();
  await expect(page.getByRole("heading", { name: "원금상환 내역", level: 1 })).toBeVisible();
  await expect(page.locator("tbody tr").filter({ hasText: "이서연" })).toContainText("20,000원");

  await page.goto("/app/bonuses");
  await page.getByRole("button", { name: "원금상환", exact: true }).click();
  await expect(page.locator(".member-bonus-row")).toHaveCount(1);
  await expect(page.locator(".member-bonus-row")).toContainText("원금상환");
  await expect(page.locator(".member-bonus-row")).toContainText("20,000원");
});

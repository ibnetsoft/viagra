import { test, expect } from "@playwright/test";
import { seedDemo } from "../../src/lib/demo";

test("admin can remove a center with historical sales when no members remain", async ({ page }) => {
  const data = seedDemo();
  for (const member of data.members)
    if (member.center_id === "center-demo") member.center_id = null;
  data.centerSales = [{
    purchase_id: "purchase-0",
    center_id: "center-demo",
    center_name: "서울 센터",
    owner_id: "demo-0",
    referrer_id: null,
    pv: 300000,
    day: "2026-09-01",
  }];
  data.bonuses.push({
    id: crypto.randomUUID(), member_id: "demo-0", event_key: "center:2026-09-01:center-demo",
    kind: "center", gross: 12000, paid: 12000, expired: 0, reason: "", created_at: new Date().toISOString(),
  });
  await page.addInitScript((state) => {
    localStorage.setItem("vital-partners-demo-v2", JSON.stringify(state));
  }, data);
  await page.goto("/admin");
  await page.locator("nav").getByRole("button", { name: "센터 관리" }).click();
  const row = page.locator("tbody tr").filter({ hasText: "서울 센터" });
  await expect(row.getByRole("button", { name: "삭제" })).toBeEnabled();
  page.once("dialog", (dialog) => dialog.accept());
  await row.getByRole("button", { name: "삭제" }).click();
  await expect(page.getByText("센터 목록 · 0개")).toBeVisible();
  const saved = await page.evaluate(() => JSON.parse(localStorage.getItem("vital-partners-demo-v2")!));
  expect(saved.centers).toHaveLength(0);
  expect(saved.centerSales).toHaveLength(1);
  expect(saved.bonuses.some((bonus: { kind: string }) => bonus.kind === "center")).toBe(true);
});

import { expect, test } from "@playwright/test";
import { seedDemo } from "../../src/lib/demo";

test("reset deposit totals start at zero while old credits remain and new credits accumulate", async ({
  page,
}) => {
  const data = seedDemo();
  data.topupReportFrom = new Date(Date.now() - 60_000).toISOString();
  await page.addInitScript((saved) => {
    localStorage.setItem("vital-partners-demo-v2", JSON.stringify(saved));
  }, data);
  await page.goto("/admin");

  const dashboardTotal = page
    .locator(".stat-card")
    .filter({ hasText: "누적 충전 입금액" });
  await expect(dashboardTotal.locator(".stat-value")).toContainText("0");
  await page.locator("nav button").filter({ hasText: "매출 관리" }).click();
  for (const title of [
    "총 충전 입금액",
    "최초 충전 입금액",
    "추가 충전 입금액",
  ]) {
    await expect(
      page
        .locator(".stat-card")
        .filter({ hasText: title })
        .locator(".stat-value"),
    ).toContainText("0");
  }
  await page.locator("nav button").filter({ hasText: "PV 충전" }).click();
  await expect(page.locator("tbody tr")).toHaveCount(7);

  await page.locator("nav button").filter({ hasText: "대시보드" }).click();
  await page.getByRole("button", { name: "수동 충전", exact: true }).click();
  await page
    .getByRole("combobox", { name: "충전할 회원" })
    .selectOption("demo-0");
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel("입금 확인 메모").fill("집계 초기화 이후 충전");
  await dialog.getByRole("checkbox").check();
  await dialog.getByRole("button", { name: "PV 충전 확정" }).click();
  await expect(dialog).not.toBeVisible();
  await page.locator("nav button").filter({ hasText: "대시보드" }).click();
  await expect(dashboardTotal.locator(".stat-value")).toContainText(
    "1,100,000",
  );

  await page.locator("nav button").filter({ hasText: "매출 관리" }).click();
  await expect(
    page
      .locator(".stat-card")
      .filter({ hasText: "최초 충전 입금액" })
      .locator(".stat-value"),
  ).toContainText("0");
  await expect(
    page
      .locator(".stat-card")
      .filter({ hasText: "추가 충전 입금액" })
      .locator(".stat-value"),
  ).toContainText("1,100,000");
});

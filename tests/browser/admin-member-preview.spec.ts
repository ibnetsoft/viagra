import { expect, test } from "@playwright/test";

test("admin opens a member's read-only app from the member list", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/admin");
  await page.getByRole("button", { name: "초기화", exact: true }).click();
  await page.locator(".sidebar nav").getByRole("button", { name: "회원 관리", exact: true }).click();
  const row = page.getByRole("row").filter({ hasText: "VP1002" });
  const link = row.getByRole("link", { name: "이서연 회원 화면 보기" });
  await expect(link).toHaveAttribute("target", "_blank");
  const [memberPage] = await Promise.all([page.context().waitForEvent("page"), link.click()]);
  await memberPage.waitForLoadState();
  await expect(memberPage).toHaveURL(/\/admin\/member\/demo-1$/);
  await expect(memberPage.getByText("관리자 조회 화면")).toBeVisible();
  await expect(memberPage.getByRole("heading", { name: /이서연님/ })).toBeVisible();

  await memberPage.getByRole("navigation", { name: "회원 앱 메뉴" })
    .getByRole("link", { name: "지갑" }).click();
  await expect(memberPage).toHaveURL(/\/admin\/member\/demo-1\/bonuses$/);
  await expect(memberPage.getByRole("heading", { name: "원화·PV 지갑" })).toBeVisible();
  await expect(memberPage.getByRole("group", { name: "지갑 작업" })).toHaveCount(0);

  await memberPage.getByRole("navigation", { name: "회원 앱 메뉴" })
    .getByRole("link", { name: "상품" }).click();
  await expect(memberPage.getByRole("button", { name: "상품 선택 · PV로 구매" })).toHaveCount(0);

  await memberPage.getByRole("navigation", { name: "회원 앱 메뉴" })
    .getByRole("link", { name: "내 정보" }).click();
  await expect(memberPage.getByRole("heading", { name: "기본 정보" })).toBeVisible();
  await expect(memberPage.getByRole("button", { name: "로그아웃" })).toHaveCount(0);
  await expect(page.getByRole("row").filter({ hasText: "VP1002" })).toBeVisible();
});

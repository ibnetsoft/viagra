import { expect, test, type Page } from "@playwright/test";

test.use({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });

async function expectReadableControls(page: Page, screen: string) {
  const tooSmall = await page.locator('input:not([type="hidden"]):not([type="checkbox"]):not([type="radio"]):not([type="range"]), select, textarea')
    .evaluateAll((elements) => elements.filter((element) => Number.parseFloat(getComputedStyle(element).fontSize) < 16)
      .map((element) => `${element.tagName.toLowerCase()}[name="${element.getAttribute("name") ?? ""}"] ${getComputedStyle(element).fontSize}`));
  expect(tooSmall, `${screen}: focused controls must render at 16px or larger on phones`).toEqual([]);
}

test("member login, signup and wallet inputs avoid iPhone focus zoom", async ({ page }) => {
  await page.goto("/login");
  await expectReadableControls(page, "회원 로그인");
  await page.getByRole("button", { name: "처음이신가요? 회원가입" }).click();
  await expectReadableControls(page, "회원가입");
  await page.goto("/admin/login");
  await expectReadableControls(page, "관리자 로그인");
  for (const route of ["/app/products", "/app/organization", "/app/orders", "/app/profile", "/app/notifications"]) {
    await page.goto(route);
    await expectReadableControls(page, route);
  }
  await page.goto("/app/profile");
  await page.getByRole("button", { name: "기본정보 변경" }).click();
  await expectReadableControls(page, "회원정보 수정");
  await page.getByRole("button", { name: /내 계좌 (등록|수정)/ }).click();
  await expectReadableControls(page, "개인 수령 계좌 수정");
  await page.goto("/app/bonuses");
  await expect(page.getByRole("dialog", { name: "법인 입금 계좌" })).not.toBeVisible();
  for (const tab of ["입금", "이체", "스왑", "출금"]) {
    await page.getByRole("group", { name: "지갑 작업" }).getByRole("button", { name: tab, exact: true }).click();
    if (tab === "입금")
      await page.getByRole("dialog", { name: "법인 입금 계좌" }).getByRole("button", { name: "닫기" }).click();
    await expectReadableControls(page, `지갑 ${tab}`);
  }
});

test("all admin workspace inputs avoid iPhone focus zoom", async ({ page }) => {
  await page.goto("/admin");
  for (const tab of ["공지 관리", "대시보드", "출금 관리", "거래내역", "매출 관리", "회원 관리", "센터 관리", "PV 충전", "배송 관리", "조직도", "보너스 내역", "운영 설정"]) {
    await page.locator(".sidebar nav button").filter({ hasText: tab }).click();
    await expectReadableControls(page, `관리자 ${tab}`);
  }
  await page.locator(".sidebar nav").getByRole("button", { name: "회원 관리", exact: true }).click();
  await page.getByRole("button", { name: "정보 수정" }).first().click();
  await expectReadableControls(page, "관리자 회원정보 수정 창");
  await page.setViewportSize({ width: 844, height: 390 });
  await expectReadableControls(page, "가로 화면");
});

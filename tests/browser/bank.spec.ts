import { test, expect } from "@playwright/test";
test("signup allows optional bank details and saved member bank is visible to admin", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/login");
  await page.getByRole("button", { name: "처음이신가요? 회원가입" }).click();
  await expect(page.getByRole("heading", { name: "내 보너스 수령 계좌 (선택)" })).toBeVisible();
  for (const name of ["국내은행", "계좌번호", "예금주"])
    await expect(
      page.getByRole(name === "국내은행" ? "combobox" : "textbox", {
        name,
        exact: true,
      }),
    ).not.toHaveAttribute("required", "");
  await page.goto("/app/profile");
  await expect(page.getByRole("heading", { name: "내 입금받을 계좌" })).toBeVisible();
  await expect(page.getByText("111-225971-04-017")).toHaveCount(0);
  await page.getByRole("button", { name: "내 계좌 등록", exact: true }).click();
  await page
    .getByRole("combobox", { name: "국내은행", exact: true })
    .selectOption("KB국민은행");
  await page.getByLabel("계좌번호", { exact: true }).fill("001-234-567890");
  await page.getByLabel("예금주", { exact: true }).fill("테스트 예금주");
  await page.getByRole("button", { name: "내 계좌 저장" }).click();
  await expect(page.getByText("001234567890", { exact: true })).toBeVisible();
  await page.reload();
  await expect(page.getByText("테스트 예금주", { exact: true })).toBeVisible();
  await page.goto("/app/bonuses");
  await page.getByRole("dialog", { name: "법인 입금 계좌" }).getByRole("button", { name: "닫기" }).click();
  await page.getByRole("group", { name: "지갑 작업" }).getByRole("button", { name: "출금" }).click();
  await expect(page.getByText("입금받을 내 계좌:", { exact: false })).toContainText("001234567890");
  await page.getByRole("link", { name: "계좌 수정" }).click();
  await expect(page).toHaveURL(/\/app\/profile#my-payout-account$/);
  await expect(page.locator("#my-payout-account")).toBeInViewport();
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
  await page.goto("/admin");
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page
    .locator("nav")
    .getByRole("button", { name: "회원 관리", exact: true })
    .click();
  await page
    .locator("tbody tr")
    .filter({
      has: page.locator("td:nth-child(3)").getByText("이서연", { exact: true }),
    })
    .getByRole("button", { name: "정보 수정" })
    .click();
  const dialog = page.getByRole("dialog");
  await expect(dialog.getByLabel("계좌번호", { exact: true })).toHaveValue(
    "001234567890",
  );
  await dialog.getByLabel("예금주", { exact: true }).fill("관리자 확인");
  await dialog.getByRole("button", { name: "회원 정보 저장" }).click();
  await page.goto("/app/profile");
  await expect(page.getByText("관리자 확인", { exact: true })).toBeVisible();
});

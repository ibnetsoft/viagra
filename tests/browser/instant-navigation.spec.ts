import { test, expect } from "@playwright/test";

test("member sections render without another page request or loading interstitial", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/app");
  await expect(page.getByRole("heading", { name: /이서연님/ })).toBeVisible();
  const pageRequests: string[] = [];
  page.on("request", (request) => {
    if (request.method() === "GET" && /\/app(?:\/|\?|$)/.test(request.url()) && request.headers()["rsc"])
      pageRequests.push(request.url());
  });
  const nav = page.getByRole("navigation", { name: "회원 앱 메뉴" });
  for (const [link, heading] of [
    ["상품", "상품"],
    ["구매·배송", "구매와 배송"],
    ["내 정보", "내 정보"],
    ["지갑", "원화·PV 지갑"],
    ["조직도", "나의 조직도"],
    ["홈", /이서연님/],
  ] as const) {
    await nav.getByRole("link", { name: link, exact: true }).click();
    await expect(page.getByRole("heading", { name: heading })).toBeVisible();
    await expect(page.getByText("화면을 불러오고 있어요")).toHaveCount(0);
    if (link === "지갑")
      await page.getByRole("dialog", { name: "법인 입금 계좌" }).getByRole("button", { name: "닫기" }).click();
  }
  expect(pageRequests).toEqual([]);
  await page.getByRole("link", { name: /알림함/ }).click();
  await expect(page.getByRole("heading", { name: "알림함" })).toBeVisible();
  await page.goBack();
  await expect(page.getByRole("heading", { name: /이서연님/ })).toBeVisible();
  await page.goBack();
  await expect(page.getByRole("heading", { name: "나의 조직도" })).toBeVisible();
  await page.reload();
  await expect(page.getByRole("heading", { name: "나의 조직도" })).toBeVisible();
});

import { expect, test } from "@playwright/test";

test("iPhone install row gives Safari home screen steps", async ({ page }) => {
  await page.addInitScript(() => {
    Object.defineProperty(navigator, "userAgent", {
      value:
        "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 Version/18.0 Mobile/15E148 Safari/604.1",
    });
  });
  await page.goto("/app/profile");
  await page.getByRole("button", { name: "홈 화면에 추가" }).click();
  await expect(page.getByRole("status")).toContainText(
    "Safari에서 공유 버튼 → 홈 화면에 추가",
  );
  const manifest = await page.request.get("/app/manifest.webmanifest");
  expect(manifest.ok()).toBe(true);
  expect(await manifest.json()).toMatchObject({
    id: "/app",
    start_url: "/app",
    scope: "/app",
    display: "standalone",
  });
});

test("install prompt captured on home remains available in profile", async ({
  page,
}) => {
  await page.goto("/app");
  await page.locator(".member-theme-toggle").click();
  const prevented = await page.evaluate(() => {
    const event = new Event("beforeinstallprompt", {
      cancelable: true,
    }) as Event & {
      prompt: () => Promise<{ outcome: string }>;
    };
    event.prompt = () => {
      (window as Window & { installPromptCalls?: number }).installPromptCalls =
        1;
      return Promise.resolve({ outcome: "accepted" });
    };
    window.dispatchEvent(event);
    return event.defaultPrevented;
  });
  expect(prevented).toBe(true);
  await page
    .getByRole("navigation", { name: "회원 앱 메뉴" })
    .getByRole("link", { name: "내 정보" })
    .click();
  await page.getByRole("button", { name: "홈 화면에 추가" }).click();
  expect(
    await page.evaluate(
      () =>
        (window as Window & { installPromptCalls?: number }).installPromptCalls,
    ),
  ).toBe(1);
  await page.evaluate(() => window.dispatchEvent(new Event("appinstalled")));
  await expect(
    page.getByRole("button", { name: "홈 화면에 추가됨" }),
  ).toBeDisabled();
});

test("installed home screen app shows installed state", async ({ page }) => {
  await page.addInitScript(() => {
    Object.defineProperty(navigator, "standalone", { value: true });
  });
  await page.goto("/app/profile");
  await expect(
    page.getByRole("button", { name: "홈 화면에 추가됨" }),
  ).toBeDisabled();
});

import { expect, test, type Page } from "@playwright/test";

test.use({
  viewport: { width: 390, height: 667 },
  isMobile: true,
  hasTouch: true,
});

async function swipe(
  page: Page,
  from: { x: number; y: number },
  to: { x: number; y: number },
) {
  const session = await page.context().newCDPSession(page);
  await session.send("Input.dispatchTouchEvent", {
    type: "touchStart",
    touchPoints: [from],
  });
  for (let step = 1; step <= 12; step++) {
    await session.send("Input.dispatchTouchEvent", {
      type: "touchMove",
      touchPoints: [
        {
          x: from.x + ((to.x - from.x) * step) / 12,
          y: from.y + ((to.y - from.y) * step) / 12,
        },
      ],
    });
    await page.waitForTimeout(12);
  }
  await session.send("Input.dispatchTouchEvent", {
    type: "touchEnd",
    touchPoints: [],
  });
  await page.waitForTimeout(300);
  await session.detach();
}

test("mobile admin navigation scrolls sideways to the last menu item", async ({ page }) => {
  await page.goto("/admin");
  const nav = page.locator(".sidebar nav");
  const sizes = await nav.evaluate((element) => ({
    visible: element.clientWidth,
    content: element.scrollWidth,
  }));
  expect(sizes.content).toBeGreaterThan(sizes.visible);
  const box = (await nav.boundingBox())!;
  await swipe(page,
    { x: box.x + box.width - 30, y: box.y + box.height / 2 },
    { x: box.x + 30, y: box.y + box.height / 2 },
  );
  expect(await nav.evaluate((element) => element.scrollLeft)).toBeGreaterThan(0);
  const last = nav.getByRole("button", { name: "운영 설정", exact: true });
  await last.scrollIntoViewIfNeeded();
  await last.click();
  await expect(page.locator(".breadcrumb strong")).toHaveText("운영 설정");
});

test("mobile admin withdrawal menu opens its own management page", async ({ page }) => {
  await page.goto("/admin");
  const nav = page.locator(".sidebar nav");
  const menu = nav.getByRole("button", { name: "출금 관리", exact: true });
  const navBox = (await nav.boundingBox())!;
  const menuBox = (await menu.boundingBox())!;
  expect(await nav.evaluate((element) => element.scrollLeft)).toBe(0);
  expect(menuBox.x).toBeGreaterThanOrEqual(navBox.x);
  expect(menuBox.x + menuBox.width).toBeLessThanOrEqual(navBox.x + navBox.width);
  await menu.click();
  await expect(page.locator(".breadcrumb strong")).toHaveText("출금 관리");
  await expect(page.getByRole("heading", { name: "출금 신청 관리" })).toBeVisible();
});

test("landscape phone can scroll the left admin sidebar to its last item", async ({ page }) => {
  await page.setViewportSize({ width: 844, height: 390 });
  await page.goto("/admin");
  const sidebar = page.locator(".sidebar");
  const sizes = await sidebar.evaluate((element) => ({
    visible: element.clientHeight,
    content: element.scrollHeight,
  }));
  expect(sizes.content).toBeGreaterThan(sizes.visible);
  const box = (await sidebar.boundingBox())!;
  const withdrawalBox = (await sidebar.getByRole("button", { name: "출금 관리", exact: true }).boundingBox())!;
  expect(withdrawalBox.y + withdrawalBox.height).toBeLessThanOrEqual(box.y + box.height);
  await swipe(page,
    { x: box.x + box.width / 2, y: box.y + box.height - 35 },
    { x: box.x + box.width / 2, y: box.y + 35 },
  );
  expect(await sidebar.evaluate((element) => element.scrollTop)).toBeGreaterThan(0);
  await sidebar.getByRole("button", { name: "운영 설정", exact: true }).click();
  await expect(page.locator(".breadcrumb strong")).toHaveText("운영 설정");
});

test("mobile organization chart pans by touch in the page and fullscreen", async ({
  page,
}) => {
  await page.goto("/admin");
  await page.locator("nav button").filter({ hasText: "조직도" }).click();
  const canvas = page.locator(".tree-canvas");
  const scale = canvas.locator(".tree-scale");
  const position = () => scale.evaluate((element) => {
    const matrix = new DOMMatrixReadOnly(getComputedStyle(element).transform);
    return { x: matrix.m41, y: matrix.m42 };
  });
  await canvas.scrollIntoViewIfNeeded();
  const box = await canvas.boundingBox();
  expect(box).not.toBeNull();
  const before = await position();
  await swipe(
    page,
    { x: box!.x + box!.width - 25, y: box!.y + box!.height / 2 },
    {
      x: box!.x + 30,
      y: box!.y + box!.height / 2,
    },
  );
  expect((await position()).x).toBeLessThan(before.x - 50);

  const pageBefore = await page.evaluate(() => scrollY);
  const currentBox = (await canvas.boundingBox())!;
  const beforeVertical = await position();
  await swipe(
    page,
    {
      x: currentBox.x + currentBox.width / 2,
      y: currentBox.y + currentBox.height - 40,
    },
    {
      x: currentBox.x + currentBox.width / 2,
      y: currentBox.y + currentBox.height - 190,
    },
  );
  expect((await position()).y).toBeLessThan(beforeVertical.y - 50);
  expect(await page.evaluate(() => scrollY)).toBe(pageBefore);

  await page.getByRole("button", { name: "전체화면" }).click();
  const fullscreenBox = (await canvas.boundingBox())!;
  const beforeFullscreen = await position();
  await swipe(
    page,
    {
      x: fullscreenBox.x + fullscreenBox.width / 2,
      y: fullscreenBox.y + fullscreenBox.height - 35,
    },
    {
      x: fullscreenBox.x + fullscreenBox.width / 2,
      y: fullscreenBox.y + fullscreenBox.height - 185,
    },
  );
  expect((await position()).y).toBeLessThan(beforeFullscreen.y - 50);
});

test("mobile admin reaches the bottom of pages and member edit dialog", async ({
  page,
}) => {
  await page.goto("/admin");
  for (const tab of ["대시보드", "센터 관리", "운영 설정", "공지 관리"]) {
    await page.locator("nav button").filter({ hasText: tab }).click();
    const footer = page.locator(".footer");
    await footer.scrollIntoViewIfNeeded();
    await expect(footer).toBeInViewport();
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth),
    ).toBeLessThanOrEqual(390);
  }
  await page.locator("nav button").filter({ hasText: "회원 관리" }).click();
  await page.getByRole("button", { name: "정보 수정" }).first().click();
  const dialog = page.getByRole("dialog");
  const save = dialog.getByRole("button", { name: "회원 정보 저장" });
  await save.scrollIntoViewIfNeeded();
  await expect(save).toBeInViewport();
  await save.click();
  await expect(dialog).not.toBeVisible();
});

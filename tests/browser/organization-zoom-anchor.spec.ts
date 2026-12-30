import { expect, test, type Locator, type Page } from "@playwright/test";

test.use({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });

async function chartCenter(scale: Locator) {
  return scale.evaluate((element) => {
    const viewport = element.parentElement!;
    const canvas = viewport.getBoundingClientRect();
    const chart = element.getBoundingClientRect();
    const zoom = new DOMMatrixReadOnly(getComputedStyle(element).transform).a;
    return {
      x: (canvas.left + canvas.width / 2 - chart.left) / zoom,
      y: (canvas.top + canvas.height / 2 - chart.top) / zoom,
    };
  });
}

async function panChart(page: Page, viewport: Locator) {
  await viewport.scrollIntoViewIfNeeded();
  const box = (await viewport.boundingBox())!;
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width / 2 - 55, box.y + box.height / 2 - 42, { steps: 5 });
  await page.mouse.up();
}

async function expectZoomKeepsCenter(page: Page, viewport: Locator, scale: Locator, zoomIn: Locator) {
  await panChart(page, viewport);
  const before = await chartCenter(scale);
  await zoomIn.click();
  const after = await chartCenter(scale);
  expect(Math.abs(after.x - before.x)).toBeLessThan(2);
  expect(Math.abs(after.y - before.y)).toBeLessThan(2);
  await page.waitForTimeout(150);
  const settled = await chartCenter(scale);
  expect(Math.abs(settled.x - before.x)).toBeLessThan(2);
  expect(Math.abs(settled.y - before.y)).toBeLessThan(2);
}

test("member organization stays at its viewed position when zoomed", async ({ page }) => {
  await page.goto("/app/organization");
  const viewport = page.locator(".member-org-viewport");
  await expect(viewport).toBeVisible();
  await expectZoomKeepsCenter(page, viewport, viewport.locator(".member-org-scale"),
    page.locator(".member-zoom-controls").getByRole("button", { name: "확대" }));
  await viewport.scrollIntoViewIfNeeded();
  const scale = viewport.locator(".member-org-scale");
  const beforePinch = await chartCenter(scale);
  const box = (await viewport.boundingBox())!;
  const x = box.x + box.width / 2;
  const y = box.y + box.height / 2;
  const session = await page.context().newCDPSession(page);
  await session.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ id: 1, x: x - 30, y }, { id: 2, x: x + 30, y }] });
  for (let step = 1; step <= 8; step++) {
    const distance = 30 + step * 6;
    await session.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [{ id: 1, x: x - distance, y }, { id: 2, x: x + distance, y }] });
    await page.waitForTimeout(12);
  }
  await expect.poll(() => scale.evaluate((element) => new DOMMatrixReadOnly(getComputedStyle(element).transform).a)).toBeGreaterThan(1.1);
  await session.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
  await session.detach();
  const afterPinch = await chartCenter(scale);
  expect(Math.abs(afterPinch.x - beforePinch.x)).toBeLessThan(2);
  expect(Math.abs(afterPinch.y - beforePinch.y)).toBeLessThan(2);
});

test("admin organization stays at its viewed position when zoomed", async ({ page }) => {
  await page.goto("/admin");
  await page.locator(".sidebar nav").getByRole("button", { name: "조직도" }).click();
  const viewport = page.locator(".tree-canvas");
  await expect(viewport).toBeVisible();
  await expectZoomKeepsCenter(page, viewport, viewport.locator(".tree-scale"),
    page.locator(".zoom-controls").getByRole("button", { name: "확대" }));
  const scale = viewport.locator(".tree-scale");
  const beforeWheel = await chartCenter(scale);
  const zoomBefore = await scale.evaluate((element) => new DOMMatrixReadOnly(getComputedStyle(element).transform).a);
  await viewport.evaluate((element) => {
    const rect = element.getBoundingClientRect();
    element.dispatchEvent(new WheelEvent("wheel", { ctrlKey: true, deltaY: -100,
      clientX: rect.left + rect.width / 2, clientY: rect.top + rect.height / 2,
      bubbles: true, cancelable: true }));
  });
  await expect.poll(() => scale.evaluate((element) => new DOMMatrixReadOnly(getComputedStyle(element).transform).a)).toBeGreaterThan(zoomBefore);
  const afterWheel = await chartCenter(scale);
  expect(Math.abs(afterWheel.x - beforeWheel.x)).toBeLessThan(2);
  expect(Math.abs(afterWheel.y - beforeWheel.y)).toBeLessThan(2);
});

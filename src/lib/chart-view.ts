type Point = { x: number; y: number };

// Keep the same chart point beneath the focal point when its scale changes.
// The chart element must use transform-origin: 0 0.
export function panForZoom(
  pan: Point,
  currentZoom: number,
  nextZoom: number,
  focal: Point,
  chartRect: Pick<DOMRect, "left" | "top">,
  nextFocal: Point = focal,
): Point {
  const ratio = nextZoom / currentZoom;
  return {
    x: Math.round(pan.x + nextFocal.x - focal.x + (focal.x - chartRect.left) * (1 - ratio)),
    y: Math.round(pan.y + nextFocal.y - focal.y + (focal.y - chartRect.top) * (1 - ratio)),
  };
}

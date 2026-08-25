export interface HorizontalBounds {
  left: number;
  right: number;
}

export interface RectBounds extends HorizontalBounds {
  top: number;
  bottom: number;
}

export function rangeAnchor(start: RectBounds, end: RectBounds): RectBounds {
  return {
    left: end.left,
    right: end.right,
    top: Math.min(start.top, end.top),
    bottom: Math.max(start.bottom, end.bottom),
  };
}

export function horizontalShift(
  tooltip: HorizontalBounds,
  container: HorizontalBounds,
  padding = 8,
): number {
  const left = container.left + padding;
  const right = container.right - padding;
  const tooltipWidth = tooltip.right - tooltip.left;
  if (tooltipWidth > right - left) return left - tooltip.left;
  if (tooltip.right > right) return right - tooltip.right;
  if (tooltip.left < left) return left - tooltip.left;
  return 0;
}

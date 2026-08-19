export interface HorizontalBounds {
  left: number;
  right: number;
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

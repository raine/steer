import { describe, expect, it } from 'vitest';
import { horizontalShift, rangeAnchor } from '../src/ui/position';

describe('rangeAnchor', () => {
  it('spans the selected lines while keeping the end position horizontally', () => {
    expect(
      rangeAnchor(
        { left: 100, right: 101, top: 20, bottom: 40 },
        { left: 300, right: 301, top: 60, bottom: 80 },
      ),
    ).toEqual({ left: 300, right: 301, top: 20, bottom: 80 });
  });
});

describe('horizontalShift', () => {
  const container = { left: 100, right: 900 };

  it('keeps a fitting tooltip in place', () => {
    expect(horizontalShift({ left: 300, right: 600 }, container)).toBe(0);
  });

  it('moves a tooltip left when it crosses the editor edge', () => {
    expect(horizontalShift({ left: 700, right: 1_000 }, container)).toBe(-108);
  });

  it('moves a tooltip right when it crosses the editor edge', () => {
    expect(horizontalShift({ left: 40, right: 340 }, container)).toBe(68);
  });

  it('left-aligns a tooltip wider than the editor space', () => {
    expect(horizontalShift({ left: 300, right: 1_200 }, container)).toBe(-192);
  });
});

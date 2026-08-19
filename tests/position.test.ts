import { describe, expect, it } from 'vitest';
import { horizontalShift } from '../src/ui/position';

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

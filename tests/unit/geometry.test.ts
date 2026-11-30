import { describe, expect, it } from 'vitest';
import { clampRect, dipToPixel, rectFromPoints } from '../../src/shared/geometry';

describe('geometry', () => {
  it('normalizes drag direction', () => {
    expect(rectFromPoints({ x: 100, y: 80 }, { x: 20, y: 30 })).toEqual({
      x: 20,
      y: 30,
      width: 80,
      height: 50
    });
  });

  it('clamps a rect to display bounds', () => {
    expect(clampRect({ x: -10, y: 10, width: 120, height: 50 }, 100, 40)).toEqual({
      x: 0,
      y: 10,
      width: 100,
      height: 30
    });
  });

  it('maps dips to native pixels with rounding', () => {
    expect(dipToPixel({ x: 10, y: 20, width: 30, height: 40 }, 1.5)).toEqual({
      x: 15,
      y: 30,
      width: 45,
      height: 60
    });
  });
});

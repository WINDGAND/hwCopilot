import { describe, expect, it } from 'vitest';
import {
  clampRect,
  dipToPixel,
  rectFromPoints,
  scaleRectToImage
} from '../../src/shared/geometry';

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

  it('scales a rect 1:1 when the image matches the display', () => {
    expect(
      scaleRectToImage({ x: 100, y: 50, width: 100, height: 50 }, 1000, 800, 1000, 800)
    ).toEqual({ x: 100, y: 50, width: 100, height: 50 });
  });

  it('scales a rect by 2x when the image is twice the native size', () => {
    expect(
      scaleRectToImage({ x: 100, y: 50, width: 100, height: 50 }, 1000, 800, 2000, 1200)
    ).toEqual({ x: 200, y: 75, width: 200, height: 75 });
  });

  it('scales x and y independently for non-uniform thumbnails', () => {
    expect(
      scaleRectToImage({ x: 100, y: 50, width: 100, height: 50 }, 1000, 800, 1500, 600)
    ).toEqual({ x: 150, y: 38, width: 150, height: 38 });
  });
});

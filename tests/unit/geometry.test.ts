import { describe, expect, it } from 'vitest';
import {
  clampRect,
  dipToPixel,
  growRectToHeight,
  isUsableSelection,
  keepInside,
  rectFromPoints,
  resizeRect,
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

  it('rejects selections below the minimum on either side', () => {
    expect(isUsableSelection({ x: 10, y: 10, width: 4, height: 10 })).toBe(false);
    expect(isUsableSelection({ x: 10, y: 10, width: 10, height: 4 })).toBe(false);
  });

  it('accepts a selection exactly at the minimum', () => {
    expect(isUsableSelection({ x: 10, y: 10, width: 5, height: 5 })).toBe(true);
  });

  it('rejects non-finite or negative selection sizes', () => {
    expect(isUsableSelection({ x: Number.NaN, y: 0, width: 10, height: 10 })).toBe(false);
    expect(isUsableSelection({ x: 0, y: 0, width: -10, height: 10 })).toBe(false);
  });
});

describe('resizeRect', () => {
  const limits = {
    minWidth: 360,
    minHeight: 64,
    maxWidth: 900,
    maxHeight: 480,
    area: { x: 0, y: 0, width: 1000, height: 800 }
  };
  const start = { x: 400, y: 600, width: 480, height: 64 };

  it('grows from the right edge without moving the left edge', () => {
    expect(resizeRect(start, 'right', 120, 0, limits)).toEqual({ x: 400, y: 600, width: 600, height: 64 });
  });

  it('keeps the right edge fixed when dragging the left edge', () => {
    expect(resizeRect(start, 'left', -100, 0, limits)).toEqual({ x: 300, y: 600, width: 580, height: 64 });
  });

  it('grows downward from the bottom edge', () => {
    expect(resizeRect(start, 'bottom', 0, 96, limits)).toEqual({ x: 400, y: 600, width: 480, height: 160 });
  });

  it('grows upward from the top edge while keeping the bottom fixed', () => {
    expect(resizeRect(start, 'top', 0, -80, limits)).toEqual({ x: 400, y: 520, width: 480, height: 144 });
  });

  it('resizes both axes from the bottom-right corner', () => {
    expect(resizeRect(start, 'bottom-right', 40, 60, limits)).toEqual({
      x: 400,
      y: 600,
      width: 520,
      height: 124
    });
  });

  it('resizes width and upward height from the top-right corner', () => {
    expect(resizeRect(start, 'top-right', 60, -40, limits)).toEqual({
      x: 400,
      y: 560,
      width: 540,
      height: 104
    });
  });

  it('clamps to the minimum size and the work area', () => {
    expect(resizeRect(start, 'left', 500, 0, limits)).toEqual({ x: 520, y: 600, width: 360, height: 64 });
    expect(resizeRect({ ...start, x: 800, width: 200 }, 'right', 500, 0, limits)).toEqual({
      x: 800,
      y: 600,
      width: 200,
      height: 64
    });
  });
});

describe('growRectToHeight', () => {
  const area = { x: 0, y: 0, width: 1000, height: 800 };

  it('grows upward while keeping the bottom edge fixed', () => {
    expect(growRectToHeight({ x: 100, y: 700, width: 480, height: 64 }, 180, 64, 480, area)).toEqual({
      x: 100,
      y: 584,
      width: 480,
      height: 180
    });
  });

  it('clamps between the configured minimum and maximum', () => {
    expect(growRectToHeight({ x: 100, y: 700, width: 480, height: 64 }, 10, 64, 480, area).height).toBe(64);
    expect(growRectToHeight({ x: 100, y: 700, width: 480, height: 64 }, 900, 64, 480, area).height).toBe(480);
  });
});

describe('keepInside', () => {
  const area = { x: 0, y: 0, width: 1000, height: 600 };

  it('leaves a rect that already fits untouched', () => {
    expect(keepInside({ x: 100, y: 80, width: 300, height: 200 }, area)).toEqual({
      x: 100,
      y: 80,
      width: 300,
      height: 200
    });
  });

  it('pulls an off-screen rect back inside the area', () => {
    expect(keepInside({ x: 950, y: -40, width: 300, height: 200 }, area)).toEqual({
      x: 700,
      y: 0,
      width: 300,
      height: 200
    });
  });

  it('shrinks a rect larger than the area', () => {
    expect(keepInside({ x: 0, y: 0, width: 1200, height: 900 }, area)).toEqual({
      x: 0,
      y: 0,
      width: 1000,
      height: 600
    });
  });
});

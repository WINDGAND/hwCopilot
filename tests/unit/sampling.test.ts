import { describe, expect, it } from 'vitest';
import { mapRectToThumbnail, ringRects, statsFromBgra } from '../../src/main/color/sampling';

describe('mapRectToThumbnail', () => {
  it('maps screen dips into thumbnail pixels', () => {
    const mapped = mapRectToThumbnail(
      { x: 200, y: 100, width: 100, height: 50 },
      { x: 0, y: 0, width: 1000, height: 800 },
      500,
      400
    );
    expect(mapped).toEqual({ x: 100, y: 50, width: 50, height: 25 });
  });

  it('accounts for display offsets', () => {
    const mapped = mapRectToThumbnail(
      { x: 1100, y: 100, width: 100, height: 50 },
      { x: 1000, y: 0, width: 1000, height: 800 },
      500,
      400
    );
    expect(mapped).toEqual({ x: 50, y: 50, width: 50, height: 25 });
  });
});

describe('ringRects', () => {
  it('produces four strips around the panel', () => {
    const rings = ringRects({ x: 100, y: 100, width: 200, height: 100 }, 10);
    expect(rings).toEqual([
      { x: 90, y: 90, width: 220, height: 10 },
      { x: 90, y: 200, width: 220, height: 10 },
      { x: 90, y: 100, width: 10, height: 100 },
      { x: 300, y: 100, width: 10, height: 100 }
    ]);
  });
});

describe('statsFromBgra', () => {
  it('returns 0 luminance for black pixels', () => {
    const buffer = Buffer.alloc(4 * 4);
    const stats = statsFromBgra(buffer);
    expect(stats.luminance).toBeCloseTo(0, 3);
    expect(stats.stdDev).toBeCloseTo(0, 3);
  });

  it('returns 1 luminance for white pixels', () => {
    const buffer = Buffer.alloc(4 * 4, 255);
    const stats = statsFromBgra(buffer);
    expect(stats.luminance).toBeCloseTo(1, 3);
  });

  it('computes variance for mixed pixels', () => {
    const half = Buffer.alloc(4 * 2, 0);
    const white = Buffer.alloc(4 * 2, 255);
    const stats = statsFromBgra(Buffer.concat([half, white]));
    expect(stats.luminance).toBeCloseTo(0.5, 3);
    expect(stats.stdDev).toBeCloseTo(0.5, 3);
  });
});

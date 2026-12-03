import { describe, expect, it } from 'vitest';
import { decideTextColor, relativeLuminance } from '../../src/main/color/contrast';

describe('relativeLuminance', () => {
  it('returns 0 for black and 1 for white', () => {
    expect(relativeLuminance({ r: 0, g: 0, b: 0 })).toBeCloseTo(0, 5);
    expect(relativeLuminance({ r: 255, g: 255, b: 255 })).toBeCloseTo(1, 5);
  });

  it('matches the WCAG luminance formula for mid gray and primary colors', () => {
    expect(Math.abs(relativeLuminance({ r: 128, g: 128, b: 128 }) - 0.2159)).toBeLessThan(0.001);
    expect(relativeLuminance({ r: 255, g: 0, b: 0 })).toBeCloseTo(0.2126, 4);
    expect(relativeLuminance({ r: 0, g: 255, b: 0 })).toBeCloseTo(0.7152, 4);
    expect(relativeLuminance({ r: 0, g: 0, b: 255 })).toBeCloseTo(0.0722, 4);
  });
});

describe('decideTextColor', () => {
  it('uses white on dark backgrounds', () => {
    expect(decideTextColor(0.2, 0.05, null).color).toBe('white');
  });

  it('uses black on light backgrounds', () => {
    expect(decideTextColor(0.8, 0.05, null).color).toBe('black');
  });

  it('keeps white through the hysteresis band', () => {
    const previous = decideTextColor(0.2, 0.05, null);
    expect(decideTextColor(0.47, 0.05, previous).color).toBe('white');
  });

  it('keeps black through the hysteresis band', () => {
    const previous = decideTextColor(0.8, 0.05, null);
    expect(decideTextColor(0.47, 0.05, previous).color).toBe('black');
  });

  it('switches white to black above the upper threshold', () => {
    const previous = decideTextColor(0.2, 0.05, null);
    expect(decideTextColor(0.55, 0.05, previous).color).toBe('black');
  });

  it('switches black to white below the lower threshold', () => {
    const previous = decideTextColor(0.8, 0.05, null);
    expect(decideTextColor(0.35, 0.05, previous).color).toBe('white');
  });

  it('enables strong outline on busy backgrounds', () => {
    expect(decideTextColor(0.5, 0.2, null).strongOutline).toBe(true);
    expect(decideTextColor(0.5, 0.1, null).strongOutline).toBe(false);
  });

  it('keeps the previous color exactly at the switch thresholds', () => {
    const previousWhite = decideTextColor(0.2, 0.05, null);
    expect(previousWhite.color).toBe('white');
    expect(decideTextColor(0.5, 0, previousWhite).color).toBe('white');

    const previousBlack = decideTextColor(0.8, 0.05, null);
    expect(previousBlack.color).toBe('black');
    expect(decideTextColor(0.4, 0, previousBlack).color).toBe('black');
  });

  it('initializes to black at exactly the 0.45 threshold', () => {
    expect(decideTextColor(0.45, 0, null).color).toBe('black');
  });

  it('does not enable strong outline at exactly the 0.18 threshold', () => {
    expect(decideTextColor(0.5, 0.18, null).strongOutline).toBe(false);
  });
});

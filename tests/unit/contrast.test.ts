import { describe, expect, it } from 'vitest';
import { decideTextColor, relativeLuminance } from '../../src/main/color/contrast';

describe('relativeLuminance', () => {
  it('returns 0 for black and 1 for white', () => {
    expect(relativeLuminance({ r: 0, g: 0, b: 0 })).toBeCloseTo(0, 5);
    expect(relativeLuminance({ r: 255, g: 255, b: 255 })).toBeCloseTo(1, 5);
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
});

import { describe, expect, it } from 'vitest';
import { themeFromStats } from '../../src/main/color/background';

describe('themeFromStats', () => {
  it('uses the light theme on bright backgrounds', () => {
    expect(themeFromStats({ luminance: 0.85, stdDev: 0.05 })).toEqual({
      theme: 'light',
      outline: false
    });
  });

  it('uses the dark theme on dark backgrounds', () => {
    expect(themeFromStats({ luminance: 0.1, stdDev: 0.04 })).toEqual({
      theme: 'dark',
      outline: false
    });
  });

  it('strengthens the hairline on busy backgrounds', () => {
    expect(themeFromStats({ luminance: 0.6, stdDev: 0.3 })).toEqual({
      theme: 'light',
      outline: true
    });
  });
});

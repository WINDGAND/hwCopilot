import type { Rgb, TextColor } from '../../shared/types';

export interface ColorDecision {
  color: TextColor;
  strongOutline: boolean;
  luminance: number;
}

function channel(value: number): number {
  const s = value / 255;
  return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
}

export function relativeLuminance(rgb: Rgb): number {
  return 0.2126 * channel(rgb.r) + 0.7152 * channel(rgb.g) + 0.0722 * channel(rgb.b);
}

export function decideTextColor(
  luminance: number,
  stdDev: number,
  previous: ColorDecision | null
): ColorDecision {
  let color: TextColor;
  if (!previous) {
    color = luminance < 0.45 ? 'white' : 'black';
  } else if (previous.color === 'white') {
    color = luminance > 0.5 ? 'black' : 'white';
  } else {
    color = luminance < 0.4 ? 'white' : 'black';
  }
  return { color, strongOutline: stdDev > 0.18, luminance };
}

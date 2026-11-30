import type { Rect } from '../../shared/types';
import { relativeLuminance } from './contrast';

export interface SamplingStats {
  luminance: number;
  stdDev: number;
}

export function mapRectToThumbnail(
  rect: Rect,
  displayBounds: Rect,
  thumbWidth: number,
  thumbHeight: number
): Rect {
  const sx = thumbWidth / displayBounds.width;
  const sy = thumbHeight / displayBounds.height;
  return {
    x: Math.max(0, Math.round((rect.x - displayBounds.x) * sx)),
    y: Math.max(0, Math.round((rect.y - displayBounds.y) * sy)),
    width: Math.max(1, Math.round(rect.width * sx)),
    height: Math.max(1, Math.round(rect.height * sy))
  };
}

export function ringRects(panel: Rect, thickness = 16): Rect[] {
  return [
    { x: panel.x - thickness, y: panel.y - thickness, width: panel.width + thickness * 2, height: thickness },
    { x: panel.x - thickness, y: panel.y + panel.height, width: panel.width + thickness * 2, height: thickness },
    { x: panel.x - thickness, y: panel.y, width: thickness, height: panel.height },
    { x: panel.x + panel.width, y: panel.y, width: thickness, height: panel.height }
  ];
}

export function statsFromBgra(bitmap: Buffer): SamplingStats {
  const values: number[] = [];
  let sum = 0;
  for (let index = 0; index + 3 < bitmap.length; index += 4) {
    const b = bitmap[index];
    const g = bitmap[index + 1];
    const r = bitmap[index + 2];
    const luminance = relativeLuminance({ r, g, b });
    values.push(luminance);
    sum += luminance;
  }
  if (values.length === 0) return { luminance: 0.5, stdDev: 0 };
  const mean = sum / values.length;
  const variance = values.reduce((acc, value) => acc + (value - mean) ** 2, 0) / values.length;
  return { luminance: mean, stdDev: Math.sqrt(variance) };
}

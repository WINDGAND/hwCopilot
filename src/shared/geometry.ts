import type { Rect } from './types';

export interface Point {
  x: number;
  y: number;
}

export function rectFromPoints(a: Point, b: Point): Rect {
  return {
    x: Math.min(a.x, b.x),
    y: Math.min(a.y, b.y),
    width: Math.abs(a.x - b.x),
    height: Math.abs(a.y - b.y)
  };
}

export function clampRect(rect: Rect, width: number, height: number): Rect {
  const x1 = Math.max(0, Math.min(rect.x, width));
  const y1 = Math.max(0, Math.min(rect.y, height));
  const x2 = Math.max(0, Math.min(rect.x + rect.width, width));
  const y2 = Math.max(0, Math.min(rect.y + rect.height, height));
  return { x: x1, y: y1, width: Math.max(0, x2 - x1), height: Math.max(0, y2 - y1) };
}

export function dipToPixel(rect: Rect, scaleFactor: number): Rect {
  return {
    x: Math.round(rect.x * scaleFactor),
    y: Math.round(rect.y * scaleFactor),
    width: Math.round(rect.width * scaleFactor),
    height: Math.round(rect.height * scaleFactor)
  };
}

export function scaleRectToImage(
  rect: Rect,
  displayWidth: number,
  displayHeight: number,
  imageWidth: number,
  imageHeight: number
): Rect {
  const sx = imageWidth / displayWidth;
  const sy = imageHeight / displayHeight;
  return {
    x: Math.round(rect.x * sx),
    y: Math.round(rect.y * sy),
    width: Math.round(rect.width * sx),
    height: Math.round(rect.height * sy)
  };
}

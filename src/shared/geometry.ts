import type { Rect } from './types';

export interface Point {
  x: number;
  y: number;
}

export type ResizeEdge = 'left' | 'right' | 'top' | 'top-right' | 'bottom' | 'bottom-right';

export const MIN_SELECTION_SIZE = 5;

export function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

/** A screenshot selection must be finite and at least `min` DIP on both sides. */
export function isUsableSelection(rect: Rect, min = MIN_SELECTION_SIZE): boolean {
  return (
    Number.isFinite(rect.x) &&
    Number.isFinite(rect.y) &&
    Number.isFinite(rect.width) &&
    Number.isFinite(rect.height) &&
    rect.width >= min &&
    rect.height >= min
  );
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

export interface ResizeLimits {
  minWidth: number;
  minHeight: number;
  maxWidth: number;
  maxHeight: number;
  area: Rect;
}

/**
 * Resize a window rect from a pointer delta. The opposite edge stays anchored,
 * and the result is clamped to the display work area.
 */
export function resizeRect(
  start: Rect,
  edge: ResizeEdge,
  dx: number,
  dy: number,
  limits: ResizeLimits
): Rect {
  const { area } = limits;
  let { x, y, width, height } = start;
  const right = start.x + start.width;

  if (edge === 'left') {
    const available = Math.max(1, right - area.x);
    width = clamp(
      start.width - dx,
      Math.min(limits.minWidth, available),
      Math.min(limits.maxWidth, available)
    );
    x = right - width;
  } else if (edge === 'right' || edge === 'top-right' || edge === 'bottom-right') {
    const available = Math.max(1, area.x + area.width - x);
    width = clamp(
      start.width + dx,
      Math.min(limits.minWidth, available),
      Math.min(limits.maxWidth, available)
    );
  }

  if (edge === 'top' || edge === 'top-right') {
    const bottom = start.y + start.height;
    const available = Math.max(1, bottom - area.y);
    height = clamp(
      start.height - dy,
      Math.min(limits.minHeight, available),
      Math.min(limits.maxHeight, available)
    );
    y = bottom - height;
  } else if (edge === 'bottom' || edge === 'bottom-right') {
    const available = Math.max(1, area.y + area.height - y);
    height = clamp(
      start.height + dy,
      Math.min(limits.minHeight, available),
      Math.min(limits.maxHeight, available)
    );
  }

  return {
    x: Math.round(x),
    y: Math.round(y),
    width: Math.round(width),
    height: Math.round(height)
  };
}

/**
 * Grow a window upward to hold `desiredHeight` while keeping its bottom edge
 * fixed, clamped to the work area and the configured maximum.
 */
export function growRectToHeight(
  bounds: Rect,
  desiredHeight: number,
  minHeight: number,
  maxHeight: number,
  area: Rect
): Rect {
  const available = Math.max(minHeight, bounds.y + bounds.height - area.y);
  const height = Math.round(clamp(desiredHeight, minHeight, Math.min(maxHeight, available)));
  return {
    x: bounds.x,
    y: Math.round(bounds.y + bounds.height - height),
    width: bounds.width,
    height
  };
}

/** Shift a rect so it sits fully inside `area` (shrinking it only if it cannot fit). */
export function keepInside(rect: Rect, area: Rect): Rect {
  const width = Math.min(rect.width, area.width);
  const height = Math.min(rect.height, area.height);
  return {
    x: Math.round(clamp(rect.x, area.x, area.x + area.width - width)),
    y: Math.round(clamp(rect.y, area.y, area.y + area.height - height)),
    width: Math.round(width),
    height: Math.round(height)
  };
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

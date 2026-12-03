import { desktopCapturer } from 'electron';
import type { Rect } from '../shared/types';
import { clampRect, scaleRectToImage } from '../shared/geometry';
import { matchScreenSource } from './captureMatch';

export interface DisplayCapture {
  displayId: number;
  bounds: Rect;
  scaleFactor: number;
  image: Electron.NativeImage;
}

/**
 * Capture one display at native pixels. This runs only after the user confirms
 * a selection, so the overlay stays live and nothing is grabbed up front.
 */
export async function captureDisplay(
  display: Electron.Display
): Promise<DisplayCapture | null> {
  let sources: Electron.DesktopCapturerSource[];
  try {
    sources = await desktopCapturer.getSources({
      types: ['screen'],
      thumbnailSize: {
        width: Math.ceil(display.size.width * display.scaleFactor),
        height: Math.ceil(display.size.height * display.scaleFactor)
      }
    });
  } catch {
    return null;
  }

  const source = matchScreenSource(sources, display.id);
  if (!source) return null;
  const size = source.thumbnail.getSize();
  if (size.width <= 0 || size.height <= 0) return null;

  return {
    displayId: display.id,
    bounds: {
      x: display.bounds.x,
      y: display.bounds.y,
      width: display.bounds.width,
      height: display.bounds.height
    },
    scaleFactor: display.scaleFactor,
    image: source.thumbnail
  };
}

export function cropCapture(
  capture: DisplayCapture,
  rect: Rect
): { png: Buffer; dataUrl: string } {
  const clamped = clampRect(rect, capture.bounds.width, capture.bounds.height);
  const size = capture.image.getSize();
  const pixel = scaleRectToImage(
    clamped,
    capture.bounds.width,
    capture.bounds.height,
    size.width,
    size.height
  );
  const x = Math.max(0, Math.min(pixel.x, size.width - 1));
  const y = Math.max(0, Math.min(pixel.y, size.height - 1));
  const width = Math.max(1, Math.min(pixel.width, size.width - x));
  const height = Math.max(1, Math.min(pixel.height, size.height - y));
  const image = capture.image.crop({ x, y, width, height });
  return { png: image.toPNG(), dataUrl: image.toDataURL() };
}

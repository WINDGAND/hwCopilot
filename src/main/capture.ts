import { desktopCapturer, screen } from 'electron';
import type { Rect } from '../shared/types';
import { clampRect, scaleRectToImage } from '../shared/geometry';

export interface DisplayCapture {
  displayId: number;
  bounds: Rect;
  scaleFactor: number;
  image: Electron.NativeImage;
  dataUrl: string;
}

export async function captureAllDisplays(): Promise<DisplayCapture[]> {
  const displays = screen.getAllDisplays();
  if (displays.length === 0) return [];

  const maxWidth = Math.max(...displays.map((display) => Math.ceil(display.size.width * display.scaleFactor)));
  const maxHeight = Math.max(...displays.map((display) => Math.ceil(display.size.height * display.scaleFactor)));
  const sources = await desktopCapturer.getSources({
    types: ['screen'],
    thumbnailSize: { width: maxWidth, height: maxHeight }
  });
  if (sources.length === 0) return [];

  const captures: DisplayCapture[] = [];
  for (const [index, display] of displays.entries()) {
    const source =
      sources.find((candidate) => candidate.display_id === String(display.id)) ??
      sources[index] ??
      sources[0];
    if (!source) continue;
    captures.push({
      displayId: display.id,
      bounds: {
        x: display.bounds.x,
        y: display.bounds.y,
        width: display.bounds.width,
        height: display.bounds.height
      },
      scaleFactor: display.scaleFactor,
      image: source.thumbnail,
      // JPEG for the overlay preview: encoding a full-resolution PNG for every
      // display blocks the main process and ships tens of megabytes over IPC.
      // The confirmed crop is still encoded as PNG from the native image.
      dataUrl: `data:image/jpeg;base64,${source.thumbnail.toJPEG(90).toString('base64')}`
    });
  }
  return captures;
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

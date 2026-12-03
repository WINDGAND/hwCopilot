import { desktopCapturer } from 'electron';
import type { Rect } from '../../shared/types';
import { clampRect } from '../../shared/geometry';
import { matchScreenSource } from '../captureMatch';
import { decideTextColor } from './contrast';
import { mapRectToThumbnail, statsFromBgra, type SamplingStats } from './sampling';

export interface BackgroundTheme {
  theme: 'light' | 'dark';
  /** Busy/contrasty background: keep the surface but strengthen the hairline. */
  outline: boolean;
}

export const DEFAULT_BACKGROUND_THEME: BackgroundTheme = { theme: 'light', outline: false };

/** Map luminance statistics to the input bar's light/dark glass. */
export function themeFromStats(stats: SamplingStats): BackgroundTheme {
  const decision = decideTextColor(stats.luminance, stats.stdDev, null);
  return { theme: decision.color === 'white' ? 'dark' : 'light', outline: decision.strongOutline };
}

/**
 * Sample the screen area the input bar is about to cover. A quarter-size
 * thumbnail is enough for luminance and keeps the pre-show pause short.
 */
export async function sampleBackgroundTheme(
  display: Electron.Display,
  rect: Rect
): Promise<BackgroundTheme> {
  try {
    const sources = await desktopCapturer.getSources({
      types: ['screen'],
      thumbnailSize: {
        width: Math.max(1, Math.ceil(display.size.width / 4)),
        height: Math.max(1, Math.ceil(display.size.height / 4))
      }
    });
    const source = matchScreenSource(sources, display.id);
    if (!source) return DEFAULT_BACKGROUND_THEME;
    const size = source.thumbnail.getSize();
    const mapped = clampRect(
      mapRectToThumbnail(rect, display.bounds, size.width, size.height),
      size.width,
      size.height
    );
    if (mapped.width < 1 || mapped.height < 1) return DEFAULT_BACKGROUND_THEME;
    return themeFromStats(statsFromBgra(source.thumbnail.crop(mapped).getBitmap()));
  } catch {
    return DEFAULT_BACKGROUND_THEME;
  }
}

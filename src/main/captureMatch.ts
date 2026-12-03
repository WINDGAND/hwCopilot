export interface ScreenSourceLike {
  display_id: string;
}

/**
 * Match a desktopCapturer screen source to an Electron display. `display_id`
 * is empty on some Windows setups, so a single source may stand in for the
 * only display; with several ambiguous sources, fail instead of silently
 * cropping the wrong monitor.
 */
export function matchScreenSource<T extends ScreenSourceLike>(
  sources: readonly T[],
  displayId: number
): T | null {
  const exact = sources.find((source) => source.display_id === String(displayId));
  if (exact) return exact;
  return sources.length === 1 ? sources[0] : null;
}

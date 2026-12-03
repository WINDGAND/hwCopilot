import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { DEFAULT_CONFIG, LIMITS } from '../shared/constants';
import type { AppConfig } from '../shared/types';

function clampNumber(value: number, min: number, max: number, fallback: number): number {
  if (!Number.isFinite(value)) return fallback;
  return Math.min(max, Math.max(min, value));
}

function clampInteger(value: number, min: number, max: number, fallback: number): number {
  return Math.round(clampNumber(value, min, max, fallback));
}

function validPoint(value: { x: number; y: number } | undefined): { x: number; y: number } | undefined {
  if (!value || !Number.isFinite(value.x) || !Number.isFinite(value.y)) return undefined;
  return { x: Math.round(value.x), y: Math.round(value.y) };
}

function validSize(value: { width: number; height: number } | undefined): { width: number; height: number } | undefined {
  if (!value || !Number.isFinite(value.width) || !Number.isFinite(value.height)) return undefined;
  return {
    width: clampInteger(value.width, 280, 900, 420),
    height: clampInteger(value.height, 120, 2000, 300)
  };
}

function mergeConfig(raw: unknown): AppConfig {
  const value = (raw ?? {}) as Partial<AppConfig>;
  return {
    models: { ...DEFAULT_CONFIG.models, ...(value.models ?? {}) },
    generation: { ...DEFAULT_CONFIG.generation, ...(value.generation ?? {}) },
    appearance: { ...DEFAULT_CONFIG.appearance, ...(value.appearance ?? {}) },
    hotkeys: { ...DEFAULT_CONFIG.hotkeys, ...(value.hotkeys ?? {}) }
  };
}

function normalizeConfig(config: AppConfig): AppConfig {
  return {
    ...config,
    // Rebuild the nested objects explicitly: spreading would preserve unknown
    // keys from an older config.json (e.g. the removed orb position) forever.
    appearance: {
      backdropOpacity: clampNumber(
        config.appearance.backdropOpacity,
        0,
        0.3,
        DEFAULT_CONFIG.appearance.backdropOpacity
      ),
      textColorMode: config.appearance.textColorMode ?? DEFAULT_CONFIG.appearance.textColorMode,
      panelAutoHideMs: config.appearance.panelAutoHideMs ?? null,
      panelMargin: config.appearance.panelMargin ?? DEFAULT_CONFIG.appearance.panelMargin,
      panelMaxWidth: config.appearance.panelMaxWidth ?? DEFAULT_CONFIG.appearance.panelMaxWidth,
      inputWidth: clampInteger(
        config.appearance.inputWidth,
        LIMITS.INPUT_MIN_WIDTH,
        LIMITS.INPUT_MAX_WIDTH,
        DEFAULT_CONFIG.appearance.inputWidth
      ),
      inputHeight: clampInteger(
        config.appearance.inputHeight,
        LIMITS.INPUT_MIN_HEIGHT,
        LIMITS.INPUT_MAX_HEIGHT,
        DEFAULT_CONFIG.appearance.inputHeight
      ),
      panelPosition: validPoint(config.appearance.panelPosition),
      panelSize: validSize(config.appearance.panelSize)
    },
    hotkeys: {
      capture: config.hotkeys.capture ?? DEFAULT_CONFIG.hotkeys.capture,
      input: config.hotkeys.input ?? DEFAULT_CONFIG.hotkeys.input,
      panel: config.hotkeys.panel ?? DEFAULT_CONFIG.hotkeys.panel
    }
  };
}

export function loadConfig(file: string): AppConfig {
  try {
    return normalizeConfig(mergeConfig(JSON.parse(readFileSync(file, 'utf8'))));
  } catch {
    return structuredClone(DEFAULT_CONFIG);
  }
}

export function saveConfig(file: string, config: AppConfig): void {
  const normalized = normalizeConfig(config);
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, JSON.stringify(normalized, null, 2), 'utf8');
}

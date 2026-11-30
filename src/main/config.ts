import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { DEFAULT_CONFIG } from '../shared/constants';
import type { AppConfig } from '../shared/types';

function mergeConfig(raw: unknown): AppConfig {
  const value = (raw ?? {}) as Partial<AppConfig>;
  return {
    models: { ...DEFAULT_CONFIG.models, ...(value.models ?? {}) },
    appearance: { ...DEFAULT_CONFIG.appearance, ...(value.appearance ?? {}) },
    hotkeys: { ...DEFAULT_CONFIG.hotkeys, ...(value.hotkeys ?? {}) }
  };
}

export function loadConfig(file: string): AppConfig {
  try {
    return mergeConfig(JSON.parse(readFileSync(file, 'utf8')));
  } catch {
    return structuredClone(DEFAULT_CONFIG);
  }
}

export function saveConfig(file: string, config: AppConfig): void {
  const normalized: AppConfig = {
    ...config,
    appearance: {
      ...config.appearance,
      backdropOpacity: Math.min(0.3, Math.max(0, config.appearance.backdropOpacity))
    }
  };
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, JSON.stringify(normalized, null, 2), 'utf8');
}

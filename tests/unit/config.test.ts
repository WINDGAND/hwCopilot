import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { loadConfig, saveConfig } from '../../src/main/config';
import { DEFAULT_CONFIG } from '../../src/shared/constants';

let dir: string;
let file: string;

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'se-cfg-'));
  file = join(dir, 'config.json');
});

afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
});

describe('config', () => {
  it('returns defaults when the file is missing', () => {
    expect(loadConfig(file)).toEqual(DEFAULT_CONFIG);
  });

  it('merges partial config with defaults', () => {
    writeFileSync(
      file,
      JSON.stringify({ models: { chatModel: 'gpt-4o' }, appearance: { backdropOpacity: 0.12 } })
    );
    const config = loadConfig(file);
    expect(config.models.chatModel).toBe('gpt-4o');
    expect(config.models.baseUrl).toBe(DEFAULT_CONFIG.models.baseUrl);
    expect(config.appearance.backdropOpacity).toBe(0.12);
    expect(config.hotkeys.capture).toBe('Alt+Q');
  });

  it('clamps backdrop opacity and round-trips', () => {
    saveConfig(file, { ...DEFAULT_CONFIG, appearance: { ...DEFAULT_CONFIG.appearance, backdropOpacity: 0.9 } });
    expect(loadConfig(file).appearance.backdropOpacity).toBe(0.3);
  });

  it('falls back to defaults on invalid json', () => {
    writeFileSync(file, '{oops');
    expect(loadConfig(file)).toEqual(DEFAULT_CONFIG);
  });
});

import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { loadConfig, saveConfig } from '../../src/main/config';
import { DEFAULT_CONFIG, LIMITS } from '../../src/shared/constants';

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

  it('clamps the input bar size to the supported range', () => {
    writeFileSync(file, JSON.stringify({ appearance: { inputWidth: 9999, inputHeight: 5 } }));
    const config = loadConfig(file);
    expect(config.appearance.inputWidth).toBe(LIMITS.INPUT_MAX_WIDTH);
    expect(config.appearance.inputHeight).toBe(LIMITS.INPUT_MIN_HEIGHT);
  });

  it('clamps backdrop opacity and round-trips', () => {
    saveConfig(file, { ...DEFAULT_CONFIG, appearance: { ...DEFAULT_CONFIG.appearance, backdropOpacity: 0.9 } });
    expect(loadConfig(file).appearance.backdropOpacity).toBe(0.3);
  });

  it('falls back to defaults on invalid json', () => {
    writeFileSync(file, '{oops');
    expect(loadConfig(file)).toEqual(DEFAULT_CONFIG);
  });

  it('drops legacy floating-orb settings', () => {
    writeFileSync(
      file,
      JSON.stringify({
        appearance: { backdropOpacity: 0.1, orbPosition: { x: 40, y: 50 }, orbSize: 44 }
      })
    );
    const config = loadConfig(file);
    expect(config.appearance).not.toHaveProperty('orbPosition');
    expect(config.appearance).not.toHaveProperty('orbSize');

    saveConfig(file, config);
    const saved = JSON.parse(readFileSync(file, 'utf8')) as {
      appearance: Record<string, unknown>;
    };
    expect(saved.appearance).not.toHaveProperty('orbPosition');
    expect(saved.appearance).not.toHaveProperty('orbSize');
  });

  it('keeps a valid dragged panel position and drops a broken one', () => {
    writeFileSync(file, JSON.stringify({ appearance: { panelPosition: { x: 320.4, y: 90 } } }));
    expect(loadConfig(file).appearance.panelPosition).toEqual({ x: 320, y: 90 });

    writeFileSync(file, JSON.stringify({ appearance: { panelPosition: { x: 'left', y: 1 } } }));
    expect(loadConfig(file).appearance.panelPosition).toBeUndefined();
  });
});

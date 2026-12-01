import { describe, expect, it, vi } from 'vitest';
import { HotkeyManager, type HotkeyRegistrar } from '../../src/main/hotkeys';

function registrar(results: Record<string, boolean> = {}): HotkeyRegistrar & {
  unregisterAll: ReturnType<typeof vi.fn>;
} {
  return {
    register: (accelerator: string) => results[accelerator] ?? true,
    unregisterAll: vi.fn()
  };
}

describe('HotkeyManager', () => {
  it('registers the configured hotkeys', () => {
    const reg = registrar();
    const manager = new HotkeyManager(reg);
    const result = manager.apply({ capture: 'Alt+Q', input: 'Alt+E', panel: 'Alt+X' }, {
      capture: () => undefined,
      input: () => undefined,
      panel: () => undefined
    });
    expect(result.failed).toEqual([]);
    expect(reg.unregisterAll).toHaveBeenCalledTimes(1);
  });

  it('reports accelerators rejected by the system', () => {
    const reg = registrar({ 'Alt+Q': false });
    const manager = new HotkeyManager(reg);
    const result = manager.apply({ capture: 'Alt+Q', input: 'Alt+E', panel: 'Alt+X' }, {
      capture: () => undefined,
      input: () => undefined,
      panel: () => undefined
    });
    expect(result.failed).toEqual(['Alt+Q']);
  });

  it('skips empty accelerators', () => {
    const reg = registrar();
    const manager = new HotkeyManager(reg);
    const register = vi.spyOn(reg, 'register');
    manager.apply({ capture: '', input: 'Alt+E', panel: 'Alt+X' }, {
      capture: () => undefined,
      input: () => undefined,
      panel: () => undefined
    });
    expect(register).toHaveBeenCalledTimes(2);
  });
});

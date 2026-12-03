import type { HotkeyConfig } from '../shared/types';

export interface HotkeyRegistrar {
  register(accelerator: string, callback: () => void): boolean;
  unregisterAll(): void;
}

export class HotkeyManager {
  constructor(private readonly registrar: HotkeyRegistrar) {}

  apply(
    config: HotkeyConfig,
    handlers: { capture: () => void; input: () => void; panel: () => void }
  ): { failed: string[] } {
    this.registrar.unregisterAll();
    const failed: string[] = [];
    const pairs: Array<[string, () => void]> = [
      [config.capture, handlers.capture],
      [config.input, handlers.input],
      [config.panel, handlers.panel]
    ];
    for (const [accelerator, callback] of pairs) {
      if (!accelerator) continue;
      if (!this.registrar.register(accelerator, callback)) failed.push(accelerator);
    }
    return { failed };
  }
}

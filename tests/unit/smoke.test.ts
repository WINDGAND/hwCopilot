import { describe, expect, it } from 'vitest';
import { LIMITS, MARKERS, DEFAULT_CONFIG } from '../../src/shared/constants';

describe('shared constants', () => {
  it('locks the agreed limits', () => {
    expect(LIMITS.FILES_PER_LIBRARY).toBe(50);
    expect(LIMITS.TOP_K).toBe(12);
    expect(LIMITS.MIN_SIMILARITY).toBe(0.3);
    expect(MARKERS.answer).toBe('【答案】');
    expect(MARKERS.analysis).toBe('【解析】');
    expect(MARKERS.citations).toBe('【引用】');
  });

  it('has complete default config', () => {
    expect(DEFAULT_CONFIG.models.embeddingDim).toBe(1024);
    expect(DEFAULT_CONFIG.appearance.backdropOpacity).toBe(0);
    expect(DEFAULT_CONFIG.hotkeys.capture).toBe('Alt+Q');
  });
});

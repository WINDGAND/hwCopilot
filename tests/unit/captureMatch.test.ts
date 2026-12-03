import { describe, expect, it } from 'vitest';
import { matchScreenSource } from '../../src/main/captureMatch';

const source = (display_id: string): { display_id: string } => ({ display_id });

describe('matchScreenSource', () => {
  it('prefers an exact display id match', () => {
    const sources = [source('1'), source('2')];
    expect(matchScreenSource(sources, 2)).toBe(sources[1]);
  });

  it('falls back to the only source when display_id is empty', () => {
    const only = source('');
    expect(matchScreenSource([only], 3)).toBe(only);
  });

  it('refuses to guess between several sources without a match', () => {
    expect(matchScreenSource([source('1'), source('2')], 9)).toBeNull();
  });

  it('returns null for an empty source list', () => {
    expect(matchScreenSource([], 1)).toBeNull();
  });
});

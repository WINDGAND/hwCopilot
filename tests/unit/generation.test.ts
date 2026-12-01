import { describe, expect, it } from 'vitest';
import { isValidExtraParams, parseExtraParams } from '../../src/shared/generation';

describe('extra request params', () => {
  it('parses a JSON object for the request body', () => {
    expect(parseExtraParams('{"enable_thinking": true}')).toEqual({ enable_thinking: true });
    expect(parseExtraParams('{"thinking": {"type": "enabled"}}')).toEqual({
      thinking: { type: 'enabled' }
    });
  });

  it('treats blank input as no parameters', () => {
    expect(parseExtraParams('')).toBeUndefined();
    expect(parseExtraParams('   ')).toBeUndefined();
    expect(isValidExtraParams('')).toBe(true);
  });

  it('rejects invalid JSON, arrays and primitives', () => {
    expect(isValidExtraParams('{oops')).toBe(false);
    expect(isValidExtraParams('[1, 2]')).toBe(false);
    expect(isValidExtraParams('42')).toBe(false);
    expect(parseExtraParams('[1, 2]')).toBeUndefined();
  });
});

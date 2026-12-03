import type { AnswerDetail, ReasoningEffort } from './types';

export const ANSWER_DETAILS: readonly AnswerDetail[] = ['concise', 'standard', 'detailed'];
export const REASONING_EFFORTS: readonly ReasoningEffort[] = ['default', 'none', 'low', 'medium', 'high'];

/**
 * Parse the advanced "extra request body" setting. Invalid input is ignored
 * at request time; the settings handler rejects it on save so the user gets
 * a real error instead of silently dropped parameters.
 */
export function parseExtraParams(text: string | undefined): Record<string, unknown> | undefined {
  if (!text || !text.trim()) return undefined;
  try {
    const parsed: unknown = JSON.parse(text);
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      return parsed as Record<string, unknown>;
    }
  } catch {
    // Fall through to undefined.
  }
  return undefined;
}

export function isValidExtraParams(text: string | undefined): boolean {
  if (!text || !text.trim()) return true;
  return parseExtraParams(text) !== undefined;
}

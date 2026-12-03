import { MARKERS } from '../../shared/constants';

export type ParserEvent =
  | { type: 'answerPartial'; answer: string }
  | { type: 'answerReady'; answer: string }
  | { type: 'analysisPartial'; analysis: string }
  | { type: 'analysisReady'; analysis: string }
  | { type: 'citationsReady'; citationsText: string }
  | {
      type: 'incomplete';
      reason: 'missing-answer-marker' | 'missing-analysis-marker' | 'empty-answer';
    };

/**
 * Drop a trailing fragment that could still grow into `marker`. A chunk may end
 * with "【解", which must not flash on screen as answer text.
 */
export function withoutPartialMarker(text: string, marker: string): string {
  for (let length = marker.length - 1; length > 0; length -= 1) {
    if (text.endsWith(marker.slice(0, length))) return text.slice(0, -length);
  }
  return text;
}

/**
 * Incremental parser for the 【答案】/【解析】/【引用】 layout. Answer and analysis
 * text is emitted as partial events while it streams; the final events are sent
 * once the next section marker (or the end of the stream) confirms them.
 */
export class AnswerStreamParser {
  private raw = '';
  private answerEmitted = false;
  private analysisEmitted = false;
  private finished = false;
  private lastAnswerPartial = '';
  private lastAnalysisPartial = '';

  get text(): string {
    return this.raw;
  }

  feed(delta: string): ParserEvent[] {
    if (this.finished) return [];
    this.raw += delta;
    return this.evaluate(false);
  }

  finish(): ParserEvent[] {
    if (this.finished) return [];
    return this.evaluate(true);
  }

  private evaluate(final: boolean): ParserEvent[] {
    const events: ParserEvent[] = [];
    const answerStart = this.raw.indexOf(MARKERS.answer);

    if (answerStart === -1) {
      if (final) {
        this.finished = true;
        events.push({ type: 'incomplete', reason: 'missing-answer-marker' });
      }
      return events;
    }

    const answerBody = answerStart + MARKERS.answer.length;
    const answerEnd = this.raw.indexOf(MARKERS.analysis, answerBody);

    if (answerEnd === -1) {
      if (final) {
        this.finished = true;
        events.push({ type: 'incomplete', reason: 'missing-analysis-marker' });
      } else if (!this.answerEmitted) {
        const partial = withoutPartialMarker(this.raw.slice(answerBody), MARKERS.analysis).trim();
        if (partial && partial !== this.lastAnswerPartial) {
          this.lastAnswerPartial = partial;
          events.push({ type: 'answerPartial', answer: partial });
        }
      }
      return events;
    }

    if (!this.answerEmitted) {
      const answer = this.raw.slice(answerBody, answerEnd).trim();
      this.answerEmitted = true;
      if (answer.length > 0) {
        events.push({ type: 'answerReady', answer });
      } else {
        events.push({ type: 'incomplete', reason: 'empty-answer' });
      }
    }

    const analysisStart = answerEnd + MARKERS.analysis.length;
    const citationsStart = this.raw.indexOf(MARKERS.citations, analysisStart);

    if (final) {
      this.finished = true;
      if (!this.analysisEmitted) {
        const end = citationsStart === -1 ? this.raw.length : citationsStart;
        const analysis = this.raw.slice(analysisStart, end).trim();
        this.analysisEmitted = true;
        events.push({ type: 'analysisReady', analysis });
      }
      const citationsText =
        citationsStart === -1 ? '' : this.raw.slice(citationsStart + MARKERS.citations.length).trim();
      events.push({ type: 'citationsReady', citationsText });
      return events;
    }

    if (!this.analysisEmitted) {
      const end = citationsStart === -1 ? this.raw.length : citationsStart;
      let partial = this.raw.slice(analysisStart, end).trim();
      if (citationsStart === -1) partial = withoutPartialMarker(partial, MARKERS.citations).trim();
      if (partial && partial !== this.lastAnalysisPartial) {
        this.lastAnalysisPartial = partial;
        events.push({ type: 'analysisPartial', analysis: partial });
      }
    }

    return events;
  }
}

import { MARKERS } from '../../shared/constants';

export type ParserEvent =
  | { type: 'answerReady'; answer: string }
  | { type: 'analysisReady'; analysis: string }
  | { type: 'citationsReady'; citationsText: string }
  | {
      type: 'incomplete';
      reason: 'missing-answer-marker' | 'missing-analysis-marker' | 'empty-answer';
    };

export class AnswerStreamParser {
  private raw = '';
  private answerEmitted = false;
  private analysisEmitted = false;
  private finished = false;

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

    const answerEnd = this.raw.indexOf(MARKERS.analysis, answerStart + MARKERS.answer.length);

    if (answerEnd !== -1 && !this.answerEmitted) {
      const answer = this.raw.slice(answerStart + MARKERS.answer.length, answerEnd).trim();
      this.answerEmitted = true;
      if (answer.length > 0) {
        events.push({ type: 'answerReady', answer });
      } else {
        events.push({ type: 'incomplete', reason: 'empty-answer' });
      }
    }

    if (answerEnd === -1) {
      if (final) {
        this.finished = true;
        events.push({ type: 'incomplete', reason: 'missing-analysis-marker' });
      }
      return events;
    }

    const citationsStart = this.raw.indexOf(MARKERS.citations, answerEnd + MARKERS.analysis.length);

    if (final) {
      this.finished = true;
      if (!this.analysisEmitted) {
        const end = citationsStart === -1 ? this.raw.length : citationsStart;
        const analysis = this.raw.slice(answerEnd + MARKERS.analysis.length, end).trim();
        this.analysisEmitted = true;
        events.push({ type: 'analysisReady', analysis });
      }
      const citationsText =
        citationsStart === -1 ? '' : this.raw.slice(citationsStart + MARKERS.citations.length).trim();
      events.push({ type: 'citationsReady', citationsText });
    }

    return events;
  }
}

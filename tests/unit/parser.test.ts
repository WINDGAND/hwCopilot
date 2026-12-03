import { describe, expect, it } from 'vitest';
import { AnswerStreamParser, withoutPartialMarker } from '../../src/main/answer/parser';

const ofType = <T extends { type: string }>(events: T[], type: string): T[] =>
  events.filter((event) => event.type === type);

describe('AnswerStreamParser', () => {
  it('emits the answer as ready once the analysis marker arrives', () => {
    const parser = new AnswerStreamParser();
    const first = parser.feed('【答案】\nB\n\n【解析】\n选 B 因为…');
    expect(first).toContainEqual({ type: 'answerReady', answer: 'B' });

    parser.feed('\n【引用】\n- 高数/上册.pdf 第 3 页');
    const end = parser.finish();
    expect(end).toContainEqual({ type: 'analysisReady', analysis: '选 B 因为…' });
    expect(end).toContainEqual({
      type: 'citationsReady',
      citationsText: '- 高数/上册.pdf 第 3 页'
    });
  });

  it('streams the answer before the analysis marker arrives', () => {
    const parser = new AnswerStreamParser();
    expect(parser.feed('【答案】\n')).toEqual([]);
    expect(parser.feed('x = ')).toEqual([{ type: 'answerPartial', answer: 'x =' }]);
    expect(parser.feed('2')).toEqual([{ type: 'answerPartial', answer: 'x = 2' }]);
  });

  it('streams the analysis text while it is being generated', () => {
    const parser = new AnswerStreamParser();
    parser.feed('【答案】\nx = 2\n【解析】\n移项');
    const events = parser.feed('即可');
    expect(events).toEqual([{ type: 'analysisPartial', analysis: '移项即可' }]);
  });

  it('never shows half a marker as answer text', () => {
    const parser = new AnswerStreamParser();
    const events = parser.feed('【答案】\nx = 2\n\n【解');
    expect(events).toEqual([{ type: 'answerPartial', answer: 'x = 2' }]);
    expect(ofType(parser.feed('析】\n移项即可。\n\n【引用】\n无'), 'answerReady')).toEqual([
      { type: 'answerReady', answer: 'x = 2' }
    ]);
    expect(parser.finish()).toContainEqual({ type: 'analysisReady', analysis: '移项即可。' });
  });

  it('handles markers split across stream chunks', () => {
    const parser = new AnswerStreamParser();
    parser.feed('【答');
    parser.feed('案】\nx = 2\n\n【解');
    const events = parser.feed('析】\n移项即可。\n\n【引用】\n无');
    expect(events).toContainEqual({ type: 'answerReady', answer: 'x = 2' });
    const end = parser.finish();
    expect(end).toEqual([
      { type: 'analysisReady', analysis: '移项即可。' },
      { type: 'citationsReady', citationsText: '无' }
    ]);
  });

  it('never emits a final answer when analysis marker is missing', () => {
    const parser = new AnswerStreamParser();
    parser.feed('【答案】\nB');
    const end = parser.finish();
    expect(end).toEqual([{ type: 'incomplete', reason: 'missing-analysis-marker' }]);
  });

  it('reports empty answer', () => {
    const parser = new AnswerStreamParser();
    const events = parser.feed('【答案】\n \n【解析】\n因为…');
    expect(events).toContainEqual({ type: 'incomplete', reason: 'empty-answer' });
  });

  it('ignores preamble before the answer marker', () => {
    const parser = new AnswerStreamParser();
    const events = parser.feed('好的，下面是答案：\n【答案】\nC\n【解析】\n理由');
    expect(events).toContainEqual({ type: 'answerReady', answer: 'C' });
  });

  it('reports missing answer marker on finish', () => {
    const parser = new AnswerStreamParser();
    parser.feed('这道题的答案是 B');
    expect(parser.finish()).toEqual([{ type: 'incomplete', reason: 'missing-answer-marker' }]);
  });

  it('emits analysis without citations when citations marker is missing', () => {
    const parser = new AnswerStreamParser();
    parser.feed('【答案】\nA\n【解析】\n说明');
    const end = parser.finish();
    expect(end).toEqual([
      { type: 'analysisReady', analysis: '说明' },
      { type: 'citationsReady', citationsText: '' }
    ]);
  });
});

describe('withoutPartialMarker', () => {
  it('removes a trailing fragment of the marker', () => {
    expect(withoutPartialMarker('正文【解', '【解析】')).toBe('正文');
  });

  it('keeps text that merely contains the marker start in the middle', () => {
    expect(withoutPartialMarker('含【解字的正文', '【解析】')).toBe('含【解字的正文');
  });
});

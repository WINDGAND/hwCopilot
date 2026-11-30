import { describe, expect, it } from 'vitest';
import { AnswerStreamParser } from '../../src/main/answer/parser';

describe('AnswerStreamParser', () => {
  it('emits answer as soon as analysis marker arrives', () => {
    const parser = new AnswerStreamParser();
    const first = parser.feed('【答案】\nB\n\n【解析】\n选 B 因为…');
    expect(first).toEqual([{ type: 'answerReady', answer: 'B' }]);

    parser.feed('\n【引用】\n- 高数/上册.pdf 第 3 页');
    const end = parser.finish();
    expect(end).toContainEqual({ type: 'analysisReady', analysis: '选 B 因为…' });
    expect(end).toContainEqual({
      type: 'citationsReady',
      citationsText: '- 高数/上册.pdf 第 3 页'
    });
  });

  it('handles markers split across stream chunks', () => {
    const parser = new AnswerStreamParser();
    expect(parser.feed('【答')).toEqual([]);
    expect(parser.feed('案】\nx = 2\n\n【解')).toEqual([]);
    const events = parser.feed('析】\n移项即可。\n\n【引用】\n无');
    expect(events).toEqual([{ type: 'answerReady', answer: 'x = 2' }]);
    const end = parser.finish();
    expect(end).toEqual([
      { type: 'analysisReady', analysis: '移项即可。' },
      { type: 'citationsReady', citationsText: '无' }
    ]);
  });

  it('never emits answer when analysis marker is missing', () => {
    const parser = new AnswerStreamParser();
    parser.feed('【答案】\nB');
    const end = parser.finish();
    expect(end).toEqual([{ type: 'incomplete', reason: 'missing-analysis-marker' }]);
  });

  it('reports empty answer', () => {
    const parser = new AnswerStreamParser();
    const events = parser.feed('【答案】\n \n【解析】\n因为…');
    expect(events).toEqual([{ type: 'incomplete', reason: 'empty-answer' }]);
  });

  it('ignores preamble before the answer marker', () => {
    const parser = new AnswerStreamParser();
    const events = parser.feed('好的，下面是答案：\n【答案】\nC\n【解析】\n理由');
    expect(events).toEqual([{ type: 'answerReady', answer: 'C' }]);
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

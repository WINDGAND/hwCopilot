import { describe, expect, it } from 'vitest';
import { splitMath } from '../../src/shared/math';

describe('splitMath', () => {
  it('returns plain text unchanged', () => {
    expect(splitMath('没有公式')).toEqual([{ type: 'text', text: '没有公式' }]);
  });

  it('splits inline and display TeX from the surrounding text', () => {
    expect(splitMath(String.raw`由 \(F=ma\) 得 \[a=F/m\] 完成`)).toEqual([
      { type: 'text', text: '由 ' },
      { type: 'math', tex: 'F=ma', display: false },
      { type: 'text', text: ' 得 ' },
      { type: 'math', tex: 'a=F/m', display: true },
      { type: 'text', text: ' 完成' }
    ]);
  });

  it('handles dollar delimiters and keeps prices as text', () => {
    expect(splitMath('设 $x$ 为未知数，花了 $5 和 $10')).toEqual([
      { type: 'text', text: '设 ' },
      { type: 'math', tex: 'x', display: false },
      { type: 'text', text: ' 为未知数，花了 $5 和 $10' }
    ]);
  });

  it('leaves an unclosed formula as plain text while it streams', () => {
    expect(splitMath(String.raw`结论 \(\forall x`)).toEqual([
      { type: 'text', text: String.raw`结论 \(\forall x` }
    ]);
  });
});

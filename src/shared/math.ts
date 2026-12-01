export type TextSegment = { type: 'text'; text: string };
export type MathSegment = { type: 'math'; tex: string; display: boolean };
export type Segment = TextSegment | MathSegment;

// \[...\] and $$...$$ are display maths; \(...\) and $...$ are inline. A single
// $ must hug its content, so "$5 and $10" stays plain text.
const PATTERN =
  /\\\[([\s\S]+?)\\\]|\$\$([\s\S]+?)\$\$|\\\(([\s\S]+?)\\\)|\$(?!\s)([^\n$]+?)(?<!\s)\$/g;

/** Split answer text into plain runs and TeX formulas, in order. */
export function splitMath(text: string): Segment[] {
  const segments: Segment[] = [];
  let last = 0;
  for (const match of text.matchAll(PATTERN)) {
    const index = match.index ?? 0;
    if (index > last) segments.push({ type: 'text', text: text.slice(last, index) });
    const display = match[1] !== undefined || match[2] !== undefined;
    const tex = (match[1] ?? match[2] ?? match[3] ?? match[4] ?? '').trim();
    segments.push({ type: 'math', tex, display });
    last = index + match[0].length;
  }
  if (last < text.length) segments.push({ type: 'text', text: text.slice(last) });
  return segments;
}

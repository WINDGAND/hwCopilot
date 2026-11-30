export interface PageText {
  pageNumber: number;
  text: string;
}

export interface TextChunk {
  pageFrom: number;
  pageTo: number;
  seq: number;
  text: string;
}

export function chunkPages(
  pages: PageText[],
  options: { maxChars?: number; overlapRatio?: number } = {}
): TextChunk[] {
  const maxChars = options.maxChars ?? 600;
  const overlap = Math.floor(maxChars * (options.overlapRatio ?? 0.15));
  const chunks: TextChunk[] = [];
  let seq = 0;

  for (const page of pages) {
    const text = page.text.trim();
    if (!text) continue;

    let start = 0;
    while (start < text.length) {
      let end = Math.min(start + maxChars, text.length);
      if (end < text.length) {
        const window = text.slice(start, end);
        const breakAt = Math.max(
          window.lastIndexOf('\n'),
          window.lastIndexOf('。'),
          window.lastIndexOf('. ')
        );
        if (breakAt >= Math.floor(maxChars * 0.5)) end = start + breakAt + 1;
      }

      const value = text.slice(start, end).trim();
      if (value) {
        chunks.push({ pageFrom: page.pageNumber, pageTo: page.pageNumber, seq, text: value });
        seq += 1;
      }
      if (end >= text.length) break;

      let next = end - overlap;
      if (next <= start) next = end;
      start = next;
    }
  }

  return chunks;
}

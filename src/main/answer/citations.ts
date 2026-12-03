import type { Citation, CitationSource, RetrievedChunk } from '../../shared/types';

const LINE = /^(?:[-*•]\s*)?(.+?)\s+第\s*([0-9,，、\s]+)\s*页\s*$/;

function parsePages(value: string): number[] {
  return value
    .split(/[,，、\s]+/)
    .map((part) => Number(part))
    .filter((page) => Number.isInteger(page) && page > 0);
}

export function validateCitations(text: string, sources: CitationSource[]): Citation[] {
  const result: Citation[] = [];
  const seen = new Set<string>();

  for (const rawLine of text.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line === '无' || line === '无。') continue;

    const match = line.match(LINE);
    if (!match) continue;

    const rawSource = match[1].trim();
    const pages = parsePages(match[2]);
    if (pages.length === 0) continue;

    const slash = rawSource.indexOf('/');
    const libraryName = slash >= 0 ? rawSource.slice(0, slash).trim() : null;
    const fileName = (slash >= 0 ? rawSource.slice(slash + 1) : rawSource).trim();

    const candidates = sources.filter((source) => source.fileName === fileName);
    const source = libraryName
      ? candidates.find((candidate) => candidate.libraryName === libraryName)
      : candidates.length === 1
        ? candidates[0]
        : undefined;

    const validPages = source ? pages.filter((page) => source.pages.includes(page)) : [];
    const key = `${source?.libraryName ?? libraryName ?? ''}/${fileName}/${pages.join(',')}`;
    if (seen.has(key)) continue;
    seen.add(key);

    result.push({
      raw: line,
      libraryName: source?.libraryName ?? libraryName,
      fileName,
      pages: validPages.length > 0 ? validPages : pages,
      valid: Boolean(source) && validPages.length > 0
    });
  }

  return result;
}

export function sourcesFromChunks(chunks: RetrievedChunk[]): CitationSource[] {
  const map = new Map<string, CitationSource>();
  for (const chunk of chunks) {
    const key = `${chunk.libraryName}/${chunk.fileName}`;
    const existing = map.get(key);
    if (existing) {
      for (let page = chunk.pageFrom; page <= chunk.pageTo; page += 1) {
        if (!existing.pages.includes(page)) existing.pages.push(page);
      }
    } else {
      const pages: number[] = [];
      for (let page = chunk.pageFrom; page <= chunk.pageTo; page += 1) pages.push(page);
      map.set(key, { libraryName: chunk.libraryName, fileName: chunk.fileName, pages });
    }
  }
  return Array.from(map.values());
}
